//! The Agent Client Protocol adapter — one adapter for every agent that speaks ACP.
//!
//! ACP standardises the editor↔agent relationship the way LSP standardised
//! editor↔language-server. That makes this the most valuable adapter in Tervin:
//! it is not an integration with one vendor, it is an integration with a protocol,
//! so an agent released next month works here without a code change.
//!
//! ## Why this adapter can do what the Claude Code adapter cannot
//!
//! ACP has [`client_method::REQUEST_PERMISSION`] — an **agent → client** request.
//! The agent describes what it is about to do and *waits* for an answer. Tervin
//! answers from Tervin Rules, and the agent honours it. That is a genuine
//! pre-execution gate, so here — and only here among the adapters written so far —
//! `tervin_can_intercept` is true, risk assessments are marked `enforceable`, and
//! decisions are attributed to [`DecisionAuthority::Tervin`] rather than to the
//! provider.
//!
//! The nuance the UI must still carry: the *agent* decides which actions are worth
//! asking about. Tervin's answer is binding for everything it is asked about, and
//! [`AcpSession::permissions`] says exactly that rather than implying Tervin sees
//! every action.
//!
//! ## What Tervin offers the agent in return
//!
//! Tervin declares three client capabilities to a session on the host and implements all
//! three, because an agent that is told a method exists and then gets an error has no way
//! to recover:
//!
//! - `fs/read_text_file` and `fs/write_text_file`, confined to the session's own
//!   project root and refusing credential-shaped files. Confinement is enforced
//!   after symlink resolution, so `proj/link → ~/.ssh` does not escape it.
//! - `terminal/*`, which means the agent asks *Tervin* to run commands. Every one
//!   goes through Tervin Rules first, so the gate covers execution too, and the
//!   command and its output land in the timeline.
//!
//! A container session (spec 008: its launch's tier is not Worktree) is offered none of
//! the three, and a request for one it sends anyway is refused with the reason, before
//! Tervin Rules and before any filesystem call. Tervin starts a terminal on the host,
//! outside the container and its mounts, so hosting one would undo the containment the
//! person chose. The file methods open host paths: the agent can swap a file in its
//! mounted checkout for a link to one outside while an approval is pending, and the write
//! would then follow it (wave 1 code review round 2, N1). A container agent reads, writes
//! and runs with its own tools inside the container. Hosting either inside the container's
//! confinement is a design of its own, listed in `specs/008-isolation/tasks.md`.

pub mod normalize;
pub mod protocol;
pub mod registry;
pub mod v2;

use crate::runtime::{
    AgentRuntime, AgentSession, ArbiterDecision, ArbiterRequest, Attachment, Delivery, Discovery,
    LaunchConfig, LaunchedSession, McpServerState, PermissionArbiter, PermissionState,
    ProtocolFamily, ProtocolSeen, Result, RuntimeDiagnostic, RuntimeError, Sent, SessionMetadata,
    SessionMode, Unconfirmed,
};
use async_trait::async_trait;
use normalize::{Ending, Normalizer};
use parking_lot::Mutex;
use protocol::{
    agent_method, classify, client_method, parse_permission_request, parse_session_update,
    AgentCapabilities, ClientCapabilities, Cut, CutScan, FsCapabilities, Incoming,
    InitializeResult, McpCapabilities, Outgoing, PromptCapabilities, SessionUpdate, StopReason,
    PROTOCOL_VERSION, UNSUPPORTED_PROTOCOL_VERSION,
};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tervin_core::events::Severity;
use tervin_core::{
    AgentIdentity, BlockId, Capabilities, CapabilityLevel, TervinEvent, ThreadId, Tier,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::ChildStdin;
use tokio::sync::{mpsc, oneshot};

/// The most the answers to an agent's messages may hold, from reading one until its answer is
/// written (#516). Past it the next message is not read: an agent that asks without reading what
/// it is answered waits for its own pipe, rather than Tervin holding replies without end.
/// The kind of action an ACP request to the arbiter is (spec 012 T018): `execute` for any
/// request carrying a command and for the terminals the agent asks Tervin to run, otherwise
/// `session/request_permission`'s own `kind`, and `fs/write_text_file` for a write Tervin makes.
/// `think`, `other`, `switch_mode` and any other word are `None`.
pub fn tool_kind(name: &str) -> Option<tervin_core::ToolKind> {
    use tervin_core::ToolKind::*;
    match name {
        "execute" => Some(Shell),
        "read" | "search" => Some(Read),
        "edit" | "delete" | "move" | protocol::client_method::FS_WRITE_TEXT_FILE => Some(Edit),
        "fetch" => Some(Web),
        _ => None,
    }
}

const MAX_HELD_BYTES: usize = 64 * 1024 * 1024;

/// Upper bound on a single JSON-RPC line, so a malformed stream cannot grow the
/// read buffer without limit.
const MAX_LINE_BYTES: usize = 32 * 1024 * 1024;

/// How long to wait for a handshake-class request.
///
/// Deliberately not applied to `session/prompt`, which legitimately runs for many
/// minutes.
const HANDSHAKE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

/// Default cap on how much output Tervin retains for one agent-hosted command.
const DEFAULT_TERMINAL_OUTPUT_LIMIT: usize = 1024 * 1024;

/// How long a terminal's output readers get, after its process exits, to reach end
/// of file. Long enough for the kernel to hand over what is already in the pipes,
/// which takes milliseconds; short enough that a background child still holding them
/// open does not withhold the completion. A buffer not finished in time is reported
/// without a test count rather than with one read from part of it.
const READER_DRAIN: std::time::Duration = std::time::Duration::from_secs(2);

/// How long an agent gets to exit on its own after its stdin is closed, before
/// Tervin kills it.
///
/// A well-behaved agent leaves immediately at EOF. The kill exists because a badly
/// behaved one would otherwise outlive the workspace, and an orphaned agent holding
/// a model connection is worse than an abrupt one.
/// The Claude Code ACP bridge's runtime id: its registration and the container hold read
/// this one spelling (spec 008, T002 as decided).
pub const CLAUDE_ACP_RUNTIME_ID: &str = "claude-code-acp";

const SHUTDOWN_GRACE: std::time::Duration = std::time::Duration::from_secs(3);

/// Largest file Tervin will read on an agent's behalf.
///
/// A bigger file is refused with its size rather than streamed, because an agent
/// cannot use a megabyte of source in one block and the refusal is more useful
/// than a truncation it was not told about.
const MAX_READ_BYTES: u64 = 4 * 1024 * 1024;

/// Largest file Tervin will read a range of lines from on an agent's behalf (#465). Finding the
/// lines reads everything before them, so this bounds how long a read takes to about a second.
const MAX_RANGE_BYTES: u64 = 256 * 1024 * 1024;

/// What a container session is told when it asks for a terminal anyway.
const CONTAINED_TERMINAL: &str = "This session runs in a container. A terminal Tervin \
     starts runs on the host, outside the container and its mounts, so none is offered to a \
     container session and no command was started. Run it with your own tools inside the \
     container.";

/// What a container session is told when it asks Tervin to read or write a file anyway.
const CONTAINED_FILES: &str = "This session runs in a container. Tervin reads and writes \
     files on the host, where a file in the checkout can be swapped for a link to one outside \
     the container's mounts while an approval is pending, so none is offered to a container \
     session and no file was read or written. Read and write files with your own tools inside \
     the container.";

/// JSON-RPC error codes Tervin returns.
const ERR_INVALID_REQUEST: i64 = -32600;
const ERR_INVALID_PARAMS: i64 = -32602;
const ERR_INTERNAL: i64 = -32603;
/// Application-level refusal: the request was well-formed but Tervin declined.
const ERR_REFUSED: i64 = -32000;

// ---------------------------------------------------------------- agent specs

/// A known ACP-speaking agent and how to start it.
#[derive(Debug, Clone)]
pub struct AcpAgentSpec {
    pub runtime_id: String,
    pub display_name: String,
    pub binary: String,
    /// Arguments that put the binary into ACP mode.
    pub args: Vec<String>,
    /// Shown in the Bridge panel.
    pub note: String,
    /// How to get it, shown when the binary is missing.
    pub install_hint: String,
}

/// Agents that speak ACP through a first-party or vendor-published entry point.
///
/// This list is a convenience, not a limit: [`AcpRuntime::custom`] accepts any
/// command, which is the point of adopting a protocol rather than an API.
pub fn known_acp_agents() -> Vec<AcpAgentSpec> {
    vec![
        AcpAgentSpec {
            runtime_id: "gemini-acp".into(),
            display_name: "Gemini CLI".into(),
            binary: "gemini".into(),
            // The ACP registry's flag for Gemini, which replaced `--experimental-acp`.
            args: vec!["--acp".into()],
            note: "Structured integration over the Agent Client Protocol. Under \
                   ACP 1, Tervin Rules gate every action the agent asks about."
                .into(),
            install_hint: "Install Gemini CLI (`npm i -g @google/gemini-cli`).".into(),
        },
        AcpAgentSpec {
            runtime_id: "copilot-acp".into(),
            display_name: "GitHub Copilot CLI".into(),
            binary: "copilot".into(),
            args: vec!["--acp".into()],
            note: "Structured integration over the Agent Client Protocol. Under \
                   ACP 1, Tervin Rules gate every action the agent asks about."
                .into(),
            install_hint: "Install GitHub Copilot CLI and sign in with `copilot`.".into(),
        },
        AcpAgentSpec {
            runtime_id: CLAUDE_ACP_RUNTIME_ID.into(),
            display_name: "Claude Code (ACP)".into(),
            // The renamed bridge's binary. The runtime id stays, because profiles and the
            // Ledger already carry it.
            binary: "claude-agent-acp".into(),
            args: Vec::new(),
            note: "Claude Code through its ACP bridge. Unlike the direct adapter, this \
                   route gives Tervin a real pre-execution gate under ACP 1, at the cost of \
                   going through a third-party bridge."
                .into(),
            install_hint: "Install the bridge (`npm i -g @agentclientprotocol/claude-agent-acp`)."
                .into(),
        },
    ]
}

// -------------------------------------------------------------------- runtime

/// An ACP agent, driven over JSON-RPC on stdio.
pub struct AcpRuntime {
    spec: AcpAgentSpec,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    doors: Option<Arc<dyn crate::mcp::McpDoors>>,
    /// [`crate::runtime::FIRST_PROMPT`], except in a test.
    prompt_limit: std::time::Duration,
}

impl AcpRuntime {
    pub fn new(spec: AcpAgentSpec) -> Self {
        Self {
            spec,
            arbiter: None,
            doors: None,
            prompt_limit: crate::runtime::FIRST_PROMPT,
        }
    }

    /// Any ACP agent the user configures by command line.
    pub fn custom(
        runtime_id: impl Into<String>,
        display_name: impl Into<String>,
        binary: impl Into<String>,
        args: Vec<String>,
    ) -> Self {
        Self::new(AcpAgentSpec {
            runtime_id: runtime_id.into(),
            display_name: display_name.into(),
            binary: binary.into(),
            args,
            note: "A user-configured agent speaking the Agent Client Protocol.".into(),
            install_hint: String::new(),
        })
    }

    pub fn with_arbiter(mut self, arbiter: Arc<dyn PermissionArbiter>) -> Self {
        self.arbiter = Some(arbiter);
        self
    }

    /// For the servers in `mcp.json` an agent cannot be sent to directly.
    pub fn with_doors(mut self, doors: Arc<dyn crate::mcp::McpDoors>) -> Self {
        self.doors = Some(doors);
        self
    }

    /// How long the agent has to read what it is sent, for a test that will not wait 90 s.
    pub fn with_prompt_limit(mut self, limit: std::time::Duration) -> Self {
        self.prompt_limit = limit;
        self
    }

    pub fn spec(&self) -> &AcpAgentSpec {
        &self.spec
    }

    /// Capabilities the protocol itself guarantees.
    ///
    /// `native_permission_bridge` is `Supported` rather than `Partial` because the
    /// bridge is part of the protocol, not a property of one build: if the agent
    /// asks, Tervin's answer is binding. Which actions it asks about is the
    /// agent's choice, and that is stated in [`AcpSession::permissions`] rather
    /// than hidden behind the capability.
    fn static_capabilities(runtime_id: &str) -> Capabilities {
        Capabilities {
            tier: Tier::Structured,
            // Plans arrive as a `plan` session update. Observed:
            // `a_full_turn_produces_the_expected_event_stream` (tests/acp_session.rs) reads a
            // `plan.proposed` from a scripted agent over a real pipe.
            plan_mode: CapabilityLevel::Supported,
            // Refined per session: only an agent that declares `loadSession` can
            // actually be resumed.
            resume: CapabilityLevel::partial(
                "Resuming works only with agents that declare `loadSession`; \
                 Tervin checks during the handshake.",
            ),
            fork: CapabilityLevel::unsupported(
                "Tervin has not seen an ACP agent copy a conversation. \
                 Use Copy context bundle in the Thread's menu and paste it into a new Thread.",
            ),
            compact: CapabilityLevel::unsupported(
                "This agent has announced no `/compact` command, which is how one over ACP is asked to \
                 shorten a conversation. Use Copy context bundle in the Thread's menu and paste it into a \
                 new Thread.",
            ),
            hold: CapabilityLevel::unsupported(
                "Tervin keeps only Codex and Claude Code running when it closes, not an ACP agent yet. Resume the \
                 Thread when you open Tervin again.",
            ),
            // Observed: `a_full_turn_produces_the_expected_event_stream`, the same pipe.
            tool_events: CapabilityLevel::Supported,
            // Observed: `the_filesystem_capability_is_confined_to_the_project` finds the file
            // Tervin wrote for the agent on disk and its `patch.applied` on the timeline.
            file_edits: CapabilityLevel::Supported,
            // Observed: `a_denied_permission_is_actually_denied`, where the agent records the
            // reject option it received, and `a_command_the_rules_refuse_is_never_started`.
            native_permission_bridge: CapabilityLevel::Supported,
            mcp: CapabilityLevel::partial(
                "MCP servers can be passed to the agent when a session starts. \
                 The protocol does not report their connection state back.",
            ),
            hooks: CapabilityLevel::unsupported(
                "Hooks are a Claude Code feature. ACP has no equivalent, so Tervin \
                 does not offer them here.",
            ),
            // Subagents, if the agent has them, are invisible over this protocol:
            // there is no field that distinguishes a nested task from a tool call.
            subagents: CapabilityLevel::Unknown,
            // `session/update` carries `agent_thought_chunk`, which is text and is
            // buffered into one `agent.message { is_reasoning: true }` per passage —
            // `thoughts_are_marked_as_reasoning` in `acp/normalize.rs` feeds one chunk to the
            // normaliser and reads it back; no pipe test or real agent has sent one, so the
            // claim stops at Partial until one has been seen.
            reasoning_text: CapabilityLevel::partial(
                "Tervin shows the thought passages an agent sends as reasoning. No ACP agent has \
                 been seen sending one, so a Thread may show none.",
            ),
            image_input: CapabilityLevel::partial(
                "Images are sent when the agent declares image prompt support.",
            ),
            cost_reporting: CapabilityLevel::unsupported(
                "ACP does not carry token or cost accounting, so Tervin has nothing \
                 to report rather than an estimate.",
            ),
            model_selection: CapabilityLevel::unsupported(
                "The model is chosen by the agent's own configuration. ACP has no \
                 model selector.",
            ),
            remote_execution: CapabilityLevel::unsupported(
                "Runs as a local process. Remote work happens through the pane's own \
                 session.",
            ),
            // Observed: `a_sent_prompt_names_the_one_event_it_produced` runs a second turn on
            // the same session over a real pipe.
            multi_turn: CapabilityLevel::Supported,
            // Said before it is hit rather than discovered by hitting it: this is
            // the refusal in `AcpSession::send_input`, in words.
            concurrent_turns: CapabilityLevel::unsupported(
                "ACP runs one turn at a time. A prompt sent while the agent is working \
                 is refused rather than queued, because queuing would reorder the \
                 conversation. Interrupt it first, or start a second Thread.",
            ),
            steer: CapabilityLevel::unsupported(
                "ACP version 1 has no way to add to a running turn. Tervin holds a prompt \
                 sent mid-turn until the turn ends; interrupt it first to send it now.",
            ),
            channel_relay: CapabilityLevel::unsupported(
                "Tervin relays no ACP permission request to another channel. Answer it in this \
                 window.",
            ),
            // Per agent rather than per protocol: ACP says nothing about skills, and which
            // directories an agent reads is that agent's own documentation (spec 038).
            skills: crate::skills::capability(runtime_id),
            // Nothing has observed this: no test interrupts an ACP session, and no agent has
            // been run against it.
            interrupt: CapabilityLevel::partial(
                "Tervin sends `session/cancel` and waits for the agent to end the turn. No ACP \
                 agent has been seen ending a turn on it, so the turn may run until the agent \
                 finishes it.",
            ),
        }
    }

    async fn start(&self, config: LaunchConfig, load: Option<&str>) -> Result<LaunchedSession> {
        // Before anything is started: only a version this build reads is ever asked for.
        let version = config.acp_protocol.unwrap_or(PROTOCOL_VERSION);
        if !matches!(version, PROTOCOL_VERSION | v2::VERSION) {
            return Err(RuntimeError::Protocol(format!(
                "this profile asks for ACP protocol {version}, and this build of Tervin speaks \
                 {PROTOCOL_VERSION} and {}. Nothing was started. Set `acp_protocol` for it in \
                 agents.toml, or remove the line to ask for {PROTOCOL_VERSION}",
                v2::VERSION
            )));
        }
        // The root every filesystem request is confined to. Resolved once, so a
        // symlink created later cannot widen it.
        let project_root =
            std::fs::canonicalize(&config.cwd).unwrap_or_else(|_| PathBuf::from(&config.cwd));

        // A profile can point at a different install of the same agent. Its own
        // arguments go first; the spec's ACP flag has to survive, or the process
        // starts its interactive UI and never speaks the protocol.
        let binary = config
            .binary
            .clone()
            .filter(|b| !b.trim().is_empty())
            .unwrap_or_else(|| self.spec.binary.clone());
        let mut args = config.extra_args.clone();
        args.extend(self.spec.args.iter().cloned());

        // Spawn the resolved absolute path. A `.app` launched from Finder has
        // launchd's PATH, so a bare name that runs in a terminal does not start
        // here — the same blindness that made discovery report it missing. The
        // profile's own `PATH` wins when it sets one: `config.binary` above and a
        // pinned `PATH` are two spellings of the same instruction, and they must
        // not select different executables.
        let program = crate::path::spawn_name_for(&binary, &config.env);
        let mut command = tokio::process::Command::new(&program);
        // Removals must remove, not set an empty value: see `apply_env`.
        crate::runtime::apply_env(&mut command, &config.env);

        let mut child = command
            .args(&args)
            .current_dir(&config.cwd)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            // Without this, a killed Tervin can leave the agent running.
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    // The OS says "no such file". What Tervin is entitled to say
                    // about *why* depends on which PATHs it actually searched — see
                    // `crate::path::not_installed`.
                    crate::path::not_installed(&binary, &config.env)
                } else {
                    RuntimeError::Launch {
                        runtime: self.spec.runtime_id.clone(),
                        source: e,
                    }
                }
            })?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| RuntimeError::Protocol("child stdin was not piped".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| RuntimeError::Protocol("child stdout was not piped".into()))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| RuntimeError::Protocol("child stderr was not piped".into()))?;

        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let identity = AgentIdentity::new(
            self.spec.runtime_id.clone(),
            self.spec.display_name.clone(),
            Tier::Structured,
        );

        let shared = Arc::new(Shared {
            normalizer: Mutex::new(Normalizer::new(
                config.thread_id.clone(),
                identity,
                config.cwd.clone(),
                config.project_name(),
            )),
            metadata: Mutex::new(SessionMetadata::default()),
            diagnostics: Mutex::new(Vec::new()),
            pending: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
            session_id: Mutex::new(None),
            available_modes: Mutex::new(Vec::new()),
            load_session: AtomicBool::new(false),
            negotiated: AtomicBool::new(false),
            image_prompts: AtomicBool::new(false),
            turn_active: AtomicBool::new(false),
            running: AtomicBool::new(true),
            permission_asks: AtomicU64::new(0),
            terminals: Mutex::new(HashMap::new()),
            doors: Mutex::default(),
            held: Arc::new(tokio::sync::Semaphore::new(MAX_HELD_BYTES)),
            terminal_processes: Mutex::new(Vec::new()),
            stopping: tokio::sync::RwLock::new(false),
            closing: tokio::sync::watch::Sender::new(false),
            next_terminal: AtomicU64::new(1),
            version,
            mode_config: Mutex::new(None),
            withdrawn: Mutex::default(),
            events: events_tx,
            project_root,
            contained: config.isolation != tervin_core::Isolation::Worktree,
            cwd: config.cwd.clone(),
            thread_id: config.thread_id.clone(),
            runtime_id: self.spec.runtime_id.clone(),
        });

        let conn = Arc::new(Conn {
            shared: shared.clone(),
            stdin: tokio::sync::Mutex::new(Some(stdin)),
            arbiter: self.arbiter.clone(),
            agent: self.spec.display_name.clone(),
        });

        // Reader task: the protocol's only consumer.
        {
            let conn = conn.clone();
            tokio::spawn(async move {
                read_stream(stdout, conn.clone()).await;
                conn.shared.running.store(false, Ordering::SeqCst);
                conn.shared.gone();
                // Nothing it is asked can be answered now, so a question it is held on stops
                // waiting, as one whose process exited does (#621).
                conn.shared.closing.send_replace(true);
                // Nothing will answer outstanding requests now; releasing the
                // waiters turns a hang into an error.
                conn.shared.pending.lock().clear();
            });
        }

        // stderr is diagnostics about the runtime, not about the user's code.
        let (stderr_closed_tx, mut stderr_closed) = tokio::sync::watch::channel(false);
        {
            let shared = shared.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if line.trim().is_empty() {
                        continue;
                    }
                    shared.note(Severity::Warning, line);
                }
                let _ = stderr_closed_tx.send(true);
            });
        }

        // Reap the child, so a crash becomes a Disconnected Thread rather than one
        // that appears to still be working. The channel lets `shutdown` escalate
        // from "stdin is closed" to an actual kill.
        let (stop_tx, stop_rx) = oneshot::channel::<()>();
        let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
        let pid = child.id();
        {
            let shared = shared.clone();
            // For a container launch the child is the docker client, and `--rm` does not
            // remove a container whose client was killed: `reaped` waits for the removal.
            let container = config.container.clone();
            let worktree = config.cwd.clone();
            tokio::spawn(async move {
                // `child.wait()` borrows mutably for the whole select, so the kill
                // has to happen after the select expression rather than in an arm.
                let finished = tokio::select! {
                    status = child.wait() => Some(status),
                    _ = stop_rx => None,
                };
                let ended = finished.is_none();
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
                shared.gone();
                shared.doors.lock().clear();
                let (published, detail) =
                    crate::isolation::reaped_and_said(container.as_ref(), &worktree, &status).await;
                let _ = reaped_tx.send(Some(published));
                let events = {
                    let mut normalizer = shared.normalizer.lock();
                    if ended {
                        normalizer.ended(&detail)
                    } else {
                        normalizer.disconnected(&detail)
                    }
                };
                shared.emit(events);
                shared.closing.send_replace(true);
                // Nobody is left to wait on, read or release them, and their Blocks close
                // only when their waiters report. The write lock first, as in `shutdown`:
                // it waits out a `terminal/create` already past its check, which would
                // otherwise insert a terminal after the map was cleared.
                *shared.stopping.write().await = true;
                shared.terminate_terminals("the agent process ended");
            });
        }

        // From here until the session is returned, every failure goes through `armed`,
        // which for a container launch waits for the container's removal (A1 part 1).
        let armed =
            crate::isolation::Armed::new(config.container.clone(), pid, stop_tx, reaped_rx.clone())
                .await?;
        let started = async {
            // --- handshake ---------------------------------------------------------

            let hello = if version == v2::VERSION {
                v2::initialize_params()
            } else {
                json!({
                    "protocolVersion": PROTOCOL_VERSION,
                    "clientCapabilities": ClientCapabilities {
                        fs: FsCapabilities {
                            read_text_file: !shared.contained,
                            write_text_file: !shared.contained,
                        },
                        terminal: !shared.contained,
                    },
                })
            };
            let response = conn
                .dispatch_request(agent_method::INITIALIZE, hello)
                .await?;
            let answer = match tokio::time::timeout(HANDSHAKE_TIMEOUT, response).await {
                Ok(answer) => answer,
                Err(_) => {
                    return Err(RuntimeError::Protocol(format!(
                        "{} timed out after {}s",
                        agent_method::INITIALIZE,
                        HANDSHAKE_TIMEOUT.as_secs()
                    )))
                }
            };
            // A version Tervin did not ask for is refused rather than read. Every message
            // after `initialize` is parsed as version 1, and a version 2 permission request
            // read that way carries no command, so the gate would rate it harmless. The
            // migration guide's own advice to a client that cannot speak the version
            // returned is to close the connection and tell the user.
            let name = &self.spec.display_name;
            let refused = match &answer {
                Ok(Err(error)) if error.code == UNSUPPORTED_PROTOCOL_VERSION => Some(format!(
                    "{name} speaks only ACP {}, and this profile asks for ACP {version}. \
                     Tervin closed the connection before a session was started and retried nothing \
                     with another version. {}",
                    versions(error.data.get("supported")),
                    other_version(version)
                )),
                Ok(Ok(init)) if init.get("protocolVersion") != Some(&json!(version)) => {
                    Some(format!(
                        "{name} chose ACP protocol {} while Tervin asked for {version}; \
                     Tervin closed the connection rather than read its messages as version \
                     {version}. {}",
                        versions(init.get("protocolVersion")),
                        other_version(version)
                    ))
                }
                _ => None,
            };
            if let Some(reason) = refused {
                // Stdin closed here, and the stop that follows from the failure below ends
                // the process, so nothing the agent sends after this is read as anything.
                conn.stop("the agent speaks another protocol version").await;
                shared.note(Severity::Warning, reason.clone());
                return Err(RuntimeError::Protocol(reason));
            }
            let init = conn.answer(agent_method::INITIALIZE, answer)?;
            shared.negotiated.store(true, Ordering::SeqCst);
            // Reached only when the answer was the version asked for, so both are that one.
            shared.metadata.lock().protocol = Some(ProtocolSeen {
                family: ProtocolFamily::Acp,
                requested: Some(version.to_string()),
                negotiated: Some(version.to_string()),
                first_answer_at: None,
                last_session_at: tervin_core::now(),
            });

            // What the agent takes, from either version's answer.
            let two = (version == v2::VERSION).then(|| v2::Takes::read(&init));
            if two.as_ref().is_some_and(|takes| !takes.sessions) {
                return Err(RuntimeError::Protocol(format!(
                    "{name} speaks ACP {version} and does not declare that it takes sessions, so \
                     none was started"
                )));
            }
            let init: InitializeResult = match &two {
                // Every version 2 agent takes a session up again; it is not a capability there.
                Some(takes) => InitializeResult {
                    agent_capabilities: AgentCapabilities {
                        load_session: true,
                        prompt: PromptCapabilities {
                            image: takes.images,
                            ..Default::default()
                        },
                        mcp: McpCapabilities {
                            http: takes.http,
                            sse: false,
                        },
                    },
                    ..Default::default()
                },
                None => serde_json::from_value(init).unwrap_or_default(),
            };
            shared
                .load_session
                .store(init.agent_capabilities.load_session, Ordering::SeqCst);
            shared
                .image_prompts
                .store(init.agent_capabilities.prompt.image, Ordering::SeqCst);

            let names: Vec<&str> = match &two {
                Some(takes) => takes.sign_ins.iter().map(String::as_str).collect(),
                None => init.auth_methods.iter().map(|m| m.name.as_str()).collect(),
            };
            if !names.is_empty() {
                // Tervin does not attempt authentication: these flows open browsers and
                // write credentials, which is the user's business, not an adapter's.
                shared.note(
                    Severity::Info,
                    format!(
                        "This agent offers authentication ({}). If a session fails to start, \
                     sign in with the agent's own CLI first.",
                        names.join(", ")
                    ),
                );
            }

            // --- session -----------------------------------------------------------

            // Before the MCP servers are made ready: an agent that takes no session is handed none.
            if load.is_some() && !init.agent_capabilities.load_session {
                return Err(RuntimeError::Unsupported {
                    runtime: self.spec.runtime_id.clone(),
                    feature: "resuming a session (the agent does not declare `loadSession`)".into(),
                });
            }

            // Under ACP the client supplies MCP servers — the agent has no config of its
            // own to read — so without this an ACP agent would have no MCP at all.
            let (mut mcp, mcp_error) = crate::mcp::McpConfig::load();
            if let (true, Some(_)) = (shared.contained, &config.leave_out) {
                let said = "What this project has switched off is not left out of an agent in a \
                            container.";
                shared.note(Severity::Warning, said.to_string());
            } else if let Some(leave) = &config.leave_out {
                mcp.servers.retain(|name, _| !leave.has_off(name, None));
                for note in &leave.notes {
                    shared.note(Severity::Warning, note.clone());
                }
            }
            if let Some(error) = mcp_error {
                shared.note(Severity::Warning, error);
            }
            let takes = crate::mcp::Takes {
                http: init.agent_capabilities.mcp.http,
                sse: init.agent_capabilities.mcp.sse,
                contained: shared.contained,
            };
            let doors = self.doors.clone();
            // Off the async worker: a login shell can take seconds to answer.
            let crate::mcp::Handed {
                mut servers,
                left_out,
                doors,
            } = tokio::task::spawn_blocking(move || {
                mcp.to_acp(takes, session_variables(), doors.as_deref())
            })
            .await
            .unwrap_or_else(|_| crate::mcp::Handed {
                servers: json!([]),
                left_out: vec!["MCP servers could not be read.".into()],
                ..Default::default()
            });
            *shared.doors.lock() = doors;
            // The agent may have ended meanwhile, and its reaper has already closed what was open.
            if !shared.running.load(Ordering::SeqCst) {
                shared.doors.lock().clear();
            }
            for sentence in left_out {
                shared.note(Severity::Warning, sentence);
            }
            if let Some(entries) = servers.as_array_mut() {
                if let Some(server) = &config.offered_mcp {
                    if entries.iter().any(|entry| entry["name"] == server.name) {
                        shared.note(
                            Severity::Warning,
                            format!(
                                "The offered MCP server `{}` was left out because mcp.json \
                                 already supplies a server with that name.",
                                server.name
                            ),
                        );
                    } else {
                        entries.push(server.acp_entry());
                    }
                }
                if let Some(takes) = &two {
                    let (kept, said) = v2::mcp_servers(
                        std::mem::take(entries),
                        takes.stdio,
                        &self.spec.display_name,
                    );
                    *entries = kept;
                    for sentence in said {
                        shared.note(Severity::Warning, sentence);
                    }
                }
                // Only names handed to the agent belong on the Thread, never arguments or tokens.
                shared.metadata.lock().mcp_servers = entries
                    .iter()
                    .filter_map(|entry| entry["name"].as_str())
                    .map(McpServerState::declared)
                    .collect();
            }

            let session_params = json!({
                "cwd": config.cwd,
                "mcpServers": servers,
            });

            let result = match load {
                Some(session_id) => {
                    let mut params = session_params.clone();
                    params["sessionId"] = json!(session_id);
                    // Known before it is asked, so a request for another session that comes ahead
                    // of the answer is not taken for this one's (#516).
                    *shared.session_id.lock() = Some(session_id.to_string());
                    let method = if two.is_some() {
                        agent_method::SESSION_RESUME
                    } else {
                        agent_method::SESSION_LOAD
                    };
                    conn.request_with_timeout(method, params, HANDSHAKE_TIMEOUT)
                        .await?;
                    // `session/load` replays into the same session id.
                    json!({ "sessionId": session_id })
                }
                None => {
                    conn.request_with_timeout(
                        agent_method::SESSION_NEW,
                        session_params,
                        HANDSHAKE_TIMEOUT,
                    )
                    .await?
                }
            };

            let session_id = result
                .get("sessionId")
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    RuntimeError::Protocol("the agent did not return a session id".into())
                })?
                .to_string();

            *shared.session_id.lock() = Some(session_id.clone());

            let events = shared
                .normalizer
                .lock()
                .started(session_id, init.agent_capabilities.load_session);
            shared.emit(events);

            let session = AcpSession {
                conn: conn.clone(),
                stop: Mutex::new(None),
                reaped: reaped_rx,
                runtime_id: self.spec.runtime_id.clone(),
                prompt_limit: self.prompt_limit,
            };

            // An initial mode, where the agent offers modes at all.
            if let Some(mode) = config.permission_mode.clone() {
                if let Err(e) = session.set_permission_mode(&mode).await {
                    shared.note(
                        Severity::Info,
                        format!("Could not select mode `{mode}`: {e}"),
                    );
                }
            }

            if let Some(prompt) = config.prompt.clone() {
                // Larger than the pipe, a prompt to an agent that has stopped reading would hold
                // the start for good (#516).
                let sent = session.send_input(prompt, config.attachments.clone());
                match tokio::time::timeout(HANDSHAKE_TIMEOUT, sent).await {
                    Ok(sent) => {
                        sent?;
                    }
                    Err(_) => {
                        return Err(RuntimeError::possibly_sent(
                            crate::runtime::prompt_not_taken(HANDSHAKE_TIMEOUT),
                        ))
                    }
                }
            }
            Ok(session)
        }
        .await;

        match started {
            Ok(session) => {
                *session.stop.lock() = armed.hand_over();
                Ok(LaunchedSession {
                    session: Box::new(session),
                    events: events_rx,
                })
            }
            Err(error) => {
                // As a shutdown: the agent's own commands end with it, and it is asked to finish
                // before it is killed.
                conn.stop("the session did not start").await;
                let error = armed.fail(error).await;
                let terminals = shared.terminal_processes.lock().clone();
                let mut ended = Ok(());
                for terminal in terminals {
                    let end = crate::runtime::wait_for_reaped(&terminal);
                    ended = ended
                        .and(crate::runtime::ended_within(crate::runtime::END_WITHIN, end).await);
                }
                let error = error.once_ended(ended);
                if config.container.is_none() {
                    return Err(error);
                }
                // A container launch that failed before the agent spoke most often failed
                // in the docker client, whose own last line is the reason (008 T022).
                let _ = tokio::time::timeout(
                    crate::runtime::STDERR_DRAIN,
                    stderr_closed.wait_for(|c| *c),
                )
                .await;
                let said: Vec<String> = shared
                    .diagnostics
                    .lock()
                    .iter()
                    .map(|d| d.message.clone())
                    .collect();
                Err(match crate::runtime::reason_from_stderr(&said) {
                    Some(line) if !error.to_string().contains(&line) => match error {
                        RuntimeError::ContainerUnconfirmed {
                            container,
                            cause,
                            removal,
                        } => RuntimeError::ContainerUnconfirmed {
                            container,
                            cause: format!("{cause}; the docker client said: {line}"),
                            removal,
                        },
                        other => RuntimeError::Protocol(format!(
                            "{other}; the docker client said: {line}"
                        )),
                    },
                    _ => error,
                })
            }
        }
    }
}

#[async_trait]
impl AgentRuntime for AcpRuntime {
    fn launch_options(&self) -> crate::runtime::LaunchOptions {
        crate::runtime::LaunchOptions {
            // Observed: `acp_shutdown_waits_for_a_child_that_survives_eof_and_stops_its_writes`
            // (tests/shutdown_wait.rs) returns only once a real child is reaped.
            observed_termination: CapabilityLevel::Supported,
            ..Default::default()
        }
    }

    fn protocol(&self) -> Option<ProtocolFamily> {
        Some(ProtocolFamily::Acp)
    }

    fn runtime_id(&self) -> &str {
        &self.spec.runtime_id
    }

    fn identity(&self) -> AgentIdentity {
        AgentIdentity::new(
            self.spec.runtime_id.clone(),
            self.spec.display_name.clone(),
            Tier::Structured,
        )
    }

    async fn discover(&self) -> Discovery {
        let located = crate::path::locate(&self.spec.binary);
        let path = located.path().map(|p| p.display().to_string());
        let available = path.is_some();

        let mut notes = vec![self.spec.note.clone()];
        // `Located` owns the wording, so "not installed" and "installed where Tervin
        // cannot see it" cannot drift apart between here and the other adapters.
        if let Some(note) = located.note(&self.spec.binary) {
            notes.insert(0, note);
        }
        if !available && !self.spec.install_hint.is_empty() {
            notes.push(self.spec.install_hint.clone());
        }

        // A version is reported only when the binary answers `--version` plainly.
        // Guessing at the format of every agent's version output would print a
        // misleading number.
        let version = if let Some(program) = &path {
            // The resolved path rather than the name: a bare name would be looked up
            // again by the OS, against the PATH this process inherited, and miss the
            // binary `locate` just found through the login shell.
            match tokio::time::timeout(
                std::time::Duration::from_secs(5),
                tokio::process::Command::new(program)
                    .arg("--version")
                    .output(),
            )
            .await
            {
                Ok(Ok(out)) if out.status.success() => String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .next()
                    .map(|line| line.trim().to_string())
                    .filter(|line| !line.is_empty() && line.len() < 80),
                _ => None,
            }
        } else {
            None
        };

        Discovery {
            presence: crate::runtime::Presence::from(&located),
            checked_at: crate::runtime::checked_now(),
            runtime_id: self.spec.runtime_id.clone(),
            display_name: self.spec.display_name.clone(),
            available,
            version,
            path,
            notes,
            capabilities: Self::static_capabilities(&self.spec.runtime_id),
            endpoint: None,
        }
    }

    fn capabilities(&self) -> Capabilities {
        Self::static_capabilities(&self.spec.runtime_id)
    }

    fn mcp_offer(&self, server: &crate::mcp::OfferedServer) -> Option<String> {
        // mcp.json's own server of that name wins at launch, so the preview could not show
        // what the agent would get.
        let (mcp, _) = crate::mcp::McpConfig::load();
        if mcp.enabled().any(|(name, _)| *name == server.name) {
            return None;
        }
        Some(format!("mcpServers in session/new: {}", server.acp_entry()))
    }

    async fn launch(&self, config: LaunchConfig) -> Result<LaunchedSession> {
        self.start(config, None).await
    }

    async fn resume(&self, resume_id: &str, config: LaunchConfig) -> Result<LaunchedSession> {
        self.start(config, Some(resume_id)).await
    }
}

// --------------------------------------------------------------------- shared

/// A mode the agent offers.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AgentMode {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
}

/// One agent-hosted command.
struct Terminal {
    output: Arc<Mutex<TerminalOutput>>,
    /// Signals the waiter task to kill the child, with why Tervin is ending it on its
    /// own account, or `None` when the agent asked. Only the first is noted, and only by
    /// the waiter once the kill took.
    kill: Mutex<Option<oneshot::Sender<Option<String>>>>,
    /// Resolves when the process ends.
    exit: tokio::sync::watch::Receiver<Option<ExitInfo>>,
}

#[derive(Default)]
struct TerminalOutput {
    text: String,
    /// True once output was dropped, so the agent is told rather than silently
    /// given a partial answer.
    truncated: bool,
    limit: usize,
}

impl TerminalOutput {
    fn push(&mut self, chunk: &str) {
        if self.text.len() >= self.limit {
            self.truncated = true;
            return;
        }
        let room = self.limit - self.text.len();
        if chunk.len() <= room {
            self.text.push_str(chunk);
        } else {
            // Split on a character boundary so the buffer stays valid UTF-8.
            let mut cut = room;
            while cut > 0 && !chunk.is_char_boundary(cut) {
                cut -= 1;
            }
            self.text.push_str(&chunk[..cut]);
            self.truncated = true;
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct ExitInfo {
    code: Option<i32>,
    signal: Option<i32>,
}

/// A JSON-RPC error answer, kept whole until a caller has looked at its code.
#[derive(Debug)]
struct RpcError {
    code: i64,
    message: String,
    data: Value,
}

impl std::fmt::Display for RpcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} (code {})", self.message, self.code)
    }
}

/// State shared between the session handle and every task.
struct Shared {
    normalizer: Mutex<Normalizer>,
    metadata: Mutex<SessionMetadata>,
    diagnostics: Mutex<Vec<RuntimeDiagnostic>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<std::result::Result<Value, RpcError>>>>,
    next_id: AtomicU64,
    session_id: Mutex<Option<String>>,
    available_modes: Mutex<Vec<AgentMode>>,
    load_session: AtomicBool,
    /// Set once `initialize` answered the version Tervin asked for. Until then no request
    /// from the agent is acted on: one sent behind a refused answer would otherwise be
    /// read as version 1 in the moment before the session is shut.
    negotiated: AtomicBool,
    image_prompts: AtomicBool,
    /// True while a `session/prompt` is outstanding. ACP allows one turn at a time.
    turn_active: AtomicBool,
    running: AtomicBool,
    /// How many times the gate actually fired, shown so a user can tell an agent
    /// that asks from one that never does.
    permission_asks: AtomicU64,
    terminals: Mutex<HashMap<String, Arc<Terminal>>>,
    /// Open while the process runs: the addresses standing in for its MCP servers.
    doors: Mutex<Vec<Box<dyn std::any::Any + Send + Sync>>>,
    /// What answering the agent's messages may still hold, in bytes: see [`MAX_HELD_BYTES`].
    held: Arc<tokio::sync::Semaphore>,
    /// Release removes a protocol handle before its process has necessarily exited.
    /// Keep the observer independently so cleanup still waits for that process.
    terminal_processes: Mutex<Vec<crate::runtime::Reaped>>,
    /// Serialize shutdown with the final host-side write or spawn, after approval.
    /// A permission answer that arrives later must not restart a stopped session.
    stopping: tokio::sync::RwLock<bool>,
    /// Set before anything that ends the session waits: an answer to an agent that has stopped
    /// reading would otherwise hold up its own stop (#466).
    closing: tokio::sync::watch::Sender<bool>,
    next_terminal: AtomicU64,
    /// The protocol version asked for, and the only one an answer is accepted at, so also the one
    /// every message after `initialize` is read as.
    version: u32,
    /// Version 2's name for the option that holds the mode.
    mode_config: Mutex<Option<String>>,
    /// Version 2 questions being answered, by the request's id as JSON, told when the agent
    /// withdraws one.
    withdrawn: Mutex<HashMap<String, Arc<tokio::sync::Notify>>>,
    events: mpsc::UnboundedSender<TervinEvent>,
    /// Resolved boundary for every filesystem request.
    project_root: PathBuf,
    /// The agent runs in a container, so a terminal Tervin started would run outside it.
    contained: bool,
    cwd: String,
    thread_id: ThreadId,
    runtime_id: String,
}

impl Shared {
    fn emit(&self, events: Vec<TervinEvent>) {
        for event in events {
            let _ = self.events.send(event);
        }
    }

    /// Kill every command Tervin started for the agent that is still running.
    ///
    /// Their waiters then report how each one ended, terminated or on its own just before,
    /// which is what closes its Block, and note each kill that took: a command left running
    /// after its session is gone would leave a Block that says running with no ending ever
    /// coming.
    fn terminate_terminals(&self, why: &str) {
        let terminals: Vec<Arc<Terminal>> = self.terminals.lock().values().cloned().collect();
        for terminal in terminals {
            // The waiter writes the note, because only it knows whether the kill took:
            // a command that already ended on its own was not terminated by anyone.
            if let Some(kill) = terminal.kill.lock().take() {
                let _ = kill.send(Some(why.to_string()));
            }
        }
        self.terminals.lock().clear();
    }

    fn note(&self, severity: Severity, message: impl Into<String>) {
        self.diagnostics.lock().push(RuntimeDiagnostic {
            severity,
            message: message.into(),
            at: tervin_core::now(),
        });
    }

    /// For writes and commands the agent hears the same reason the timeline keeps.
    fn declined(&self, action: &str, reason: &str, role: Option<String>) -> String {
        let message = if role.is_some() {
            format!("Tervin declined: {reason}")
        } else {
            format!("Tervin Rules declined: {reason}")
        };
        let events = self
            .normalizer
            .lock()
            .decided(action, false, &message, role);
        self.emit(events);
        message
    }

    /// Nobody answered Tervin Rules. Said as itself and never as a decision event: the
    /// arbiter's audit and ledger rows already call it unanswered, and a
    /// `permission.denied` here would record a refusal nobody gave.
    /// The agent is gone, and with it any turn: nothing will say that one ended.
    fn gone(&self) {
        let mut normalizer = self.normalizer.lock();
        normalizer.gone();
        self.turn_active.store(false, Ordering::SeqCst);
    }

    fn note_unanswered(&self, action: &str, did: &str) {
        self.note(
            Severity::Warning,
            format!("Nobody answered `{action}`, so nothing was decided; {did}."),
        );
    }

    fn session_id(&self) -> Result<String> {
        self.session_id
            .lock()
            .clone()
            .ok_or_else(|| RuntimeError::Protocol("no ACP session has been established".into()))
    }
}

/// Record the modes an agent reported, so the UI offers real options.
///
/// This is the only path in the product where the set of offered modes arrives over
/// a wire: every other adapter's list is written down in Rust. So it is where a
/// bypass-equivalent mode would enter, and where it is taken back out.
/// A protocol version, or the list of them, as an agent answered it. Written out rather
/// than defaulted: an agent that named no version is told so, not told it chose 0.
fn versions(value: Option<&Value>) -> String {
    match value {
        None | Some(Value::Null) => "none".into(),
        Some(Value::Array(list)) if !list.is_empty() => list
            .iter()
            .map(|v| v.as_u64().map_or_else(|| v.to_string(), |n| n.to_string()))
            .collect::<Vec<_>>()
            .join(", "),
        Some(Value::Array(_)) => "none".into(),
        Some(v) => v.as_u64().map_or_else(|| v.to_string(), |n| n.to_string()),
    }
}

/// How to ask an agent for the version it speaks, after it refused the one asked for.
fn other_version(asked: u32) -> &'static str {
    if asked == PROTOCOL_VERSION {
        "Under ACP 2 the agent runs its own commands and writes its own files, so Tervin asks for it \
         only once you confirm it: Settings, Agents, Request ACP 2"
    } else {
        "To go back, choose Request ACP 1 for it in Settings, Agents"
    }
}

fn record_modes(shared: &Arc<Shared>, result: &Value) {
    let Some(modes) = result.get("modes") else {
        return;
    };
    let reported: Vec<AgentMode> = modes
        .get("availableModes")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|m| {
                    Some(AgentMode {
                        id: m.get("id")?.as_str()?.to_string(),
                        name: m
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        description: m
                            .get("description")
                            .and_then(Value::as_str)
                            .map(String::from),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // Removed rather than accepted because it arrived over the wire, and named rather
    // than dropped: a mode that vanishes with no explanation is the silent kind of
    // wrongness the honesty rule exists to prevent, and the user is entitled to know
    // that their agent offers something Tervin declined to put in front of them.
    let (refused, available): (Vec<AgentMode>, Vec<AgentMode>) = reported
        .into_iter()
        .partition(|m| SessionMode::names_a_bypass(&m.id) || SessionMode::names_a_bypass(&m.name));
    for mode in &refused {
        shared.note(
            Severity::Warning,
            format!(
                "This agent offers a `{}` mode, which Tervin does not present: it turns \
                 every permission check off at once, and a one-click way to stop \
                 reviewing actions cannot be reconciled with telling you they are \
                 reviewable. Its other modes are unaffected.",
                mode.id
            ),
        );
    }

    if !available.is_empty() {
        *shared.available_modes.lock() = available;
    }
    // The mode the agent says it is *already* in is recorded whatever it is. Refusing
    // to offer a mode and refusing to report the agent's own state are different
    // things, and the second one would hide the very fact that matters most.
    if let Some(current) = modes
        .get("currentModeId")
        .and_then(Value::as_str)
        .filter(|mode| !mode.is_empty())
    {
        shared.normalizer.lock().mode = Some(current.to_string());
        // From the answer alone. An update sent ahead of it may be another session's, which
        // cannot be told before this one has its id.
        shared.metadata.lock().reported_mode = Some(tervin_core::thread::ReportedMode {
            id: current.to_string(),
            bypass: SessionMode::names_a_bypass(current) || refused.iter().any(|m| m.id == current),
        });
    }
}

// ----------------------------------------------------------------- connection

/// The stdio connection: request correlation, writing, and answering.
struct Conn {
    shared: Arc<Shared>,
    /// `None` once shutdown has closed it.
    ///
    /// Held as an `Option` rather than a plain handle because *dropping* it is what
    /// closes the pipe. `AsyncWrite::shutdown` on a child's stdin does not close the
    /// descriptor, so an agent blocked on a read would never see EOF and would
    /// outlive the session.
    stdin: tokio::sync::Mutex<Option<ChildStdin>>,
    arbiter: Option<Arc<dyn PermissionArbiter>>,
    /// What the agent is called, for the sentences a version 2 request is shown with.
    agent: String,
}

impl Conn {
    async fn write(&self, value: &Value) -> Result<()> {
        if !self.shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::SessionEnded);
        }
        let mut line =
            serde_json::to_string(value).map_err(|e| RuntimeError::Protocol(e.to_string()))?;
        line.push('\n');
        let mut guard = self.stdin.lock().await;
        let Some(stdin) = guard.as_mut() else {
            return Err(RuntimeError::SessionEnded);
        };
        let mut closing = self.shared.closing.subscribe();
        tokio::select! {
            biased;
            _ = closing.wait_for(|closing| *closing) => Err(RuntimeError::SessionEnded),
            sent = async {
                stdin.write_all(line.as_bytes()).await?;
                stdin.flush().await
            } => Ok(sent?),
        }
    }

    /// Let go of whatever is being written, start nothing more, end what was started and close
    /// stdin. None of it waits for the agent.
    async fn stop(&self, why: &str) {
        self.shared.closing.send_replace(true);
        *self.shared.stopping.write().await = true;
        // A session ending must not leave orphaned commands running.
        self.shared.terminate_terminals(why);
        self.shared.running.store(false, Ordering::SeqCst);
        // Dropping stdin closes the pipe, which is what asks the agent to finish.
        // `AsyncWrite::shutdown` alone would not: it leaves the descriptor open, so
        // an agent blocked on a read would never see EOF.
        drop(self.stdin.lock().await.take());
    }

    // `Outgoing` is four fields — a `&'static str`, an `Option<u64>`, a `String`, and
    // an `Option<Value>` — and none of those can fail to serialise. `to_value` reports
    // an error only when a `Serialize` impl returns one or a map key is not a string,
    // and a derived impl over those types does neither. The `params` a caller passes in
    // is already a `Value`, so it has been through serde once before it arrives here.
    async fn notify(&self, method: &str, params: Value) -> Result<()> {
        #[allow(
            clippy::unwrap_used,
            reason = "`Outgoing`'s fields cannot fail to serialise"
        )]
        let envelope = serde_json::to_value(Outgoing::notification(method, params)).unwrap();
        self.write(&envelope).await
    }

    /// Send a request and await its response. No timeout: `session/prompt` can
    /// legitimately run for many minutes.
    async fn request(&self, method: &str, params: Value) -> Result<Value> {
        let response = self.dispatch_request(method, params).await?;
        self.request_response(method, response).await
    }

    /// Delivery must fail at the caller when the pipe cannot accept the request.
    /// Waiting for its response is separate because a prompt can run for minutes.
    async fn dispatch_request(
        &self,
        method: &str,
        params: Value,
    ) -> Result<oneshot::Receiver<std::result::Result<Value, RpcError>>> {
        let id = self.shared.next_id.fetch_add(1, Ordering::SeqCst);
        let (tx, rx) = oneshot::channel();
        self.shared.pending.lock().insert(id, tx);

        // The stream may have ended between the check inside `write` and this
        // insert. Without re-checking, the waiter would sit in a map nobody drains
        // and the caller would wait forever.
        if !self.shared.running.load(Ordering::SeqCst) {
            self.shared.pending.lock().remove(&id);
            return Err(RuntimeError::SessionEnded);
        }

        // Same envelope, same argument as `notify` above.
        #[allow(
            clippy::unwrap_used,
            reason = "`Outgoing`'s fields cannot fail to serialise"
        )]
        let envelope = serde_json::to_value(Outgoing::request(id, method, params)).unwrap();
        if let Err(e) = self.write(&envelope).await {
            self.shared.pending.lock().remove(&id);
            return Err(e);
        }

        Ok(rx)
    }

    async fn request_response(
        &self,
        method: &str,
        response: oneshot::Receiver<std::result::Result<Value, RpcError>>,
    ) -> Result<Value> {
        self.answer(method, response.await)
    }

    /// What a response said, as the caller's result. Separate from awaiting it so the
    /// handshake can look at an error's code before it becomes a sentence.
    fn answer(
        &self,
        method: &str,
        response: std::result::Result<
            std::result::Result<Value, RpcError>,
            oneshot::error::RecvError,
        >,
    ) -> Result<Value> {
        match response {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => {
                let message = error.to_string();
                // A JSON-RPC error carries a code and rarely a cause. The agent has
                // usually already written the real one to stderr — Gemini answers
                // `session/new` with -32000 after printing that the account's tier is
                // no longer eligible — and Tervin is holding it. Showing the code alone
                // makes an upstream account problem look like a Tervin failure.
                let said: Vec<String> = self
                    .shared
                    .diagnostics
                    .lock()
                    .iter()
                    .map(|d| d.message.clone())
                    .collect();
                match crate::runtime::reason_from_stderr(&said) {
                    Some(reason) if !message.contains(&reason) => Err(RuntimeError::Protocol(
                        format!("{method}: {message}. The agent said: {reason}"),
                    )),
                    _ => Err(RuntimeError::Protocol(format!("{method}: {message}"))),
                }
            }
            // The waiter map is cleared when the stream ends.
            Err(_) => Err(RuntimeError::SessionEnded),
        }
    }

    async fn request_with_timeout(
        &self,
        method: &str,
        params: Value,
        timeout: std::time::Duration,
    ) -> Result<Value> {
        match tokio::time::timeout(timeout, self.request(method, params)).await {
            Ok(result) => result,
            Err(_) => Err(RuntimeError::Protocol(format!(
                "{method} timed out after {}s",
                timeout.as_secs()
            ))),
        }
    }

    /// Answer a request the agent made.
    /// Returns whether the answer reached the pipe.
    async fn respond(&self, id: &Value, result: Value) -> bool {
        self.write(&json!({ "jsonrpc": "2.0", "id": id, "result": result }))
            .await
            .is_ok()
    }

    /// Refuse a request the agent made, with a reason it can act on.
    async fn respond_error(&self, id: &Value, code: i64, message: impl Into<String>) {
        let message = message.into();
        let _ = self
            .write(&json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": code, "message": message },
            }))
            .await;
    }

    /// Consult Tervin Rules about an action taken in `cwd`. With no arbiter wired, an
    /// unanswerable gate fails closed — the alternative is a gate that silently allows
    /// everything.
    #[allow(
        clippy::too_many_arguments,
        reason = "each is a part of the request that no other argument says"
    )]
    async fn decide(
        &self,
        tool: &str,
        input: &Value,
        files: &[String],
        cwd: &str,
        answering: tervin_core::Answering,
        delivered: Option<tokio::sync::oneshot::Receiver<Delivery>>,
        unconfirmed: Option<&Unconfirmed<'_>>,
    ) -> ArbiterDecision {
        match &self.arbiter {
            Some(arbiter) => {
                // Dropped when the session ends, as a hook's is when it hangs up: an answer
                // given after the agent has gone must be told it went unheard, and grant
                // nothing standing (#621).
                let mut closing = self.shared.closing.subscribe();
                let request = ArbiterRequest {
                    thread_id: &self.shared.thread_id,
                    runtime_id: &self.shared.runtime_id,
                    tool_name: tool,
                    input,
                    files,
                    cwd,
                    // ACP's own terminals are recorded by the Block Tervin starts (#303).
                    call_id: None,
                    // No budget, and this is the strongest gate Tervin has rather
                    // than an oversight. The agent is blocked inside
                    // `session/request_permission`, which ACP gives no timeout on
                    // purpose, so a person may go and read the diff before deciding
                    // and the answer they give is still the one that takes effect.
                    // Putting a deadline here would invent a refusal the protocol
                    // never asked for.
                    wait: None,
                    answering,
                };
                let asked = match (delivered, unconfirmed) {
                    (Some(rx), Some(said)) => arbiter.decide_unconfirmed(request, said, rx),
                    (Some(rx), None) => arbiter.decide_reporting(request, rx),
                    (None, _) => arbiter.decide(request),
                };
                tokio::select! {
                    decided = asked => decided,
                    _ = closing.wait_for(|closing| *closing) => ArbiterDecision::Unanswered {
                        reason: "the agent's session ended while it waited".into(),
                    },
                }
            }
            None => ArbiterDecision::Deny {
                reason: "No Tervin Rules arbiter is configured for this session.".into(),
                role: None,
            },
        }
    }
}

// -------------------------------------------------------------------- session

/// A live ACP session.
pub struct AcpSession {
    conn: Arc<Conn>,
    /// Tells the reaper task to stop waiting patiently and end the process.
    stop: Mutex<Option<oneshot::Sender<()>>>,
    reaped: crate::runtime::Reaped,
    /// The agent this session is, for the one capability that differs per agent (`skills`).
    runtime_id: String,
    /// [`crate::runtime::FIRST_PROMPT`], except in a test.
    prompt_limit: std::time::Duration,
}

impl AcpSession {
    /// Modes the agent offers, for the UI's mode control.
    pub fn available_modes(&self) -> Vec<AgentMode> {
        self.conn.shared.available_modes.lock().clone()
    }

    /// Render a prompt as ACP content blocks.
    fn prompt_blocks(&self, content: &str, attachments: &[Attachment]) -> Result<Vec<Value>> {
        let images = self.conn.shared.image_prompts.load(Ordering::SeqCst);
        let mut blocks = Vec::new();

        for attachment in attachments {
            match attachment {
                Attachment::Image { media_type, data } if images => blocks.push(json!({
                    "type": "image",
                    "mimeType": media_type,
                    "data": data,
                })),
                // Refused and not replaced by a sentence, which only the agent would read: the
                // person would think it had been seen (#979).
                Attachment::Image { .. } => {
                    return Err(RuntimeError::not_sent(RuntimeError::Unsupported {
                        runtime: self.runtime_id.clone(),
                        feature: "an image attachment: this agent did not say it takes images. \
                                  Name the file's path in the prompt instead"
                            .into(),
                    }))
                }
                other => {
                    if let Some(text) = other.to_prompt_text() {
                        blocks.push(json!({ "type": "text", "text": text }));
                    }
                }
            }
        }

        blocks.push(json!({ "type": "text", "text": content }));
        Ok(blocks)
    }
}

impl AcpSession {
    /// Agents write the name with and without the slash.
    fn announces_compact(&self) -> bool {
        let metadata = self.conn.shared.metadata.lock();
        (metadata.slash_commands.iter()).any(|name| name.trim_start_matches('/') == "compact")
    }
}

#[async_trait]
impl AgentSession for AcpSession {
    async fn compact(&self) -> Result<()> {
        if !self.announces_compact() {
            let reason = self
                .capabilities()
                .compact
                .note()
                .unwrap_or_default()
                .into();
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(reason)));
        }
        self.send_input("/compact".into(), Vec::new())
            .await
            .map(drop)
    }

    async fn send_input(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        let shared = self.conn.shared.clone();
        // An ended session is refused before anything is emitted or written.
        if !shared.running.load(Ordering::SeqCst) {
            return Err(RuntimeError::not_sent(RuntimeError::SessionEnded));
        }
        let session_id = shared.session_id().map_err(RuntimeError::not_sent)?;
        let blocks = self.prompt_blocks(&content, &attachments)?;

        if shared.version == v2::VERSION {
            let limit = self.prompt_limit;
            return v2::send_prompt(
                &self.conn,
                &session_id,
                &content,
                &attachments,
                blocks,
                limit,
            )
            .await;
        }

        // ACP runs one turn at a time. Queuing silently would reorder the
        // conversation; saying so lets the user interrupt first.
        if shared
            .turn_active
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "the agent is still working on the previous turn; interrupt it first".into(),
            )));
        }

        // Emitted before the write so a reply cannot precede it; from here a failure may
        // have sent something.
        let events = shared.normalizer.lock().user_prompt(&content, &attachments);
        let Some(prompt_event) = crate::runtime::prompted(&events) else {
            shared.turn_active.store(false, Ordering::SeqCst);
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "no prompt event".into(),
            )));
        };
        shared.emit(events);

        // Bounded here as well as at the start: a handoff's first prompt is sent after it.
        let sent = self.conn.dispatch_request(
            agent_method::SESSION_PROMPT,
            json!({ "sessionId": session_id, "prompt": blocks }),
        );
        let sent = match tokio::time::timeout(self.prompt_limit, sent).await {
            Ok(sent) => sent,
            Err(_) => {
                // Part of a line may be in the pipe, so nothing more is written to this agent.
                let _ = self.shutdown().await;
                Err(crate::runtime::prompt_not_taken(self.prompt_limit))
            }
        };
        let response = match sent {
            Ok(response) => response,
            Err(error) => {
                shared.turn_active.store(false, Ordering::SeqCst);
                return Err(RuntimeError::possibly_sent(error));
            }
        };
        // The frame reached the pipe before success is reported. Only the eventual
        // response runs off-thread, so a broken delivery can release a Board claim.
        let conn = self.conn.clone();
        tokio::spawn(async move {
            let outcome = conn
                .request_response(agent_method::SESSION_PROMPT, response)
                .await;
            conn.shared.turn_active.store(false, Ordering::SeqCst);

            match outcome {
                Ok(result) => {
                    let reason = StopReason::parse(&result);
                    let events = conn.shared.normalizer.lock().turn_ended(reason);
                    conn.shared.emit(events);
                }
                Err(RuntimeError::SessionEnded) => {
                    // The reaper task already reports the disconnect.
                }
                Err(e) => {
                    conn.shared.note(Severity::Error, e.to_string());
                    let events = conn
                        .shared
                        .normalizer
                        .lock()
                        .turn_ended(StopReason::Unknown);
                    conn.shared.emit(events);
                }
            }
        });

        Ok(Sent {
            prompt_event,
            handed_over: true,
        })
    }

    /// Version 2 has the agent insert a prompt sent mid-turn or keep it, so a steer is a prompt.
    async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<Sent> {
        if self.conn.shared.version == v2::VERSION {
            return self.send_input(content, attachments).await;
        }
        let reason = self.capabilities().steer.note().unwrap_or_default().into();
        Err(RuntimeError::not_sent(RuntimeError::Protocol(reason)))
    }

    async fn interrupt(&self) -> Result<()> {
        let session_id = self.conn.shared.session_id()?;
        // Cancellation is a notification: the agent acknowledges it by ending the
        // outstanding prompt with `stopReason: cancelled`, which is what moves the
        // Thread to Interrupted. Tervin does not pre-empt that.
        self.conn
            .notify(
                agent_method::SESSION_CANCEL,
                json!({ "sessionId": session_id }),
            )
            .await?;
        self.conn.shared.note(
            Severity::Info,
            "Cancellation sent. Waiting for the agent to stop.",
        );
        Ok(())
    }

    async fn set_permission_mode(&self, mode: &str) -> Result<()> {
        let session_id = self.conn.shared.session_id()?;
        let known = self.conn.shared.available_modes.lock().clone();

        // Checked before the unknown-mode branch below, because the two are different
        // facts and the wrong one is a lie: the agent may well offer this mode, and
        // `record_modes` took it out. Saying "this agent offers: default, careful"
        // here would blame the agent for Tervin's own decision. Tervin is named as the
        // party refusing for the same reason.
        if SessionMode::names_a_bypass(mode) {
            return Err(RuntimeError::Unsupported {
                runtime: "Tervin".to_string(),
                feature: format!(
                    "mode `{mode}`, which turns every permission check off at once. \
                     Set one of this agent's other modes instead"
                ),
            });
        }

        // Modes are agent-specific. Rejecting an unknown one here beats sending it
        // and reporting a success the agent never granted.
        if !known.is_empty() && !known.iter().any(|m| m.id == mode) {
            return Err(RuntimeError::Unsupported {
                runtime: self.conn.shared.runtime_id.clone(),
                feature: format!(
                    "mode `{mode}` (this agent offers: {})",
                    known
                        .iter()
                        .map(|m| m.id.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            });
        }

        let reports = self.conn.shared.normalizer.lock().mode_reports;
        let (method, params) = if self.conn.shared.version == v2::VERSION {
            let Some(option) = self.conn.shared.mode_config.lock().clone() else {
                return Err(RuntimeError::Unsupported {
                    runtime: self.conn.shared.runtime_id.clone(),
                    feature: format!("mode `{mode}`: this agent offers no modes"),
                });
            };
            (
                agent_method::SESSION_SET_CONFIG_OPTION,
                json!({
                    "sessionId": session_id, "configId": option, "type": "id", "value": mode,
                }),
            )
        } else {
            (
                agent_method::SESSION_SET_MODE,
                json!({ "sessionId": session_id, "modeId": mode }),
            )
        };
        let answer = self
            .conn
            .request_with_timeout(method, params, HANDSHAKE_TIMEOUT)
            .await?;
        // Version 2 answers with every option as it now stands, the mode among them.
        // One reported since is the newer word.
        let newest = self.conn.shared.normalizer.lock().mode_reports == reports;
        if newest && answer["configOptions"].is_array() && self.conn.shared.version == v2::VERSION {
            v2::record_config(&self.conn.shared, &answer["configOptions"]);
            self.conn.shared.normalizer.lock().mode_reports += 1;
        }
        let mut n = self.conn.shared.normalizer.lock();
        // Its answer carries no mode, so what it said about itself meanwhile is the better evidence.
        if let Some(now) = n
            .mode
            .as_deref()
            .filter(|now| n.mode_reports != reports && *now != mode)
        {
            return Err(RuntimeError::Protocol(format!(
                "the agent accepted mode `{mode}` and reported that it is in `{now}`"
            )));
        }
        n.mode = Some(mode.to_string());
        Ok(())
    }

    fn session_metadata(&self) -> SessionMetadata {
        let shared = &self.conn.shared;
        let mut meta = shared.metadata.lock().clone();
        let n = shared.normalizer.lock();
        // Resume is offered only where the agent can actually load a session.
        meta.resume_id = shared
            .load_session
            .load(Ordering::SeqCst)
            .then(|| n.session_id.clone())
            .flatten();
        meta.permission_mode = n.mode.clone();
        // The agent's own modes, so the UI never offers one it would reject — minus
        // any Tervin refuses to present, which `record_modes` has already removed.
        meta.modes = shared
            .available_modes
            .lock()
            .iter()
            .map(|m| SessionMode {
                id: m.id.clone(),
                name: if m.name.is_empty() {
                    m.id.clone()
                } else {
                    m.name.clone()
                },
                description: m.description.clone(),
            })
            .collect();
        meta
    }

    fn permissions(&self) -> PermissionState {
        let shared = &self.conn.shared;
        let asks = shared.permission_asks.load(Ordering::SeqCst);
        // Read everything the normalizer holds under one guard. Two `lock()` calls
        // inside one struct literal would deadlock: the temporaries live to the end
        // of the statement, and the lock is not reentrant.
        let (mode, denials) = {
            let n = shared.normalizer.lock();
            (n.mode.clone(), n.denials.clone())
        };
        PermissionState {
            mode: mode.unwrap_or_else(|| "agent default".to_string()),
            // The distinguishing property of ACP: the agent waits for the answer.
            // Under version 2 it waits too, and nothing confirms what it did with the answer.
            tervin_can_intercept: shared.version != v2::VERSION,
            explanation: if shared.version == v2::VERSION {
                v2::explanation(asks)
            } else if asks == 0 {
                "This agent asks Tervin before acting, and Tervin Rules decide. It has \
                 not asked yet; the agent chooses which actions need permission."
                    .to_string()
            } else {
                format!(
                    "Tervin Rules decide: this agent has asked {asks} time(s) and honoured \
                     the answer. The agent chooses which actions need permission."
                )
            },
            denials,
        }
    }

    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        self.conn.shared.diagnostics.lock().clone()
    }

    fn capabilities(&self) -> Capabilities {
        let mut caps = AcpRuntime::static_capabilities(&self.runtime_id);
        // Refined by the handshake rather than assumed.
        if self.conn.shared.load_session.load(Ordering::SeqCst) {
            // Observed: `acp_terminal_create_keeps_no_shell_between_commands`
            // (tests/fresh_shell.rs) resumes through `session/load` in a new agent process.
            caps.resume = CapabilityLevel::Supported;
        } else {
            caps.resume = CapabilityLevel::unsupported(
                "This agent does not declare `loadSession`, so its sessions cannot be \
                 resumed.",
            );
        }
        if self.announces_compact() {
            caps.compact = CapabilityLevel::partial(
                "This agent announced a `/compact` command, and Tervin sends it as a prompt. What it \
                 does is the agent's own: ACP has no report of it, so the timeline holds only what the \
                 agent answers.",
            );
        }
        if self.conn.shared.image_prompts.load(Ordering::SeqCst) {
            // The agent's declaration is configuration, not an observation: no test sends one.
            caps.image_input = CapabilityLevel::partial(
                "This agent declares image prompt support, and Tervin sends an attached image \
                 as an image block. No live agent has been seen receiving one, so what it makes of \
                 the image is its own.",
            );
        } else {
            caps.image_input =
                CapabilityLevel::unsupported("This agent did not declare image prompt support.");
        }
        if self.conn.shared.version == v2::VERSION {
            v2::capabilities(&mut caps, self.conn.shared.normalizer.lock().contradicted());
        }
        caps
    }

    fn is_running(&self) -> bool {
        self.conn.shared.running.load(Ordering::SeqCst)
    }

    /// The same flag `send_input` refuses on, so the limit can be stated before it is hit.
    ///
    /// `accepts_input` keeps the trait's default: the session is the process, and a busy
    /// agent still owns the next prompt — it just wants the current turn interrupted first.
    fn turn_active(&self) -> bool {
        self.conn.shared.turn_active.load(Ordering::SeqCst)
    }

    async fn shutdown(&self) -> Result<()> {
        self.conn.stop("the session ended").await;

        // Then escalate: a well-behaved agent exits at EOF, and one that does not
        // gets killed rather than left holding a model connection.
        if let Some(stop) = self.stop.lock().take() {
            let _ = stop.send(());
        }
        Ok(())
    }

    async fn shutdown_and_wait(&self) -> Result<()> {
        self.shutdown().await?;
        crate::runtime::wait_for_reaped(&self.reaped).await?;
        let terminals = self.conn.shared.terminal_processes.lock().clone();
        for terminal in terminals {
            crate::runtime::wait_for_reaped(&terminal).await?;
        }
        Ok(())
    }
}

// ------------------------------------------------------------------- the loop

/// Read and dispatch the JSON-RPC stream until it ends.
async fn read_stream(stdout: tokio::process::ChildStdout, conn: Arc<Conn>) {
    let mut reader = BufReader::new(stdout);
    let mut buf: Vec<u8> = Vec::with_capacity(8 * 1024);
    let mut scan = CutScan::default();

    loop {
        let Some(whole) = read_line(&mut reader, &mut buf, MAX_LINE_BYTES, &mut scan).await else {
            break;
        };
        if !whole {
            conn.shared.note(
                Severity::Error,
                format!(
                    "Discarded a protocol line, which exceeds the {} MB limit.",
                    MAX_LINE_BYTES / (1024 * 1024)
                ),
            );
            discarded(&conn, scan.finish()).await;
            continue;
        }

        let text = String::from_utf8_lossy(&buf);
        let trimmed = text.trim();
        if trimmed.is_empty() {
            continue;
        }

        let Ok(value) = serde_json::from_str::<Value>(trimmed) else {
            // Some agents print banners on stdout. Record it rather than treating
            // the stream as broken.
            conn.shared.note(
                Severity::Info,
                trimmed.chars().take(500).collect::<String>(),
            );
            continue;
        };

        let Some(message) = classify(&value) else {
            conn.shared.note(
                Severity::Info,
                format!(
                    "Ignored a message that is not a JSON-RPC envelope: {}",
                    trimmed.chars().take(200).collect::<String>()
                ),
            );
            continue;
        };

        match message {
            Incoming::Response { id, result } => {
                // `session/new`'s, the only answer outstanding then: named here, before the next
                // line is read, so a request for another session right behind it is not taken
                // for this one's (#516).
                let asked = conn.shared.pending.lock().contains_key(&id);
                if asked && conn.shared.negotiated.load(Ordering::SeqCst) {
                    let mut session = conn.shared.session_id.lock();
                    if session.is_none() {
                        *session = result["sessionId"].as_str().map(str::to_string);
                    }
                    drop(session);
                    // The session is not started yet, so this opens it. Read here and not by the
                    // waiter, so a mode the agent moves to right behind it is still the later one.
                    if conn.shared.normalizer.lock().session_id.is_none() {
                        if conn.shared.version == v2::VERSION {
                            v2::record_config(&conn.shared, &result["configOptions"]);
                            if result["availableCommands"].is_array() {
                                conn.shared.metadata.lock().slash_commands =
                                    v2::commands(&result["availableCommands"]);
                            }
                        } else {
                            record_modes(&conn.shared, &result);
                        }
                    }
                }
                if let Some(tx) = conn.shared.pending.lock().remove(&id) {
                    let _ = tx.send(Ok(result));
                }
            }
            Incoming::Error {
                id,
                code,
                message,
                data,
            } => {
                if let Some(tx) = conn.shared.pending.lock().remove(&id) {
                    let _ = tx.send(Err(RpcError {
                        code,
                        message,
                        data,
                    }));
                }
            }
            Incoming::Notification { method, params } => {
                handle_notification(&conn, &method, &params);
            }
            Incoming::Request { id, method, params } => {
                let negotiated = conn.shared.negotiated.load(Ordering::SeqCst);
                // Taken before anything is answered, and given back once it is written. Only a
                // request that is acted on can be answered at length.
                let acted_on = negotiated && method != client_method::SESSION_UPDATE;
                let asks = if acted_on { method.as_str() } else { "" };
                let Some(held) = room(&conn.shared, buf.len(), asks).await else {
                    break;
                };
                // An update sent with an id is still an update: shown in its place, and answered
                // off the reader, which the agent may not be reading yet (#516).
                if method == client_method::SESSION_UPDATE {
                    // Another session's is not this one's to show, as for any request (#465).
                    let elsewhere = names_another_session(&conn.shared, &params);
                    if !elsewhere {
                        handle_notification(&conn, &method, &params);
                    }
                    // Under the number it spells, as before #448.
                    let number = match &id {
                        Value::String(text) => text.parse::<u64>().ok().map(Value::from),
                        number => Some(number.clone()),
                    };
                    if let Some(id) = number.filter(|_| negotiated) {
                        let conn = conn.clone();
                        tokio::spawn(async move {
                            let _held = held;
                            if elsewhere {
                                let message = "That is not this session's id, so it was not shown.";
                                conn.respond_error(&id, ERR_INVALID_PARAMS, message).await;
                            } else {
                                conn.respond(&id, Value::Null).await;
                            }
                        });
                    }
                    continue;
                }
                // Before the version is agreed the agent may not be reading an answer. Only a number
                // is an id there, as it was before #448.
                let id = if negotiated {
                    Some(id)
                } else {
                    let number = id.as_u64().or_else(|| id.as_str()?.parse().ok());
                    number.map(Value::from)
                };
                let Some(id) = id else {
                    handle_notification(&conn, &method, &params);
                    continue;
                };
                if !negotiated {
                    // Off the reader, which would otherwise stop at a full pipe and never read the
                    // version answer the agent sends before it reads these (#516).
                    let conn = conn.clone();
                    tokio::spawn(async move {
                        let _held = held;
                        conn.respond_error(
                            &id,
                            ERR_REFUSED,
                            "No request is answered before the protocol version is agreed.",
                        )
                        .await;
                    });
                    continue;
                }
                // Handled off the reader: a permission decision or a
                // `terminal/wait_for_exit` can take arbitrarily long, and blocking
                // here would stall the whole session.
                let conn = conn.clone();
                // Not in the task, which can start after the agent has said what its session is.
                let elsewhere = names_another_session(&conn.shared, &params);
                if conn.shared.version == v2::VERSION && method == client_method::REQUEST_PERMISSION
                {
                    let asked = v2::open_question(&conn, &id, &params, buf.len());
                    tokio::spawn(async move {
                        let _held = held;
                        match asked {
                            Ok(question) => v2::answer_question(conn, question).await,
                            Err(unasked) => v2::refuse(&conn, &id, unasked).await,
                        }
                    });
                    continue;
                }
                tokio::spawn(async move {
                    handle_request(conn, id, method, params, elsewhere, held).await;
                });
            }
        }
    }
}

/// Let whoever waits on a message too long to read know that it will not be (#465), as `cut`
/// tells it from all of the message.
async fn discarded(conn: &Arc<Conn>, cut: Cut) {
    let said = format!(
        "That message is above Tervin's {} MB limit, so it was not read.",
        MAX_LINE_BYTES / (1024 * 1024)
    );
    match cut {
        // Not before the version is agreed, when the agent may not be reading answers.
        Cut::Request { id } if conn.shared.negotiated.load(Ordering::SeqCst) => {
            // The message itself is not held, only its refusal.
            let Some(held) = room(&conn.shared, 0, "").await else {
                return;
            };
            // Off the reader, as any other answer: the agent may not be reading yet.
            let conn = conn.clone();
            tokio::spawn(async move {
                let _held = held;
                conn.respond_error(&id, ERR_INVALID_REQUEST, said).await;
            });
        }
        Cut::Answer { id } => {
            if let Some(tx) = conn.shared.pending.lock().remove(&id) {
                let _ = tx.send(Err(RpcError {
                    code: ERR_INVALID_REQUEST,
                    message: said,
                    data: Value::Null,
                }));
            }
        }
        Cut::Request { .. } | Cut::Other => {}
    }
}

/// Read the next line into `buf`, keeping little more than `max` bytes of it and throwing the rest away
/// as it comes (#465). `None` when there is none, and otherwise whether the whole of it was kept.
/// One that was not is all fed to `scan` as it passes, which is what tells whose it was (#516).
async fn read_line(
    reader: &mut (impl tokio::io::AsyncBufRead + Unpin),
    buf: &mut Vec<u8>,
    max: usize,
    scan: &mut CutScan,
) -> Option<bool> {
    buf.clear();
    let mut start = tokio::io::AsyncReadExt::take(&mut *reader, max as u64 + 1);
    if start.read_until(b'\n', buf).await.ok()? == 0 {
        return None;
    }
    if buf.len() <= max {
        return Some(true);
    }
    *scan = CutScan::default();
    scan.feed(buf);
    let mut ended = buf.ends_with(b"\n");
    while !ended {
        let rest = reader.fill_buf().await.ok()?;
        let end = rest.iter().position(|byte| *byte == b'\n');
        let read = end.map_or(rest.len(), |at| at + 1);
        scan.feed(&rest[..read]);
        reader.consume(read);
        ended = end.is_some() || read == 0;
    }
    Some(false)
}

/// Room in [`Shared::held`] for answering a message of `line` bytes asking `method`, with what its
/// answer can weigh; `None` once the session's end has closed it.
async fn room(
    shared: &Shared,
    line: usize,
    method: &str,
) -> Option<tokio::sync::OwnedSemaphorePermit> {
    // As written: JSON spells a control character in six bytes.
    let answer = 6 * match method {
        client_method::FS_READ_TEXT_FILE => MAX_READ_BYTES as usize,
        client_method::TERMINAL_OUTPUT => DEFAULT_TERMINAL_OUTPUT_LIMIT,
        _ => 0,
    };
    // Something for the task and the envelope, so a flood of small ones is bounded too.
    let cost = (line + answer + 1024).min(MAX_HELD_BYTES) as u32;
    shared.held.clone().acquire_many_owned(cost).await.ok()
}

/// Handle a one-way message from the agent.
fn handle_notification(conn: &Arc<Conn>, method: &str, params: &Value) {
    if conn.shared.version == v2::VERSION {
        return v2::notification(conn, method, params);
    }
    if method != client_method::SESSION_UPDATE {
        conn.shared.note(
            Severity::Info,
            format!("Unhandled notification `{method}`."),
        );
        return;
    }

    // Commands the agent offers are session metadata for composer autocomplete,
    // not something to put in the timeline.
    let body = params.get("update").unwrap_or(params);
    if body.get("sessionUpdate").and_then(Value::as_str) == Some("available_commands_update") {
        // A sub-agent's commands are not ones this prompt can use.
        if names_another_session(&conn.shared, params) {
            return;
        }
        let commands: Vec<String> = body
            .get("availableCommands")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter_map(|c| c.get("name").and_then(Value::as_str).map(String::from))
                    .collect()
            })
            .unwrap_or_default();
        // The whole list each time, so an empty one withdraws what was offered before.
        conn.shared.metadata.lock().slash_commands = commands;
        return;
    }

    let Some((_, update)) = parse_session_update(params) else {
        conn.shared.note(
            Severity::Info,
            "Ignored a session update with no `sessionUpdate` field.",
        );
        return;
    };

    // Another session's mode, as a sub-agent's, would stand for this one's on a resume, and
    // its plan would replace this one's.
    let what = match update {
        SessionUpdate::ModeUpdated { .. } => Some("mode"),
        SessionUpdate::Plan { .. } => Some("plan"),
        _ => None,
    };
    if let Some(what) = what.filter(|_| names_another_session(&conn.shared, params)) {
        conn.shared.note(
            Severity::Info,
            format!("The agent reported the {what} of another session, which is not this one's."),
        );
        return;
    }

    let events = conn.shared.normalizer.lock().ingest(update);
    conn.shared.emit(events);
}

/// Answer a request the agent made of Tervin.
async fn handle_request(
    conn: Arc<Conn>,
    id: Value,
    method: String,
    params: Value,
    elsewhere: bool,
    held: tokio::sync::OwnedSemaphorePermit,
) {
    match method.as_str() {
        // Version 2 has no other request of a client; its file and terminal methods are gone.
        other if conn.shared.version == v2::VERSION => {
            conn.respond_error(&id, -32601, format!("Tervin does not implement `{other}`."))
                .await;
        }
        client_method::REQUEST_PERMISSION => handle_permission(conn, id, params).await,
        // Before the gate and any filesystem call, as `handle_terminal_create` refuses.
        client_method::FS_READ_TEXT_FILE | client_method::FS_WRITE_TEXT_FILE
            if conn.shared.contained =>
        {
            conn.respond_error(&id, ERR_REFUSED, CONTAINED_FILES).await
        }
        client_method::FS_READ_TEXT_FILE | client_method::FS_WRITE_TEXT_FILE if elsewhere => {
            conn.respond_error(
                &id,
                ERR_INVALID_PARAMS,
                "That is not this session's id, so no file was read or written.",
            )
            .await
        }
        // A terminal is found by its id alone, which another session's request can name (#664).
        client_method::TERMINAL_CREATE
        | client_method::TERMINAL_OUTPUT
        | client_method::TERMINAL_WAIT_FOR_EXIT
        | client_method::TERMINAL_KILL
        | client_method::TERMINAL_RELEASE
            if elsewhere =>
        {
            conn.respond_error(
                &id,
                ERR_INVALID_PARAMS,
                "That is not this session's id, so no terminal was run, read, killed or released.",
            )
            .await
        }
        client_method::FS_READ_TEXT_FILE => handle_read(conn, id, params).await,
        client_method::FS_WRITE_TEXT_FILE => handle_write(conn, id, params).await,
        client_method::TERMINAL_CREATE => handle_terminal_create(conn, id, params).await,
        client_method::TERMINAL_OUTPUT => handle_terminal_output(conn, id, params).await,
        client_method::TERMINAL_WAIT_FOR_EXIT => handle_terminal_wait(conn, id, params, held).await,
        client_method::TERMINAL_KILL => handle_terminal_kill(conn, id, params).await,
        client_method::TERMINAL_RELEASE => handle_terminal_release(conn, id, params).await,
        other => {
            // Saying so beats a silent non-answer, which would hang the agent.
            conn.respond_error(&id, -32601, format!("Tervin does not implement `{other}`."))
                .await;
        }
    }
}

/// Whether a request says it is for a session that is not this one, whose project is not the one
/// it would be answered from (#465). One that names none, or comes before the agent has said what
/// this session is called, does not.
fn names_another_session(shared: &Shared, params: &Value) -> bool {
    let session = shared.session_id.lock();
    match (params.get("sessionId"), session.as_deref()) {
        (None | Some(Value::Null), _) | (_, None) => false,
        (Some(named), Some(session)) => named.as_str() != Some(session),
    }
}

// ---------------------------------------------------------------- permissions

/// The gate. This is the method that makes ACP worth adopting.
async fn handle_permission(conn: Arc<Conn>, id: Value, params: Value) {
    conn.shared.permission_asks.fetch_add(1, Ordering::SeqCst);

    let Some(request) = parse_permission_request(&params) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "Unreadable permission request.")
            .await;
        return;
    };

    // A command in any form is a command whatever the request's `kind` says (#719): an argv
    // is joined as `terminal/create` joins one, and one Tervin cannot read is not guessed at.
    let Ok(command) = protocol::command_of(&request.raw_input) else {
        conn.respond_error(
            &id,
            ERR_INVALID_PARAMS,
            "Tervin cannot read this request's command, so it cannot classify it. Nothing \
             was run.",
        )
        .await;
        return;
    };
    let command = command.as_deref();
    let mut input = request.raw_input.clone();
    if let Some(line) = command {
        input["command"] = Value::from(line);
    }
    let files = match (command, request.kind.as_str()) {
        (None, "edit" | "delete" | "move") => request.files.as_slice(),
        _ => &[],
    };

    // The action as the user will read it, and as the grant is keyed on.
    let action = command
        .map(String::from)
        .unwrap_or_else(|| request.title.clone());

    let mut risk = match command {
        Some(command) => rules_engine::classify(command, &conn.shared.cwd),
        None => tervin_core::RiskAssessment::benign(),
    };
    if !files.is_empty() {
        // As the arbiter rates it: the files, and never below its input as a line (#513).
        let input = crate::claude::normalize::summarise_tool_input(
            &request.kind,
            &request.raw_input,
            &conn.shared.cwd,
        );
        risk = rules_engine::classify(&format!("{} {input}", request.kind), &conn.shared.cwd);
        let ground = rules_engine::Ground {
            cwd: conn.shared.cwd.clone(),
            project_root: Some(conn.shared.project_root.display().to_string()),
            home: std::env::var("HOME").ok(),
            ..Default::default()
        };
        for file in files {
            let subject = rules_engine::Subject::File {
                kind: &request.kind,
                access: Some("write"),
                path: Some(file),
            };
            let rated = rules_engine::classify_subject(&subject, &ground);
            if rated.level > risk.level {
                risk = rated;
            }
        }
    }
    // Tervin's answer is binding here, so the assessment says so.
    risk.enforceable = true;

    let events = conn
        .shared
        .normalizer
        .lock()
        .awaiting_permission(&action, risk);
    conn.shared.emit(events);

    // The gate has to be asked about what the assessment above was computed from.
    // `kind` is the wrong thing to hand it: ACP makes the field optional, so
    // `parse_permission_request` defaults a missing one to `other`, and `delete`,
    // `move` and `other` are all legal labels for a tool call that runs a command.
    // Any of those reaches the arbiter as a tool name it does not know, which renders
    // the action as `other {"command":"rm -rf …"}` — a program called `other`, which
    // classifies Low and is allowed, next to a timeline row saying High risk and
    // `enforceable = true`. A tool call carrying a command line is an execution
    // whatever the agent labelled it; deciding otherwise here would mean showing an
    // assessment Tervin had no intention of enforcing.
    //
    // Even when Tervin can rate a file, only a person or a deny rule may answer (#513).
    // `scf-cli acp` posts the answer to SCF as the person's decision on a gate (#327).
    // Tervin Rules answer only what the agent says it will run and Tervin can read as a
    // command line. Anything else, a command under another label included, is a question
    // whose answer the agent may take for something else (review rounds 1 and 2).
    //
    // With no once-only allow option a yes could only be sent as `cancelled` and recorded as
    // approved, so nobody is asked; a deny rule still answers, and is recorded (#500).
    // Two options under one id say neither answer: the peer may read the id as the other
    // option, a refusal as an allowance included. Decided here, before anyone is asked or
    // an allowance recorded, so only a refusal answers it, sent as `cancelled` below.
    let ids_shared = {
        let mut seen = std::collections::HashSet::new();
        request.options.iter().any(|o| !seen.insert(o.id.as_str()))
    };
    let answering = match command {
        _ if ids_shared || !request.options.iter().any(|o| o.is_allow_once()) => {
            tervin_core::Answering::RefuseOnly
        }
        Some(line) if request.kind == "execute" && reads_as_a_command(line) => {
            tervin_core::Answering::Policy
        }
        _ => tervin_core::Answering::HumanOnce,
    };
    let tool = match command {
        Some(_) => "execute",
        None => request.kind.as_str(),
    };
    let (report, delivered) = tokio::sync::oneshot::channel();
    let decision = conn
        .decide(
            tool,
            &input,
            files,
            &conn.shared.cwd,
            answering,
            Some(delivered),
            None,
        )
        .await;

    // `reason` is `None` when nobody answered. With `wait: None` that arrives only when
    // the hold is let go without an answer, and it is written out rather than folded
    // into `_ =>`: a later budget would otherwise turn "nobody answered" into "the user
    // said no" with nothing failing. The agent is still refused, which is the safe
    // direction, but no decision is recorded, because nobody took one.
    // A refusal is sealed as it is decided, the agent being told no in the protocol: waiting for a
    // pipe the agent may not read would hold up every other record (#688).
    let report = match &decision {
        ArbiterDecision::Allow => Some(report),
        _ => {
            let _ = report.send(Delivery::Stopped);
            None
        }
    };
    let (allow, reason, role) = match decision {
        ArbiterDecision::Allow => (true, Some("Allowed by Tervin Rules".to_string()), None),
        ArbiterDecision::Deny { reason, role } => (false, Some(reason), role),
        ArbiterDecision::Unanswered { .. } => (false, None, None),
    };

    // Only the once-only option the decision calls for, matched exactly. A standing
    // grant or rejection is the user's to give, not an adapter's to infer from one
    // decision, and an option with no kind, or one this build does not know, says
    // nothing a decision can be matched to.
    let matched = request.options.iter().find(|o| {
        if allow {
            o.is_allow_once()
        } else {
            o.is_reject_once()
        }
    });
    let option = matched.filter(|_| !ids_shared);

    // With what the note says if nobody answered: on delivery, and on a failed write.
    let (written, (sent, not_sent)) = match option {
        Some(option) => {
            if let Some(reason) = &reason {
                let events = conn
                    .shared
                    .normalizer
                    .lock()
                    .decided(&action, allow, reason, role);
                conn.shared.emit(events);
            }
            let written = conn
                .respond(
                    &id,
                    json!({ "outcome": { "outcome": "selected", "optionId": option.id } }),
                )
                .await;
            (
                written,
                (
                    "Tervin sent the agent's reject option",
                    "Tervin could not deliver the agent's reject option",
                ),
            )
        }
        None => {
            // The agent offered no once-only option matching the decision. Cancelling
            // is the only honest answer: the opposite would invert the decision, and a
            // standing option would widen it.
            let kind = if allow { "allow" } else { "reject" };
            let offered = if ids_shared {
                "offered an option under an id another option shares".to_string()
            } else {
                format!("offered no once-only {kind} option")
            };
            if let Some(reason) = &reason {
                let events = conn.shared.normalizer.lock().decided(
                    &action,
                    false,
                    &format!("{reason}. The agent {offered}, so the request was cancelled."),
                    role,
                );
                conn.shared.emit(events);
                conn.shared.note(
                    Severity::Warning,
                    format!("The agent asked about `{action}` but {offered}; the request was cancelled."),
                );
            }
            let written = conn
                .respond(&id, json!({ "outcome": { "outcome": "cancelled" } }))
                .await;
            (
                written,
                (
                    "the agent offered no once-only reject option, so Tervin sent cancelled",
                    "the agent offered no once-only reject option, and Tervin could not \
                     deliver cancelled",
                ),
            )
        }
    };
    // An allow was heard only if its allow-once option reached the pipe: `cancelled` refuses
    // (#688).
    if let Some(report) = report {
        let _ = report.send(if written && option.is_some() {
            Delivery::PassedOn
        } else {
            Delivery::Unheard
        });
    }
    // After the write, because "sent" is a claim about the pipe: an agent that stopped
    // reading was never told, and a note written first said it was.
    if reason.is_none() {
        conn.shared
            .note_unanswered(&action, if written { sent } else { not_sent });
    }
    // Tervin's answer reaching the agent is the observation that the gate is on this
    // agent's path; an answer that could not be written is not one. The first is kept.
    if written {
        if let Some(seen) = conn.shared.metadata.lock().protocol.as_mut() {
            seen.first_answer_at.get_or_insert_with(tervin_core::now);
        }
    }
}

/// Whether Tervin can read `line` as the commands it runs: every part tokenised, at least
/// one naming a program, and none still to come.
fn reads_as_a_command(line: &str) -> bool {
    let segments = rules_engine::split_segments(line);
    segments.iter().all(|s| !s.unparsed)
        && segments.iter().any(|s| !s.program.is_empty())
        && !rules_engine::owes_a_command(line)
}

// ----------------------------------------------------------------- filesystem

/// Why a path was refused.
#[derive(Debug, PartialEq, Eq)]
enum PathRefusal {
    NotAbsolute,
    OutsideProject,
    Secret,
    NotAFile,
}

impl PathRefusal {
    fn message(&self, root: &Path) -> String {
        match self {
            Self::NotAbsolute => {
                "Tervin only accepts absolute paths, so there is no ambiguity about \
                 which file is meant."
                    .to_string()
            }
            Self::OutsideProject => format!(
                "Tervin only reads and writes inside the session's project ({}). Ask the \
                 user to open the other directory, or to attach the file to a prompt.",
                root.display()
            ),
            Self::NotAFile => "That path names a directory, not a file.".to_string(),
            Self::Secret => "Tervin does not read or write files that hold credentials. If \
                             this file is genuinely needed, ask the user to attach it \
                             explicitly."
                .to_string(),
        }
    }
}

/// Names that hold credentials or key material.
///
/// Refusing these is a deliberate hole in the filesystem capability: an agent can
/// still be *given* such a file by the user attaching it, which keeps the decision
/// where it belongs.
fn looks_like_secret(path: &Path) -> bool {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();

    const EXACT: [&str; 9] = [
        ".netrc",
        ".npmrc",
        ".pypirc",
        ".htpasswd",
        "credentials",
        "credentials.json",
        ".git-credentials",
        "id_rsa",
        ".dockercfg",
    ];
    const PREFIXES: [&str; 4] = [".env", "id_ed25519", "id_ecdsa", "id_dsa"];
    const SUFFIXES: [&str; 6] = [".pem", ".key", ".p12", ".pfx", ".keystore", ".jks"];

    if EXACT.contains(&name.as_str()) {
        return true;
    }
    if PREFIXES.iter().any(|p| name.starts_with(p)) {
        return true;
    }
    if SUFFIXES.iter().any(|s| name.ends_with(s)) {
        return true;
    }
    // `secrets.yaml`, `secret.json`, and friends.
    name.starts_with("secret")
}

/// Resolve a path the agent asked for, or say why not.
///
/// Confinement is checked *after* symlink resolution on the deepest existing
/// ancestor, so a symlink inside the project cannot be used to reach outside it.
fn resolve_in_project(root: &Path, raw: &str) -> std::result::Result<PathBuf, PathRefusal> {
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err(PathRefusal::NotAbsolute);
    }
    // As many links as macOS follows in one path before it gives up with `ELOOP`.
    let resolved = follow_links(path, 32)?;
    if !resolved.starts_with(root) {
        return Err(PathRefusal::OutsideProject);
    }
    Ok(resolved)
}

/// [`resolve_in_project`] for a request that reads or writes a file. A trailing slash asks for a
/// directory, and following the path drops it (#447).
fn resolve_file(root: &Path, raw: &str) -> std::result::Result<PathBuf, PathRefusal> {
    let resolved = resolve_in_project(root, raw)?;
    // The name asked for as well as where it leads: `.env -> settings.txt` is still `.env` to
    // whatever reads it.
    if looks_like_secret(Path::new(raw)) || looks_like_secret(&resolved) {
        return Err(PathRefusal::Secret);
    }
    if raw.ends_with('/') || raw.ends_with("/.") {
        return Err(PathRefusal::NotAFile);
    }
    Ok(resolved)
}

/// Where `path` leads once every link on it is followed, including one whose target does
/// not exist yet, which is the case `canonicalize` cannot answer.
fn follow_links(path: &Path, hops: usize) -> std::result::Result<PathBuf, PathRefusal> {
    use std::io::ErrorKind;
    // Walk up to the deepest ancestor that exists, canonicalise that, then rejoin
    // the remainder. This works for a file that is about to be created.
    let mut existing = path;
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    let resolved_base = loop {
        match std::fs::canonicalize(existing) {
            Ok(base) => break base,
            Err(_) => match (existing.parent(), existing.file_name()) {
                (Some(parent), Some(name)) => {
                    tail.push(name.to_os_string());
                    existing = parent;
                }
                // Ran out of ancestors without finding anything real.
                _ => return Err(PathRefusal::OutsideProject),
            },
        }
    };

    let mut resolved = resolved_base;
    for (at, name) in tail.iter().enumerate().rev() {
        // `..` in the unresolved tail could climb out; reject rather than guess.
        if name.as_os_str() == ".." {
            return Err(PathRefusal::OutsideProject);
        }
        resolved.push(name);
        // A dangling link kept its own name above, and a write follows it, so a repository
        // could carry one that makes a file outside the project (#365). A name that cannot
        // be told to be a link or not is refused rather than taken as one that is not.
        match std::fs::symlink_metadata(&resolved) {
            Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => {
                continue
            }
            Ok(meta) if !meta.file_type().is_symlink() => continue,
            Ok(_) if hops > 0 => {}
            _ => return Err(PathRefusal::OutsideProject),
        }
        let target = std::fs::read_link(&resolved).map_err(|_| PathRefusal::OutsideProject)?;
        // `new-dir/` names a directory, and the walk above keeps names, not that.
        let bytes = target.as_os_str().as_encoded_bytes();
        if at == 0 && (bytes.ends_with(b"/") || bytes.ends_with(b"/.") || bytes == b".") {
            return Err(PathRefusal::NotAFile);
        }
        resolved.pop();
        let mut next = resolved.join(target);
        next.extend(tail[..at].iter().rev());
        return follow_links(&next, hops - 1);
    }
    Ok(resolved)
}

/// Refuses a path with a link in any part of it. A resolved path holds none, so one met there was
/// made after the path was checked (#214, #464).
#[cfg(target_os = "macos")]
const NO_LINKS: i32 = libc::O_NOFOLLOW_ANY;
// shortcut: a link above the last part is followed here, until Linux is claimed (`openat2`).
#[cfg(not(target_os = "macos"))]
const NO_LINKS: i32 = libc::O_NOFOLLOW;

/// Open a file [`resolve_file`] allowed.
fn open_resolved(
    path: &Path,
    options: &mut std::fs::OpenOptions,
) -> std::io::Result<std::fs::File> {
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::OpenOptionsExt;
    // A pipe may have taken the file's place. Only a lease should make us wait (#514).
    let file = match options.custom_flags(NO_LINKS | libc::O_NONBLOCK).open(path) {
        // Waited for as before, once it is still a file: the lease let go of, a pipe can be
        // there by the second open.
        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
            if !std::fs::symlink_metadata(path)?.is_file() {
                return Err(std::io::Error::from_raw_os_error(libc::ENXIO));
            }
            return options.custom_flags(NO_LINKS).open(path);
        }
        opened => opened?,
    };
    let fd = file.as_raw_fd();
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags == -1 || unsafe { libc::fcntl(fd, libc::F_SETFL, flags & !libc::O_NONBLOCK) } == -1 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(file)
}

/// Why a file Tervin looked at, or has open, is not `done` ("read", "written"), if it is not.
fn unfit(path: &Path, meta: &std::fs::Metadata, done: &str) -> Option<String> {
    let path = path.display();
    if !meta.is_file() {
        return Some(format!(
            "{path} is not a regular file, so it was not {done}."
        ));
    }
    // A second name may be outside the project, and confinement checked only this one
    // (#376, #405).
    (std::os::unix::fs::MetadataExt::nlink(meta) > 1).then(|| {
        format!(
            "{path} has another name (a hard link), which may be outside the project, so it was \
             not {done}."
        )
    })
}

/// The answer to a file request that failed, as an error code and a message.
fn failed(path: &Path, e: &std::io::Error, code: i64, done: &str) -> (i64, String) {
    match e.raw_os_error() {
        // A link.
        Some(libc::ELOOP) => replaced(path, done),
        _ => (code, format!("{}: {e}", path.display())),
    }
}

/// [`failed`] for [`open_resolved`], where `ENXIO` is a pipe with nobody at its other end in the
/// place of the file that was checked (#514). Elsewhere it is the device failing.
fn not_opened(path: &Path, e: &std::io::Error, code: i64, done: &str) -> (i64, String) {
    match e.raw_os_error() {
        Some(libc::ENXIO) => replaced(path, done),
        _ => failed(path, e, code, done),
    }
}

/// Whether the file open as `file` still has one name, and that in `root`: it can be moved out of
/// the project, or given a name outside it, once it is open (#515).
fn still_inside(root: &Path, file: &std::fs::File) -> bool {
    use std::os::unix::fs::MetadataExt;
    if !file.metadata().is_ok_and(|meta| meta.nlink() == 1) {
        return false;
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::fd::AsRawFd;
        use std::os::unix::ffi::OsStrExt;
        let mut name = [0u8; libc::PATH_MAX as usize];
        if unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GETPATH, name.as_mut_ptr()) } == -1 {
            return false;
        }
        let end = name.iter().position(|b| *b == 0).unwrap_or(name.len());
        Path::new(std::ffi::OsStr::from_bytes(&name[..end])).starts_with(root)
    }
    // shortcut: where an open file is now is not asked off macOS, until Linux is claimed
    // (`/proc/self/fd`).
    #[cfg(not(target_os = "macos"))]
    {
        let _ = root;
        true
    }
}

/// The answer to a file request whose file [`still_inside`] says has left the project.
fn moved(path: &Path, done: &str) -> (i64, String) {
    let message = format!(
        "{} was moved or given another name while Tervin had it open, so it was not {done}.",
        path.display()
    );
    (ERR_REFUSED, message)
}

/// The answer to a file request whose path leads somewhere else since it was checked.
fn replaced(path: &Path, done: &str) -> (i64, String) {
    let message = format!(
        "{} was replaced since Tervin looked, so it was not {done}.",
        path.display()
    );
    (ERR_REFUSED, message)
}

/// The answer to a write of a file that is not as it was when the write was asked for: the
/// person's own edit, made while they were being asked (#446).
fn changed(path: &Path) -> (i64, String) {
    let message = format!(
        "{} changed after this write was asked for, so it was not written. Read it again before \
         writing it.",
        path.display()
    );
    (ERR_REFUSED, message)
}

/// Which file this is and what it looks like, to tell whether it has changed later. Not the
/// change time, which opening a file in an editor can move.
type Looks = (u64, u64, u64, i64, i64);

fn looks_now(path: &Path) -> Option<Looks> {
    std::fs::metadata(path).ok().as_ref().map(looks)
}

fn looks(meta: &std::fs::Metadata) -> Looks {
    use std::os::unix::fs::MetadataExt;
    (
        meta.dev(),
        meta.ino(),
        meta.len(),
        meta.mtime(),
        meta.mtime_nsec(),
    )
}

/// The text of a file [`resolve_file`] allowed, or `limit` lines of it from `line`, counted from 1.
fn read_resolved(
    root: &Path,
    path: &Path,
    line: Option<u64>,
    limit: Option<u64>,
) -> std::result::Result<String, (i64, String)> {
    use std::io::{BufRead, Read};
    let range = line.is_some() || limit.is_some();
    let largest = if range {
        MAX_RANGE_BYTES
    } else {
        MAX_READ_BYTES
    };
    let too_large = |what: String, largest: u64| {
        let message = format!(
            "{what}, above Tervin's {} MB limit for a single read. Read a range, or search it \
             instead.",
            largest / (1024 * 1024)
        );
        (ERR_REFUSED, message)
    };
    let failed = |e: std::io::Error| failed(path, &e, ERR_INVALID_PARAMS, "read");
    let check = |meta: &std::fs::Metadata| match unfit(path, meta, "read") {
        Some(message) => Err((ERR_REFUSED, message)),
        None if meta.len() > largest => Err(too_large(
            format!("{} is {} MB", path.display(), meta.len() / (1024 * 1024)),
            largest,
        )),
        None => Ok(()),
    };
    // Before it is opened, because only opening a FIFO already lets its other end go on (#449),
    // and again on what was opened, which can be another file by then (#464).
    check(&std::fs::metadata(path).map_err(failed)?)?;
    let file = open_resolved(path, std::fs::File::options().read(true))
        .map_err(|e| not_opened(path, &e, ERR_INVALID_PARAMS, "read"))?;
    let meta = file.metadata().map_err(failed)?;
    check(&meta)?;
    #[cfg(test)]
    tests::meanwhile("opened");

    // Only a file too large to read whole is read from the line asked for.
    let mut skip = line.unwrap_or(1).saturating_sub(1);
    let limit = limit.unwrap_or(u64::MAX);
    // One byte more than either limit, to tell a file that has grown past it since.
    let mut file = std::io::BufReader::new(file).take(largest + 1);
    let mut text = Vec::new();
    if meta.len() <= MAX_READ_BYTES {
        file.by_ref()
            .take(MAX_READ_BYTES + 1)
            .read_to_end(&mut text)
            .map_err(failed)?;
    } else {
        while skip > 0 && file.skip_until(b'\n').map_err(failed)? > 0 {
            skip -= 1;
        }
        let mut lines = file.by_ref().take(MAX_READ_BYTES + 1);
        for _ in 0..limit {
            if lines.read_until(b'\n', &mut text).map_err(failed)? == 0 {
                break;
            }
        }
        if file.limit() == 0 {
            let what = format!("{} has grown", path.display());
            return Err(too_large(what, largest));
        }
    }
    if text.len() as u64 > MAX_READ_BYTES {
        let what = format!("What was asked for of {} is more than that", path.display());
        return Err(too_large(what, MAX_READ_BYTES));
    }
    if !still_inside(root, file.get_ref().get_ref()) {
        return Err(moved(path, "read"));
    }
    let text = String::from_utf8(text).map_err(|_| {
        let message = "stream did not contain valid UTF-8";
        failed(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            message,
        ))
    })?;
    if !range {
        return Ok(text);
    }
    let lines = text.lines().skip(skip as usize).take(limit as usize);
    Ok(lines.collect::<Vec<_>>().join("\n"))
}

/// Where a write asked for `raw` leads, and what is there as the agent asks.
fn asked(root: &Path, raw: &str) -> std::result::Result<(PathBuf, Option<Looks>), PathRefusal> {
    // Before the path is resolved: a file made after this is then refused as made since, where
    // a look after would take it for the one the agent asked about (#515).
    let looked = looks_now(Path::new(raw));
    #[cfg(test)]
    tests::meanwhile("looked");
    Ok((resolve_file(root, raw)?, looked))
}

/// Put `content` in a file [`resolve_file`] allowed in `root`, if what is there still looks as it
/// did when the write was asked for.
fn write_resolved(
    root: &Path,
    path: &Path,
    content: &str,
    asked_about: Option<Looks>,
) -> std::result::Result<(), (i64, String)> {
    use std::io::ErrorKind;
    let check = |meta: &std::fs::Metadata| match unfit(path, meta, "written") {
        Some(message) => Err((ERR_REFUSED, message)),
        None if asked_about.is_some_and(|was| was != looks(meta)) => Err(changed(path)),
        None => Ok(()),
    };
    // Before it is opened and again on what was opened, as in `read_resolved`.
    match (std::fs::metadata(path), asked_about) {
        (Ok(meta), _) => {
            check(&meta)?;
            if asked_about.is_none() {
                return Err(changed(path));
            }
        }
        (Err(_), Some(_)) => return Err(changed(path)),
        (Err(_), None) => {}
    }
    let mut options = std::fs::File::options();
    options.write(true).create_new(asked_about.is_none());
    // Making a directory follows a link to it, so where the path leads is asked again.
    if asked_about.is_none() && !follow_links(path, 32).is_ok_and(|now| now.starts_with(root)) {
        return Err(replaced(path, "written"));
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| failed(parent, &e, ERR_INTERNAL, "written"))?;
    }
    let file = open_resolved(path, &mut options).map_err(|e| match e.kind() {
        ErrorKind::AlreadyExists => changed(path),
        ErrorKind::NotFound if asked_about.is_some() => changed(path),
        _ => not_opened(path, &e, ERR_INTERNAL, "written"),
    })?;
    write_opened(root, path, file, content, asked_about)
}

/// The rest of [`write_resolved`], once `file` is open: made by it if `asked_about` is `None`.
fn write_opened(
    root: &Path,
    path: &Path,
    mut file: std::fs::File,
    content: &str,
    asked_about: Option<Looks>,
) -> std::result::Result<(), (i64, String)> {
    use std::io::Write;
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::MetadataExt;
    let err = |e: std::io::Error| failed(path, &e, ERR_INTERNAL, "written");
    let check = |meta: &std::fs::Metadata| match unfit(path, meta, "written") {
        Some(message) => Err((ERR_REFUSED, message)),
        None if asked_about.is_some_and(|was| was != looks(meta)) => Err(changed(path)),
        None => Ok(()),
    };
    let meta = file.metadata().map_err(err)?;
    check(&meta)?;

    // One write to a file at a time, whichever session asked: two that both found it unchanged
    // would otherwise both go ahead (#463). The second is refused rather than made to wait,
    // because what it was asked about is being replaced.
    static WRITING: Mutex<std::collections::BTreeSet<(u64, u64)>> =
        Mutex::new(std::collections::BTreeSet::new());
    let this = (meta.dev(), meta.ino());
    if !WRITING.lock().insert(this) {
        return Err(changed(path));
    }
    // Another Tervin has its own set. Only a file system with no flock goes on without one (#463).
    let fd = file.as_raw_fd();
    let locked = unsafe { libc::flock(fd, libc::LOCK_EX | libc::LOCK_NB) } == 0;
    let refused =
        (!locked)
            .then(std::io::Error::last_os_error)
            .and_then(|e| match e.raw_os_error() {
                Some(libc::ENOTSUP | libc::EOPNOTSUPP) => None,
                _ if e.kind() == std::io::ErrorKind::WouldBlock => Some(changed(path)),
                _ => Some(err(e)),
            });
    let done = (|| {
        if let Some(refused) = refused {
            return Err(refused);
        }
        let meta = file.metadata().map_err(err)?;
        check(&meta)?;
        #[cfg(test)]
        tests::meanwhile("locked");
        if !still_inside(root, &file) {
            return Err(moved(path, "written"));
        }
        if asked_about.is_some() {
            file.set_len(0).map_err(err)?;
        } else if meta.len() != 0 {
            // Another write filled the file we made before we got the lock (#463).
            return Err(changed(path));
        }
        file.write_all(content.as_bytes()).map_err(err)
    })();
    if locked {
        // A child forked during the write may still hold the file open (#463).
        unsafe { libc::flock(fd, libc::LOCK_UN) };
    }
    WRITING.lock().remove(&this);
    done
}

async fn handle_read(conn: Arc<Conn>, id: Value, params: Value) {
    let Some(raw) = params.get("path").and_then(Value::as_str) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "`path` is required.")
            .await;
        return;
    };

    // ACP allows a 1-based line offset and a limit. One that cannot be read is no reason to send
    // the whole file (#465).
    let number = |name: &str| match params.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_number()
            .and_then(protocol::whole)
            .map(Some)
            .ok_or(()),
    };
    let (Ok(line), Ok(limit)) = (number("line"), number("limit")) else {
        conn.respond_error(
            &id,
            ERR_INVALID_PARAMS,
            "`line` and `limit` are whole numbers, where they are sent.",
        )
        .await;
        return;
    };

    let path = match resolve_file(&conn.shared.project_root, raw) {
        Ok(path) => path,
        Err(refusal) => {
            conn.respond_error(&id, ERR_REFUSED, refusal.message(&conn.shared.project_root))
                .await;
            return;
        }
    };

    let (root, file) = (conn.shared.project_root.clone(), path.clone());
    let read = tokio::task::spawn_blocking(move || read_resolved(&root, &file, line, limit)).await;
    let content = match read.unwrap_or_else(|e| Err((ERR_INTERNAL, e.to_string()))) {
        Ok(text) => text,
        Err((code, message)) => {
            conn.respond_error(&id, code, message).await;
            return;
        }
    };

    let events = {
        let mut n = conn.shared.normalizer.lock();
        n.ingest(protocol::SessionUpdate::ToolCall {
            id: format!("tervin-fs-read-{id}"),
            title: format!("Read {}", path.display()),
            kind: "read".into(),
            status: "completed".into(),
            raw_input: json!({ "path": path.display().to_string() }),
            tool_name: None,
        })
    };
    conn.shared.emit(events);

    conn.respond(&id, json!({ "content": content })).await;
}

async fn handle_write(conn: Arc<Conn>, id: Value, params: Value) {
    let Some(raw) = params.get("path").and_then(Value::as_str) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "`path` is required.")
            .await;
        return;
    };
    // Never a default: written, it would empty the file (#445).
    let Some(content) = params.get("content").and_then(Value::as_str) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "`content` is required, as text.")
            .await;
        return;
    };

    let (path, asked_about) = match asked(&conn.shared.project_root, raw) {
        Ok(asked) => asked,
        Err(refusal) => {
            conn.respond_error(&id, ERR_REFUSED, refusal.message(&conn.shared.project_root))
                .await;
            return;
        }
    };

    // A write is a mutation, so it goes through Tervin Rules like any other.
    let display = path.display().to_string();
    let decision = conn
        .decide(
            "fs/write_text_file",
            &json!({ "path": display, "bytes": content.len() }),
            &[],
            &conn.shared.cwd,
            tervin_core::Answering::Policy,
            None,
            None,
        )
        .await;

    // An unanswered question is not permission. `handle_permission` refuses on it, and
    // this route wrote the file instead: the same decision read two ways. Nor is it a
    // refusal, so it is noted rather than recorded as a denial.
    let action = format!("write {display}");
    let refused = match decision {
        ArbiterDecision::Allow => None,
        ArbiterDecision::Deny { reason, role } => {
            Some(conn.shared.declined(&action, &reason, role))
        }
        ArbiterDecision::Unanswered { reason } => {
            conn.shared.note_unanswered(&action, "Tervin wrote nothing");
            Some(format!("Tervin Rules were not answered: {reason}"))
        }
    };
    if let Some(message) = refused {
        conn.respond_error(&id, ERR_REFUSED, message).await;
        return;
    }

    let written = write_approved(&conn.shared, &path, content, asked_about).await;
    if let Err((code, message)) = written {
        if code == ERR_REFUSED {
            // The person allowed it, so they are told it did not happen.
            conn.shared.note(Severity::Warning, message.clone());
        }
        conn.respond_error(&id, code, message).await;
        return;
    }
    conn.respond(&id, Value::Null).await;
}

/// Make a write the rules allowed, and say so on the Thread. Its answer is sent after this, because
/// a stop waits for this and an answer can wait on an agent that is not reading.
async fn write_approved(
    shared: &Shared,
    path: &Path,
    content: &str,
    asked_about: Option<Looks>,
) -> std::result::Result<(), (i64, String)> {
    let stopping = shared.stopping.read().await;
    if *stopping {
        let message = "The session is stopping; no file was written.";
        return Err((ERR_REFUSED, message.to_string()));
    }
    write_resolved(&shared.project_root, path, content, asked_about)?;

    let display = path.display().to_string();
    let mut n = shared.normalizer.lock();
    let mut events = n.decided(
        &format!("write {display}"),
        true,
        "Allowed by Tervin Rules",
        None,
    );
    events.extend(n.file_written(&display, asked_about.is_some()));
    drop(n);
    shared.emit(events);
    Ok(())
}

// ------------------------------------------------------------------ terminals

async fn handle_terminal_create(conn: Arc<Conn>, id: Value, params: Value) {
    // Before the gate: no answer to it could make a host process contained.
    if conn.shared.contained {
        conn.respond_error(&id, ERR_REFUSED, CONTAINED_TERMINAL)
            .await;
        return;
    }
    let Some(command) = params.get("command").and_then(Value::as_str) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "`command` is required.")
            .await;
        return;
    };
    // Before the gate: Tervin Rules rate the command line, and an `env` list is not on it.
    // `GIT_CONFIG_COUNT` and its keys there choose a program `git status` runs (#200).
    let no_env = match params.get("env") {
        None | Some(Value::Null) => true,
        Some(Value::Array(list)) => list.is_empty(),
        Some(_) => false,
    };
    if !no_env {
        conn.respond_error(
            &id,
            ERR_REFUSED,
            "Tervin does not run a command with an `env` list: Tervin Rules rate the command \
             line, and these variables are not on it. Nothing was run.",
        )
        .await;
        return;
    }
    let args: Vec<String> = params
        .get("args")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|a| a.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default();

    // Displayed and classified as the user would type it. Quoting matters: an
    // argument with a space must not read as two arguments.
    let display = shell_words::join(
        std::iter::once(command.to_string())
            .chain(args.iter().cloned())
            .collect::<Vec<_>>()
            .iter()
            .map(String::as_str),
    );

    let cwd = match params.get("cwd").and_then(Value::as_str) {
        Some(raw) => match resolve_in_project(&conn.shared.project_root, raw) {
            Ok(path) => path,
            Err(refusal) => {
                conn.respond_error(&id, ERR_REFUSED, refusal.message(&conn.shared.project_root))
                    .await;
                return;
            }
        },
        None => conn.shared.project_root.clone(),
    };

    // The gate covers execution too: the agent is asking Tervin to run this, and where it
    // runs is what its paths mean (#367). A name that is not UTF-8 would be rated as a
    // lossy copy of itself, which can be another directory.
    let Some(cwd_text) = cwd.to_str().map(str::to_string) else {
        conn.respond_error(
            &id,
            ERR_REFUSED,
            "Tervin does not run a command in a directory whose name is not UTF-8: Tervin \
             Rules could not read where it runs. Nothing was run.",
        )
        .await;
        return;
    };
    let mut risk = rules_engine::classify(&display, &cwd_text);
    risk.enforceable = true;
    let events = conn
        .shared
        .normalizer
        .lock()
        .awaiting_permission(&display, risk);
    conn.shared.emit(events);

    let decision = conn
        .decide(
            "execute",
            &json!({ "command": display }),
            &[],
            &cwd_text,
            tervin_core::Answering::Policy,
            None,
            None,
        )
        .await;
    let refused = match decision {
        ArbiterDecision::Allow => None,
        ArbiterDecision::Deny { reason, role } => {
            Some(conn.shared.declined(&display, &reason, role))
        }
        // As in `handle_write`: nobody answering starts nothing, and refuses nothing.
        ArbiterDecision::Unanswered { reason } => {
            conn.shared
                .note_unanswered(&display, "Tervin started nothing");
            Some(format!("Tervin Rules were not answered: {reason}"))
        }
    };
    if let Some(message) = refused {
        conn.respond_error(&id, ERR_REFUSED, message).await;
        return;
    }
    let events =
        conn.shared
            .normalizer
            .lock()
            .decided(&display, true, "Allowed by Tervin Rules", None);
    conn.shared.emit(events);

    let stopping = conn.shared.stopping.read().await;
    if *stopping {
        conn.respond_error(
            &id,
            ERR_REFUSED,
            "The session is stopping; no command was started.",
        )
        .await;
        return;
    }

    // A command runs where it was rated (#465): a link put in the way since leads elsewhere.
    if std::fs::canonicalize(&cwd).is_ok_and(|now| now != cwd) {
        let (code, message) = replaced(&cwd, "used to run a command in");
        drop(stopping);
        conn.shared.note(Severity::Warning, message.clone());
        conn.respond_error(&id, code, message).await;
        return;
    }

    let limit = params
        .get("outputByteLimit")
        .and_then(Value::as_u64)
        .map(|n| (n as usize).min(DEFAULT_TERMINAL_OUTPUT_LIMIT))
        .unwrap_or(DEFAULT_TERMINAL_OUTPUT_LIMIT);

    // Spawned directly rather than through a shell: the agent gave a command and
    // arguments, and running them through `sh -c` would reintroduce word splitting
    // and globbing that the classifier just reasoned about.
    let mut started = tokio::process::Command::new(command);
    started
        .args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        // A group of its own, so what it starts in the background is ended with it (#516).
        .process_group(0)
        .kill_on_drop(true);
    let mut child = match spawn_in(&mut started, &cwd) {
        Ok(Ok(child)) => child,
        Err(e) if e.raw_os_error() == Some(libc::ELOOP) => {
            let (code, message) = replaced(&cwd, "used to run a command in");
            drop(stopping);
            conn.shared.note(Severity::Warning, message.clone());
            conn.respond_error(&id, code, message).await;
            return;
        }
        Ok(Err(e)) | Err(e) => {
            conn.respond_error(&id, ERR_INTERNAL, format!("could not run `{display}`: {e}"))
                .await;
            return;
        }
    };

    // Before the readers and the waiter exist, so nothing they emit can reach the
    // timeline ahead of the start it belongs to.
    let block = BlockId::new();
    let events = conn
        .shared
        .normalizer
        .lock()
        .command_started(&display, &block, &cwd_text);
    conn.shared.emit(events);

    let output = Arc::new(Mutex::new(TerminalOutput {
        text: String::new(),
        truncated: false,
        limit,
    }));

    // stdout and stderr are interleaved into one buffer, which is what a terminal
    // does and what the agent expects to read back. Each reader says whether it
    // reached end of file, which is what lets the waiter call the buffer whole.
    let readers: Vec<_> = [
        child.stdout.take().map(StdStream::Out),
        child.stderr.take().map(StdStream::Err),
    ]
    .into_iter()
    .flatten()
    .map(|stream| {
        let output = output.clone();
        tokio::spawn(async move {
            let mut buf = vec![0u8; 8 * 1024];
            let mut reader = stream.into_reader();
            loop {
                match tokio::io::AsyncReadExt::read(&mut reader, &mut buf).await {
                    Ok(0) => return true,
                    Err(_) => return false,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]);
                        output.lock().push(&chunk);
                    }
                }
            }
        })
    })
    .collect();

    let (kill_tx, mut kill_rx) = oneshot::channel::<Option<String>>();
    // A member of Tervin's own keeps the group's number from going to another group while Tervin
    // may still signal it (#516). Without one, the group is never signalled.
    let anchor = child.id().and_then(|pid| {
        let group = i32::try_from(pid).ok()?;
        let anchor = tokio::process::Command::new("/bin/sleep")
            .arg("2147483647")
            .process_group(group)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .ok()?;
        Some((group, anchor))
    });
    let group = anchor.as_ref().map(|(group, _)| *group);
    let (exit_tx, exit_rx) = tokio::sync::watch::channel(None);
    let (reaped_tx, reaped_rx) = tokio::sync::watch::channel(None);
    // Said once what the command left in its group is ended too, which a stop waits for.
    let (grouped_tx, grouped_rx) = tokio::sync::watch::channel(None);
    {
        let mut processes = conn.shared.terminal_processes.lock();
        // Completed successes no longer hold a cleanup obligation. Failed waits
        // remain visible rather than becoming proof that a process exited.
        processes.retain(|process| !matches!(*process.borrow(), Some(Ok(()))));
        processes.push(reaped_rx);
        processes.push(grouped_rx);
    }

    // The waiter reports the end of the command itself rather than leaving it to
    // `terminal/wait_for_exit`. An agent is not obliged to wait for something it
    // started, and a timeline that recorded an ending only when the agent happened
    // to ask would be missing exactly the commands nobody was watching.
    {
        let shared = conn.shared.clone();
        let output = output.clone();
        let display = display.clone();
        let started = tervin_core::now();
        tokio::spawn(async move {
            // `child.wait()` borrows mutably for the select, so the kill has to
            // happen after the select expression rather than inside an arm.
            let finished = tokio::select! {
                status = child.wait() => Ok(status),
                // A sender dropped unsent is Tervin's own doing too, and gets said.
                why = &mut kill_rx => Err(why.unwrap_or_else(|_| {
                    Some("Tervin no longer held its terminal".to_string())
                })),
            };
            let ended_here = finished.is_err();
            let (status, kill_sent, why) = match finished {
                Ok(status) => (status, false, None),
                // The kill can win the select over a process that already ended, of
                // anything up to a SIGKILL of someone else's, so its status is read first,
                // and a kill counts only when that read said it was running and the kill
                // was delivered. A read that failed showed nothing: the kill still goes,
                // but what ended the process is not claimed.
                Err(why) => {
                    let ended = match child.try_wait() {
                        Ok(Some(status)) => (Ok(status), false, why),
                        running => {
                            let delivered = child.kill().await.is_ok();
                            let kill_sent = delivered && matches!(running, Ok(None));
                            (child.wait().await, kill_sent, why)
                        }
                    };
                    // After its own, so what ended the command is still read as before.
                    end_group(group);
                    ended
                }
            };
            // What it left running in its group is ended when it would have been had it still
            // run: a kill, a release or the session's end (#516). Not after the drain below,
            // which a child holding its pipes makes last.
            let grouped = async move {
                if !ended_here && kill_rx.await.is_ok() {
                    end_group(group);
                }
                drop(anchor);
                let _ = grouped_tx.send(Some(Ok(())));
            };
            if ended_here {
                grouped.await;
            } else {
                tokio::spawn(grouped);
            }
            // Before the drain below, which waits on what the command left behind and not on it.
            let duration = (tervin_core::now() - started).as_millis().max(0) as u64;
            let reaped = status.as_ref().map(|_| ()).map_err(|e| e.to_string());
            let info = match status {
                Ok(status) => ExitInfo {
                    code: status.code(),
                    signal: signal_of(&status),
                },
                Err(_) => ExitInfo {
                    code: None,
                    signal: None,
                },
            };
            let ending = Ending::of(kill_sent, info.code, info.signal);
            if let (Ending::Terminated, Some(why)) = (ending, why) {
                // Killing something on the user's behalf is never done silently. Before
                // `reaped`, which is what a shutdown waits on: after it, the session can
                // be gone and the note with it.
                shared.note(
                    Severity::Info,
                    format!("Terminated `{display}` because {why}."),
                );
            }
            let _ = reaped_tx.send(Some(reaped));
            let _ = exit_tx.send(Some(info));

            // A process that left a child holding its pipes has exited without
            // closing them; the readers get a bounded wait, and a buffer they did not
            // finish is not called whole.
            let deadline = tokio::time::Instant::now() + READER_DRAIN;
            let mut whole = true;
            for reader in readers {
                whole &= matches!(
                    tokio::time::timeout_at(deadline, reader).await,
                    Ok(Ok(true))
                );
            }
            let (text, truncated) = {
                let output = output.lock();
                (output.text.clone(), output.truncated)
            };
            let events = shared.normalizer.lock().command_finished(
                &display,
                &block,
                ending,
                duration,
                &text,
                whole && !truncated,
            );
            shared.emit(events);
        });
    }

    let terminal_id = format!(
        "tervin-term-{}",
        conn.shared.next_terminal.fetch_add(1, Ordering::SeqCst)
    );
    conn.shared.terminals.lock().insert(
        terminal_id.clone(),
        Arc::new(Terminal {
            output,
            kill: Mutex::new(Some(kill_tx)),
            exit: exit_rx,
        }),
    );
    drop(stopping);

    conn.respond(&id, json!({ "terminalId": terminal_id }))
        .await;
}

/// One of a child's output streams.
enum StdStream {
    Out(tokio::process::ChildStdout),
    Err(tokio::process::ChildStderr),
}

impl StdStream {
    fn into_reader(self) -> Box<dyn tokio::io::AsyncRead + Unpin + Send> {
        match self {
            Self::Out(s) => Box::new(s),
            Self::Err(s) => Box::new(s),
        }
    }
}

/// Kill what is left of a terminal's process group, whose anchor is still Tervin's.
fn end_group(group: Option<i32>) {
    if let Some(group) = group.filter(|group| *group > 1) {
        // SAFETY: `killpg` only sends a signal; a group that is gone answers ESRCH.
        unsafe {
            libc::killpg(group, libc::SIGKILL);
        }
    }
}

#[cfg(unix)]
fn signal_of(status: &std::process::ExitStatus) -> Option<i32> {
    std::os::unix::process::ExitStatusExt::signal(status)
}

#[cfg(not(unix))]
fn signal_of(_status: &std::process::ExitStatus) -> Option<i32> {
    None
}

/// Start `command` in `cwd`, a directory [`resolve_in_project`] allowed.
///
/// The outer error is the directory's, the inner the command's: a link in the command's own path
/// is `ELOOP` too, and not a directory replaced.
fn spawn_in(
    command: &mut tokio::process::Command,
    cwd: &Path,
) -> std::io::Result<std::io::Result<tokio::process::Child>> {
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::OpenOptionsExt;
    // Entered by what was opened, not by its name: a link put in its place since is not followed
    // (#515). A link there now is refused, `ELOOP`. Opened to search, as `chdir` needs, and not
    // to read, which a directory it may enter can refuse.
    let dir = std::fs::File::options()
        .read(true)
        .custom_flags(NO_LINKS | SEARCH)
        .open(cwd)?;
    #[cfg(test)]
    tests::meanwhile("checked");
    let fd = dir.as_raw_fd();
    // SAFETY: `fchdir` is async-signal-safe, and `dir` outlives the spawn.
    unsafe {
        command.pre_exec(move || match libc::fchdir(fd) {
            0 => Ok(()),
            _ => Err(std::io::Error::last_os_error()),
        });
    }
    let child = command.spawn();
    drop(dir);
    Ok(child)
}

#[cfg(target_os = "macos")]
const SEARCH: i32 = libc::O_SEARCH;
#[cfg(target_os = "linux")]
const SEARCH: i32 = libc::O_PATH | libc::O_DIRECTORY;
// shortcut: a directory with no read permission is not entered elsewhere, until another Unix is
// claimed.
#[cfg(not(any(target_os = "macos", target_os = "linux")))]
const SEARCH: i32 = libc::O_DIRECTORY;

fn terminal_of(conn: &Arc<Conn>, params: &Value) -> Option<(String, Arc<Terminal>)> {
    let id = params
        .get("terminalId")
        .and_then(Value::as_str)?
        .to_string();
    let terminal = conn.shared.terminals.lock().get(&id).cloned()?;
    Some((id, terminal))
}

/// The exit status as ACP spells it, or null while the process is still running.
fn exit_status_json(info: Option<ExitInfo>) -> Value {
    match info {
        Some(info) => json!({ "exitCode": info.code, "signal": info.signal }),
        None => Value::Null,
    }
}

async fn handle_terminal_output(conn: Arc<Conn>, id: Value, params: Value) {
    let Some((_, terminal)) = terminal_of(&conn, &params) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "No such terminal.")
            .await;
        return;
    };

    let (text, truncated) = {
        let out = terminal.output.lock();
        (out.text.clone(), out.truncated)
    };
    let exit = *terminal.exit.borrow();

    conn.respond(
        &id,
        json!({
            "output": text,
            // Reported rather than hidden: an agent acting on a silently truncated
            // output would draw a wrong conclusion.
            "truncated": truncated,
            "exitStatus": exit_status_json(exit),
        }),
    )
    .await;
}

async fn handle_terminal_wait(
    conn: Arc<Conn>,
    id: Value,
    params: Value,
    held: tokio::sync::OwnedSemaphorePermit,
) {
    let Some((_, terminal)) = terminal_of(&conn, &params) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "No such terminal.")
            .await;
        return;
    };
    // Nothing of it is needed while it waits, and the kill that ends the wait may be a message
    // the reader can read only once there is room (#516).
    drop((params, held));

    let mut exit = terminal.exit.clone();
    // Already finished, or wait for the change. The command's ending is reported by
    // the waiter task, so this only answers the agent.
    let info = loop {
        if let Some(info) = *exit.borrow_and_update() {
            break Some(info);
        }
        if exit.changed().await.is_err() {
            break None;
        }
    };

    conn.respond(&id, exit_status_json(info)).await;
}

async fn handle_terminal_kill(conn: Arc<Conn>, id: Value, params: Value) {
    let Some((_, terminal)) = terminal_of(&conn, &params) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "No such terminal.")
            .await;
        return;
    };
    if let Some(kill) = terminal.kill.lock().take() {
        let _ = kill.send(None);
    }
    conn.respond(&id, Value::Null).await;
}

async fn handle_terminal_release(conn: Arc<Conn>, id: Value, params: Value) {
    let Some((terminal_id, terminal)) = terminal_of(&conn, &params) else {
        conn.respond_error(&id, ERR_INVALID_PARAMS, "No such terminal.")
            .await;
        return;
    };
    // Releasing also kills: leaving a process running after the agent has stopped
    // reading it would orphan it.
    if let Some(kill) = terminal.kill.lock().take() {
        let _ = kill.send(None);
    }
    conn.shared.terminals.lock().remove(&terminal_id);
    conn.respond(&id, Value::Null).await;
}

/// MCP server state, for parity with the Bridge panel. ACP does not report
/// connection status, so this is what Tervin passed rather than what connected.
pub fn declared_mcp_servers(names: &[String]) -> Vec<McpServerState> {
    names
        .iter()
        .map(|name| McpServerState {
            name: name.clone(),
            status: "declared (ACP does not report connection state)".to_string(),
        })
        .collect()
}

/// How one session reads the variables `mcp.json` names: the process environment, then the login
/// shell (042 T007), since an app opened from the Dock does not inherit what a profile exports.
/// Each name is read once, and a shell that did not answer is not asked again, so a hanging
/// profile costs one timeout rather than one per name.
fn session_variables() -> impl Fn(&str) -> Option<String> {
    use std::cell::{Cell, RefCell};
    let read: RefCell<HashMap<String, Option<String>>> = RefCell::default();
    let shell_answers = Cell::new(true);
    move |name| {
        if !crate::mcp::is_variable_name(name) {
            return None;
        }
        if let Some(known) = read.borrow().get(name) {
            return known.clone();
        }
        let value = std::env::var(name)
            .ok()
            .filter(|value| !value.is_empty())
            .or_else(|| {
                if !shell_answers.get() {
                    return None;
                }
                match tervin_core::binaries::login_env_var(name) {
                    Ok(tervin_core::binaries::LoginVar::Set(value)) => Some(value),
                    Ok(_) => None,
                    Err(_) => {
                        shell_answers.set(false);
                        None
                    }
                }
            });
        read.borrow_mut().insert(name.to_string(), value.clone());
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    type Due = Vec<(&'static str, Box<dyn FnOnce()>)>;

    thread_local! {
        static MEANWHILE: std::cell::RefCell<Due> = std::cell::RefCell::new(Vec::new());
    }

    /// Have `act` happen at `at`, as if something else acted between two of Tervin's steps.
    fn at(when: &'static str, act: impl FnOnce() + 'static) {
        MEANWHILE.with_borrow_mut(|due| due.push((when, Box::new(act))));
    }

    pub(super) fn meanwhile(when: &str) {
        let act = MEANWHILE.with_borrow_mut(|due| {
            let found = due.iter().position(|(at, _)| *at == when)?;
            Some(due.remove(found).1)
        });
        if let Some(act) = act {
            act();
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_moved_out_or_given_a_second_name_once_open_is_neither_read_nor_written() {
        // #515.3: the checks on the descriptor were made before it was read or written.
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let away = std::fs::canonicalize(outside.path()).unwrap();
        for (n, step) in ["opened", "locked"].into_iter().enumerate() {
            for moved in [true, false] {
                let name = format!("f{n}{moved}.md");
                let (path, there) = (root.join(&name), away.join(&name));
                std::fs::write(&path, "the project's\n").unwrap();
                let (from, to) = (path.clone(), there.clone());
                at(step, move || match moved {
                    true => std::fs::rename(from, to).unwrap(),
                    false => std::fs::hard_link(from, to).unwrap(),
                });
                let code = if step == "opened" {
                    read_resolved(&root, &path, None, None).map(drop)
                } else {
                    write_resolved(&root, &path, "the agent's\n", looks_now(&path))
                };
                assert_eq!(
                    code.map_err(|(code, _)| code),
                    Err(ERR_REFUSED),
                    "{step} {moved}"
                );
                let kept = std::fs::read_to_string(&there).unwrap();
                assert_eq!(kept, "the project's\n", "{step} {moved}");
            }
        }
    }

    #[test]
    fn a_file_made_while_the_write_is_resolved_is_not_taken_as_the_one_asked_about() {
        // #515.5: the person's file, made after the agent asked, was written over.
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        std::fs::create_dir(root.join("a")).unwrap();
        std::fs::create_dir(root.join("b")).unwrap();
        std::os::unix::fs::symlink(root.join("a"), root.join("d")).unwrap();
        let path = root.join("b/new.md");
        let (made, link) = (path.clone(), root.join("d"));
        at("looked", move || {
            std::fs::write(made, "the person's\n").unwrap();
            // Where `d` leads now shows the path was resolved after the look, not before it.
            std::fs::remove_file(&link).unwrap();
            std::os::unix::fs::symlink(link.with_file_name("b"), &link).unwrap();
        });
        let (resolved, asked_about) =
            asked(&root, root.join("d/new.md").to_str().unwrap()).unwrap();
        assert_eq!(resolved, path);
        let wrote = write_resolved(&root, &resolved, "the agent's\n", asked_about);
        assert_eq!(wrote.map_err(|(code, _)| code), Err(ERR_REFUSED));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "the person's\n");
    }

    #[tokio::test]
    async fn a_command_starts_in_the_directory_checked_once_a_link_takes_its_place() {
        // #515.4: the directory was looked up again by its name when the command started.
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let away = std::fs::canonicalize(outside.path()).unwrap();
        let work = root.join("work");
        std::fs::create_dir(&work).unwrap();
        let (name, elsewhere) = (work.clone(), away.clone());
        at("checked", move || {
            std::fs::rename(&name, name.with_file_name("was-work")).unwrap();
            std::os::unix::fs::symlink(elsewhere, &name).unwrap();
        });
        let mut pwd = tokio::process::Command::new("/bin/pwd");
        pwd.arg("-P").stdout(std::process::Stdio::piped());
        let ran = spawn_in(&mut pwd, &work)
            .unwrap()
            .unwrap()
            .wait_with_output()
            .await
            .unwrap();
        let ran_in = String::from_utf8(ran.stdout).unwrap();
        assert_eq!(ran_in.trim(), root.join("was-work").display().to_string());
    }

    #[tokio::test]
    async fn a_command_starts_where_it_may_enter_and_its_own_link_loop_is_not_the_directorys() {
        // #515's review: the directory was opened to be read, which `chdir` does not need, and a
        // link loop in the program's own path was reported as the directory replaced.
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let shut = root.join("shut");
        std::fs::create_dir(&shut).unwrap();
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o111)).unwrap();
        let mut ok = tokio::process::Command::new("/usr/bin/true");
        let ran = spawn_in(&mut ok, &shut).map(|spawned| spawned.is_ok());
        std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(ran, Ok(true)), "{ran:?}");

        std::os::unix::fs::symlink(root.join("loop"), root.join("loop")).unwrap();
        let mut looped = tokio::process::Command::new(root.join("loop"));
        let spawned = spawn_in(&mut looped, &root).expect("the directory is fine");
        assert_eq!(spawned.unwrap_err().raw_os_error(), Some(libc::ELOOP));
    }

    #[test]
    fn a_line_with_a_command_still_to_come_is_not_read_as_a_command() {
        // #366: Tervin Rules answers an agent's request only where its line reads whole.
        assert!(reads_as_a_command("echo hi | cat"));
        for line in ["echo hi |", "echo hi &&", "echo 'hi", "X=1"] {
            assert!(!reads_as_a_command(line), "{line}");
        }
    }

    fn spec() -> AcpAgentSpec {
        AcpAgentSpec {
            runtime_id: "test-acp".into(),
            display_name: "Test ACP agent".into(),
            binary: "definitely-not-a-real-binary-xyz".into(),
            args: vec!["--acp".into()],
            note: "n".into(),
            install_hint: "install it".into(),
        }
    }

    #[test]
    fn the_permission_bridge_is_declared_supported_because_the_protocol_guarantees_it() {
        // Unlike the Claude Code adapter, this is not version-dependent: if the
        // agent asks, Tervin's answer is binding.
        let caps = AcpRuntime::static_capabilities("test-acp");
        assert!(matches!(
            caps.native_permission_bridge,
            CapabilityLevel::Supported
        ));
    }

    #[test]
    fn capabilities_acp_does_not_carry_are_refused_with_a_reason() {
        let caps = AcpRuntime::static_capabilities("test-acp");
        for (name, level) in [
            ("cost_reporting", &caps.cost_reporting),
            ("model_selection", &caps.model_selection),
            ("hooks", &caps.hooks),
        ] {
            match level {
                CapabilityLevel::Unsupported { reason } => {
                    assert!(!reason.is_empty(), "{name} refused without a reason")
                }
                other => panic!("{name} should be refused, was {other:?}"),
            }
        }
    }

    #[test]
    fn resume_starts_partial_because_it_depends_on_the_agent() {
        let caps = AcpRuntime::static_capabilities("test-acp");
        assert!(matches!(caps.resume, CapabilityLevel::Partial { .. }));
    }

    #[tokio::test]
    async fn a_missing_binary_is_reported_with_how_to_get_it() {
        let rt = AcpRuntime::new(spec());
        let d = rt.discover().await;
        assert!(!d.available);
        assert!(
            d.notes
                .iter()
                .any(|n| n.contains("not installed") || n.contains("cannot tell")),
            "{:?}",
            d.notes
        );
        assert!(d.notes.iter().any(|n| n.contains("install it")));
    }

    #[tokio::test]
    async fn launching_a_missing_binary_names_it_without_claiming_an_absence_it_cannot_prove() {
        let rt = AcpRuntime::new(spec());
        match rt.launch(LaunchConfig::new(ThreadId::new(), "/tmp")).await {
            Err(RuntimeError::NotInstalled { binary, message }) => {
                assert_eq!(binary, "definitely-not-a-real-binary-xyz");
                // The binary is named, because a failure that does not say what broke
                // is a stack trace rather than a product.
                assert!(message.contains(&binary), "{message}");
                // And the sentence is one of the two `Located` is willing to write:
                // "not installed", which requires the login shell to have answered, or
                // "cannot tell", which is what a shell that would not answer earns. A
                // bare "was not found on PATH" is the third thing this must never say
                // — it reads as the first while being true only of Tervin's own PATH,
                // and on a `.app` launched from Finder that is four directories. Which
                // of the two shows up here depends on whether this machine's login
                // shell answered, so both are accepted and the flat claim is not.
                assert!(
                    message.contains("is not installed") || message.contains("cannot tell"),
                    "{message}"
                );
            }
            Err(other) => panic!("expected NotInstalled, got {other:?}"),
            Ok(_) => panic!("a missing binary must not launch"),
        }
    }

    #[test]
    fn the_known_agents_all_declare_how_to_start_them() {
        let agents = known_acp_agents();
        assert!(!agents.is_empty());
        for agent in agents {
            assert!(!agent.binary.is_empty());
            assert!(!agent.note.is_empty());
            assert!(!agent.install_hint.is_empty());
            assert!(!agent.runtime_id.is_empty());
        }
    }

    #[test]
    fn gemini_is_started_in_acp_mode() {
        // Without the flag Gemini CLI runs its own interactive UI and never speaks
        // the protocol.
        let gemini = known_acp_agents()
            .into_iter()
            .find(|a| a.binary == "gemini")
            .expect("no gemini entry");
        assert!(gemini.args.iter().any(|a| a == "--acp"));
    }

    #[tokio::test]
    async fn a_line_is_kept_up_to_its_limit_and_the_next_one_is_read_whole() {
        // #465: the limit was looked at only after the whole line was in memory.
        let stream = format!("12345678\n{}\n1234567\nthe last", "x".repeat(50));
        let mut reader = BufReader::with_capacity(3, stream.as_bytes());
        let mut buf = Vec::new();
        for (kept, whole) in [
            ("12345678\n", false),
            ("xxxxxxxxx", false),
            ("1234567\n", true),
            ("the last", true),
        ] {
            let read = read_line(&mut reader, &mut buf, 8, &mut CutScan::default()).await;
            assert_eq!(read, Some(whole));
            assert_eq!(String::from_utf8_lossy(&buf), kept);
        }
        let read = read_line(&mut reader, &mut buf, 8, &mut CutScan::default()).await;
        assert_eq!(read, None);
    }

    // --- the filesystem boundary ------------------------------------------------

    #[test]
    fn a_relative_path_is_refused() {
        let root = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        assert_eq!(
            resolve_in_project(&root, "src/main.rs"),
            Err(PathRefusal::NotAbsolute)
        );
    }

    #[test]
    fn a_path_inside_the_project_resolves() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        std::fs::write(root.join("main.rs"), "fn main() {}").unwrap();

        let resolved = resolve_in_project(&root, root.join("main.rs").to_str().unwrap()).unwrap();
        assert!(resolved.starts_with(&root));
    }

    #[test]
    fn a_file_that_does_not_exist_yet_still_resolves_for_writing() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let target = root.join("new").join("deep").join("file.rs");
        let resolved = resolve_in_project(&root, target.to_str().unwrap()).unwrap();
        assert!(resolved.starts_with(&root));
        assert!(resolved.ends_with("file.rs"));
    }

    #[test]
    fn a_path_outside_the_project_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        assert_eq!(
            resolve_in_project(&root, "/etc/hosts"),
            Err(PathRefusal::OutsideProject)
        );
    }

    #[test]
    fn dot_dot_cannot_climb_out_of_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let escape = format!("{}/../../etc/hosts", root.display());
        assert!(
            resolve_in_project(&root, &escape).is_err(),
            "`..` must not escape the project root"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_out_of_the_project_is_refused() {
        // The check that matters: confinement is meaningless if a link inside the
        // project can point anywhere.
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let secret = std::fs::canonicalize(outside.path()).unwrap().join("t.txt");
        std::fs::write(&secret, "elsewhere").unwrap();

        let link = root.join("link.txt");
        std::os::unix::fs::symlink(&secret, &link).unwrap();

        assert_eq!(
            resolve_in_project(&root, link.to_str().unwrap()),
            Err(PathRefusal::OutsideProject),
            "a symlink must not widen the boundary"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_dangling_link_is_judged_by_where_it_leads() {
        // #365. The links are relative and chained, and one points at a directory that is
        // not there yet, so each is followed as the write would follow it.
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let elsewhere = std::fs::canonicalize(outside.path()).unwrap();
        std::os::unix::fs::symlink(elsewhere.join("new.md"), root.join("out.md")).unwrap();
        std::os::unix::fs::symlink("out.md", root.join("via.md")).unwrap();
        std::os::unix::fs::symlink("later/dir", root.join("in")).unwrap();
        std::os::unix::fs::symlink("loop-b", root.join("loop-a")).unwrap();
        std::os::unix::fs::symlink("loop-a", root.join("loop-b")).unwrap();

        let resolve = |name: &str| resolve_in_project(&root, root.join(name).to_str().unwrap());
        assert_eq!(resolve("out.md"), Err(PathRefusal::OutsideProject));
        assert_eq!(resolve("via.md"), Err(PathRefusal::OutsideProject));
        assert_eq!(resolve("loop-a"), Err(PathRefusal::OutsideProject));
        assert_eq!(resolve("in/f.md"), Ok(root.join("later/dir/f.md")));

        // Review round 1: the name asked for is still a credential's, and a link that names
        // a directory is not a file to write.
        std::os::unix::fs::symlink("settings.txt", root.join(".env")).unwrap();
        std::os::unix::fs::symlink("new-dir/", root.join("draft")).unwrap();
        let file = |name: &str| resolve_file(&root, root.join(name).to_str().unwrap());
        assert_eq!(file(".env"), Err(PathRefusal::Secret));
        // A directory is no credential file, and a command runs in one of any name (#465).
        std::fs::create_dir(root.join("secretariat")).unwrap();
        std::os::unix::fs::symlink("secretariat", root.join(".env-work")).unwrap();
        for name in [".env-work", "secretariat"] {
            assert_eq!(resolve(name), Ok(root.join("secretariat")));
            assert_eq!(file(name), Err(PathRefusal::Secret));
        }
        assert_eq!(resolve("draft"), Err(PathRefusal::NotAFile));
        assert_eq!(resolve("draft/f.md"), Ok(root.join("new-dir/f.md")));
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_directory_out_of_the_project_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let elsewhere = std::fs::canonicalize(outside.path()).unwrap();
        std::fs::write(elsewhere.join("t.txt"), "x").unwrap();

        std::os::unix::fs::symlink(&elsewhere, root.join("out")).unwrap();
        let through = root.join("out").join("t.txt");
        assert_eq!(
            resolve_in_project(&root, through.to_str().unwrap()),
            Err(PathRefusal::OutsideProject)
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_swapped_after_its_path_was_checked_is_neither_read_nor_written() {
        // #464. Each is what the check would have refused, there by the time it is opened.
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        for name in ["f.md", "linked.md", "second.md"] {
            std::fs::write(outside.path().join(name), "outside\n").unwrap();
        }
        std::os::unix::fs::symlink(outside.path(), root.join("dir")).unwrap();
        std::os::unix::fs::symlink(outside.path().join("linked.md"), root.join("link.md")).unwrap();
        std::fs::hard_link(outside.path().join("second.md"), root.join("second.md")).unwrap();
        let made = std::process::Command::new("mkfifo")
            .arg(root.join("pipe"))
            .status();
        assert!(made.unwrap().success());

        for name in ["dir/f.md", "link.md", "second.md", "pipe"] {
            let path = root.join(name);
            // As if it was this very file that was asked about, so that cannot refuse it.
            let read = read_resolved(&root, &path, None, None);
            assert_eq!(read.map_err(|(code, _)| code), Err(ERR_REFUSED), "{name}");
            let wrote = write_resolved(&root, &path, "the agent's\n", looks_now(&path));
            assert_eq!(wrote.map_err(|(code, _)| code), Err(ERR_REFUSED), "{name}");
        }
        // A directory is made through no link either.
        let wrote = write_resolved(&root, &root.join("dir/new/f.md"), "the agent's\n", None);
        assert_eq!(wrote.map_err(|(code, _)| code), Err(ERR_REFUSED));
        assert!(!outside.path().join("new").exists());
        // What the checks on the descriptor are for, had the path looked right a moment before.
        let second = root.join("second.md");
        let file = open_resolved(&second, std::fs::File::options().read(true)).unwrap();
        assert!(unfit(&second, &file.metadata().unwrap(), "read").is_some());
        for name in ["f.md", "linked.md", "second.md"] {
            let kept = std::fs::read_to_string(outside.path().join(name)).unwrap();
            assert_eq!(kept, "outside\n", "{name}");
        }
    }

    #[test]
    fn of_two_approved_writes_of_one_file_one_is_refused() {
        // #463. Each round, every thread asks about the same file and then writes at once.
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let path = root.join("f.md");
        let start = std::sync::Barrier::new(4);
        for round in 0..50 {
            std::fs::write(&path, format!("round {round}")).unwrap();
            let asked_about = looks_now(&path);
            let wrote = std::thread::scope(|scope| {
                let writers: Vec<_> = (0..4)
                    .map(|n| {
                        let (root, path, start) = (&root, &path, &start);
                        scope.spawn(move || {
                            start.wait();
                            write_resolved(root, path, &format!("by {n}"), asked_about).is_ok()
                        })
                    })
                    .collect();
                let wrote = writers.into_iter().map(|w| w.join().unwrap());
                wrote.filter(|ok| *ok).count()
            });
            assert_eq!(wrote, 1, "round {round}");
        }
    }

    #[test]
    fn a_file_this_write_made_is_not_written_once_another_write_has_filled_it() {
        // #463, #515: B was asked about the empty file A made, and wrote it before A's turn.
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let path = root.join("result.txt");
        let mut options = std::fs::File::options();
        let made = open_resolved(&path, options.write(true).create_new(true)).unwrap();
        write_resolved(&root, &path, "by B\n", looks_now(&path)).unwrap();
        let wrote = write_opened(&root, &path, made, "by A, longer\n", None);
        assert_eq!(wrote.map_err(|(code, _)| code), Err(ERR_REFUSED));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "by B\n");
    }

    #[test]
    fn a_file_another_tervin_is_writing_is_not_written() {
        // #463, #515. A lock taken through another open of the file stands in for the other
        // process: it is held per open file, not per process.
        use std::os::fd::AsRawFd;
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let path = root.join("f.md");
        std::fs::write(&path, "was\n").unwrap();
        let asked_about = looks_now(&path);
        let other = std::fs::File::open(&path).unwrap();
        assert_eq!(unsafe { libc::flock(other.as_raw_fd(), libc::LOCK_EX) }, 0);
        let wrote = write_resolved(&root, &path, "by this one\n", asked_about);
        assert_eq!(wrote.map_err(|(code, _)| code), Err(ERR_REFUSED));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "was\n");
        // Let go of, it is written. Unlocked rather than closed: a child another test forks
        // meanwhile can hold the descriptor open.
        assert_eq!(unsafe { libc::flock(other.as_raw_fd(), libc::LOCK_UN) }, 0);
        write_resolved(&root, &path, "by this one\n", asked_about).unwrap();
    }

    #[test]
    fn a_pipe_opened_where_a_checked_file_was_is_not_waited_on() {
        // #514. As if the FIFO was put there after the look: it is opened, nobody at its other end.
        let dir = tempfile::tempdir().unwrap();
        let pipe = std::fs::canonicalize(dir.path()).unwrap().join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.unwrap().success());
        for write in [false, true] {
            let (sent, opened) = std::sync::mpsc::channel();
            let path = pipe.clone();
            std::thread::spawn(move || {
                let mut options = std::fs::File::options();
                let file = open_resolved(&path, options.read(!write).write(write));
                let _ = sent.send(file.map(|file| file.metadata().unwrap().is_file()));
            });
            let opened = opened.recv_timeout(std::time::Duration::from_secs(5));
            if opened.is_err() {
                // So the open that waits ends with the test.
                let _ = std::fs::File::options()
                    .read(write)
                    .write(!write)
                    .open(&pipe);
            }
            assert!(
                matches!(opened, Ok(Err(_)) | Ok(Ok(false))),
                "write {write}: {opened:?}"
            );
        }
    }

    #[test]
    fn a_range_of_a_large_file_is_read_and_no_more_than_the_limit() {
        // #465. The range met the same check on the whole file that sent the agent to a range.
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let path = root.join("big.log");
        let mut text = b"one\r\ntwo\n".to_vec();
        text.resize(MAX_READ_BYTES as usize + 1, b'x');
        text.extend(b"\nlast");
        std::fs::write(&path, text).unwrap();
        let read = |line, limit| read_resolved(&root, &path, line, limit).map_err(|(code, _)| code);

        assert_eq!(read(None, Some(2)), Ok("one\ntwo".to_string()));
        assert_eq!(read(Some(2), Some(1)), Ok("two".to_string()));
        assert_eq!(read(Some(4), None), Ok("last".to_string()));
        assert_eq!(read(Some(5), Some(9)), Ok(String::new()));
        assert_eq!(read(Some(1), Some(0)), Ok(String::new()));
        // The whole of it, all its lines, and one line that is too long by itself.
        assert_eq!(read(None, None), Err(ERR_REFUSED));
        assert_eq!(read(Some(1), None), Err(ERR_REFUSED));
        assert_eq!(read(Some(1), Some(3)), Err(ERR_REFUSED));
        // All of a file that is read whole has to be text, whichever line is asked for.
        std::fs::write(&path, b"one\n\xff").unwrap();
        assert_eq!(read(Some(1), Some(1)), Err(ERR_INVALID_PARAMS));
        // Sparse: too much to look through for a line, and it holds no disk.
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_len(MAX_RANGE_BYTES + 1).unwrap();
        assert_eq!(read(Some(1), Some(1)), Err(ERR_REFUSED));
    }

    #[test]
    fn credential_shaped_files_are_refused_even_inside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();

        for name in [
            ".env",
            ".env.local",
            "id_rsa",
            "id_ed25519",
            "server.pem",
            "private.key",
            ".netrc",
            ".npmrc",
            "credentials",
            "secrets.yaml",
            "keystore.jks",
        ] {
            std::fs::write(root.join(name), "x").unwrap();
            assert_eq!(
                resolve_file(&root, root.join(name).to_str().unwrap()),
                Err(PathRefusal::Secret),
                "{name} should be refused"
            );
        }
    }

    #[test]
    fn ordinary_files_are_not_mistaken_for_secrets() {
        // Over-refusing would make the capability useless.
        for name in [
            "main.rs",
            "environment.ts",
            "keyboard.rs",
            "secure_random.rs",
            "README.md",
            "package.json",
        ] {
            assert!(
                !looks_like_secret(Path::new(name)),
                "{name} should not be treated as a secret"
            );
        }
    }

    #[test]
    fn every_refusal_explains_itself_and_names_the_root() {
        let root = Path::new("/Users/dev/proj");
        assert!(PathRefusal::NotAbsolute.message(root).contains("absolute"));
        assert!(PathRefusal::OutsideProject
            .message(root)
            .contains("/Users/dev/proj"));
        assert!(PathRefusal::Secret.message(root).contains("credentials"));
    }

    // --- bounded output ---------------------------------------------------------

    #[test]
    fn terminal_output_is_capped_and_says_when_it_truncated() {
        let mut out = TerminalOutput {
            text: String::new(),
            truncated: false,
            limit: 10,
        };
        out.push("12345");
        assert!(!out.truncated);
        out.push("67890abcdef");
        assert!(out.truncated, "exceeding the limit must be reported");
        assert_eq!(out.text.len(), 10);
        // Further writes do not grow it.
        out.push("more");
        assert_eq!(out.text.len(), 10);
    }

    #[test]
    fn truncation_never_splits_a_character() {
        // A cut inside a multi-byte character would make the buffer invalid UTF-8.
        let mut out = TerminalOutput {
            text: String::new(),
            truncated: false,
            limit: 4,
        };
        out.push("ab");
        // "é" is two bytes, so only one of the two remaining bytes is usable.
        out.push("éé");
        assert!(out.truncated);
        assert!(out.text.is_char_boundary(out.text.len()));
        assert!(out.text.starts_with("ab"));
    }

    #[test]
    fn an_exit_status_is_null_while_the_process_runs() {
        assert_eq!(exit_status_json(None), Value::Null);
        let done = exit_status_json(Some(ExitInfo {
            code: Some(3),
            signal: None,
        }));
        assert_eq!(done["exitCode"], json!(3));
    }

    #[test]
    fn declared_mcp_servers_do_not_claim_to_be_connected() {
        let servers = declared_mcp_servers(&["fs".to_string()]);
        assert_eq!(servers.len(), 1);
        assert!(
            servers[0].status.contains("does not report"),
            "status must not imply a connection Tervin cannot see"
        );
    }
}
