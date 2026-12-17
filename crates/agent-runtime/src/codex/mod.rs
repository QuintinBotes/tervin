//! Codex: OpenAI's coding agent, over `codex app-server` and, as a fallback, `codex exec --json`.
//!
//! A Thread, new or resumed, is held open over the app-server ([`app_server`]), which
//! asks its client before acting outside its sandbox. That path is gated: a command Codex
//! asks to run goes to a person through Tervin Rules, other approvals are declined,
//! and what its sandbox allows is observed. A window can also answer flat MCP forms
//! relayed by the app-server, exercised against the test peer only.
//!
//! `codex exec` is the path a binary that does not answer as an app-server takes, and
//! the one `permission_mode: "exec"` selects. It is observed only. It prints structured JSONL, which makes it a Tier 1 integration for *reading*:
//! every message, command, file change and token count arrives as data. What it is not is
//! steerable: one non-interactive turn, with no permission request to answer, because the
//! sandbox and approval policy are decided by the flags it was launched with. So Tervin
//! reports permissions on that path as something it cannot gate, rather than showing an
//! approval control that would never fire.
//!
//! See [`normalize`] for what the wire format was verified against, and what could not be.

pub mod app_server;
pub mod normalize;
pub mod runtime;

pub use normalize::CodexNormalizer;
pub use runtime::{codex_capabilities, CodexRuntime};

/// Flags Tervin passes to every `codex exec` run, and why.
///
/// Kept in one place so the launch path and the documentation cannot drift apart.
pub const EXEC_ARGS: &[&str] = &[
    "exec",
    // The whole integration depends on this. Without it Codex prints for a human.
    "--json",
    // Tervin runs in directories that are not always repositories — a scratch folder, a
    // subdirectory of one. Refusing to start there would be a worse default than warning.
    "--skip-git-repo-check",
];
