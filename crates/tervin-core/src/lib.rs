//! Shared Tervin domain types.
//!
//! Everything in this crate is provider-neutral by construction. No type here
//! names a model vendor, and no field assumes a particular agent runtime — that
//! is the load-bearing constraint behind product principle 3 (agent agnostic by
//! design). Adapters translate *into* these types; they never leak outward.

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

pub mod binaries;
pub mod capability;
pub mod events;
pub mod ids;
pub mod paths;
pub mod platform;
pub mod risk;
pub mod task;
pub mod thread;
pub mod work;

pub use capability::{Capabilities, CapabilityLevel, Tier};
pub use events::{EventPayload, Link, RawRef, TervinEvent};
pub use ids::{
    ArtifactId, BackgroundTaskId, BlockId, DiagnosticId, EventId, PaneId, ProjectId, RequestId,
    RunId, SessionId, TabId, ThreadId, WorkspaceId,
};
pub use platform::{Platform, PlatformCapabilities, Support as PlatformSupport};
pub use risk::{Answering, RiskAssessment, RiskCategory, RiskLevel};
pub use task::{Task, TaskKind, TaskProgress, TaskState};
pub use thread::{AgentIdentity, ThreadState};
pub use work::{
    ExecutionMode, GateKind, Isolation, PermissionLevel, Reach, Requirement, RoleGlyph, RoleId,
    SpecCriterion, SpecId, SpecStatus, TaskId, ThreadRole, ToolKind, Verdict,
};

/// Wall-clock instant used across every module, so timeline ordering is
/// comparable between terminal, git, and agent sources.
pub type Timestamp = chrono::DateTime<chrono::Utc>;

/// The environment variable that tells a shell on a remote host it is inside a
/// Tervin pane.
///
/// `TERM_PROGRAM` cannot do this job. It is set on the local `ssh` process, and
/// `sshd` builds the remote environment from the user's login files rather than
/// from the client's — so it never arrives, and every hook opens by returning
/// unless it says `Tervin`.
///
/// The name is not decorative. `sshd` ships with `AcceptEnv LANG LC_*` on Debian,
/// Ubuntu, Fedora and macOS, and refuses everything else by default, so an `LC_`
/// name is the one channel that exists without asking the user to edit
/// `sshd_config`. It is not a locale category, so `setlocale` ignores it.
///
/// It lives here because two crates have to agree on it and neither can see the
/// other: `session-manager` sends it with the `ssh` command it builds, and
/// `shell-integration` writes the line that reads it into the remote shell's
/// startup file. A copy in each would drift into silence — the hook would simply
/// never load, and the pane would go on truthfully reporting that no Blocks are
/// forming.
pub const SSH_INTEGRATION_MARKER: &str = "LC_TERVIN";

pub fn now() -> Timestamp {
    chrono::Utc::now()
}
