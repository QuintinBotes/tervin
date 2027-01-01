//! Agent runtimes: the interface, discovery, profiles, and adapters.
//!
//! Tervin is agent-agnostic by construction. Nothing above this crate knows which
//! agent is running: adapters translate a runtime's dialect into Tervin's event
//! vocabulary, and declare honestly what they cannot do.
//!
//! - [`runtime`] — the `AgentRuntime` interface and its supporting types.
//! - [`claude`] — the Claude Code adapter (Tier 1, structured).
//! - [`acp`] — the Agent Client Protocol adapter, which covers every agent that
//!   speaks ACP rather than one vendor. It is also the only adapter with a genuine
//!   pre-execution permission gate.
//! - [`instructions`] — instruction files and MCP config other tools already wrote
//!   into the project, reported per runtime with whether that runtime will actually
//!   read them.
//! - [`handoff`] — the Context Bundle, which moves work between agents by turning
//!   the provider-neutral event stream into a briefing another agent can read.
//! - [`leave_out`] — what a project has switched off, left out of one launch (#1070).
//! - [`local`] — OpenAI-compatible model endpoints, whether one of the loopback
//!   addresses local servers document as defaults or an address the user typed.
//!   Conversational, not agentic: they answer and cannot act.
//! - [`mcp`] — MCP servers Tervin supplies to ACP agents, which have no config of
//!   their own to read.
//! - [`models`] — the five model providers and which runtime reaches which, by name
//!   only: a key is the variable it is read from.
//! - [`muse`] — Muse Code over its session protocol, on the one permission profile seen to
//!   ask Tervin (spec 003).
//! - [`path`] — the one PATH resolution, shared by every lookup and every spawn.
//!   A `.app` launched from Finder has launchd's PATH, not the user's.
//! - [`profile`] — multiple installs or accounts of the same runtime.
//! - [`registry`] — discovery across adapters and generic agents.
//! - [`routing`] — which runtime a launch goes to, and the rule that picked it (spec 002).
//! - [`skills`] — Agent Skills folders on this machine and in the project, listed with the
//!   hosts documented to read each directory and fingerprinted for consent; never run (spec 038).

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod acp;
pub mod claude;
pub mod codex;
pub mod handoff;
pub mod hold;
pub mod holder;
pub mod instructions;
pub mod isolation;
pub mod leave_out;
pub mod listed;
pub mod local;
pub mod mcp;
pub mod models;
pub mod muse;
pub mod path;
pub mod profile;
pub mod registry;
pub mod routing;
pub mod runtime;
pub mod skills;

pub use acp::{known_acp_agents, AcpAgentSpec, AcpRuntime};
pub use claude::ClaudeCodeRuntime;
pub use codex::{CodexNormalizer, CodexRuntime};
pub use handoff::{
    CommandRecord, ContextBundle, Observer, ReceivedPacket, Refusal, RefusedBy, TestLine,
};
pub use instructions::{
    adoption_candidates, discover as discover_instructions, Discovered, InForce, InstructionFile,
    InstructionKind, McpAdoption, McpConfigFile, McpConfigKind, Readership, Scope,
};
pub use leave_out::{LeaveOut, Servers};
pub use local::{known_local_endpoints, LocalEndpoint, LocalModelRuntime};
pub use mcp::{McpConfig, McpServer};
pub use path::{resolve_in, Located};
pub use profile::{AgentProfile, ImportCandidate, ProfileConfig, SavedEndpoint, SecretAddress};
pub use registry::{agent_programs, RuntimeRegistry, GENERIC_AGENTS};
pub use runtime::{
    AgentRuntime, AgentSession, ArbiterDecision, ArbiterRequest, Attachment, Discovery, HostHooks,
    LaunchChoice, LaunchConfig, LaunchOptions, LaunchedSession, PermissionArbiter, PermissionState,
    Presence, ProtocolFamily, ProtocolSeen, Reached, RuntimeError, Sent, SessionMetadata,
    TakenAnswer,
};
