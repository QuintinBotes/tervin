//! Turning `codex exec --json` output into Tervin events.
//!
//! ## What this was built against
//!
//! Not documentation. `codex exec --json` was run against codex-cli **0.146.0** and its
//! stdout captured, which established the envelope:
//!
//! ```text
//! {"type":"thread.started","thread_id":"019fc392-d9b6-7731-abd6-7e6d5804184d"}
//! {"type":"turn.started"}
//! {"type":"error","message":"…"}
//! {"type":"item.completed","item":{"id":"item_0","type":"error","message":"…"}}
//! {"type":"turn.failed","error":{"message":"…"}}
//! ```
//!
//! and one thing that matters more than it looks: **stdout is pure JSONL and the tracing
//! logs go to stderr.** A reader that merged them would try to parse `2026-08-02T17:43:29
//! ERROR codex_api…` as an event on every retry.
//!
//! The item vocabulary comes from `codex app-server generate-json-schema`, which the
//! binary produces itself — so the field names below are the ones Codex serialises rather
//! than names guessed from a blog post.
//!
//! ## What could not be verified, and what that changes
//!
//! Driving a real turn needs OpenAI credentials, so the success path — an agent message,
//! a command execution — was never observed live. The schema gives the item shapes, but
//! the schema is the *app-server* protocol, which uses `camelCase`, while the `exec`
//! envelope above uses `snake_case`. Whether `exec` spells an item `commandExecution` or
//! `command_execution` is genuinely ambiguous: **both strings are present in the binary.**
//!
//! Rather than pick one and hope, every field carries a `serde(alias)` for the other
//! spelling. It costs nothing, cannot be wrong, and removes the guess entirely.
//!
//! Anything not recognised becomes `runtime.unclassified` — kept and shown as
//! unrecognised, never dropped and never guessed at, which is the same rule the other
//! adapters follow.

use serde::Deserialize;
use std::collections::HashMap;
use tervin_core::events::{
    FileChange, FileChangeKind, OutputStream, PlanStep, Severity, StepStatus, TestOutcome,
    TokenScope,
};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadState};

/// Longest text kept on a single event.
const MAX_TEXT: usize = 16 * 1024;

/// Longest agent message kept. A Grill's answer is one message and is read whole or not at all
/// (`grill::MAX_MESSAGE`, the same number); one cut here is past that bound with its mark.
const MAX_MESSAGE: usize = 64 * 1024;

/// The summary of the `thread.completed` a turn a person interrupted ends with, which is all that
/// tells it from a turn that finished.
pub const INTERRUPTED: &str = "Turn interrupted";

/// Hook runs kept for the session's metadata. A hook can fire on every tool call, so the
/// list is bounded, and the newest are the ones a reader is looking at.
const MAX_HOOK_RUNS: usize = 100;

/// State carried across lines, since an event alone does not say what turn it belongs to.
pub struct CodexNormalizer {
    agent: AgentIdentity,
    /// Tervin's Thread, stamped on every event this produces.
    ///
    /// Named apart from `codex_session` below on purpose. The two were both called
    /// "thread id" once, one Codex's and one Tervin's, and what that cost was every
    /// Codex event in a real profile recorded against no Thread at all while the field
    /// that *was* set made the file read as though they were.
    tervin_thread: tervin_core::ThreadId,
    cwd: String,
    project: Option<String>,
    /// The id Codex reported for its own session, which is also its resume handle.
    codex_session: Option<String>,
    /// What a `codex exec` process's item ids are scoped by: each process counts them from
    /// `item_0` again under the same Thread, so the bare id names a different command in
    /// the next turn (#303). Not set on the app server, whose ids are the approval's own.
    call_scope: Option<String>,
    /// A fresh app-server thread's explicit launch model, until a reroute mixes rates.
    app_server_cost_model: Option<String>,
    /// Lines that were not JSON, or were JSON of a shape this build cannot use.
    unrecognised: usize,
    /// Codex's own hook runs, by the id Codex gave each, so `hook/completed` replaces
    /// the `hook/started` row rather than adding a second one.
    hook_runs: Vec<(Option<String>, crate::runtime::HookRun)>,
    /// The whole body of each message kept as unclassified, by the pointer its event
    /// carries, until the session takes them. `None` when nobody drains them: a list
    /// nothing empties would grow for the life of the Thread.
    raws: Option<Vec<(String, String)>>,
    raw_seq: u64,
    /// The thread's running token count, where the app-server has reported one (#111).
    pub(crate) tokens: Option<u64>,
    /// `command.started` events not said yet, by item id: nothing has shown the command to run
    /// (#948). Each keeps when it began, which is not when it is said.
    ///
    /// shortcut: one whose item never completes stays for the session; drop them if Codex is
    /// ever seen to leave more than a few.
    unstarted: HashMap<String, TervinEvent>,
    /// When the line being read was printed, for one read after the fact (#911). Every event
    /// made meanwhile happened then, and one made earlier keeps its own time.
    pub(super) printed: Option<tervin_core::Timestamp>,
    /// The turn of the last shortening on the timeline, and whether an item reported it: Codex may
    /// report one in both ways, and shorten twice in one turn.
    compacted: Option<(Option<String>, bool)>,
}

/// What a later line depends on, for a Codex that outlives the window that read it (#911). Another
/// build may read it: see [`crate::hold::STATE`] before changing it.
#[derive(serde::Serialize, serde::Deserialize)]
pub(super) struct Saved {
    codex_session: Option<String>,
    cost_model: Option<String>,
    unrecognised: usize,
    hook_runs: Vec<(Option<String>, crate::runtime::HookRun)>,
    raw_seq: u64,
    tokens: Option<u64>,
    unstarted: HashMap<String, TervinEvent>,
    compacted: Option<(Option<String>, bool)>,
}

impl CodexNormalizer {
    pub(super) fn saved(&self) -> Saved {
        Saved {
            codex_session: self.codex_session.clone(),
            cost_model: self.app_server_cost_model.clone(),
            unrecognised: self.unrecognised,
            hook_runs: self.hook_runs.clone(),
            raw_seq: self.raw_seq,
            tokens: self.tokens,
            unstarted: self.unstarted.clone(),
            compacted: self.compacted.clone(),
        }
    }

    pub(super) fn restore(&mut self, saved: Saved) {
        self.codex_session = saved.codex_session;
        self.app_server_cost_model = saved.cost_model;
        self.unrecognised = saved.unrecognised;
        self.hook_runs = saved.hook_runs;
        self.raw_seq = saved.raw_seq;
        self.tokens = saved.tokens;
        self.unstarted = saved.unstarted;
        self.compacted = saved.compacted;
    }

    pub fn new(
        agent: AgentIdentity,
        tervin_thread: tervin_core::ThreadId,
        cwd: impl Into<String>,
        project: Option<String>,
    ) -> Self {
        Self {
            agent,
            tervin_thread,
            cwd: cwd.into(),
            project,
            codex_session: None,
            call_scope: None,
            app_server_cost_model: None,
            unrecognised: 0,
            hook_runs: Vec::new(),
            raws: None,
            raw_seq: 0,
            tokens: None,
            unstarted: HashMap::new(),
            printed: None,
            compacted: None,
        }
    }

    pub(super) fn with_app_server_cost_model(mut self, model: Option<String>) -> Self {
        self.app_server_cost_model = model;
        self
    }

    /// Keep the whole body of every unclassified message for [`Self::take_raws`]. The
    /// caller undertakes to drain it.
    pub fn keeping_raw(mut self) -> Self {
        self.raws = Some(Vec::new());
        self
    }

    /// The bodies kept since the last call, each with the pointer its event carries.
    pub fn take_raws(&mut self) -> Vec<(String, String)> {
        self.raws.as_mut().map(std::mem::take).unwrap_or_default()
    }

    /// The hooks Codex said it ran, oldest first. None of them is Tervin's: Tervin
    /// installs no hook on Codex.
    pub fn hook_runs(&self) -> Vec<crate::runtime::HookRun> {
        self.hook_runs.iter().map(|(_, run)| run.clone()).collect()
    }

    /// Codex's own session id, once it has reported one. This is what `codex exec resume`
    /// takes, so it doubles as the resume handle.
    pub fn session_id(&self) -> Option<&str> {
        self.codex_session.as_deref()
    }

    pub fn unrecognised(&self) -> usize {
        self.unrecognised
    }

    pub(crate) fn event(&self, summary: impl Into<String>, payload: EventPayload) -> TervinEvent {
        // Stamped here as well as at the session's send, which is not redundant: this
        // type is public, and a second consumer of it would otherwise reproduce the
        // orphaning with nothing failing.
        let mut event = TervinEvent::new(self.agent.clone(), summary, payload)
            .with_thread(self.tervin_thread.clone());
        event.project = self.project.clone();
        event.cwd = Some(self.cwd.clone());
        event.ts = self.printed.unwrap_or(event.ts);
        event
    }

    /// Interpret one line of stdout.
    ///
    /// A blank line yields nothing. A line that is not JSON is counted and reported as
    /// unclassified rather than dropped: a silent parser is how a protocol change becomes
    /// a Thread that looks like it did nothing.
    pub fn line(&mut self, line: &str) -> Vec<TervinEvent> {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }

        let parsed: Envelope = match serde_json::from_str(trimmed) {
            Ok(parsed) => parsed,
            Err(_) => {
                self.unrecognised += 1;
                return vec![self.unclassified("not json", trimmed)];
            }
        };

        if matches!(
            parsed,
            Envelope::ThreadStarted { .. } | Envelope::TurnStarted
        ) {
            self.call_scope = Some(uuid::Uuid::new_v4().simple().to_string());
        }
        match parsed {
            Envelope::ThreadStarted { thread_id } => {
                self.codex_session = Some(thread_id.clone());
                vec![self.event(
                    "Session started · codex".to_string(),
                    EventPayload::ThreadStarted {
                        tier: tervin_core::Tier::Structured,
                        task_title: None,
                        // Codex resumes by thread id, so this really is a resume handle.
                        resume_id: Some(thread_id),
                    },
                )]
            }

            Envelope::TurnStarted => vec![self.event(
                "Working".to_string(),
                EventPayload::ThreadState {
                    state: ThreadState::Understanding,
                },
            )],

            Envelope::TurnCompleted { usage } => {
                let mut out = Vec::new();
                // Only when Codex actually reported usage. A cost event with zeroes reads
                // as "this turn was free", which is a different claim from "not reported".
                if let Some(usage) = usage {
                    out.push(self.cost_event(
                        usage.input_tokens,
                        usage.cached_input_tokens,
                        usage.output_tokens,
                        None,
                        None,
                    ));
                }
                out.push(self.event(
                    "Turn finished".to_string(),
                    EventPayload::ThreadCompleted {
                        result: None,
                        duration_ms: None,
                        cost: None,
                    },
                ));
                out
            }

            Envelope::TurnFailed { error } => {
                let reason = error.map(|e| e.message).unwrap_or_else(|| {
                    "The turn failed and the runtime gave no reason.".to_string()
                });
                vec![self.event(
                    format!("Failed: {}", first_line(&reason, 120)),
                    EventPayload::ThreadFailed {
                        reason,
                        recoverable: None,
                    },
                )]
            }

            // A retry notice, not necessarily fatal — Codex emits several of these while
            // reconnecting and then carries on. Reported as a diagnostic rather than as a
            // failed Thread, because marking the Thread failed on the first one would be
            // wrong four times out of five.
            Envelope::Error { message } => vec![self.event(
                first_line(&message, 120),
                EventPayload::DiagnosticDetected {
                    diagnostic_id: tervin_core::DiagnosticId::new(),
                    severity: Severity::Error,
                    message: clamp(&message),
                    path: None,
                    line: None,
                    source: Some("codex".to_string()),
                },
            )],

            Envelope::ItemStarted { item } => self.item(item, false),
            // Codex ticks its to-do list off with these; no other kind is modelled mid-way.
            Envelope::ItemUpdated { item } => match serde_json::from_value(item.clone()) {
                Ok(plan @ Item::Plan { .. }) => self.item(plan, false),
                _ => {
                    self.unrecognised += 1;
                    vec![self.unclassified("item.updated", &item.to_string())]
                }
            },
            Envelope::ItemCompleted { item } => self.item(item, true),

            Envelope::Unknown(value) => {
                let kind = value
                    .get("type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("no type")
                    .to_string();
                self.unrecognised += 1;
                vec![self.unclassified(&kind, &value.to_string())]
            }
        }
    }

    /// A turn's or a thread's token counts as one `cost.updated`.
    fn cost_event(
        &self,
        input_tokens: Option<u64>,
        cached: Option<u64>,
        output_tokens: Option<u64>,
        token_scope: Option<TokenScope>,
        model: Option<&str>,
    ) -> TervinEvent {
        // Codex counts the cached prefix *inside* `input_tokens`; Anthropic
        // counts it beside them, and `CostSnapshot`'s four token fields are
        // the Anthropic shape — disjoint, so that a reader adding them up
        // gets tokens processed rather than one bucket twice. The cached
        // prefix therefore comes out of the input count here, which is the
        // same `non_cached_input` codex-rs computes for its own display.
        // `saturating_sub` rather than `-`: a cached count larger than the
        // input count is not a shape Codex has produced, and if a release
        // ever does produce it the honest answer is zero fresh input, not a
        // number in the exabytes.
        let fresh_input = match (input_tokens, cached) {
            (Some(total), Some(cached)) => Some(total.saturating_sub(cached)),
            // No input count to take it out of: reporting the cache read on
            // its own says what was observed and invents nothing.
            (input, _) => input,
        };
        self.event(
            match cached {
                // The same numbers as the snapshot, so a timeline row and
                // the status rail cannot describe one turn two ways.
                Some(cached) if cached > 0 => format!(
                    "{} in, {} cache read, {} out",
                    fresh_input.unwrap_or(0),
                    cached,
                    output_tokens.unwrap_or(0)
                ),
                _ => format!(
                    "{} in, {} out",
                    fresh_input.unwrap_or(0),
                    output_tokens.unwrap_or(0)
                ),
            },
            EventPayload::CostUpdated {
                snapshot: tervin_core::events::CostSnapshot {
                    input_tokens: fresh_input,
                    output_tokens,
                    cache_read_tokens: cached,
                    cache_write_tokens: None,
                    // Codex reports tokens. Usage can price a complete, single-model total.
                    total_cost_usd: None,
                    context_window: None,
                    context_used: None,
                    model: model.map(str::to_owned),
                    token_scope,
                },
            },
        )
    }

    /// The thread a `thread/start` answer named, as the start of the session.
    pub fn app_server_thread(&mut self, thread_id: &str) -> Vec<TervinEvent> {
        self.codex_session = Some(thread_id.to_string());
        vec![self.event(
            "Session started · codex app-server".to_string(),
            EventPayload::ThreadStarted {
                tier: tervin_core::Tier::Structured,
                task_title: None,
                resume_id: Some(thread_id.to_string()),
            },
        )]
    }

    /// One notification from `codex app-server`.
    ///
    /// The items are the same vocabulary `exec --json` carries, in the app-server's own
    /// camelCase, so they go through the same mapping. Anything this build does not use
    /// is kept as unclassified with its raw params and counted, as a line is.
    pub fn app_server_notification(
        &mut self,
        method: &str,
        params: &serde_json::Value,
    ) -> Vec<TervinEvent> {
        let raw = || params.to_string();
        match method {
            // The prompt Tervin sent, echoed back: already on the timeline as the user's.
            "item/started" | "item/completed"
                if params.pointer("/item/type").and_then(|v| v.as_str()) == Some("userMessage") =>
            {
                Vec::new()
            }
            // An item now, and `thread/compacted` before that; a Codex that sends both says one thing.
            "item/started" | "item/completed" | "thread/compacted"
                if method == "thread/compacted"
                    || params.pointer("/item/type").and_then(|v| v.as_str())
                        == Some("contextCompaction") =>
            {
                let text = |key: &str| params.get(key).and_then(|v| v.as_str());
                if text("threadId").is_some()
                    && self.codex_session.is_some()
                    && text("threadId") != self.codex_session.as_deref()
                {
                    return vec![self.unclassified(&format!("{method} of another thread"), &raw())];
                }
                let turn = text("turnId").map(String::from);
                let by_item = method != "thread/compacted";
                let told = |(at, item): &(Option<String>, bool)| *at == turn && *item != by_item;
                if method == "item/started" || self.compacted.as_ref().is_some_and(told) {
                    return Vec::new();
                }
                self.compacted = Some((turn, by_item));
                let (summary, payload) = tervin_core::events::compacted(None, None, None);
                vec![self.event(summary, payload)]
            }
            "item/started" | "item/completed" => {
                match params
                    .get("item")
                    .cloned()
                    .map(serde_json::from_value::<Item>)
                {
                    Some(Ok(item)) => {
                        let events = self.item(item, method == "item/completed");
                        self.started_once_seen(method, params, events)
                    }
                    _ => {
                        self.unrecognised += 1;
                        vec![self.unclassified(method, &raw())]
                    }
                }
            }
            "item/commandExecution/outputDelta" => {
                let delta = params.get("delta").and_then(|v| v.as_str()).unwrap_or("");
                if delta.is_empty() {
                    return Vec::new();
                }
                let item = params.get("itemId").and_then(|v| v.as_str());
                let started = item.and_then(|item| self.unstarted.remove(item));
                let output = self.event(
                    first_line(delta, 120),
                    EventPayload::CommandOutput {
                        // The app-server streams the command's combined output and does
                        // not say which descriptor a chunk came from.
                        stream: OutputStream::Stdout,
                        excerpt: clamp(delta),
                        block_id: None,
                        call_id: item.map(String::from),
                    },
                );
                started.into_iter().chain([output]).collect()
            }
            "thread/tokenUsage/updated" => {
                // `total` keeps the same thread-wide baseline across reports.
                let total = params.pointer("/tokenUsage/total");
                let count = |key: &str| total.and_then(|t| t.get(key)).and_then(|v| v.as_u64());
                let (input, cached, output) = (
                    count("inputTokens"),
                    count("cachedInputTokens"),
                    count("outputTokens"),
                );
                if input.is_none() && output.is_none() {
                    return Vec::new();
                }
                // The cached prefix is inside `inputTokens`, so this is every token once.
                self.tokens = Some(input.unwrap_or(0) + output.unwrap_or(0));
                let thread = params.get("threadId").and_then(|v| v.as_str());
                // Saturation keeps the token display usable, but contradictory counts
                // cannot support a price.
                let invalid_cache = input
                    .zip(cached)
                    .is_some_and(|(input, cached)| cached > input);
                let model = self.app_server_cost_model.as_deref().filter(|_| {
                    thread.is_some() && thread == self.codex_session.as_deref() && !invalid_cache
                });
                vec![self.cost_event(input, cached, output, Some(TokenScope::RunningTotal), model)]
            }
            "turn/plan/updated" => {
                let Some(plan) = params.get("plan").and_then(|p| p.as_array()) else {
                    return Vec::new();
                };
                // A sub-agent's list is its own, as its token count is.
                let thread = params.get("threadId").and_then(|v| v.as_str());
                if thread.is_some()
                    && self.codex_session.is_some()
                    && thread != self.codex_session.as_deref()
                {
                    return vec![self
                        .unclassified("turn/plan/updated of another thread", &params.to_string())];
                }
                self.task_list(plan.iter().map(|s| {
                    let status = s.get("status").and_then(|v| v.as_str());
                    let step = s.get("step").and_then(|v| v.as_str());
                    (
                        step.unwrap_or_default(),
                        status.and_then(StepStatus::reported),
                    )
                }))
            }
            // Reported from the `thread/start` answer instead, which every launch waits on.
            // The session reads the resolution notice itself: it knows which requests are open.
            "thread/started" | "serverRequest/resolved" => Vec::new(),
            "thread/status/changed" => {
                // Read from Codex's source and not yet from a live turn, so the flags are
                // taken from either nesting the `active` variant could serialise as.
                let waiting = params
                    .get("status")
                    .and_then(|s| {
                        s.get("activeFlags")
                            .or_else(|| s.pointer("/active/activeFlags"))
                    })
                    .and_then(|f| f.as_array())
                    .is_some_and(|flags| {
                        flags.iter().any(|f| {
                            matches!(f.as_str(), Some("waitingOnApproval" | "waitingOnUserInput"))
                        })
                    });
                if !waiting {
                    // Idle and plain active are what the turn notices already say.
                    return Vec::new();
                }
                vec![self.event(
                    "Codex is waiting for an answer".to_string(),
                    EventPayload::ThreadState {
                        state: ThreadState::WaitingForPermission,
                    },
                )]
            }
            "hook/started" | "hook/completed" => self.hook(method, params),
            "item/autoApprovalReview/completed" => self.auto_review(method, params),
            "model/rerouted" => {
                let thread = params.get("threadId").and_then(|v| v.as_str());
                if self.codex_session.is_none()
                    || thread.is_none()
                    || thread == self.codex_session.as_deref()
                {
                    self.app_server_cost_model = None;
                }
                let Some((from, to)) = reroute(params) else {
                    self.unrecognised += 1;
                    return vec![self.unclassified(method, &raw())];
                };
                let why = params
                    .get("reason")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Codex gave no reason");
                let message = format!("Codex switched this turn from {from} to {to} ({why}).");
                vec![self.event(
                    first_line(&message, 120),
                    EventPayload::DiagnosticDetected {
                        diagnostic_id: tervin_core::DiagnosticId::new(),
                        severity: Severity::Warning,
                        message,
                        path: None,
                        line: None,
                        source: Some("codex".to_string()),
                    },
                )]
            }
            // Known and not drawn, each for a reason: a delta is the text the completed item
            // carries whole; the account, rate-limit, remote-control and MCP start-up notices
            // are about the user's Codex installation, not about this Thread's work. Observed
            // on codex-cli 0.163.0, where they were 78 rows of noise in one turn.
            "item/agentMessage/delta"
            | "item/reasoning/textDelta"
            | "item/reasoning/summaryTextDelta"
            | "item/reasoning/summaryPartAdded"
            | "item/plan/delta"
            | "account/updated"
            | "account/rateLimits/updated"
            | "remoteControl/status/changed"
            | "skills/changed"
            | "mcpServer/startupStatus/updated" => Vec::new(),
            "warning" => {
                let message = params
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Codex reported a warning and gave no message.")
                    .to_string();
                vec![self.event(
                    first_line(&message, 120),
                    EventPayload::DiagnosticDetected {
                        diagnostic_id: tervin_core::DiagnosticId::new(),
                        severity: Severity::Warning,
                        message: clamp(&message),
                        path: None,
                        line: None,
                        source: Some("codex".to_string()),
                    },
                )]
            }
            "thread/closed" => vec![self.event(
                "Codex closed the thread".to_string(),
                EventPayload::ThreadState {
                    state: ThreadState::Disconnected,
                },
            )],
            "error" => {
                let message = params
                    .pointer("/error/message")
                    .or_else(|| params.get("message"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Codex reported an error and gave no message.")
                    .to_string();
                vec![self.event(
                    first_line(&message, 120),
                    EventPayload::DiagnosticDetected {
                        diagnostic_id: tervin_core::DiagnosticId::new(),
                        severity: Severity::Error,
                        message: clamp(&message),
                        path: None,
                        line: None,
                        source: Some("codex".to_string()),
                    },
                )]
            }
            "turn/started" => vec![self.event(
                "Working".to_string(),
                EventPayload::ThreadState {
                    state: ThreadState::Understanding,
                },
            )],
            "turn/completed" => {
                let turn = params.get("turn");
                let status = turn.and_then(|t| t.get("status")).and_then(|v| v.as_str());
                let duration_ms = turn
                    .and_then(|t| t.get("durationMs"))
                    .and_then(|v| v.as_u64());
                match status {
                    Some("failed") => {
                        let reason = turn
                            .and_then(|t| t.pointer("/error/message"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("The turn failed and the runtime gave no reason.")
                            .to_string();
                        vec![self.event(
                            format!("Failed: {}", first_line(&reason, 120)),
                            EventPayload::ThreadFailed {
                                reason,
                                recoverable: None,
                            },
                        )]
                    }
                    _ => vec![self.event(
                        if status == Some("interrupted") {
                            INTERRUPTED.to_string()
                        } else {
                            "Turn finished".to_string()
                        },
                        EventPayload::ThreadCompleted {
                            result: None,
                            duration_ms,
                            cost: None,
                        },
                    )],
                }
            }
            _ => {
                self.unrecognised += 1;
                vec![self.unclassified(method, &raw())]
            }
        }
    }

    /// What `item()` made of an app-server item, with a command said to have started only once
    /// something shows it running (#948).
    ///
    /// Codex sends `item/started` before it asks about the command (0.163), and its status is
    /// `inProgress` either way. What tells the two apart is `processId`, the process the
    /// command runs in: an item announced for its approval has none. Without one, the start
    /// waits for output or for a result that a command that ran leaves. A result that is
    /// neither that nor a refusal is kept as Codex sent it.
    fn started_once_seen(
        &mut self,
        method: &str,
        params: &serde_json::Value,
        mut events: Vec<TervinEvent>,
    ) -> Vec<TervinEvent> {
        let item = &params["item"];
        let id = item["id"].as_str().unwrap_or_default();
        let has_process = item["processId"].as_str().is_some_and(|p| !p.is_empty());
        if method == "item/started" {
            self.unstarted.remove(id);
            let is_start =
                |e: &TervinEvent| matches!(e.payload, EventPayload::CommandStarted { .. });
            if !has_process && events.iter().any(is_start) {
                self.unstarted
                    .extend(events.pop().map(|start| (id.to_string(), start)));
            }
            return events;
        }
        let Some(start) = self.unstarted.remove(id) else {
            return events;
        };
        let ended = events.iter().find_map(|e| match &e.payload {
            EventPayload::CommandCompleted {
                exit_code,
                exit_code_reported,
                ..
            } => Some(*exit_code_reported || *exit_code == 0),
            _ => None,
        });
        let Some(shown) = ended else {
            // Declined, which `item()` has said.
            return events;
        };
        let printed = |e: &TervinEvent| matches!(e.payload, EventPayload::CommandOutput { .. });
        if shown || has_process || events.iter().any(printed) {
            events.insert(0, start);
            return events;
        }
        // `failed` and nothing else, which is also how Codex ends a command whose request broke.
        self.unrecognised += 1;
        vec![self.unclassified(method, &params.to_string())]
    }

    /// Codex is about to be told that `item` may run, so it did not begin before now.
    pub(super) fn allowed(&mut self, item: &str) {
        if let Some(start) = self.unstarted.get_mut(item) {
            start.ts = tervin_core::now();
        }
    }

    /// One of Codex's own hook runs, kept for the session's metadata.
    ///
    /// A blocked run is a refusal, and it is credited to Codex: the hook came from the
    /// user's Codex configuration and Tervin neither installed nor ran it.
    fn hook(&mut self, method: &str, params: &serde_json::Value) -> Vec<TervinEvent> {
        let run = params.get("run");
        let text = |key: &str| {
            run.and_then(|r| r.get(key))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .map(String::from)
        };
        let Some(event) = text("eventName") else {
            self.unrecognised += 1;
            return vec![self.unclassified(method, &params.to_string())];
        };
        let outcome = text("status").unwrap_or_else(|| "not reported".to_string());
        let message = text("statusMessage");
        let record = crate::runtime::HookRun {
            name: event.clone(),
            event: event.clone(),
            // Codex reports a status and no exit code. These are the codes a hook
            // conventionally exits with for that status; `outcome` is what Codex said.
            exit_code: match outcome.as_str() {
                "blocked" => 2,
                "failed" => 1,
                _ => 0,
            },
            outcome: outcome.clone(),
            message: message.clone(),
            is_tervin: false,
            updated_input: None,
        };
        let id = text("id");
        match self
            .hook_runs
            .iter_mut()
            .find(|(known, _)| id.is_some() && *known == id)
        {
            Some((_, known)) => *known = record,
            None => self.hook_runs.push((id, record)),
        }
        let excess = self.hook_runs.len().saturating_sub(MAX_HOOK_RUNS);
        self.hook_runs.drain(..excess);

        if outcome != "blocked" {
            return Vec::new();
        }
        let from = text("sourcePath")
            .map(|p| format!(" from {p}"))
            .unwrap_or_default();
        let said = message.map(|m| format!(": {m}")).unwrap_or_default();
        vec![self.event(
            format!("Blocked by Codex hook {event}"),
            EventPayload::PermissionDenied {
                request_id: None,
                action: format!("Codex hook {event}"),
                authority: tervin_core::events::DecisionAuthority::ProviderNative,
                role: None,
                reason: Some(format!(
                    "Blocked by the hook Codex ran for {event}{from}{said}. It is a hook in Codex's own configuration, not Tervin's."
                )),
            },
        )]
    }

    /// Codex's own auto-review deciding an action, credited to Codex: Tervin was not asked.
    ///
    /// Only `approved` and `denied` are decisions. A review that timed out or was aborted
    /// says nothing about what Codex did next, and an action of a type the schema did not
    /// list cannot be described, so both are kept whole rather than guessed at.
    fn auto_review(&mut self, method: &str, params: &serde_json::Value) -> Vec<TervinEvent> {
        let action = params.get("action");
        let text = |key: &str| action.and_then(|a| a.get(key)).and_then(|v| v.as_str());
        let list = |key: &str| {
            action
                .and_then(|a| a.get(key))
                .and_then(|v| v.as_array())
                .map(|items| items.iter().filter_map(|i| i.as_str()).collect::<Vec<_>>())
                .filter(|items| !items.is_empty())
        };
        let described = match text("type") {
            Some("command") => text("command").map(String::from),
            // The program, then its argv: `argv[0]` is only the name the program is told it
            // was called by, and an execve of /bin/rm can say `echo` there.
            Some("execve") => text("program")
                .filter(|p| !p.trim().is_empty())
                .zip(list("argv"))
                .map(|(program, argv)| {
                    format!(
                        "{} with argv {}",
                        shell_words::quote(program),
                        shell_words::join(argv)
                    )
                }),
            Some("writeStdin") => Some("input to a running terminal".to_string()),
            Some("applyPatch") => list("files").map(|f| format!("a change to {}", f.join(", "))),
            Some("networkAccess") => text("target").map(|t| format!("network access to {t}")),
            Some("mcpToolCall") => text("toolName")
                .zip(text("server"))
                .map(|(tool, server)| format!("MCP tool {tool} on {server}")),
            Some("requestPermissions") => Some("wider permissions".to_string()),
            _ => None,
        }
        .filter(|d| !d.trim().is_empty());
        let allowed = match params.pointer("/review/status").and_then(|v| v.as_str()) {
            Some("approved") => Some(true),
            Some("denied") => Some(false),
            _ => None,
        };
        let (Some(action), Some(allowed)) = (described, allowed) else {
            self.unrecognised += 1;
            return vec![self.unclassified(method, &params.to_string())];
        };
        let authority = tervin_core::events::DecisionAuthority::ProviderNative;
        if allowed {
            return vec![self.event(
                format!(
                    "Allowed by Codex's auto-review: {}",
                    first_line(&action, 120)
                ),
                EventPayload::PermissionGranted {
                    request_id: None,
                    action,
                    authority,
                    scope: "decided by Codex's auto-review".to_string(),
                },
            )];
        }
        let rationale = params
            .pointer("/review/rationale")
            .and_then(|v| v.as_str())
            .filter(|r| !r.trim().is_empty())
            .map(|r| format!(": {r}"))
            .unwrap_or_else(|| ", which gave no rationale.".to_string());
        vec![self.event(
            format!(
                "Declined by Codex's auto-review: {}",
                first_line(&action, 120)
            ),
            EventPayload::PermissionDenied {
                request_id: None,
                action,
                authority,
                role: None,
                reason: Some(format!(
                    "Decided by Codex's auto-review, not by Tervin{rationale}"
                )),
            },
        )]
    }

    /// One thread item.
    ///
    /// `completed` distinguishes the two notifications: a command that has only started
    /// has no exit code yet, and reporting one would be inventing it.
    fn item(&mut self, item: Item, completed: bool) -> Vec<TervinEvent> {
        match item {
            Item::AgentMessage { text, .. } if !text.trim().is_empty() => {
                // Only on completion: Codex sends the same item started and completed, and
                // recording both would double every message in the timeline and in prompt
                // history.
                if !completed {
                    return Vec::new();
                }
                vec![self.event(
                    first_line(&text, 120),
                    EventPayload::AgentMessage {
                        text: clamp_to(&text, MAX_MESSAGE),
                        is_reasoning: false,
                        parent_tool_use_id: None,
                    },
                )]
            }

            Item::Reasoning { summary, .. } if completed => {
                let text = summary.join("\n");
                if text.trim().is_empty() {
                    return Vec::new();
                }
                vec![self.event(
                    format!("Thinking: {}", first_line(&text, 100)),
                    EventPayload::AgentMessage {
                        text: clamp(&text),
                        // Marked, which keeps it out of prompt search where it would bury
                        // what the person actually wrote.
                        is_reasoning: true,
                        parent_tool_use_id: None,
                    },
                )]
            }

            Item::Plan {
                items: Some(items), ..
            } => self.task_list(items.iter().map(|item| {
                let status = item.completed.map(|done| match done {
                    true => StepStatus::Completed,
                    false => StepStatus::Pending,
                });
                (item.text.as_str(), status)
            })),

            Item::Plan { text, .. } if completed && !text.trim().is_empty() => vec![self.event(
                format!("Plan: {}", first_line(&text, 100)),
                EventPayload::PlanProposed {
                    steps: text
                        .lines()
                        .map(str::trim)
                        .filter(|l| !l.is_empty())
                        .map(|l| PlanStep {
                            description: l.to_string(),
                            touches: Vec::new(),
                            status: None,
                        })
                        .collect(),
                    // The plan as Codex wrote it, so nothing is lost to the line split.
                    raw_text: Some(clamp(&text)),
                },
            )],

            Item::CommandExecution {
                id,
                source,
                command,
                cwd,
                status,
                exit_code,
                duration_ms,
                aggregated_output,
            } => {
                let call_id =
                    Some(id)
                        .filter(|id| !id.is_empty())
                        .map(|id| match &self.call_scope {
                            Some(scope) => format!("{scope}:{id}"),
                            None => id,
                        });
                // The command may run somewhere other than where the Thread started. Taken
                // before its own events are built, because a Block takes its directory from
                // the start event (#243), and kept for every later event.
                if let Some(cwd) = cwd {
                    if !cwd.trim().is_empty() {
                        self.cwd = cwd;
                    }
                }
                let mut out = Vec::new();
                if !completed {
                    out.push(self.event(
                        format!("$ {}", first_line(&command, 120)),
                        EventPayload::CommandStarted {
                            command: command.clone(),
                            block_id: None,
                            allowed: false,
                            call_id,
                            // The person's own command in Codex's session is theirs (#307).
                            by_person: source.as_deref() == Some("userShell"),
                        },
                    ));
                    return out;
                }

                // Codex declines a command the sandbox or the user refused. That is not a
                // failure of the command — it never ran, and the text with it is Codex's refusal
                // and not output.
                if status == CommandStatus::Declined {
                    out.push(self.event(
                        format!("$ {}: declined", first_line(&command, 100)),
                        EventPayload::PermissionDenied {
                            request_id: None,
                            action: command,
                            // Codex's own sandbox or approval policy refused it, not
                            // Tervin. Saying otherwise would credit a gate that never
                            // fired, which is the exact claim Tervin must not make.
                            authority: tervin_core::events::DecisionAuthority::ProviderNative,
                            role: None,
                            reason: Some("Codex declined to run it.".to_string()),
                        },
                    ));
                    return out;
                }

                if let Some(output) = aggregated_output.as_deref() {
                    if !output.trim().is_empty() {
                        out.push(self.event(
                            first_line(output, 120),
                            EventPayload::CommandOutput {
                                // Codex aggregates the two streams, so claiming stderr for
                                // part of it would be a guess.
                                stream: OutputStream::Stdout,
                                excerpt: clamp(output),
                                block_id: None,
                                call_id: call_id.clone(),
                            },
                        ));
                    }
                }

                // `exitCode` is nullable in Codex's own schema, so a real status is
                // reported when there is one and never fabricated when there is not.
                let reported = exit_code.is_some();
                let code = exit_code.unwrap_or(if status == CommandStatus::Failed {
                    1
                } else {
                    0
                });
                out.push(self.event(
                    format!(
                        "$ {}: {}",
                        first_line(&command, 80),
                        match exit_code {
                            Some(code) => format!("exit {code}"),
                            None if status == CommandStatus::Failed =>
                                "reported as failed (no exit status)".to_string(),
                            None => "reported as succeeded (no exit status)".to_string(),
                        }
                    ),
                    EventPayload::CommandCompleted {
                        command: command.clone(),
                        exit_code: code,
                        duration_ms: duration_ms.unwrap_or(0),
                        exit_code_reported: reported,
                        exit_observed: false,
                        block_id: None,
                        call_id,
                        refused: false,
                    },
                ));

                // Counted here, from the whole aggregated output, because this is the only
                // place that holds it: the output event above is clamped to `MAX_TEXT`, and the
                // deltas before it are trimmed chunks that do not add up to what was printed.
                // Right after its completion, which is how a handoff packet pairs the two.
                let tests = aggregated_output
                    .as_deref()
                    .and_then(|output| block_engine::parse::extract(output, &self.cwd).tests);
                if let Some(t) = tests {
                    let outcome = if t.failed > 0 || status == CommandStatus::Failed {
                        TestOutcome::Failed
                    } else {
                        TestOutcome::Passed
                    };
                    out.push(self.event(
                        match outcome {
                            TestOutcome::Passed => format!("Tests passed ({})", t.passed),
                            _ => format!("Tests failed ({} failing)", t.failed),
                        },
                        EventPayload::TestCompleted {
                            suite: command,
                            outcome,
                            passed: t.passed,
                            failed: t.failed,
                            skipped: t.skipped,
                            duration_ms,
                            block_id: None,
                        },
                    ));
                }
                out
            }

            Item::FileChange { changes, .. } if completed => changes
                .into_iter()
                .filter(|c| !c.path.trim().is_empty())
                .map(|change| {
                    let path = change.path.clone();
                    self.event(
                        format!("Changed {path}"),
                        EventPayload::FileChanged {
                            change: FileChange {
                                path,
                                kind: change.kind.into(),
                                added_lines: None,
                                removed_lines: None,
                            },
                        },
                    )
                })
                .collect(),

            Item::McpToolCall {
                server,
                tool,
                status,
                result,
            } if completed => {
                let name = format!("{server}/{tool}");
                let is_error = status == CommandStatus::Failed;
                // Only what Proofmesh's own server answered is read (#344); any other call's
                // answer stays unsaid, as it was.
                let text: String = result
                    .as_ref()
                    .and_then(|r| r["content"].as_array())
                    .into_iter()
                    .flatten()
                    .filter_map(|block| block["text"].as_str())
                    .collect();
                // Only a call Codex says completed answered anything (a declined one never ran).
                let output_summary =
                    crate::mcp::proofmesh_summary(&name, status != CommandStatus::Completed, &text)
                        .unwrap_or_default();
                vec![self.event(
                    name.clone(),
                    EventPayload::ToolCompleted {
                        tool_use_id: String::new(),
                        tool_name: name,
                        is_error,
                        output_summary,
                        duration_ms: None,
                    },
                )]
            }

            Item::WebSearch { query, .. } if completed => vec![self.event(
                format!("Searched the web: {}", first_line(&query, 90)),
                EventPayload::ToolCompleted {
                    tool_use_id: String::new(),
                    tool_name: "web_search".to_string(),
                    is_error: false,
                    output_summary: query,
                    duration_ms: None,
                },
            )],

            Item::Error { message } => vec![self.event(
                first_line(&message, 120),
                EventPayload::DiagnosticDetected {
                    diagnostic_id: tervin_core::DiagnosticId::new(),
                    severity: Severity::Error,
                    message: clamp(&message),
                    path: None,
                    line: None,
                    source: Some("codex".to_string()),
                },
            )],

            // A modelled item with nothing to say — an empty message, or a `started`
            // notification for a kind only reported on completion.
            Item::AgentMessage { .. }
            | Item::Reasoning { .. }
            | Item::Plan { .. }
            | Item::FileChange { .. }
            | Item::McpToolCall { .. }
            | Item::WebSearch { .. } => Vec::new(),

            Item::Unknown(value) => {
                let kind = value
                    .get("type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("no type")
                    .to_string();
                self.unrecognised += 1;
                vec![self.unclassified(&format!("item {kind}"), &value.to_string())]
            }
        }
    }

    /// The agent's whole task list as it now stands, or that it emptied it.
    fn task_list<'a>(
        &mut self,
        tasks: impl Iterator<Item = (&'a str, Option<StepStatus>)>,
    ) -> Vec<TervinEvent> {
        let mut listed = 0;
        let steps: Vec<PlanStep> = tasks
            .inspect(|_| listed += 1)
            .filter(|(text, _)| !text.trim().is_empty())
            .map(|(text, status)| PlanStep {
                description: text.trim().to_string(),
                touches: Vec::new(),
                status,
            })
            .collect();
        if steps.is_empty() && listed > 0 {
            return vec![self.unclassified("a task list with no words", "")];
        }
        if steps.is_empty() {
            return vec![self.event("Task list cleared", EventPayload::PlanCleared {})];
        }
        vec![self.event(
            format!("Plan, {} steps", steps.len()),
            EventPayload::PlanProposed {
                steps,
                raw_text: None,
            },
        )]
    }

    /// Kept rather than dropped, and shown as unrecognised rather than guessed at.
    fn unclassified(&mut self, kind: &str, raw: &str) -> TervinEvent {
        let event = self.event(
            format!("Unrecognised from codex: {kind}"),
            EventPayload::RuntimeUnclassified {
                source_type: format!("codex/{kind} · {}", first_line(raw, 200)),
            },
        );
        // The row shows an excerpt; the pointer is to all of it, so what Codex actually
        // sent can still be read when the excerpt is not enough to say what it was.
        let Some(raws) = self.raws.as_mut() else {
            return event;
        };
        self.raw_seq += 1;
        let pointer = format!("{}#codex-{}", self.tervin_thread, self.raw_seq);
        raws.push((pointer.clone(), raw.to_string()));
        event.with_raw(tervin_core::events::RawRef {
            kind: "codex/app-server".to_string(),
            pointer,
            byte_len: raw.len(),
            // Stored as Codex sent it; redaction is the export's job.
            redacted: false,
        })
    }
}

// ------------------------------------------------------------------ wire types

/// The `exec --json` envelope, as captured from codex-cli 0.146.0.
#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum Envelope {
    #[serde(rename = "thread.started")]
    ThreadStarted {
        #[serde(alias = "threadId")]
        thread_id: String,
    },
    #[serde(rename = "turn.started")]
    TurnStarted,
    #[serde(rename = "turn.completed")]
    TurnCompleted {
        #[serde(default)]
        usage: Option<Usage>,
    },
    #[serde(rename = "turn.failed")]
    TurnFailed {
        #[serde(default)]
        error: Option<ErrorBody>,
    },
    #[serde(rename = "item.started")]
    ItemStarted { item: Item },
    #[serde(rename = "item.updated")]
    ItemUpdated { item: serde_json::Value },
    #[serde(rename = "item.completed")]
    ItemCompleted { item: Item },
    /// A bare error line. Codex emits several while reconnecting.
    #[serde(rename = "error")]
    Error {
        #[serde(default)]
        message: String,
    },
    /// Anything else. `untagged` last, so it only catches what the variants above miss.
    #[serde(untagged)]
    Unknown(serde_json::Value),
}

#[derive(Debug, Deserialize)]
struct ErrorBody {
    #[serde(default)]
    message: String,
}

#[derive(Debug, Deserialize)]
struct Usage {
    #[serde(default, alias = "inputTokens")]
    input_tokens: Option<u64>,
    #[serde(default, alias = "outputTokens")]
    output_tokens: Option<u64>,
    #[serde(default, alias = "cachedInputTokens")]
    cached_input_tokens: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct TodoItem {
    #[serde(default)]
    text: String,
    /// `None` where the item does not say, which is not that it is still to do.
    #[serde(default)]
    completed: Option<bool>,
}

/// A thread item.
///
/// Field names come from `codex app-server generate-json-schema`. Every one carries an
/// alias for the other casing, because the app-server protocol is camelCase while the
/// `exec` envelope is snake_case and both spellings appear in the binary — so which one
/// `exec` uses is not something to guess at.
#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
enum Item {
    #[serde(rename = "agentMessage", alias = "agent_message")]
    AgentMessage {
        #[serde(default)]
        text: String,
    },
    #[serde(rename = "reasoning")]
    Reasoning {
        #[serde(default)]
        summary: Vec<String>,
    },
    #[serde(rename = "plan", alias = "todoList", alias = "todo_list")]
    Plan {
        #[serde(default)]
        text: String,
        /// `exec`'s `todo_list`: `{text, completed}` for each item, read from Codex's source.
        #[serde(default)]
        items: Option<Vec<TodoItem>>,
    },
    #[serde(rename = "commandExecution", alias = "command_execution")]
    CommandExecution {
        /// The item's id, which the app server's approval request names as `itemId`.
        #[serde(default)]
        id: String,
        /// Who started it: `agent`, or `userShell` for the person's own command.
        #[serde(default)]
        source: Option<String>,
        #[serde(default)]
        command: String,
        #[serde(default)]
        cwd: Option<String>,
        #[serde(default)]
        status: CommandStatus,
        #[serde(default, alias = "exitCode")]
        exit_code: Option<i32>,
        #[serde(default, alias = "durationMs")]
        duration_ms: Option<u64>,
        #[serde(default, alias = "aggregatedOutput")]
        aggregated_output: Option<String>,
    },
    #[serde(rename = "fileChange", alias = "file_change")]
    FileChange {
        #[serde(default)]
        changes: Vec<Change>,
    },
    #[serde(rename = "mcpToolCall", alias = "mcp_tool_call")]
    McpToolCall {
        #[serde(default)]
        server: String,
        #[serde(default)]
        tool: String,
        #[serde(default)]
        status: CommandStatus,
        /// The server's answer: `content` blocks, as MCP sends them.
        #[serde(default)]
        result: Option<serde_json::Value>,
    },
    #[serde(rename = "webSearch", alias = "web_search")]
    WebSearch {
        #[serde(default)]
        query: String,
    },
    /// Seen in the captured output: `{"id":"item_0","type":"error","message":"…"}`.
    #[serde(rename = "error")]
    Error {
        #[serde(default)]
        message: String,
    },
    #[serde(untagged)]
    Unknown(serde_json::Value),
}

#[derive(Debug, Deserialize, Default, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum CommandStatus {
    #[serde(alias = "in_progress")]
    InProgress,
    Completed,
    Failed,
    /// The sandbox or the user refused it. The command never ran, which is not the same
    /// as failing.
    Declined,
    #[serde(other)]
    #[default]
    Unknown,
}

#[derive(Debug, Deserialize)]
struct Change {
    #[serde(default)]
    path: String,
    #[serde(default, deserialize_with = "change_kind")]
    kind: ChangeKind,
}

/// `exec` writes a change's kind as a string; the app-server writes it as an object
/// tagged by `type` (`{"type":"add"}`). Both are read, because a kind that fails to parse
/// would lose the whole item and with it the file.
fn change_kind<'de, D: serde::Deserializer<'de>>(d: D) -> Result<ChangeKind, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Repr {
        Name(ChangeKind),
        Tagged {
            #[serde(rename = "type")]
            kind: ChangeKind,
        },
    }
    Ok(match Repr::deserialize(d)? {
        Repr::Name(kind) | Repr::Tagged { kind } => kind,
    })
}

#[derive(Debug, Deserialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum ChangeKind {
    Add,
    #[default]
    Update,
    Delete,
    #[serde(other)]
    Other,
}

impl From<ChangeKind> for FileChangeKind {
    fn from(kind: ChangeKind) -> Self {
        match kind {
            ChangeKind::Add => Self::Created,
            ChangeKind::Delete => Self::Deleted,
            // An unrecognised kind is reported as a modification: something changed, and
            // that much is true whatever the label.
            ChangeKind::Update | ChangeKind::Other => Self::Modified,
        }
    }
}

/// The model a `model/rerouted` notice left and the one it moved to, each named and not
/// blank. The session's model and the timeline both read the notice through this, so one
/// cannot take a notice the other kept as unclassified.
pub(crate) fn reroute(params: &serde_json::Value) -> Option<(&str, &str)> {
    let model = |key: &str| {
        params
            .get(key)
            .and_then(|v| v.as_str())
            .filter(|m| !m.trim().is_empty())
    };
    Some((model("fromModel")?, model("toModel")?))
}

fn first_line(text: &str, max: usize) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let trimmed = line.trim();
    let clipped: String = trimmed.chars().take(max).collect();
    if clipped.chars().count() < trimmed.chars().count() {
        format!("{clipped}…")
    } else {
        clipped
    }
}

fn clamp(text: &str) -> String {
    clamp_to(text, MAX_TEXT)
}

fn clamp_to(text: &str, max: usize) -> String {
    let trimmed = text.trim();
    if trimmed.len() <= max {
        return trimmed.to_string();
    }
    let mut end = max;
    while end > 0 && !trimmed.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n… truncated", &trimmed[..end])
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::Tier;

    /// The four lines `codex exec --json` actually wrote, copied from a captured run of
    /// codex-cli 0.146.0 rather than composed from the shape this parser expects.
    const REAL_THREAD_STARTED: &str =
        r#"{"type":"thread.started","thread_id":"019fc392-d9b6-7731-abd6-7e6d5804184d"}"#;
    const REAL_TURN_STARTED: &str = r#"{"type":"turn.started"}"#;
    const REAL_ERROR: &str = r#"{"type":"error","message":"Reconnecting... 2/5 (unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: wss://api.openai.com/v1/responses)"}"#;
    const REAL_ITEM_ERROR: &str = r#"{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Falling back from WebSockets to HTTPS transport."}}"#;
    const REAL_TURN_FAILED: &str =
        r#"{"type":"turn.failed","error":{"message":"unexpected status 401 Unauthorized"}}"#;

    fn normalizer() -> CodexNormalizer {
        CodexNormalizer::new(
            AgentIdentity::new("codex", "Codex", Tier::Structured),
            tervin_core::ThreadId::new(),
            "/proj",
            Some("proj".to_string()),
        )
    }

    fn started_call(events: &[TervinEvent]) -> (Option<String>, bool) {
        events
            .iter()
            .find_map(|e| match &e.payload {
                EventPayload::CommandStarted {
                    call_id, by_person, ..
                } => Some((call_id.clone(), *by_person)),
                _ => None,
            })
            .expect("no command started")
    }

    #[test]
    fn an_exec_items_id_names_one_command_however_many_turns_count_from_item_0() {
        // #303, review round 1: each `codex exec` process counts from `item_0`, so the
        // second turn's command became the first's Block and lost its Run.
        let mut n = normalizer();
        let item = |command: &str| {
            format!(
                r#"{{"type":"item.started","item":{{"id":"item_0","type":"command_execution","command":"{command}","status":"in_progress"}}}}"#
            )
        };
        n.line(REAL_THREAD_STARTED);
        n.line(REAL_TURN_STARTED);
        let first = started_call(&n.line(&item("cargo check"))).0;
        n.line(REAL_THREAD_STARTED);
        n.line(REAL_TURN_STARTED);
        let second = started_call(&n.line(&item("cargo test"))).0;
        assert!(first.is_some() && second.is_some());
        assert_ne!(first, second);
    }

    #[test]
    fn the_persons_own_command_in_codexs_session_is_theirs() {
        // #303, review round 1: `source: userShell` was discarded and the Run named Codex.
        let mut n = normalizer();
        let item = |source: &str| {
            serde_json::json!({"item": {"id": "c1", "type": "commandExecution", "source": source,
                "command": "git status", "cwd": "/proj", "processId": "7", "status": "inProgress"}})
        };
        let person = n.app_server_notification("item/started", &item("userShell"));
        assert_eq!(started_call(&person), (Some("c1".to_string()), true));
        let agent = n.app_server_notification("item/started", &item("agent"));
        assert_eq!(started_call(&agent), (Some("c1".to_string()), false));
    }

    #[test]
    fn every_event_the_normalizer_builds_names_the_thread_it_belongs_to() {
        // This type is public, so the session's own stamp does not cover it: a second
        // consumer would otherwise rebuild the orphaning with nothing failing. The two
        // ids here are the trap the original bug fell into — `codex_session` is Codex's
        // and is *also* set, which is what made the events look attributed.
        let tervin_thread = tervin_core::ThreadId::new();
        let mut n = CodexNormalizer::new(
            AgentIdentity::new("codex", "Codex", Tier::Structured),
            tervin_thread.clone(),
            "/proj",
            Some("proj".to_string()),
        );

        let mut produced = Vec::new();
        for line in [
            REAL_THREAD_STARTED,
            REAL_TURN_STARTED,
            REAL_ITEM_ERROR,
            REAL_TURN_FAILED,
        ] {
            produced.extend(n.line(line));
        }
        assert!(
            produced.len() >= 3,
            "expected events to check, got {}",
            produced.len()
        );
        for event in &produced {
            assert_eq!(
                event.thread_id.as_ref(),
                Some(&tervin_thread),
                "{} was built against no Thread",
                event.payload.kind()
            );
        }
        // And Codex's own id is the other one, still learned and still not confused.
        assert_eq!(n.session_id(), Some("019fc392-d9b6-7731-abd6-7e6d5804184d"));
    }

    fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
        events.iter().map(|e| e.payload.kind()).collect()
    }

    #[test]
    fn reads_the_real_captured_session() {
        let mut n = normalizer();

        let started = n.line(REAL_THREAD_STARTED);
        assert_eq!(kinds(&started), vec!["thread.started"]);
        // The thread id is Codex's resume handle, which is what `codex exec resume` takes.
        assert_eq!(n.session_id(), Some("019fc392-d9b6-7731-abd6-7e6d5804184d"));
        match &started[0].payload {
            EventPayload::ThreadStarted {
                tier, resume_id, ..
            } => {
                assert_eq!(*tier, Tier::Structured);
                assert_eq!(
                    resume_id.as_deref(),
                    Some("019fc392-d9b6-7731-abd6-7e6d5804184d")
                );
            }
            other => panic!("expected thread.started, got {other:?}"),
        }

        assert_eq!(kinds(&n.line(REAL_TURN_STARTED)), vec!["thread.state"]);

        // A reconnect notice is a diagnostic, not a dead Thread. Codex emits several and
        // then carries on, so failing the Thread on the first would be wrong most times.
        assert_eq!(kinds(&n.line(REAL_ERROR)), vec!["diagnostic.detected"]);
        assert_eq!(kinds(&n.line(REAL_ITEM_ERROR)), vec!["diagnostic.detected"]);

        // This one really is the end.
        let failed = n.line(REAL_TURN_FAILED);
        assert_eq!(kinds(&failed), vec!["thread.failed"]);
        match &failed[0].payload {
            EventPayload::ThreadFailed { reason, .. } => assert!(reason.contains("401")),
            other => panic!("expected thread.failed, got {other:?}"),
        }

        // Every line was understood.
        assert_eq!(n.unrecognised(), 0);
    }

    #[test]
    fn a_tracing_log_line_is_reported_rather_than_silently_dropped() {
        // Logs go to stderr, so this should not happen — but if a caller ever merges the
        // streams, the failure has to be visible rather than a Thread that did nothing.
        let mut n = normalizer();
        let events =
            n.line("2026-08-02T17:43:29.751696Z ERROR codex_api::endpoint: failed to connect");
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
        assert_eq!(n.unrecognised(), 1);
    }

    #[test]
    fn a_blank_line_is_nothing_and_is_not_counted_as_broken() {
        let mut n = normalizer();
        assert!(n.line("").is_empty());
        assert!(n.line("   \n").is_empty());
        assert_eq!(n.unrecognised(), 0);
    }

    #[test]
    fn an_agent_message_is_recorded_once_on_completion() {
        // Codex reports the same item started and completed. Recording both would double
        // every message in the timeline and in prompt history.
        let mut n = normalizer();
        let item = r#"{"item":{"id":"i1","type":"agentMessage","text":"I will run the tests."}}"#;
        let started = format!("{{\"type\":\"item.started\",{}", &item[1..]);
        let completed = format!("{{\"type\":\"item.completed\",{}", &item[1..]);

        assert!(n.line(&started).is_empty());
        let events = n.line(&completed);
        assert_eq!(kinds(&events), vec!["agent.message"]);
        match &events[0].payload {
            EventPayload::AgentMessage {
                text, is_reasoning, ..
            } => {
                assert_eq!(text, "I will run the tests.");
                assert!(!is_reasoning);
            }
            other => panic!("expected agent.message, got {other:?}"),
        }
    }

    #[test]
    fn either_casing_of_an_item_type_is_accepted() {
        // The `exec` envelope is snake_case and the app-server schema is camelCase, and
        // both spellings are present in the binary. Accepting either removes the guess.
        for spelling in ["agentMessage", "agent_message"] {
            let mut n = normalizer();
            let line = format!(
                r#"{{"type":"item.completed","item":{{"id":"i1","type":"{spelling}","text":"hello"}}}}"#
            );
            assert_eq!(kinds(&n.line(&line)), vec!["agent.message"], "{spelling}");
            assert_eq!(n.unrecognised(), 0, "{spelling}");
        }
    }

    #[test]
    fn either_casing_of_a_field_is_accepted() {
        for line in [
            r#"{"type":"item.completed","item":{"id":"i1","type":"commandExecution","command":"cargo test","cwd":"/proj","status":"completed","exitCode":0,"durationMs":1500}}"#,
            r#"{"type":"item.completed","item":{"id":"i1","type":"command_execution","command":"cargo test","cwd":"/proj","status":"completed","exit_code":0,"duration_ms":1500}}"#,
        ] {
            let mut n = normalizer();
            let events = n.line(line);
            match events.iter().find_map(|e| match &e.payload {
                EventPayload::CommandCompleted {
                    exit_code,
                    duration_ms,
                    exit_code_reported,
                    ..
                } => Some((*exit_code, *duration_ms, *exit_code_reported)),
                _ => None,
            }) {
                Some((code, duration, reported)) => {
                    assert_eq!(code, 0);
                    assert_eq!(duration, 1500);
                    assert!(reported, "a real exit code was not marked as reported");
                }
                None => panic!("no completion parsed from {line}"),
            }
        }
    }

    #[test]
    fn a_command_reports_its_exit_code_when_codex_gives_one() {
        let mut n = normalizer();
        let start = r#"{"type":"item.started","item":{"id":"c1","type":"commandExecution","command":"cargo test","cwd":"/proj/ui","status":"inProgress"}}"#;
        assert_eq!(kinds(&n.line(start)), vec!["command.started"]);
        // The command's own directory becomes the context for later events: an agent can
        // run something somewhere other than where the Thread started.
        assert_eq!(
            n.line(REAL_TURN_STARTED)[0].cwd.as_deref(),
            Some("/proj/ui")
        );

        let done = r#"{"type":"item.completed","item":{"id":"c1","type":"commandExecution","command":"cargo test","cwd":"/proj/ui","status":"failed","exitCode":101,"aggregatedOutput":"test result: FAILED. 2 failed"}}"#;
        let events = n.line(done);
        assert_eq!(kinds(&events), vec!["command.output", "command.completed"]);
        assert!(events[0].summary.contains("FAILED"));
        assert!(events[1].summary.contains("exit 101"));
    }

    #[test]
    fn a_codex_run_reports_its_tests_from_the_whole_output() {
        // The summary sits past the clamp of the output event, as it does in any long cargo run:
        // only the whole aggregated output can be counted, and it is counted once.
        let mut n = normalizer();
        n.line(r#"{"type":"item.started","item":{"id":"c1","type":"commandExecution","command":"cargo test","cwd":"/proj","status":"inProgress"}}"#);
        let delta = serde_json::json!({"itemId": "c1", "delta": "test result: ok. 3 passed; 0 failed; 0 ignored\n"});
        n.app_server_notification("item/commandExecution/outputDelta", &delta);
        let mut whole = "test a ... ok\n".repeat(MAX_TEXT / 10);
        whole.push_str("test result: ok. 3 passed; 0 failed; 0 ignored\n");
        whole.push_str("test result: FAILED. 4 passed; 1 failed; 2 ignored\n");
        let done = serde_json::json!({"type": "item.completed", "item": {
            "id": "c1", "type": "commandExecution", "command": "cargo test", "cwd": "/proj",
            "status": "failed", "exitCode": 101, "aggregatedOutput": whole}});
        let events = n.line(&done.to_string());
        assert_eq!(
            kinds(&events),
            vec!["command.output", "command.completed", "test.completed"]
        );
        match &events[2].payload {
            EventPayload::TestCompleted {
                suite,
                passed,
                failed,
                skipped,
                outcome,
                ..
            } => {
                assert_eq!(suite, "cargo test");
                assert_eq!((*passed, *failed, *skipped), (7, 1, 2));
                assert_eq!(*outcome, TestOutcome::Failed);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_command_with_no_exit_code_keeps_the_outcome_and_admits_the_gap() {
        // `exitCode` is nullable in Codex's own schema. Inventing 1 would put a number in
        // the Block that nothing reported.
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"c1","type":"commandExecution","command":"flaky","cwd":"/proj","status":"failed"}}"#;
        let events = n.line(line);

        match &events[0].payload {
            EventPayload::CommandCompleted {
                exit_code,
                exit_code_reported,
                ..
            } => {
                assert!(!exit_code_reported, "a derived code was marked as reported");
                // Still 1 on the event for callers that want a number, but flagged — the
                // Block drops it and shows the status instead.
                assert_eq!(*exit_code, 1);
            }
            other => panic!("expected command.completed, got {other:?}"),
        }
        assert!(events[0].summary.contains("no exit status"));
    }

    #[test]
    fn a_declined_command_is_a_refusal_and_not_a_failure() {
        // Codex's sandbox or approval policy refused it, so it never ran. Reporting a
        // failed command would say the opposite of what happened.
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"c1","type":"commandExecution","command":"rm -rf /","cwd":"/proj","status":"declined"}}"#;
        let events = n.line(line);

        assert_eq!(kinds(&events), vec!["permission.denied"]);
        match &events[0].payload {
            EventPayload::PermissionDenied {
                authority, action, ..
            } => {
                assert_eq!(action, "rm -rf /");
                // Credited to Codex, not to Tervin Rules — claiming Tervin's gate fired
                // when it did not would be the worst kind of wrong here.
                assert_eq!(
                    *authority,
                    tervin_core::events::DecisionAuthority::ProviderNative
                );
            }
            other => panic!("expected permission.denied, got {other:?}"),
        }
    }

    #[test]
    fn reasoning_is_marked_so_it_stays_out_of_prompt_search() {
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"r1","type":"reasoning","summary":["weighing two approaches","the second is simpler"]}}"#;
        let events = n.line(line);

        match &events[0].payload {
            EventPayload::AgentMessage {
                is_reasoning, text, ..
            } => {
                assert!(is_reasoning);
                assert!(text.contains("weighing two approaches"));
            }
            other => panic!("expected agent.message, got {other:?}"),
        }
    }

    #[test]
    fn an_app_server_file_change_with_a_tagged_kind_reaches_review() {
        // codex-cli 0.163.0's schema: `kind` is `{"type": "add"}`, not `"add"`. Read as a
        // string it would fail, and the item, and the file, would be lost.
        let mut n = normalizer();
        let params: serde_json::Value = serde_json::from_str(
            r#"{"threadId":"t","turnId":"u","item":{"id":"f1","type":"fileChange","status":"completed","changes":[{"path":"/proj/a.rs","kind":{"type":"update","move_path":null},"diff":""},{"path":"/proj/b.rs","kind":{"type":"add"},"diff":""},{"path":"/proj/c.rs","kind":{"type":"delete"},"diff":""}]}}"#,
        )
        .unwrap();
        let events = n.app_server_notification("item/completed", &params);
        let kinds: Vec<FileChangeKind> = events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::FileChanged { change } => Some(change.kind),
                _ => None,
            })
            .collect();
        assert_eq!(
            kinds,
            vec![
                FileChangeKind::Modified,
                FileChangeKind::Created,
                FileChangeKind::Deleted
            ]
        );
        assert_eq!(n.unrecognised(), 0);
    }

    #[test]
    fn an_app_server_item_maps_through_the_same_item_vocabulary() {
        let mut exec = normalizer();
        let mut app = normalizer();
        for item in [
            r#"{"id":"m","type":"agentMessage","text":"Done."}"#,
            r#"{"id":"c","type":"commandExecution","command":"cargo test","cwd":"/proj","status":"completed","exitCode":0,"durationMs":12,"aggregatedOutput":"ok"}"#,
        ] {
            let via_exec = exec.line(&format!(r#"{{"type":"item.completed","item":{item}}}"#));
            let params: serde_json::Value =
                serde_json::from_str(&format!(r#"{{"item":{item}}}"#)).unwrap();
            let via_app = app.app_server_notification("item/completed", &params);
            assert_eq!(kinds(&via_exec), kinds(&via_app), "{item}");
            assert!(!via_app.is_empty());
        }
    }

    #[test]
    fn codex_waiting_on_an_answer_is_waiting_and_any_other_status_is_not_a_row() {
        let mut n = normalizer();
        for status in [
            serde_json::json!({"type": "active", "activeFlags": ["waitingOnApproval"]}),
            serde_json::json!({"active": {"activeFlags": ["waitingOnUserInput"]}}),
        ] {
            let events = n.app_server_notification(
                "thread/status/changed",
                &serde_json::json!({"threadId": "t", "status": status}),
            );
            assert!(
                matches!(
                    events.as_slice(),
                    [TervinEvent {
                        payload: EventPayload::ThreadState {
                            state: ThreadState::WaitingForPermission
                        },
                        ..
                    }]
                ),
                "{status}"
            );
        }
        for status in [
            serde_json::json!({"type": "idle"}),
            serde_json::json!({"type": "active", "activeFlags": []}),
        ] {
            let events = n.app_server_notification(
                "thread/status/changed",
                &serde_json::json!({"threadId": "t", "status": status}),
            );
            assert!(events.is_empty(), "{status}");
        }
        assert_eq!(n.unrecognised(), 0);
    }

    #[test]
    fn a_codex_hook_run_is_one_row_that_its_completion_replaces() {
        let mut n = normalizer();
        let run = |status: &str| {
            serde_json::json!({"threadId": "t", "run": {
                "id": "h1", "eventName": "PreToolUse", "status": status,
                "sourcePath": "/home/u/.codex/hooks.json", "statusMessage": "no rm here"}})
        };
        assert!(n
            .app_server_notification("hook/started", &run("running"))
            .is_empty());
        assert_eq!(n.hook_runs()[0].outcome, "running");

        let events = n.app_server_notification("hook/completed", &run("blocked"));
        let runs = n.hook_runs();
        assert_eq!(runs.len(), 1, "{runs:?}");
        assert_eq!(runs[0].event, "PreToolUse");
        assert_eq!(runs[0].outcome, "blocked");
        assert!(!runs[0].is_tervin, "Tervin installs no hook on Codex");
        match &events[0].payload {
            EventPayload::PermissionDenied {
                authority, reason, ..
            } => {
                assert_eq!(
                    *authority,
                    tervin_core::events::DecisionAuthority::ProviderNative
                );
                let reason = reason.as_deref().unwrap();
                assert!(reason.contains("PreToolUse"), "{reason}");
                assert!(reason.contains("/home/u/.codex/hooks.json"), "{reason}");
                assert!(reason.contains("no rm here"), "{reason}");
            }
            other => panic!("a blocking hook is a refusal: {other:?}"),
        }
    }

    #[test]
    fn a_hook_notice_that_names_no_event_is_kept_rather_than_guessed_at() {
        let mut n = normalizer();
        let events =
            n.app_server_notification("hook/completed", &serde_json::json!({"run": {"id": "h"}}));
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
        assert!(n.hook_runs().is_empty());
        assert_eq!(n.unrecognised(), 1);
    }

    #[test]
    fn command_output_deltas_are_command_output() {
        let mut n = normalizer();
        let params = serde_json::json!({"threadId":"t","turnId":"u","itemId":"c","delta":"running 3 tests\n"});
        let events = n.app_server_notification("item/commandExecution/outputDelta", &params);
        assert_eq!(kinds(&events), vec!["command.output"]);
    }

    #[test]
    fn token_usage_is_tokens_and_never_money() {
        let mut n = normalizer();
        let params = serde_json::json!({"threadId":"t","turnId":"u","tokenUsage":{
            "last":{"inputTokens":10,"cachedInputTokens":0,"outputTokens":5,"reasoningOutputTokens":0,"totalTokens":15},
            "total":{"inputTokens":120,"cachedInputTokens":100,"outputTokens":30,"reasoningOutputTokens":4,"totalTokens":150}}});
        let events = n.app_server_notification("thread/tokenUsage/updated", &params);
        assert_eq!(n.tokens, Some(150));
        match &events[..] {
            [e] => match &e.payload {
                EventPayload::CostUpdated { snapshot } => {
                    // The running total, with the cached prefix taken out of input.
                    assert_eq!(snapshot.token_scope, Some(TokenScope::RunningTotal));
                    assert_eq!(snapshot.model, None);
                    assert_eq!(snapshot.input_tokens, Some(20));
                    assert_eq!(snapshot.cache_read_tokens, Some(100));
                    assert_eq!(snapshot.output_tokens, Some(30));
                    assert_eq!(snapshot.total_cost_usd, None);
                }
                other => panic!("expected cost.updated, got {other:?}"),
            },
            other => panic!("expected one event, got {other:?}"),
        }
        let empty = serde_json::json!({"threadId":"t","turnId":"u","tokenUsage":{}});
        assert!(n
            .app_server_notification("thread/tokenUsage/updated", &empty)
            .is_empty());
    }

    #[test]
    fn a_rerouted_thread_cannot_attribute_any_later_total_to_one_model() {
        let mut n = normalizer().with_app_server_cost_model(Some("gpt-5.4".into()));
        n.app_server_thread("t");
        let usage = serde_json::json!({"threadId":"t","tokenUsage":{
            "total":{"inputTokens":120,"cachedInputTokens":100,"outputTokens":30}}});
        let model = |n: &mut CodexNormalizer| {
            let events = n.app_server_notification("thread/tokenUsage/updated", &usage);
            let EventPayload::CostUpdated { snapshot } = &events[0].payload else {
                panic!("expected a cost report");
            };
            snapshot.model.clone()
        };

        assert_eq!(model(&mut n).as_deref(), Some("gpt-5.4"));
        n.app_server_notification(
            "model/rerouted",
            &serde_json::json!({"threadId":"other","fromModel":"gpt-5.4","toModel":"gpt-5-mini"}),
        );
        assert_eq!(model(&mut n).as_deref(), Some("gpt-5.4"));
        n.app_server_notification(
            "model/rerouted",
            &serde_json::json!({"threadId":"t","fromModel":"gpt-5.4","toModel":"gpt-5-mini"}),
        );
        assert_eq!(model(&mut n), None);
        n.app_server_notification(
            "model/rerouted",
            &serde_json::json!({"threadId":"t","fromModel":"gpt-5-mini","toModel":"gpt-5.4"}),
        );
        assert_eq!(model(&mut n), None);
    }

    #[test]
    fn turn_plan_updates_are_the_plan() {
        let mut n = normalizer();
        let params = serde_json::json!({"threadId":"t","turnId":"u","plan":[
            {"step":"Read the parser","status":"completed"},{"step":"Add a test","status":"pending"}]});
        let events = n.app_server_notification("turn/plan/updated", &params);
        assert_eq!(kinds(&events), vec!["plan.proposed"]);
        assert_eq!(
            statuses(&events[0]),
            [Some(StepStatus::Completed), Some(StepStatus::Pending)]
        );
        let cleared = n.app_server_notification(
            "turn/plan/updated",
            &serde_json::json!({"threadId":"t","turnId":"u","plan":[]}),
        );
        assert_eq!(kinds(&cleared), vec!["plan.cleared"]);
        let unreadable = n.app_server_notification(
            "turn/plan/updated",
            &serde_json::json!({"threadId":"t","turnId":"u","plan":[{"words":"?"}]}),
        );
        assert_eq!(kinds(&unreadable), vec!["runtime.unclassified"]);
        n.app_server_thread("mine");
        let of_another = n.app_server_notification(
            "turn/plan/updated",
            &serde_json::json!({"threadId":"sub","turnId":"u","plan":[]}),
        );
        assert_eq!(kinds(&of_another), vec!["runtime.unclassified"]);
    }

    fn statuses(event: &TervinEvent) -> Vec<Option<StepStatus>> {
        match &event.payload {
            EventPayload::PlanProposed { steps, .. } => steps.iter().map(|s| s.status).collect(),
            other => panic!("{other:?}"),
        }
    }

    /// The shape is Codex's own source, not a recorded run.
    #[test]
    fn an_exec_todo_list_says_which_items_are_done_each_time_it_changes() {
        let mut n = normalizer();
        for (kind, done) in [("item.started", false), ("item.updated", true)] {
            let events = n.line(&format!(
                r#"{{"type":"{kind}","item":{{"id":"i","type":"todo_list","items":[{{"text":"Read","completed":{done}}},{{"text":"Test","completed":false}}]}}}}"#
            ));
            let first = if done {
                StepStatus::Completed
            } else {
                StepStatus::Pending
            };
            assert_eq!(
                statuses(&events[0]),
                [Some(first), Some(StepStatus::Pending)]
            );
        }
        let unsaid = n.line(
            r#"{"type":"item.updated","item":{"id":"i","type":"todo_list","items":[{"text":"Read"}]}}"#,
        );
        assert_eq!(statuses(&unsaid[0]), [None]);
    }

    #[test]
    fn a_failed_turn_is_a_failure_and_an_interrupted_one_is_not() {
        let mut n = normalizer();
        let failed = serde_json::json!({"threadId":"t","turn":{"id":"u","status":"failed","error":{"message":"quota"},"items":[]}});
        let events = n.app_server_notification("turn/completed", &failed);
        assert_eq!(kinds(&events), vec!["thread.failed"]);
        let interrupted =
            serde_json::json!({"threadId":"t","turn":{"id":"u","status":"interrupted","items":[]}});
        let events = n.app_server_notification("turn/completed", &interrupted);
        assert_eq!(kinds(&events), vec!["thread.completed"]);
    }

    #[test]
    fn codexs_installation_notices_and_the_echoed_prompt_are_not_timeline_rows() {
        let mut n = normalizer();
        for method in [
            "item/agentMessage/delta",
            "account/rateLimits/updated",
            "mcpServer/startupStatus/updated",
            "remoteControl/status/changed",
        ] {
            assert!(
                n.app_server_notification(method, &serde_json::json!({}))
                    .is_empty(),
                "{method}"
            );
        }
        let echo = serde_json::json!({"item": {"id": "u1", "type": "userMessage", "content": []}});
        assert!(n
            .app_server_notification("item/completed", &echo)
            .is_empty());
        let warning = serde_json::json!({"message": "skill failed to load"});
        assert_eq!(
            kinds(&n.app_server_notification("warning", &warning)),
            vec!["diagnostic.detected"]
        );
        assert_eq!(n.unrecognised(), 0, "none of these is unknown");
    }

    #[test]
    fn an_unparseable_item_or_unknown_notification_is_unclassified_and_counted() {
        let mut n = normalizer();
        let unknown = n.app_server_notification("thread/somethingNew", &serde_json::json!({}));
        assert_eq!(kinds(&unknown), vec!["runtime.unclassified"]);
        let no_item = n.app_server_notification("item/completed", &serde_json::json!({}));
        assert_eq!(kinds(&no_item), vec!["runtime.unclassified"]);
        assert_eq!(n.unrecognised(), 2);
    }

    #[test]
    fn a_file_change_reaches_review() {
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"f1","type":"fileChange","status":"completed","changes":[{"path":"/proj/src/main.rs","kind":"update"},{"path":"/proj/new.rs","kind":"add"},{"path":"/proj/old.rs","kind":"delete"}]}}"#;
        let events = n.line(line);

        assert_eq!(events.len(), 3);
        let kinds: Vec<FileChangeKind> = events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::FileChanged { change } => Some(change.kind),
                _ => None,
            })
            .collect();
        assert_eq!(
            kinds,
            vec![
                FileChangeKind::Modified,
                FileChangeKind::Created,
                FileChangeKind::Deleted
            ]
        );
    }

    #[test]
    fn an_unrecognised_change_kind_is_still_reported_as_a_change() {
        // Something changed, and that much is true whatever the label. Dropping it would
        // hide a file edit from Review.
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"f1","type":"fileChange","status":"completed","changes":[{"path":"/proj/x.rs","kind":"somethingNew"}]}}"#;
        let events = n.line(line);
        assert_eq!(kinds(&events), vec!["file.changed"]);
    }

    #[test]
    fn usage_is_only_reported_when_codex_reports_it() {
        // A cost event full of zeroes reads as "this turn was free", which is a different
        // claim from "not reported".
        let mut n = normalizer();
        assert_eq!(
            kinds(&n.line(r#"{"type":"turn.completed"}"#)),
            vec!["thread.completed"]
        );

        let mut n = normalizer();
        let with_usage = r#"{"type":"turn.completed","usage":{"input_tokens":1200,"output_tokens":340,"cached_input_tokens":900}}"#;
        let events = n.line(with_usage);
        assert_eq!(kinds(&events), vec!["cost.updated", "thread.completed"]);
        match &events[0].payload {
            EventPayload::CostUpdated { snapshot } => {
                assert_eq!(snapshot.token_scope, None);
                assert_eq!(snapshot.model, None);
                assert_eq!(snapshot.input_tokens, Some(300));
                assert_eq!(snapshot.cache_read_tokens, Some(900));
                // Codex reports tokens, never money.
                assert_eq!(snapshot.total_cost_usd, None);
            }
            other => panic!("expected cost.updated, got {other:?}"),
        }
    }

    #[test]
    fn the_cached_prefix_is_not_counted_as_input_as_well() {
        // Codex's 1,200 input tokens *include* the 900 it served from cache, so a reader
        // adding `CostSnapshot`'s token fields up — which the status rail does, and which
        // `CostSnapshot` documents as safe — must arrive at the 1,540 this turn processed
        // and not at 2,440. This is the whole of the difference between the two token
        // vocabularies, and it is the adapter's job rather than the reader's.
        let mut n = normalizer();
        let events =
            n.line(r#"{"type":"turn.completed","usage":{"input_tokens":1200,"output_tokens":340,"cached_input_tokens":900}}"#);
        let EventPayload::CostUpdated { snapshot } = &events[0].payload else {
            panic!("expected cost.updated, got {:?}", events[0].payload);
        };
        let processed = snapshot.input_tokens.unwrap_or(0)
            + snapshot.output_tokens.unwrap_or(0)
            + snapshot.cache_read_tokens.unwrap_or(0)
            + snapshot.cache_write_tokens.unwrap_or(0);
        assert_eq!(processed, 1540);
        // And the timeline row says the same thing the sum does, rather than repeating
        // Codex's overlapping figures beside a corrected snapshot.
        assert_eq!(events[0].summary, "300 in, 900 cache read, 340 out");

        // No cached prefix: the input count is Codex's own, untouched.
        let mut n = normalizer();
        let events = n
            .line(r#"{"type":"turn.completed","usage":{"input_tokens":1200,"output_tokens":340}}"#);
        let EventPayload::CostUpdated { snapshot } = &events[0].payload else {
            panic!("expected cost.updated, got {:?}", events[0].payload);
        };
        assert_eq!(snapshot.input_tokens, Some(1200));
        assert_eq!(snapshot.cache_read_tokens, None);
        assert_eq!(events[0].summary, "1200 in, 340 out");
    }

    #[test]
    fn an_event_type_this_build_does_not_model_is_kept() {
        // A Codex release adding an event must not make a Thread look like it did nothing.
        let mut n = normalizer();
        let events = n.line(r#"{"type":"turn.compacted","detail":"context compacted"}"#);
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
        assert!(events[0].summary.contains("turn.compacted"));
        assert_eq!(n.unrecognised(), 1);
    }

    #[test]
    fn an_item_type_this_build_does_not_model_is_kept() {
        let mut n = normalizer();
        let line = r#"{"type":"item.completed","item":{"id":"x1","type":"imageGeneration","status":"completed"}}"#;
        let events = n.line(line);
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
        assert!(events[0].summary.contains("imageGeneration"));
    }

    #[test]
    fn over_long_text_is_truncated_visibly_at_a_character_boundary() {
        let mut n = normalizer();
        // A message past the bound of every other text is whole: a Grill's answer is one.
        let long = "x".repeat(MAX_TEXT + 1);
        let line = serde_json::json!({
            "type": "item.completed",
            "item": { "id": "i0", "type": "agentMessage", "text": long }
        });
        assert!(matches!(
            &n.line(&line.to_string())[0].payload,
            EventPayload::AgentMessage { text, .. } if *text == long
        ));

        let huge = "é".repeat(MAX_MESSAGE);
        let line = serde_json::json!({
            "type": "item.completed",
            "item": { "id": "i1", "type": "agentMessage", "text": huge }
        })
        .to_string();

        match &n.line(&line)[0].payload {
            EventPayload::AgentMessage { text, .. } => {
                assert!(text.ends_with("… truncated"));
                assert!(!text.contains('\u{FFFD}'), "cut mid-character");
            }
            other => panic!("expected agent.message, got {other:?}"),
        }
    }

    #[test]
    fn every_event_carries_the_project_and_directory() {
        // Blocks and prompt search are scoped by these, and an event without them cannot
        // be found again by project.
        let mut n = normalizer();
        let events = n.line(REAL_THREAD_STARTED);
        assert_eq!(events[0].project.as_deref(), Some("proj"));
        assert_eq!(events[0].cwd.as_deref(), Some("/proj"));
    }

    #[test]
    fn a_proofmesh_claim_codex_checked_carries_its_verdict() {
        let said = r#"{\"tool\":\"verify_claim\",\"data\":{\"verdict\":\"refuted\"}}"#;
        let summary = |server: &str, status: &str| {
            let item = format!(
                r#"{{"id":"m1","type":"mcpToolCall","server":"{server}","tool":"verify_claim","status":"{status}","arguments":{{}},"result":{{"content":[{{"type":"text","text":"{said}"}}]}}}}"#
            );
            let mut exec = normalizer();
            let mut app = normalizer();
            let via_exec = exec.line(&format!(r#"{{"type":"item.completed","item":{item}}}"#));
            let params: serde_json::Value =
                serde_json::from_str(&format!(r#"{{"item":{item}}}"#)).unwrap();
            let via_app = app.app_server_notification("item/completed", &params);
            let read = |events: Vec<TervinEvent>| {
                events.into_iter().find_map(|e| match e.payload {
                    EventPayload::ToolCompleted { output_summary, .. } => Some(output_summary),
                    _ => None,
                })
            };
            let (exec, app) = (read(via_exec), read(via_app));
            assert_eq!(exec, app);
            exec.unwrap()
        };
        assert_eq!(
            summary("proofmesh", "completed"),
            "Proofmesh verdict: refuted"
        );
        // Another server's tool of the same name, and a call that failed.
        assert_ne!(summary("other", "completed"), "Proofmesh verdict: refuted");
        assert_ne!(summary("proofmesh", "failed"), "Proofmesh verdict: refuted");
        assert_ne!(
            summary("proofmesh", "declined"),
            "Proofmesh verdict: refuted"
        );
    }
}
