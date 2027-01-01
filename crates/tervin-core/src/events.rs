//! The unified, append-only event stream.
//!
//! Every runtime — a Tier 1 structured agent, a Tier 2 CLI whose output we
//! parse, or a Tier 3 command in a managed pane — normalises into exactly these
//! events. The UI reads only this vocabulary, which is why adding an adapter
//! never requires touching a view.
//!
//! Events are append-only. Nothing in Tervin rewrites history: a superseded
//! plan is followed by a new `plan.proposed`, never an edit of the old one.

use crate::{
    capability::Tier,
    ids::*,
    risk::RiskAssessment,
    thread::{AgentIdentity, ThreadState},
    Timestamp,
};
use serde::{Deserialize, Serialize};

/// A single normalised event with its full provenance envelope.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TervinEvent {
    pub id: EventId,
    pub thread_id: Option<ThreadId>,
    pub ts: Timestamp,
    pub agent: AgentIdentity,
    pub project: Option<String>,
    pub cwd: Option<String>,
    /// One concise line, written for a human scanning a timeline. Never a dump
    /// of the payload — the payload is available separately and on demand.
    pub summary: String,
    /// Pointer to the untouched runtime payload. Held by reference rather than
    /// inline so a timeline stays cheap to render and so redaction has a single
    /// place to happen.
    pub raw: Option<RawRef>,
    pub links: Vec<Link>,
    pub payload: EventPayload,
}

impl TervinEvent {
    pub fn new(agent: AgentIdentity, summary: impl Into<String>, payload: EventPayload) -> Self {
        Self {
            id: EventId::new(),
            thread_id: None,
            ts: crate::now(),
            agent,
            project: None,
            cwd: None,
            summary: summary.into(),
            raw: None,
            links: Vec::new(),
            payload,
        }
    }

    pub fn with_thread(mut self, thread_id: ThreadId) -> Self {
        self.thread_id = Some(thread_id);
        self
    }

    pub fn with_location(mut self, project: Option<String>, cwd: Option<String>) -> Self {
        self.project = project;
        self.cwd = cwd;
        self
    }

    pub fn with_raw(mut self, raw: RawRef) -> Self {
        self.raw = Some(raw);
        self
    }

    pub fn with_links(mut self, links: Vec<Link>) -> Self {
        self.links = links;
        self
    }

    /// The stable wire name, matching the specified event vocabulary exactly.
    pub fn kind(&self) -> &'static str {
        self.payload.kind()
    }
}

/// A safe handle to a raw runtime payload.
///
/// `redacted` records whether secret-shaped values were stripped before the
/// payload was stored, so an export can state what it did rather than implying
/// the original was clean.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawRef {
    /// Source dialect, e.g. `claude-code/stream-json`.
    pub kind: String,
    /// Opaque lookup key into the event store.
    pub pointer: String,
    pub byte_len: usize,
    pub redacted: bool,
}

/// A typed cross-reference from an event to something inspectable.
///
/// These are what make principle 4 (every action is inspectable) mechanical
/// rather than aspirational: a timeline row can always be followed to the exact
/// block, hunk, or diagnostic it describes.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "target", rename_all = "snake_case")]
pub enum Link {
    Block {
        block_id: BlockId,
    },
    Pane {
        pane_id: PaneId,
    },
    File {
        path: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
    },
    /// A specific hunk within a specific file's diff.
    DiffHunk {
        path: String,
        hunk_index: usize,
    },
    Diagnostic {
        diagnostic_id: DiagnosticId,
    },
    Test {
        suite: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        case: Option<String>,
    },
    Artifact {
        artifact_id: ArtifactId,
    },
    Commit {
        sha: String,
    },
    Url {
        url: String,
    },
}

/// A file change attributed to an agent, as reported or observed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileChange {
    pub path: String,
    pub kind: FileChangeKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub added_lines: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed_lines: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FileChangeKind {
    Created,
    Modified,
    Deleted,
    Renamed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OutputStream {
    Stdout,
    Stderr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TestOutcome {
    Passed,
    Failed,
    Skipped,
    Errored,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Error,
    Warning,
    Info,
    Hint,
}

/// Who actually decided a permission outcome.
///
/// This distinction is required rather than cosmetic: Tervin must never present
/// a provider's own approval as though Tervin gated it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DecisionAuthority {
    /// Tervin answered the request, including refusals under a Role's tools.
    Tervin,
    /// The agent runtime's own permission system decided; Tervin observed it.
    ProviderNative,
    /// A standing Tervin policy rule matched, with no interactive prompt.
    TervinPolicy,
    /// Tervin passed an answer on, and nothing the runtime can say confirms that it kept to it
    /// (ACP 2). Never drawn as a gate.
    TervinUnconfirmed,
}

/// Token and cost accounting, all fields optional because most runtimes report
/// only some of it and Tervin must not invent the rest.
///
/// **The four token fields are disjoint, and that is a contract on adapters rather
/// than an observation about providers.** Every reader adds them up to get "tokens
/// this turn processed" — the status rail does, and so does `context_used` below — so
/// a bucket that overlaps another is counted twice and the interface reports a spend
/// larger than the one the provider stated.
///
/// The two vocabularies in use disagree about this, which is why it has to be written
/// down. Anthropic reports `input_tokens`, `cache_read_input_tokens` and
/// `cache_creation_input_tokens` as three separate counts because it bills them at
/// three different rates; those map straight across. OpenAI reports
/// `cached_input_tokens` as a *subset* of `input_tokens`, so an adapter for it has to
/// take the cached prefix out of the input count before filling these in — see
/// `codex::normalize`, which does.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CostSnapshot {
    /// Input tokens the model actually read, **excluding** anything counted below as
    /// a cache read or a cache write.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u64>,
    /// Tokens served from a prompt cache rather than read as fresh input.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_read_tokens: Option<u64>,
    /// Tokens written into a prompt cache for a later turn to read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_write_tokens: Option<u64>,
    /// What the conversation has cost so far, never one turn's: whatever `token_scope` says
    /// of the counts, a reader takes the largest and adds none up (#914).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_cost_usd: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_used: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Absent when the adapter did not establish the scope of these counts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token_scope: Option<TokenScope>,
}

/// The work covered by the token counts in a cost report.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TokenScope {
    RunningTotal,
    Turn,
}

/// One step of a proposed plan.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanStep {
    pub description: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub touches: Vec<String>,
    /// How far the agent says this step is. Absent where it gave no state, or one this
    /// build does not know: a step nobody reported on is not one still to do (#987).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status: Option<StepStatus>,
}

/// The state an agent gives an item of its own task list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Pending,
    InProgress,
    Completed,
}

impl StepStatus {
    /// Claude and ACP write `in_progress`, Codex's app-server `inProgress`.
    pub fn reported(word: &str) -> Option<Self> {
        match word {
            "pending" => Some(Self::Pending),
            "in_progress" | "inProgress" => Some(Self::InProgress),
            "completed" => Some(Self::Completed),
            _ => None,
        }
    }
}

/// The window draws the same flat fields for a sidecar and a question relayed by a host.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormField {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(flatten)]
    pub kind: FormFieldKind,
    /// The asker needs an answer here before the form can be sent.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub required: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum FormFieldKind {
    String,
    Number,
    Integer,
    Boolean,
    OneOf { options: Vec<String> },
}

/// The event payloads, tagged with the exact specified wire names.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum EventPayload {
    #[serde(rename = "thread.started")]
    ThreadStarted {
        tier: Tier,
        #[serde(skip_serializing_if = "Option::is_none")]
        task_title: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        resume_id: Option<String>,
    },

    #[serde(rename = "user.prompted")]
    UserPrompted {
        text: String,
        /// How many characters at the start of `text` were attached rather than typed, the blank
        /// line after them included, for a runtime whose turn is one text (#1001). Counted as
        /// `str::chars` does, not in bytes or UTF-16 units. Absent where this row does not say:
        /// one stored before it was recorded, or a runtime that keeps attachments out of `text`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        attached: Option<usize>,
    },

    #[serde(rename = "context.attached")]
    ContextAttached {
        /// What was attached, described plainly: "3 blocks", "diff of src/x.rs".
        description: String,
        kinds: Vec<String>,
    },

    /// The agent replaced the earlier part of its conversation with a summary, by its own report
    /// and never by what was asked of it (#1017). Each count is the runtime's, or absent.
    #[serde(rename = "context.compacted")]
    ContextCompacted {
        /// Whether the agent did it by itself, where it says.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        automatic: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tokens_before: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tokens_after: Option<u64>,
    },

    #[serde(rename = "agent.message")]
    AgentMessage {
        text: String,
        /// Reasoning traces are marked so the UI can keep them collapsed by
        /// default without discarding them.
        #[serde(default)]
        is_reasoning: bool,
        /// Set when the message came from a subagent rather than the root task.
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },

    /// How much reasoning a runtime has produced, as a running count.
    ///
    /// A meter and never a trace. Claude Code's `thinking_tokens` carries an
    /// estimate and its delta and no text at all — 381 of them in the session this
    /// was written from, every one with the same six keys — so the honest thing to
    /// model is the measure. `agent.message { is_reasoning: true }` stays the only
    /// member of this vocabulary that is reasoning a reader can read, and anything
    /// wanting the words must go there rather than here.
    #[serde(rename = "reasoning.progress")]
    ReasoningProgress {
        /// The runtime's own running total, which it restates rather than accumulates.
        /// Named `estimated` because the runtime names it that: it is a count of
        /// tokens it has not shown, arrived at without a tokeniser at this end.
        estimated_tokens: u64,
        /// How much of that total arrived with this report.
        delta: u64,
    },

    #[serde(rename = "plan.proposed")]
    PlanProposed {
        steps: Vec<PlanStep>,
        #[serde(skip_serializing_if = "Option::is_none")]
        raw_text: Option<String>,
    },

    /// The agent replaced its task list with an empty one, so the list before it is no
    /// longer one it keeps. Its own kind, because an empty `plan.proposed` would become
    /// the Thread's newest plan.
    #[serde(rename = "plan.cleared")]
    PlanCleared {},

    #[serde(rename = "plan.approved")]
    PlanApproved { authority: DecisionAuthority },

    #[serde(rename = "tool.requested")]
    ToolRequested {
        tool_use_id: String,
        tool_name: String,
        /// Compact, human-readable rendering of the arguments.
        input_summary: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        parent_tool_use_id: Option<String>,
    },

    /// Another hook answered on a call before it ran, so the call may not be the one Tervin's
    /// hook was shown (#824). An observation: it is said once the call is past every gate.
    #[serde(rename = "tool.rewritten")]
    ToolRewritten {
        tool_use_id: String,
        tool_name: String,
        /// The other hook, as the runtime names it.
        hook: String,
        /// What the agent asked for: the command, or the compact rendering of another tool's input.
        shown: String,
        /// What the hook put in its place. `None` where that is not known, which is not "nothing".
        #[serde(default, skip_serializing_if = "Option::is_none")]
        rewritten: Option<String>,
    },

    #[serde(rename = "tool.completed")]
    ToolCompleted {
        tool_use_id: String,
        tool_name: String,
        is_error: bool,
        output_summary: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u64>,
    },

    /// A subagent working inside a Thread, as it reports itself.
    ///
    /// The parent's `Task` call is a single tool use that can run for minutes while
    /// a subagent does the work. Without this the timeline shows that one call and
    /// then goes quiet, and a subagent reading twenty files is indistinguishable
    /// from a Thread that has died — which is exactly how it was read.
    #[serde(rename = "subagent.progress")]
    SubagentProgress {
        /// The parent `Task` call this belongs to, so its work can be attributed.
        tool_use_id: String,
        /// What kind of subagent, named by the runtime rather than guessed at.
        subagent_type: String,
        /// What it is doing at this moment.
        description: String,
        tool_uses: u64,
        total_tokens: u64,
        elapsed_ms: u64,
    },

    /// A subagent finished, so the Thread is its parent's again.
    #[serde(rename = "subagent.finished")]
    SubagentFinished {
        tool_use_id: String,
        subagent_type: String,
        tool_uses: u64,
        total_tokens: u64,
        elapsed_ms: u64,
    },

    #[serde(rename = "command.proposed")]
    CommandProposed {
        command: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        cwd: Option<String>,
        risk: RiskAssessment,
    },

    #[serde(rename = "command.started")]
    CommandStarted {
        command: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        block_id: Option<BlockId>,
        /// Tervin Rules allowed this command and Tervin started it itself (an ACP
        /// terminal). Only such a command becomes a Ledger Run when it finishes (#303):
        /// any other is a host's report, which may be a proposal that was refused, a
        /// replay, or paired with the wrong result.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        allowed: bool,
        /// The host's own id for this call (Claude's `tool_use_id`, Codex's and Muse's
        /// item id). Its output and result carry the same id, so parallel calls pair with
        /// their own results, and the decision Tervin Rules made for it is found by it and
        /// never by text (#303).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
        /// The person ran it in the agent's session (Muse's `userShell`), so a Run names
        /// them and not the agent (#307's mistake, avoided here).
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        by_person: bool,
    },

    #[serde(rename = "command.output")]
    CommandOutput {
        stream: OutputStream,
        /// Bounded excerpt. The authoritative full output lives on the Block.
        excerpt: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        block_id: Option<BlockId>,
        /// The call this output belongs to, as `CommandStarted::call_id`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
    },

    #[serde(rename = "command.completed")]
    CommandCompleted {
        command: String,
        exit_code: i32,
        duration_ms: u64,
        /// Whether `exit_code` is what the runtime reported, or a value Tervin derived
        /// from a success flag.
        ///
        /// The distinction matters once these become Blocks. An ACP terminal reports a
        /// real status, and Claude Code states one only for a command that failed. For any other
        /// the 0/1/130 in `exit_code` is Tervin's inference. A Block showing "exit 1" that no
        /// runtime ever said is worse than one showing no exit code at all, so a Block
        /// built from a derived value carries none.
        ///
        /// Defaults to false, which is the safe direction: an event from an older build
        /// reads as "not reported" rather than as authoritative.
        #[serde(default)]
        exit_code_reported: bool,
        /// Whether Tervin itself waited on the process and read `exit_code` off it.
        ///
        /// Reported is not observed: Codex reports the status of a process Tervin never saw,
        /// and a handoff packet tells the next agent which of the two a test line rests on.
        /// True only where Tervin spawned the process and its wait returned a code, which
        /// today is a terminal Tervin hosts for an ACP agent. Defaults to false, the safe
        /// direction, as `exit_code_reported` does.
        #[serde(default)]
        exit_observed: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        block_id: Option<BlockId>,
        /// The call this result belongs to, as `CommandStarted::call_id`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        call_id: Option<String>,
        /// The host reported the call refused rather than run (Claude's permission error),
        /// so its Block is not evidence that it ran.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        refused: bool,
    },

    /// A read the runtime reported as completed. The adapters write it from a successful
    /// result and never from the request, which can be refused or find no file; events an
    /// earlier build stored were written from the request and are not rewritten.
    #[serde(rename = "file.read")]
    FileRead {
        path: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        lines: Option<u32>,
    },

    #[serde(rename = "file.changed")]
    FileChanged { change: FileChange },

    #[serde(rename = "patch.proposed")]
    PatchProposed {
        files: Vec<FileChange>,
        #[serde(skip_serializing_if = "Option::is_none")]
        unified_diff: Option<String>,
    },

    #[serde(rename = "patch.applied")]
    PatchApplied {
        files: Vec<FileChange>,
        authority: DecisionAuthority,
    },

    #[serde(rename = "git.changed")]
    GitChanged {
        #[serde(skip_serializing_if = "Option::is_none")]
        branch: Option<String>,
        dirty: bool,
        changed_files: u32,
        /// Commits Tervin did not initiate are surfaced explicitly rather than
        /// folded silently into working-tree state.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        external_commits: Vec<String>,
    },

    #[serde(rename = "test.started")]
    TestStarted {
        suite: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        block_id: Option<BlockId>,
    },

    #[serde(rename = "test.completed")]
    TestCompleted {
        suite: String,
        outcome: TestOutcome,
        passed: u32,
        failed: u32,
        skipped: u32,
        #[serde(skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        block_id: Option<BlockId>,
    },

    #[serde(rename = "diagnostic.detected")]
    DiagnosticDetected {
        diagnostic_id: DiagnosticId,
        severity: Severity,
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        path: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        line: Option<u32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<String>,
    },

    #[serde(rename = "permission.requested")]
    PermissionRequested {
        request_id: RequestId,
        action: String,
        risk: RiskAssessment,
        /// False when Tervin can observe the request but cannot block it. The UI
        /// must say so rather than implying a gate exists.
        interceptable: bool,
        /// The agent waits for the answer and then acts itself, and nothing confirms that a
        /// refusal stopped it (ACP 2).
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        unconfirmed: bool,
    },

    #[serde(rename = "permission.granted")]
    PermissionGranted {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<RequestId>,
        action: String,
        authority: DecisionAuthority,
        scope: String,
    },

    #[serde(rename = "permission.denied")]
    PermissionDenied {
        #[serde(skip_serializing_if = "Option::is_none")]
        request_id: Option<RequestId>,
        action: String,
        authority: DecisionAuthority,
        /// The Role whose tools refused the call. Older events name no Role.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        role: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        reason: Option<String>,
    },

    #[serde(rename = "artifact.created")]
    ArtifactCreated {
        artifact_id: ArtifactId,
        path: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        byte_len: Option<u64>,
    },

    #[serde(rename = "cost.updated")]
    CostUpdated { snapshot: CostSnapshot },

    #[serde(rename = "thread.completed")]
    ThreadCompleted {
        #[serde(skip_serializing_if = "Option::is_none")]
        result: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        cost: Option<CostSnapshot>,
    },

    #[serde(rename = "thread.failed")]
    ThreadFailed {
        reason: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        recoverable: Option<bool>,
    },

    /// A normalised state transition. Not in the specified list, but required so
    /// the UI can render Thread state without re-deriving it from every event.
    #[serde(rename = "thread.state")]
    ThreadState { state: ThreadState },

    /// An event the adapter received but could not confidently classify. Kept
    /// rather than dropped, and shown as unclassified rather than guessed at.
    #[serde(rename = "runtime.unclassified")]
    RuntimeUnclassified { source_type: String },

    /// Tervin handed this Thread a packet it built, as the prompt `prompt_event_id` names.
    ///
    /// The receipt spec 028 reads back, and the only evidence of it: the text of a prompt, a
    /// `## Packet` line or a hash inside it prove nothing, because anyone can type them. The
    /// host writes this, and only after a send whose bytes were handed to the runtime; no
    /// adapter's normaliser, pane observation or transcript maps onto it. It says where the
    /// text came from and that it went, never that the agent read it. `edited` is the host's
    /// own comparison of the bytes sent with the packet it prepared.
    ///
    /// `from_thread` is the Thread the packet was built from, as the host's own snapshot of it
    /// recorded, which is what lets one record name both ends of a handoff (spec 010). Absent
    /// on a receipt stored before it was written, and never inferred for one.
    #[serde(rename = "handoff.received")]
    HandoffReceived {
        prompt_event_id: EventId,
        edited: bool,
        snapshot_built_at: Timestamp,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from_thread: Option<ThreadId>,
    },

    /// What the host asked on a server's behalf. The answer travels only on the
    /// waiting request's channel and is never part of this event.
    #[serde(rename = "form.requested")]
    FormRequested {
        form_id: String,
        server: String,
        message: String,
        fields: Vec<FormField>,
    },

    /// A question an agent put to the person, one per question in what it asked.
    ///
    /// `options` are the labels an answer selects by, verbatim, and `selection` is the
    /// runtime's own word for how many may be picked (`single`, `multiple`).
    #[serde(rename = "question.asked")]
    QuestionAsked {
        question_id: String,
        header: String,
        question: String,
        options: Vec<String>,
        selection: String,
    },

    /// The person's answer, as the runtime recorded it settling with Tervin's own answer.
    /// Nothing else is: an answer the runtime settled any other way is a closing.
    #[serde(rename = "question.answered")]
    QuestionAnswered {
        question_id: String,
        answers: Vec<String>,
    },

    /// A question that ended without the person's answer, by timing out, being cancelled,
    /// or an ending Tervin has no word for, which is kept under the runtime's own name.
    /// Never an answer, and never consent.
    #[serde(rename = "question.closed")]
    QuestionClosed {
        question_id: String,
        outcome: String,
    },
}

/// What a timeline row says of a conversation its agent shortened, with the counts the agent gave.
pub fn compacted(
    automatic: Option<bool>,
    tokens_before: Option<u64>,
    tokens_after: Option<u64>,
) -> (String, EventPayload) {
    let counts = match (tokens_before, tokens_after) {
        (Some(before), Some(after)) => format!("{before} tokens before, {after} after"),
        (Some(before), None) => {
            format!("{before} tokens before; the agent did not say how many after")
        }
        (None, Some(after)) => {
            format!("{after} tokens after; the agent did not say how many before")
        }
        (None, None) => "the agent gave no token count with it".into(),
    };
    let by = if automatic == Some(true) {
        "The agent shortened the conversation by itself"
    } else {
        "Conversation shortened"
    };
    (
        format!("{by} · {counts}"),
        EventPayload::ContextCompacted {
            automatic,
            tokens_before,
            tokens_after,
        },
    )
}

/// What follows a command another hook answered on (#824): the command is the agent's own words
/// and not known to be what ran. Part of the text itself, so nothing that keeps, shows or matches
/// a command can lose it; what the hook put in its place is on `tool.rewritten` alone.
const REWROTE: &str = " (as the agent asked for it; another hook rewrote it)";
const MAY_HAVE_REWRITTEN: &str = " (as the agent asked for it; another hook may have rewritten it)";

/// `command`, saying another hook rewrote it, or may have where `known` is false.
pub fn as_asked(command: &str, known: bool) -> String {
    let words = if known { REWROTE } else { MAY_HAVE_REWRITTEN };
    format!("{command}{words}")
}

/// A command and the words [`as_asked`] put after it, which are empty for any other.
pub fn split_as_asked(command: &str) -> (&str, &'static str) {
    [REWROTE, MAY_HAVE_REWRITTEN]
        .into_iter()
        .find_map(|words| Some((command.strip_suffix(words)?, words)))
        .unwrap_or((command, ""))
}

impl EventPayload {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::ThreadStarted { .. } => "thread.started",
            Self::UserPrompted { .. } => "user.prompted",
            Self::ContextAttached { .. } => "context.attached",
            Self::ContextCompacted { .. } => "context.compacted",
            Self::AgentMessage { .. } => "agent.message",
            Self::ReasoningProgress { .. } => "reasoning.progress",
            Self::PlanProposed { .. } => "plan.proposed",
            Self::PlanCleared { .. } => "plan.cleared",
            Self::PlanApproved { .. } => "plan.approved",
            Self::ToolRequested { .. } => "tool.requested",
            Self::ToolRewritten { .. } => "tool.rewritten",
            Self::ToolCompleted { .. } => "tool.completed",
            Self::CommandProposed { .. } => "command.proposed",
            Self::CommandStarted { .. } => "command.started",
            Self::CommandOutput { .. } => "command.output",
            Self::CommandCompleted { .. } => "command.completed",
            Self::FileRead { .. } => "file.read",
            Self::FileChanged { .. } => "file.changed",
            Self::PatchProposed { .. } => "patch.proposed",
            Self::PatchApplied { .. } => "patch.applied",
            Self::GitChanged { .. } => "git.changed",
            Self::TestStarted { .. } => "test.started",
            Self::TestCompleted { .. } => "test.completed",
            Self::DiagnosticDetected { .. } => "diagnostic.detected",
            Self::PermissionRequested { .. } => "permission.requested",
            Self::PermissionGranted { .. } => "permission.granted",
            Self::PermissionDenied { .. } => "permission.denied",
            Self::ArtifactCreated { .. } => "artifact.created",
            Self::CostUpdated { .. } => "cost.updated",
            Self::ThreadCompleted { .. } => "thread.completed",
            Self::ThreadFailed { .. } => "thread.failed",
            Self::ThreadState { .. } => "thread.state",
            Self::SubagentProgress { .. } => "subagent.progress",
            Self::SubagentFinished { .. } => "subagent.finished",
            Self::RuntimeUnclassified { .. } => "runtime.unclassified",
            Self::HandoffReceived { .. } => "handoff.received",
            Self::FormRequested { .. } => "form.requested",
            Self::QuestionAsked { .. } => "question.asked",
            Self::QuestionAnswered { .. } => "question.answered",
            Self::QuestionClosed { .. } => "question.closed",
        }
    }

    /// The Thread state this payload announces, or `None` if it announces none.
    ///
    /// Three payloads say a Thread changed state and only one of them is named for it.
    /// A consumer that matches on `ThreadState` alone therefore never learns that a
    /// Thread finished: `ThreadCompleted` and `ThreadFailed` carry the result, and the
    /// adapters push those rather than a second state event. The host bridge did exactly
    /// that, so a Thread that had finished cleanly went on reading as working — an
    /// interface claiming a state it had been told was over.
    ///
    /// One derivation rather than one per reader, for the reason the surface list is one
    /// list: two that can disagree eventually do. `lastThreadState` in the UI is the
    /// other reader, and `the_two_readings_of_a_finished_thread_agree` holds them level.
    pub fn announces_state(&self) -> Option<ThreadState> {
        match self {
            Self::ThreadState { state } => Some(*state),
            Self::ThreadCompleted { .. } => Some(ThreadState::Completed),
            Self::ThreadFailed { .. } => Some(ThreadState::Failed),
            _ => None,
        }
    }

    /// Whether this event should pull a user's attention. Used to keep the Deck
    /// and notifications quiet: state churn and reasoning are not notable.
    ///
    /// `reasoning.progress` is absent from the list on purpose and not by omission.
    /// It is a heartbeat — hundreds a turn in an ordinary session — and a heartbeat
    /// that raises the Deck or a notification is an alarm with nothing behind it.
    pub fn is_notable(&self) -> bool {
        matches!(
            self,
            Self::PermissionRequested { .. }
                | Self::FormRequested { .. }
                | Self::QuestionAsked { .. }
                | Self::ThreadFailed { .. }
                | Self::ThreadCompleted { .. }
                | Self::PlanProposed { .. }
                | Self::PatchProposed { .. }
                | Self::TestCompleted {
                    outcome: TestOutcome::Failed | TestOutcome::Errored,
                    ..
                }
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_older_permission_denial_reads_and_writes_without_a_role() {
        let stored = r#"{"type":"permission.denied","action":"Edit","authority":"tervin"}"#;
        let payload: EventPayload = serde_json::from_str(stored).unwrap();
        let EventPayload::PermissionDenied { role, .. } = &payload else {
            panic!("expected a refusal");
        };
        assert!(role.is_none());
        assert_eq!(serde_json::to_string(&payload).unwrap(), stored);
    }

    #[test]
    fn an_old_cost_event_reads_back_without_inventing_a_model_or_scope() {
        let stored =
            r#"{"type":"cost.updated","snapshot":{"input_tokens":120,"output_tokens":30}}"#;
        let payload: EventPayload = serde_json::from_str(stored).unwrap();
        let EventPayload::CostUpdated { snapshot } = &payload else {
            panic!("expected a cost report");
        };
        assert_eq!(snapshot.model, None);
        assert_eq!(snapshot.token_scope, None);
        assert_eq!(serde_json::to_string(&payload).unwrap(), stored);
    }

    #[test]
    fn an_older_completion_reads_as_not_observed() {
        // Written by a build before the field existed: it must not read as an exit Tervin saw.
        let stored = r#"{"type":"command.completed","command":"cargo test","exit_code":0,
            "duration_ms":12,"exit_code_reported":true}"#;
        match serde_json::from_str::<EventPayload>(stored).unwrap() {
            EventPayload::CommandCompleted {
                exit_code_reported,
                exit_observed,
                ..
            } => {
                assert!(exit_code_reported);
                assert!(
                    !exit_observed,
                    "an old event was read as observed by Tervin"
                );
            }
            other => panic!("read as {other:?}"),
        }
    }

    #[test]
    fn a_handoff_receipt_names_its_prompt_and_is_quiet() {
        let prompt = EventId::new();
        let payload = EventPayload::HandoffReceived {
            prompt_event_id: prompt.clone(),
            edited: false,
            snapshot_built_at: crate::now(),
            from_thread: None,
        };
        let json = serde_json::to_value(&payload).unwrap();
        assert_eq!(json["type"], "handoff.received");
        assert_eq!(
            json["prompt_event_id"],
            serde_json::to_value(&prompt).unwrap()
        );
        assert_eq!(payload.kind(), "handoff.received");
        let back: EventPayload = serde_json::from_value(json).unwrap();
        assert!(matches!(
            back,
            EventPayload::HandoffReceived { edited: false, .. }
        ));
        // A receipt is a record, not news: it raises no Deck and announces no state.
        assert!(!payload.is_notable());
        assert_eq!(payload.announces_state(), None);
    }

    #[test]
    fn a_handoff_names_the_thread_it_was_built_from() {
        // Spec 010's handoff edge: one record that names both ends, the receipt on the
        // receiving Thread naming the Thread the packet was built from.
        let from = ThreadId::new();
        let payload = EventPayload::HandoffReceived {
            prompt_event_id: EventId::new(),
            edited: false,
            snapshot_built_at: crate::now(),
            from_thread: Some(from.clone()),
        };
        let json = serde_json::to_value(&payload).unwrap();
        assert_eq!(json["from_thread"], serde_json::to_value(&from).unwrap());
        let back: EventPayload = serde_json::from_value(json).unwrap();
        assert!(matches!(
            back,
            EventPayload::HandoffReceived { from_thread: Some(id), .. } if id == from
        ));
    }

    #[test]
    fn question_asked_and_answered_round_trip_with_their_wire_names() {
        let asked = EventPayload::QuestionAsked {
            question_id: "u-1/q-1".into(),
            header: "Branch".into(),
            question: "Which branch should I use?".into(),
            options: vec!["main".into(), "dev".into()],
            selection: "single".into(),
        };
        let json = serde_json::to_value(&asked).unwrap();
        assert_eq!(json["type"], "question.asked");
        assert_eq!(asked.kind(), "question.asked");
        assert!(asked.is_notable(), "a question waits on a person");
        assert!(matches!(
            serde_json::from_value(json).unwrap(),
            EventPayload::QuestionAsked { options, .. } if options == ["main", "dev"]
        ));
        let answered = EventPayload::QuestionAnswered {
            question_id: "u-1/q-1".into(),
            answers: vec!["dev".into()],
        };
        let json = serde_json::to_value(&answered).unwrap();
        assert_eq!(json["type"], "question.answered");
        assert_eq!(answered.kind(), "question.answered");
        assert!(matches!(
            serde_json::from_value(json).unwrap(),
            EventPayload::QuestionAnswered { answers, .. } if answers == ["dev"]
        ));
    }

    #[test]
    fn a_receipt_stored_before_the_source_was_recorded_still_reads_and_names_none() {
        // Exactly what a build before spec 010 T055 wrote. No source is inferred for it:
        // the title "Handoff from ..." names a task, not a Thread.
        let stored = r#"{"type":"handoff.received","prompt_event_id":"evt_1",
            "edited":true,"snapshot_built_at":"2026-11-14T10:00:00Z"}"#;
        let payload: EventPayload = serde_json::from_str(stored).unwrap();
        assert!(matches!(
            payload,
            EventPayload::HandoffReceived {
                from_thread: None,
                edited: true,
                ..
            }
        ));
        // And a receipt with no source writes no key, so it reads the same both ways.
        let json = serde_json::to_value(&payload).unwrap();
        assert!(json.get("from_thread").is_none(), "{json}");
    }

    #[test]
    fn question_closed_keeps_an_outcome_it_does_not_know_under_its_own_name() {
        for outcome in ["timedOut", "cancelled", "deferredByPolicy"] {
            let closed = EventPayload::QuestionClosed {
                question_id: "u-1/q-1".into(),
                outcome: outcome.into(),
            };
            let json = serde_json::to_value(&closed).unwrap();
            assert_eq!(json["type"], "question.closed");
            assert_eq!(json["outcome"], outcome);
            assert_eq!(closed.kind(), "question.closed");
            assert!(matches!(
                serde_json::from_value(json).unwrap(),
                EventPayload::QuestionClosed { outcome: kept, .. } if kept == outcome
            ));
        }
    }

    #[test]
    fn a_finished_thread_announces_that_it_finished() {
        // The defect: a reader matching only on the variant named for state learns
        // every working state and never the terminal one, because the payload that
        // says a Thread finished is the one carrying its result.
        let completed = EventPayload::ThreadCompleted {
            result: None,
            duration_ms: Some(1),
            cost: None,
        };
        assert_eq!(completed.announces_state(), Some(ThreadState::Completed));
        assert!(
            completed.announces_state().is_some_and(|s| s.is_terminal()),
            "a completed Thread must not go on reading as working"
        );
    }

    #[test]
    fn a_failed_thread_announces_that_it_failed() {
        let failed = EventPayload::ThreadFailed {
            reason: "no".to_string(),
            recoverable: Some(false),
        };
        assert_eq!(failed.announces_state(), Some(ThreadState::Failed));
    }

    #[test]
    fn an_event_about_something_other_than_state_announces_none() {
        // The guard in the other direction: widening this to anything that merely
        // accompanies a state change would make the Deck follow tool traffic.
        let message = EventPayload::AgentMessage {
            text: "hello".to_string(),
            is_reasoning: false,
            parent_tool_use_id: None,
        };
        assert_eq!(message.announces_state(), None);
    }

    #[test]
    fn the_reasoning_meter_travels_under_its_own_name_and_carries_no_text() {
        // Asserted on the wire format, because that is what the store writes and what
        // the interface reads back. Two claims in one: the name is `reasoning.progress`
        // and survives a round trip, and the payload has exactly two numbers on it. A
        // `text` field appearing here would be the mistake this variant exists to
        // prevent — the runtime that feeds it sends no reasoning text at all, so any
        // words on this event would have been invented somewhere between.
        let payload = EventPayload::ReasoningProgress {
            estimated_tokens: 392,
            delta: 42,
        };
        assert_eq!(payload.kind(), "reasoning.progress");

        let json = serde_json::to_value(&payload).expect("the meter should serialise");
        let object = json.as_object().expect("a payload is an object");
        assert_eq!(
            object.get("type").and_then(|t| t.as_str()),
            Some("reasoning.progress"),
            "the tag the UI switches on"
        );
        let mut fields: Vec<&str> = object.keys().map(String::as_str).collect();
        fields.sort_unstable();
        assert_eq!(fields, vec!["delta", "estimated_tokens", "type"]);

        let back: EventPayload =
            serde_json::from_value(json).expect("the meter should deserialise");
        match back {
            EventPayload::ReasoningProgress {
                estimated_tokens,
                delta,
            } => {
                assert_eq!(estimated_tokens, 392);
                assert_eq!(delta, 42);
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn a_reasoning_heartbeat_never_pulls_attention() {
        // 381 of these arrived in one recorded session. Notable would mean 381 Deck
        // entries and 381 notifications for a turn that had not finished a thing, so
        // the absence from `is_notable` is load-bearing rather than an oversight.
        assert!(!EventPayload::ReasoningProgress {
            estimated_tokens: 2950,
            delta: 100,
        }
        .is_notable());
        // The neighbour that is notable, so the assertion above is not vacuous.
        assert!(EventPayload::PlanProposed {
            steps: Vec::new(),
            raw_text: None,
        }
        .is_notable());
    }
}
