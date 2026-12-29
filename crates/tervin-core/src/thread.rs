//! Tervin Threads: provider-independent coding-agent tasks.

use crate::{capability::Tier, events::CostSnapshot, ids::*, Timestamp};
use serde::{Deserialize, Serialize};

/// Observable lifecycle state of a Thread.
///
/// `Unknown` is a first-class, valid state. For a Tier 3 generic agent command
/// Tervin genuinely cannot infer what the process is doing, and saying so is
/// correct where guessing would be a quiet lie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThreadState {
    Idle,
    Starting,
    AwaitingInput,
    Understanding,
    Planning,
    Reading,
    Editing,
    Executing,
    Testing,
    WaitingForPermission,
    WaitingForExternalTool,
    ReviewRequired,
    Completed,
    Failed,
    Interrupted,
    Disconnected,
    Unknown,
}

impl ThreadState {
    /// A short label for the status rail and Deck. Concrete, not decorative.
    pub fn label(&self) -> &'static str {
        match self {
            Self::Idle => "Idle",
            Self::Starting => "Starting",
            Self::AwaitingInput => "Awaiting input",
            Self::Understanding => "Understanding",
            Self::Planning => "Planning",
            Self::Reading => "Reading",
            Self::Editing => "Editing",
            Self::Executing => "Executing",
            Self::Testing => "Testing",
            Self::WaitingForPermission => "Waiting for permission",
            Self::WaitingForExternalTool => "Waiting for external tool",
            Self::ReviewRequired => "Review required",
            Self::Completed => "Completed",
            Self::Failed => "Failed",
            Self::Interrupted => "Interrupted",
            Self::Disconnected => "Disconnected",
            Self::Unknown => "Unknown",
        }
    }

    /// True when the Thread will not progress without the user.
    pub fn needs_user(&self) -> bool {
        matches!(
            self,
            Self::AwaitingInput | Self::WaitingForPermission | Self::ReviewRequired
        )
    }

    /// True once the Thread has stopped for good.
    pub fn is_terminal(&self) -> bool {
        matches!(
            self,
            Self::Completed | Self::Failed | Self::Interrupted | Self::Disconnected
        )
    }

    /// True while work is actively happening, which is what the Deck counts as
    /// an "active agent".
    pub fn is_working(&self) -> bool {
        matches!(
            self,
            Self::Starting
                | Self::Understanding
                | Self::Planning
                | Self::Reading
                | Self::Editing
                | Self::Executing
                | Self::Testing
                | Self::WaitingForExternalTool
        )
    }

    /// Semantic colour role, resolved to a palette token by the UI. Threads map
    /// to state colours only — never to decoration.
    pub fn tone(&self) -> &'static str {
        if self.needs_user() {
            return "amber";
        }
        match self {
            Self::Completed => "green",
            Self::Failed => "red",
            Self::Interrupted | Self::Disconnected => "red",
            Self::Unknown => "muted",
            s if s.is_working() => "teal",
            _ => "muted",
        }
    }
}

/// Who is doing the work, and how much Tervin can see of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgentIdentity {
    /// Stable runtime key, e.g. `claude-code`, `codex`, `aider`, `generic`.
    pub runtime_id: String,
    /// Customer-facing name, e.g. `Claude Code`.
    pub display_name: String,
    pub tier: Tier,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

impl AgentIdentity {
    pub fn new(runtime_id: impl Into<String>, display_name: impl Into<String>, tier: Tier) -> Self {
        Self {
            runtime_id: runtime_id.into(),
            display_name: display_name.into(),
            tier,
            model: None,
            version: None,
        }
    }

    /// Tervin itself, as the actor for shell work the user drove directly.
    pub fn tervin() -> Self {
        Self::new("tervin", "Tervin", Tier::Structured)
    }
}

/// Where a Thread came from.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ThreadLineage {
    /// The Thread this one was forked from (#915): the one place that link is written, once,
    /// when the fork is registered. `None` for every Thread that was not forked.
    ///
    /// The two are separate conversations from then on, but the runtime may report the fork's
    /// tokens as a running total that starts from its parent's, so a sum over Threads that
    /// ignores this can count the shared part twice.
    pub parent: Option<ThreadId>,
    #[serde(default)]
    pub children: Vec<ThreadId>,
    /// The Thread whose session this one was started to go on with, which is not a fork of it. A
    /// runtime may give the session a new id then, and nothing else says that its totals can
    /// include that Thread's (#914). `None` on a row written before the field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continued_from: Option<ThreadId>,
}

/// A Thread's durable record. Field-for-field what a Thread must store, kept
/// free of any provider-specific shape.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Thread {
    pub id: ThreadId,
    pub agent: AgentIdentity,
    pub state: ThreadState,

    pub project: Option<String>,
    pub cwd: String,
    pub git_branch: Option<String>,
    pub worktree: Option<String>,
    pub host: String,

    pub task_title: String,
    pub lineage: ThreadLineage,
    /// The pane hosting this Thread's terminal, when it has one.
    pub pane_id: Option<PaneId>,

    /// Runtime-issued handle for resuming, when the runtime supports resuming.
    pub resume_id: Option<String>,
    pub permission_mode: String,

    pub created_at: Timestamp,
    pub updated_at: Timestamp,

    pub cost: CostSnapshot,
    /// Count of blocks, files, diffs, diagnostics and tests attributed to this
    /// Thread. The records themselves live in their own stores and are joined
    /// on demand, so a Thread row stays small.
    pub counts: ThreadCounts,
    /// The Role a board launch started this Thread under, as it was then (spec 005).
    ///
    /// Written once by `task_launch` and never updated, so it is a record rather than a
    /// link: `None` for a Thread the composer started, a pane observed, or a row written
    /// before the field, and no reader guesses one. `serde(default)` is the whole of the
    /// migration, since the row is the `threads.json` column.
    #[serde(default)]
    pub role: Option<crate::work::ThreadRole>,
    /// How Tervin launched this Thread, kept so a person can resume it after a restart with
    /// what it ran under. `None` for a Thread Tervin did not launch, one launched into a
    /// container, one stopped since, and a row written before the field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub launch: Option<LaunchRecord>,
}

/// A mode an agent said it was in when its session opened.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ReportedMode {
    pub id: String,
    /// Its id or its name says it turns every permission check off, so Tervin never sets it. Kept
    /// here because the name is not: a later answer may give the id alone.
    #[serde(default)]
    pub bypass: bool,
}

/// What a resume needs to start a Thread's agent again as it was launched.
///
/// Facts settled at launch, never a profile's current defaults: a resume under another
/// account, mode or directory would be a different agent wearing the old Thread's name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchRecord {
    pub profile_id: String,
    /// A digest of what the profile ran as: runtime, program, arguments, environment and the
    /// values of the secrets it read. A profile edited since, say to another account's
    /// configuration directory, is a different agent, and is not resumed.
    #[serde(default)]
    pub identity: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    /// The mode the adapter was started with, or last accepted; `None` where none was passed,
    /// which is not the same as the literal `default`.
    pub permission_mode: Option<String>,
    /// The mode the agent itself said it was in when its session opened. An observation beside
    /// [`Self::permission_mode`], which is what was asked for. `None` where it reported none, and
    /// on a row written before the field: neither is a mode a resume may say it checked.
    #[serde(default)]
    pub reported_mode: Option<ReportedMode>,
    pub project: Option<String>,
    /// The repository the worktree was cut from, for an isolated Thread.
    pub repo: Option<String>,
    /// The commit checked out where a Thread that shared a working tree ran, so a different
    /// checkout put at the same path is not taken for it.
    #[serde(default)]
    pub commit: Option<String>,
    #[serde(default)]
    pub tier: crate::work::Isolation,
    /// The Task a board launch started this Thread for.
    pub task_id: Option<crate::TaskId>,
    pub port: Option<u16>,
    /// The Thread that Task named when this one was started to go on with its session. A runtime
    /// may give the session a new id then, and this is what still leads from it to the Thread the
    /// Task is held under. `None` for any other launch, and on a row written before the field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continues: Option<ThreadId>,
    /// Whether the session this Thread ran in said it can be forked (#915). Kept because one
    /// runtime can run over a connection that can and one that cannot, and a Thread that ran on
    /// the second is on record in no sandbox a copy could be held to. `false` on a row written
    /// before the field.
    #[serde(default)]
    pub can_fork: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ThreadCounts {
    pub events: u32,
    pub blocks: u32,
    pub files_changed: u32,
    pub diagnostics: u32,
    pub tests: u32,
    pub pending_approvals: u32,
}

impl Thread {
    pub fn new(
        agent: AgentIdentity,
        cwd: impl Into<String>,
        task_title: impl Into<String>,
    ) -> Self {
        let now = crate::now();
        Self {
            id: ThreadId::new(),
            agent,
            state: ThreadState::Idle,
            project: None,
            cwd: cwd.into(),
            git_branch: None,
            worktree: None,
            host: "local".to_string(),
            task_title: task_title.into(),
            lineage: ThreadLineage {
                parent: None,
                children: Vec::new(),
                continued_from: None,
            },
            pane_id: None,
            resume_id: None,
            permission_mode: "default".to_string(),
            created_at: now,
            updated_at: now,
            cost: CostSnapshot::default(),
            counts: ThreadCounts::default(),
            role: None,
            launch: None,
        }
    }
}
