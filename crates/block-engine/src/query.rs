//! Filters and list projections for Blocks.

use crate::model::{Block, BlockStatus, TestSummary};
use serde::{Deserialize, Serialize};
use tervin_core::{BlockId, PaneId, ThreadId, Timestamp};

/// Ordering for a Block list.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    #[default]
    NewestFirst,
    OldestFirst,
    LongestFirst,
}

/// Every way the spec allows Blocks to be filtered, in one request object.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BlockFilter {
    /// Free text, matched against command, output, tags, and notes.
    pub text: Option<String>,
    pub project: Option<String>,
    /// Match this directory and everything under it.
    pub cwd_prefix: Option<String>,
    pub host: Option<String>,
    /// The branch checked out when the command ran, as the shell hook reported it.
    ///
    /// What was recorded, never what is checked out now. A Block keeps the branch it
    /// ran on for as long as the Block exists, so this still finds the work done on a
    /// branch that was merged and deleted a month ago — which is most of the reason
    /// anybody asks the question.
    pub branch: Option<String>,
    /// The runtime id of the agent whose Thread this Block belongs to.
    ///
    /// A Block carries a [`ThreadId`] and nothing else about the agent, so this is
    /// answered through the Thread's events rather than from a column. **A Block run in
    /// a plain pane has no Thread, so an agent filter excludes it** — which is correct
    /// (nobody's agent ran it) and is stated in the interface rather than left to be
    /// noticed as a shrinking list.
    pub agent: Option<String>,
    pub thread_id: Option<ThreadId>,
    pub pane_id: Option<PaneId>,
    pub statuses: Vec<BlockStatus>,
    pub tags: Vec<String>,
    pub command_contains: Option<String>,
    pub bookmarked_only: bool,
    /// Only Blocks whose output parsed into at least one error.
    ///
    /// Narrower than [`BlockStatus::Failed`] and deliberately separate from it: a build
    /// that printed forty errors and still exited zero is the case this finds and the
    /// status filter misses.
    pub errors_only: bool,
    pub since: Option<Timestamp>,
    pub until: Option<Timestamp>,
    pub sort: SortOrder,
    pub limit: usize,
    pub offset: usize,
}

impl Default for BlockFilter {
    fn default() -> Self {
        Self {
            text: None,
            project: None,
            cwd_prefix: None,
            host: None,
            branch: None,
            agent: None,
            thread_id: None,
            pane_id: None,
            statuses: Vec::new(),
            tags: Vec::new(),
            command_contains: None,
            bookmarked_only: false,
            errors_only: false,
            since: None,
            until: None,
            sort: SortOrder::NewestFirst,
            // A page, not a firehose: the list virtualises and fetches more.
            limit: 100,
            offset: 0,
        }
    }
}

impl BlockFilter {
    pub fn recent(limit: usize) -> Self {
        Self {
            limit,
            ..Default::default()
        }
    }

    pub fn for_thread(thread_id: ThreadId) -> Self {
        Self {
            thread_id: Some(thread_id),
            sort: SortOrder::OldestFirst,
            ..Default::default()
        }
    }

    pub fn failures() -> Self {
        Self {
            statuses: vec![BlockStatus::Failed],
            ..Default::default()
        }
    }
}

/// A Block as facts only: which, what was run, how it ended. Read without any output column,
/// for a reader outside the window (`tervin ctl list-blocks`).
#[derive(Debug, Clone)]
pub struct BlockFact {
    pub id: BlockId,
    pub command: String,
    pub status: BlockStatus,
    pub exit_code: Option<i32>,
    pub started_at: Timestamp,
}

/// A Block projected for list rendering.
///
/// Carries a bounded preview instead of full output, so scrolling a long history
/// never pulls megabytes across the IPC boundary.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockSummary {
    pub id: BlockId,
    pub pane_id: PaneId,
    pub thread_id: Option<ThreadId>,
    pub command: String,
    pub cwd: String,
    pub host: String,
    pub project: Option<String>,
    pub started_at: Timestamp,
    pub duration_ms: Option<u64>,
    pub exit_code: Option<i32>,
    pub status: BlockStatus,
    pub bookmarked: bool,
    pub tags: Vec<String>,
    pub note: Option<String>,
    pub output_total: u64,
    pub output_truncated: bool,
    pub git_branch: Option<String>,
    pub error_count: u32,
    pub warning_count: u32,
    pub tests: Option<TestSummary>,
    pub ports: Vec<u16>,
    /// Leading plain text of the output, for the collapsed row.
    pub preview: String,
}

/// Characters of output text kept on a summary row for preview.
pub(crate) const PREVIEW_CHARS: usize = 2000;

/// What the store would read back for this Block, for announcing one without a query. The
/// window's `block://` events carry this and never the Block, whose fields are named differently.
impl From<&Block> for BlockSummary {
    fn from(block: &Block) -> Self {
        // Four bytes is the longest a UTF-8 character gets, so this holds the whole preview.
        let head = &block.output.inline[..block.output.inline.len().min(PREVIEW_CHARS * 4)];
        let head: String = String::from_utf8_lossy(head)
            .chars()
            .take(PREVIEW_CHARS)
            .collect();
        Self {
            id: block.id.clone(),
            pane_id: block.pane_id.clone(),
            thread_id: block.thread_id.clone(),
            command: block.command.clone(),
            cwd: block.cwd.clone(),
            host: block.host.clone(),
            project: block.project.clone(),
            started_at: block.started_at,
            duration_ms: block.duration_ms,
            exit_code: block.exit_code,
            status: block.status,
            bookmarked: block.bookmarked,
            tags: block.tags.clone(),
            note: block.note.clone(),
            output_total: block.output.total_bytes,
            output_truncated: block.output.truncated,
            git_branch: block.git.branch.clone(),
            error_count: block.parsed.error_count,
            warning_count: block.parsed.warning_count,
            tests: block.parsed.tests.clone(),
            ports: block.parsed.ports.clone(),
            preview: crate::parse::strip_ansi(&head),
        }
    }
}

impl BlockSummary {
    /// Whether the row should carry an attention marker.
    pub fn is_notable(&self) -> bool {
        self.bookmarked || self.status == BlockStatus::Failed || self.error_count > 0
    }
}
