//! Translating Claude Code's `stream-json` output into Tervin events.
//!
//! Kept as a pure state machine — JSON in, events out, no I/O — so it can be
//! tested against a transcript captured from the real CLI rather than against an
//! assumed schema.
//!
//! Unrecognised message types become `runtime.unclassified` and keep their raw
//! payload. Dropping them would make the timeline quietly incomplete, and
//! guessing at them would make it quietly wrong; the third option is to show that
//! something happened which Tervin does not model.

use crate::runtime::Delivery;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use tervin_core::events::{
    as_asked, split_as_asked, CostSnapshot, DecisionAuthority, FileChange, FileChangeKind,
    PlanStep, RawRef, Severity, StepStatus, TestOutcome, TokenScope,
};
use tervin_core::{
    AgentIdentity, DiagnosticId, EventPayload, Link, RiskAssessment, TervinEvent, ThreadId,
    ThreadState,
};

/// A tool call awaiting its result.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PendingTool {
    name: String,
    /// Compact human-readable rendering of the input.
    summary: String,
    /// For `Bash`, the command being run.
    command: Option<String>,
    /// For file tools, the path.
    path: Option<String>,
    /// For `Read`, the line limit the request asked for, said on the result's `file.read`.
    lines: Option<u32>,
    /// The markdown of a plan, for a `Write` into the runtime's plans directory.
    ///
    /// Carried from the request to the result rather than re-derived, because the
    /// content is on the request and the evidence the file exists is on the result.
    /// Reading the file instead would make this state machine do I/O; holding the
    /// string it was already handed costs nothing and asserts nothing early.
    plan: Option<String>,
    started_at: tervin_core::Timestamp,
    /// Whether `command.proposed` and `command.started` have been said of it.
    proposed: bool,
    started: bool,
    /// The input as the agent asked for it, which is what Tervin's hook is shown. The path, the
    /// lines and the plan above follow a rewrite; the command says there was one.
    shown: Value,
    /// What other hooks' answers say of that input (#824).
    rewrite: Option<Rewrite>,
    /// Tervin's own hook's answer on this call has been seen on the stream.
    own_answered: bool,
    /// The permission prompt was asked about it, which is after every hook has answered.
    settled: bool,
    /// Its start was said as one whose result ends it, and a rewrite then made it a background
    /// call, whose result does not.
    went_apart: bool,
    /// Which call of the session it is, for the order they opened in.
    opened: u64,
}

/// What is known of the input a call ran with, once another hook answered on it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
enum Rewrite {
    /// A hook answered and what it did cannot be read.
    Maybe,
    /// The input a hook answered with. The agent's own where the hook only repeated it.
    To(Value),
    /// Hooks answered with different inputs, or one that cannot be tied to one call. Final.
    Unclear,
}

/// See [`Normalizer::fields`] and the fields of the same names on [`PendingTool`].
struct InputFields {
    summary: String,
    command: Option<String>,
    path: Option<String>,
    lines: Option<u32>,
    plan: Option<String>,
}

/// What another `PreToolUse` hook's `hook_response` says it did to the call's input.
enum HookAnswer {
    Kept,
    /// Nothing on either stream: Tervin's own yes, or a hook that kept the input. A rewrite is in
    /// the stdout, for a command hook and for an http one (`specs/026-stack/seen.md`).
    Silent,
    Unreadable,
    Rewrote(Value),
}

/// Read a `PreToolUse` hook's answer. What a hook that is not a command puts on the stream has
/// not been seen, so a missing stdout is unreadable and not a hook that kept the input.
fn hook_answer(value: &Value) -> HookAnswer {
    let Some(stdout) = value["stdout"].as_str().map(str::trim) else {
        return HookAnswer::Unreadable;
    };
    if stdout.is_empty() {
        let explained = value["stderr"]
            .as_str()
            .is_some_and(|s| !s.trim().is_empty());
        return if explained {
            HookAnswer::Kept
        } else {
            HookAnswer::Silent
        };
    }
    match serde_json::from_str::<Value>(stdout) {
        Ok(said) if said.is_object() => match said.pointer("/hookSpecificOutput/updatedInput") {
            None | Some(Value::Null) => HookAnswer::Kept,
            Some(input) if input.is_object() => HookAnswer::Rewrote(input.clone()),
            Some(_) => HookAnswer::Unreadable,
        },
        _ => HookAnswer::Unreadable,
    }
}

/// Who may ask Tervin about a call after its line arrives, which is before it has run (#945).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Asks {
    /// Nobody: a call is said to have started when it is seen.
    Nobody,
    /// The permission prompt, for the calls the runtime wants approved.
    Prompt,
    /// The `PreToolUse` hook, for every call, and then the permission prompt.
    Hook,
}

/// What is known of one call Tervin may be asked about, by its id: the hook can ask before the
/// call's own line has been read.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Asked {
    /// Tervin was asked, so it could have stopped the call.
    asked: bool,
    /// When the last question about it was answered with a yes, or its line came where only
    /// the prompt can ask.
    allowed_at: Option<tervin_core::Timestamp>,
    /// Which yes that was, while its start may still be said. Gone once the turn is over.
    yes: Option<u64>,
    /// Nothing more is expected to ask, so it starts as soon as its line is here.
    due: bool,
}

type Report = tokio::sync::oneshot::Sender<Delivery>;

/// A refusal sent over `can_use_tool`. Its report is `None` once the call's result carried it.
#[derive(Serialize, Deserialize)]
struct Refusal {
    reason: String,
    #[serde(skip)]
    report: Option<Report>,
}

/// Normalises one Claude Code session's output stream.
///
/// Written whole for the next Tervin when this one closes and the session goes on, and that can be
/// a later build: see [`crate::hold::STATE`] before changing a field. The sets are ordered, so that
/// two builds write one alike.
#[derive(Serialize, Deserialize)]
pub struct Normalizer {
    thread_id: ThreadId,
    agent: AgentIdentity,
    cwd: String,
    project: Option<String>,
    pending_tools: HashMap<String, PendingTool>,
    asks: Asks,
    /// How many calls have opened.
    opened: u64,
    /// Calls with no result yet that Tervin was or may be asked about.
    asked: HashMap<String, Asked>,
    /// How many yeses there have been, which names each one.
    yeses: u64,
    /// How many background tasks Claude Code last said it runs.
    background: usize,
    /// Calls waiting for an answer now, and the state to return to once none is.
    held: BTreeSet<String>,
    after_hold: Option<ThreadState>,
    /// Calls the prompt may still ask about and no hook will, for the adapter to start.
    pub to_start: Vec<String>,
    /// Bash calls run in the background, whose result is the launch and not the end (#303).
    background_calls: BTreeSet<String>,
    state: ThreadState,
    /// The runtime's own session id, needed to resume.
    pub resume_id: Option<String>,
    pub model: Option<String>,
    pub runtime_version: Option<String>,
    pub tools: Vec<String>,
    pub mcp_servers: Vec<crate::runtime::McpServerState>,
    pub slash_commands: Vec<String>,
    /// The plugins `init` names, which Claude Code lists in every session (research R13).
    pub plugins: Vec<String>,
    /// The skills `init` names, as strings (spec 038 T014): what Claude Code found, not what it
    /// used.
    pub skills: Vec<String>,
    pub cost: CostSnapshot,
    /// Tokens of each message since the last `result`, by message id: the running total is
    /// only stated when a turn ends, and a turn can be long (#111). With whether a subagent
    /// sent it.
    unsettled: HashMap<String, (u64, bool)>,
    pub denials: Vec<String>,
    /// What Tervin refused over `can_use_tool`, by call id, until the call's own result says
    /// whether that is what stopped it.
    refusals: HashMap<String, Refusal>,
    /// Why Tervin's hook refused a call, by call id, until the call's own result.
    hook_refusals: HashMap<String, String>,
    /// Raw payloads to persist, keyed by the pointer referenced from events.
    #[serde(skip)]
    pub raw_sink: Vec<(String, String)>,
    /// Which account this Thread runs as, used in a sign-in message.
    account_hint: Option<String>,
    /// Where this runtime writes plan files, when the adapter could resolve it.
    ///
    /// Handed in rather than looked up, because a home directory is not JSON and
    /// this type reads nothing but JSON. See [`Normalizer::set_plans_dir`].
    plans_dir: Option<String>,
    /// The calls a running `PreToolUse` hook can be about, by its `hook_id`: those of its tool
    /// open when it started, since neither of its lines names the call.
    hook_calls: HashMap<String, Vec<String>>,
    /// Every hook run observed, for the Bridge panel.
    pub hook_runs: Vec<crate::runtime::HookRun>,
    /// The subagent currently doing the work, if the parent handed off to one.
    subagent: Option<SubagentRun>,
    /// Subagents that run detached from the call that launched them, as
    /// `tool_use_id -> subagent_type`.
    ///
    /// Populated from `task_started`, which is itself the evidence: a runtime that
    /// announces a subagent separately is one whose parent tool call returns a
    /// handle rather than a result. In the recorded session all three `Agent` calls
    /// returned within seconds while their subagents ran for seven minutes after,
    /// so for these the parent's return says nothing about whether the subagent is
    /// done and `task_notification` is the only completion that arrives.
    ///
    /// The type is carried because the completion does not repeat it, and an entry
    /// is removed when the finish is reported, so a repeat cannot report it twice.
    detached_subagents: HashMap<String, String>,
    /// One record per subagent, keyed by the id the hook calls `agent_id` and the stream
    /// calls `task_id`: the one key both carry (research R14). It is what lets the hook
    /// and the stream describe one subagent without either saying it twice.
    subagents: HashMap<String, SubagentRecord>,
    /// The last time the agent tried to stop, and the transcript it named. An attempt and
    /// not the end of a turn: another hook can keep the model working past it, so the
    /// boundary is the `result` line.
    pub stop_attempt: Option<(tervin_core::Timestamp, String)>,
    seq: u64,
    /// When the line being read was printed, for one read after the fact (#911). Every event
    /// takes it as its time.
    #[serde(skip)]
    pub printed: Option<tervin_core::Timestamp>,
}

/// One subagent as the hook and the stream together describe it (review-gate D5).
///
/// `started` is the record existing; `finished` is terminal, and nothing about a finished
/// subagent is reported again.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SubagentRecord {
    /// The id the timeline already knows it by: the stream's `tool_use_id` when the stream
    /// announced it, the hook's `agent_id` when the hook did. Every later event about it
    /// carries this one, because the Thread panel draws a live subagent per id.
    timeline_id: String,
    /// The `Agent` call that launched it, once a stream line has said.
    tool_use_id: Option<String>,
    /// The `SubagentStop` hook's input. An attempt to stop that another hook can refuse,
    /// kept for the finish's raw because it names the subagent's own transcript.
    stop: Option<Value>,
    finished: bool,
}

/// The event and the hook's command line of a `system/informational` line saying a hook
/// that timed out blocked the event, read only in the exact format recorded for it.
///
/// The whole line is read: `level`, `prevent_continuation`, a `content` of exactly two
/// lines, and the field the event carries to agree. Admitted per event only where the
/// line was recorded: `UserPromptSubmit` (research R13, R14). `PreToolUse` blocks through
/// an error tool result and writes no such line (R14), so a line naming it is a format
/// nobody has seen, and stays unclassified.
fn timed_out_block(value: &Value) -> Option<(String, String)> {
    if value.get("level")?.as_str()? != "warning"
        || !value.get("prevent_continuation")?.as_bool()?
    {
        return None;
    }
    let (head, tail) = value.get("content")?.as_str()?.split_once('\n')?;
    let event = head.strip_suffix(" operation blocked by hook:")?;
    let command = tail
        .strip_prefix('[')?
        .strip_suffix("]: timed out; blocking because onFailure is \"block\"")?;
    let agrees = match event {
        "UserPromptSubmit" => {
            value
                .pointer("/prompt_submit_outcome/no_verdict_kind")
                .and_then(Value::as_str)
                == Some("hook_timed_out")
        }
        _ => false,
    };
    (agrees && !command.contains('\n')).then(|| (event.to_string(), command.to_string()))
}

/// What is known about a running subagent, carried so its end can be reported.
///
/// A progress report never says a subagent has finished, so the end has to come from
/// somewhere else, and which somewhere depends on the runtime. A blocking parent call
/// ends when its `Task` returns, and holding the last progress report is what lets
/// that return say how much the subagent actually did. A detached one — see
/// `Normalizer::detached_subagents` — ends at its `task_notification`, which carries
/// its own accounting and needs nothing held.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SubagentRun {
    tool_use_id: String,
    subagent_type: String,
    tool_uses: u64,
    total_tokens: u64,
    elapsed_ms: u64,
}

impl Normalizer {
    /// `project` is what the launcher named, which is not always what the directory
    /// would say: a Thread in a worktree of its own works in a directory named after
    /// the Thread. See [`LaunchConfig::project_name`](crate::LaunchConfig::project_name),
    /// which is where every caller in the product gets it.
    pub fn new(
        thread_id: ThreadId,
        agent: AgentIdentity,
        cwd: impl Into<String>,
        project: Option<String>,
    ) -> Self {
        let cwd = cwd.into();
        Self {
            thread_id,
            agent,
            cwd,
            project,
            pending_tools: HashMap::new(),
            background: 0,
            asks: Asks::Nobody,
            opened: 0,
            asked: HashMap::new(),
            yeses: 0,
            held: BTreeSet::new(),
            after_hold: None,
            to_start: Vec::new(),
            background_calls: BTreeSet::new(),
            state: ThreadState::Starting,
            resume_id: None,
            model: None,
            runtime_version: None,
            tools: Vec::new(),
            mcp_servers: Vec::new(),
            slash_commands: Vec::new(),
            plugins: Vec::new(),
            skills: Vec::new(),
            cost: CostSnapshot::default(),
            unsettled: HashMap::new(),
            denials: Vec::new(),
            refusals: HashMap::new(),
            hook_refusals: HashMap::new(),
            raw_sink: Vec::new(),
            account_hint: None,
            plans_dir: None,
            hook_calls: HashMap::new(),
            hook_runs: Vec::new(),
            subagent: None,
            detached_subagents: HashMap::new(),
            subagents: HashMap::new(),
            stop_attempt: None,
            seq: 0,
            printed: None,
        }
    }

    /// Where the runtime says this Thread is working.
    ///
    /// Its own answer, from `init` and kept current, rather than the directory
    /// Tervin asked for. Every path an agent touches is relative to this.
    pub fn cwd(&self) -> &str {
        &self.cwd
    }

    pub fn state(&self) -> ThreadState {
        self.state
    }

    /// The background tasks Claude Code last listed: shell commands and subagents that go on
    /// between turns.
    pub fn background(&self) -> usize {
        self.background
    }

    fn now(&self) -> tervin_core::Timestamp {
        self.printed.unwrap_or_else(tervin_core::now)
    }

    fn event(&self, summary: impl Into<String>, payload: EventPayload) -> TervinEvent {
        let mut event = TervinEvent::new(self.agent.clone(), summary, payload)
            .with_thread(self.thread_id.clone())
            .with_location(self.project.clone(), Some(self.cwd.clone()));
        event.ts = self.printed.unwrap_or(event.ts);
        event
    }

    fn event_with_links(
        &self,
        summary: impl Into<String>,
        payload: EventPayload,
        links: Vec<Link>,
    ) -> TervinEvent {
        self.event(summary, payload).with_links(links)
    }

    /// Store a raw payload and return a reference to it.
    fn stash_raw(&mut self, value: &Value) -> RawRef {
        self.seq += 1;
        let pointer = format!("{}#{}", self.thread_id, self.seq);
        let body = value.to_string();
        let byte_len = body.len();
        self.raw_sink.push((pointer.clone(), body));
        RawRef {
            kind: "claude-code/stream-json".to_string(),
            pointer,
            byte_len,
            // Redaction happens at export, not here: the local store keeps what
            // the runtime actually said so an audit is faithful.
            redacted: false,
        }
    }

    fn transition(&mut self, next: ThreadState, out: &mut Vec<TervinEvent>) {
        // Another call being announced does not end the wait for this one's answer.
        if !self.held.is_empty() && self.state == ThreadState::WaitingForPermission {
            self.after_hold = Some(next);
            return;
        }
        if self.state != next {
            self.state = next;
            out.push(self.event(next.label(), EventPayload::ThreadState { state: next }));
        }
    }

    /// Say who may ask Tervin about a call, so none is said to have started before that.
    pub fn asked_by(&mut self, asks: Asks) {
        self.asks = asks;
    }

    /// Tervin was asked whether call `id` may run. Any earlier yes was not the last word.
    pub fn asked(&mut self, id: &str) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        let asked = self.asked.entry(id.to_string()).or_default();
        *asked = Asked {
            asked: true,
            ..Asked::default()
        };
        self.propose(id, &mut out);
        out
    }

    /// Call `id` is still waiting for its answer.
    pub fn held(&mut self, id: &str) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        if self.held.is_empty() {
            let before = self.state;
            self.transition(ThreadState::WaitingForPermission, &mut out);
            self.after_hold = Some(before);
        }
        self.held.insert(id.to_string());
        out
    }

    /// Nothing waits on an answer about call `id` any more, whatever it was.
    pub fn let_go(&mut self, id: &str) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        if self.held.remove(id) && self.held.is_empty() {
            let next = self.after_hold.take();
            // A turn that ended meanwhile is not put back to work.
            if let (Some(next), ThreadState::WaitingForPermission) = (next, self.state) {
                self.transition(next, &mut out);
            }
        }
        out
    }

    /// Tervin's answer about call `id` was yes. Not yet a start: the runtime may ask again.
    /// Returns which yes this is, for [`Self::start`].
    pub fn allowed(&mut self, id: &str) -> u64 {
        let now = tervin_core::now();
        self.yeses += 1;
        let asked = self.asked.entry(id.to_string()).or_default();
        asked.allowed_at = Some(now);
        asked.yes = Some(self.yeses);
        // How long it runs is counted from here and not from before the wait.
        if let Some(call) = self.pending_tools.get_mut(id) {
            call.started_at = now;
        }
        self.yeses
    }

    /// The turn is over, so a start not said yet is left to the call's result.
    fn turn_over(&mut self) {
        self.hook_calls.clear();
        for asked in self.asked.values_mut() {
            asked.yes = None;
            asked.due = false;
        }
    }

    /// Nothing is expected to ask about call `id` again after that `yes`. Does nothing where
    /// something has since asked, or the call or its turn is over.
    pub fn start(&mut self, id: &str, yes: u64) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        if let Some(asked) = self.asked.get_mut(id).filter(|a| a.yes == Some(yes)) {
            asked.due = true;
            self.begin(id, &mut out);
        }
        out
    }

    /// Say what started and was not said to have, for a session another Tervin left within the
    /// wait for a second question. That wait is over.
    pub fn start_allowed(&mut self) -> Vec<TervinEvent> {
        let allowed: Vec<_> = self
            .asked
            .iter()
            .filter_map(|(id, asked)| Some((id.clone(), asked.yes?)))
            .collect();
        (allowed.into_iter())
            .flat_map(|(id, yes)| self.start(&id, yes))
            .collect()
    }

    /// Whether a refusal was sent and its call's result has not come. Who waits to hear of it is in
    /// this process, so a session is not handed to the next Tervin meanwhile.
    pub fn awaits_refusal(&self) -> bool {
        self.refusals.values().any(|r| r.report.is_some())
    }

    /// Nothing more is learned of what became of a refusal that was sent.
    fn end_refusals(&mut self) {
        for (_, refusal) in self.refusals.drain() {
            if let Some(report) = refusal.report {
                let _ = report.send(Delivery::PassedOn);
            }
        }
    }

    /// Say what shell call `id` wants to run, once, and whether Tervin could stop it.
    fn propose(&mut self, id: &str, out: &mut Vec<TervinEvent>) {
        let enforceable = self.asked.get(id).is_some_and(|a| a.asked);
        let Some(call) = self.pending_tools.get_mut(id) else {
            return;
        };
        // As the agent asked for it: a rewrite is never given a risk (#824).
        let command = call.shown["command"].as_str().map(String::from);
        let Some(command) = command.filter(|_| is_shell(&call.name)) else {
            return;
        };
        if std::mem::replace(&mut call.proposed, true) {
            return;
        }
        let mut risk = rules_engine::classify(&command, &self.cwd);
        // Only a call Tervin was asked about is one it could have stopped. Saying otherwise
        // would misrepresent the gate.
        risk.enforceable = enforceable;
        out.push(self.event(
            format!("$ {}", first_line(&command, 120)),
            EventPayload::CommandProposed {
                command,
                cwd: Some(self.cwd.clone()),
                risk,
            },
        ));
    }

    /// Say shell call `id` started, once.
    fn begin(&mut self, id: &str, out: &mut Vec<TervinEvent>) {
        self.propose(id, out);
        let Some(call) = self.pending_tools.get_mut(id) else {
            return;
        };
        let Some(command) = call.command.clone().filter(|_| is_shell(&call.name)) else {
            return;
        };
        if std::mem::replace(&mut call.started, true) {
            return;
        }
        let mut started = self.event(
            format!("$ {}", named(&command, 120)),
            EventPayload::CommandStarted {
                command: command.clone(),
                block_id: None,
                allowed: false,
                call_id: (!id.is_empty() && !self.background_calls.contains(id))
                    .then(|| id.to_string()),
                by_person: false,
            },
        );
        // It is said once nothing more can ask, and it began when the last question was answered.
        started.ts = self.pending_tools[id].started_at;
        out.push(started);

        if looks_like_tests(&command) {
            self.transition(ThreadState::Testing, out);
            out.push(self.event(
                format!("Running tests: {}", named(&command, 80)),
                EventPayload::TestStarted {
                    suite: command,
                    block_id: None,
                },
            ));
        } else {
            self.transition(ThreadState::Executing, out);
        }
    }

    /// Consume one hook input Tervin's server observed and did not answer: a subagent
    /// starting or stopping, the agent stopping, or an event Tervin did not register.
    ///
    /// The same state machine as [`Normalizer::ingest`], because the hook and the stream
    /// describe the same subagents and only one place may decide what has been said about
    /// each (review-gate D5).
    pub fn hook_event(&mut self, payload: &Value) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        let text = |key: &str| {
            payload
                .get(key)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string()
        };
        let event = text("hook_event_name");
        let agent_id = text("agent_id");
        match event.as_str() {
            // Started once, by whichever of the hook and `task_started` arrives first;
            // the other only fills in the record.
            "SubagentStart" if !agent_id.is_empty() => {
                if self.subagents.contains_key(&agent_id) {
                    return out;
                }
                self.subagents.insert(
                    agent_id.clone(),
                    SubagentRecord {
                        timeline_id: agent_id.clone(),
                        tool_use_id: None,
                        stop: None,
                        finished: false,
                    },
                );
                let subagent_type = Some(text("agent_type"))
                    .filter(|t| !t.is_empty())
                    .unwrap_or_else(|| "subagent".to_string());
                let raw = self.stash_raw(payload);
                out.push(
                    self.event(
                        format!("{subagent_type} started"),
                        EventPayload::SubagentProgress {
                            tool_use_id: agent_id,
                            subagent_type,
                            description: String::new(),
                            tool_uses: 0,
                            total_tokens: 0,
                            elapsed_ms: 0,
                        },
                    )
                    .with_raw(raw),
                );
            }
            // An attempt, never a finish: kept on the record and nothing said.
            "SubagentStop" if self.subagents.contains_key(&agent_id) => {
                if let Some(record) = self.subagents.get_mut(&agent_id) {
                    record.stop = Some(payload.clone());
                }
            }
            "Stop" => {
                self.stop_attempt = Some((self.now(), text("transcript_path")));
            }
            // A stop for a subagent nothing started, a start with no key, or an event
            // Tervin did not register: kept whole, and not guessed at.
            _ => {
                let raw = self.stash_raw(payload);
                out.push(
                    self.event(
                        format!("Hook: {event}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: format!("hook/{event}"),
                        },
                    )
                    .with_raw(raw),
                );
            }
        }
        out
    }

    /// Consume one parsed JSON line.
    pub fn ingest(&mut self, value: &Value) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        let msg_type = value.get("type").and_then(Value::as_str).unwrap_or("");

        match msg_type {
            "system" => self.ingest_system(value, &mut out),
            "assistant" => self.ingest_assistant(value, &mut out),
            "user" => self.ingest_user(value, &mut out),
            "result" => self.ingest_result(value, &mut out),
            "stream_event" => {
                // Partial message deltas. Useful for live typing but too noisy
                // for a timeline, so they are not turned into events.
            }
            "rate_limit_event" => {
                if let Some(info) = value.get("rate_limit_info") {
                    let status = info
                        .get("status")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown");
                    if status != "allowed" {
                        let raw = self.stash_raw(value);
                        out.push(
                            self.event(
                                format!("Rate limit: {status}"),
                                EventPayload::RuntimeUnclassified {
                                    source_type: "rate_limit_event".to_string(),
                                },
                            )
                            .with_raw(raw),
                        );
                    }
                }
            }
            other => {
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        format!("Unrecognised runtime message: {other}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: other.to_string(),
                        },
                    )
                    .with_raw(raw),
                );
            }
        }

        out
    }

    fn ingest_system(&mut self, value: &Value, out: &mut Vec<TervinEvent>) {
        let subtype = value.get("subtype").and_then(Value::as_str).unwrap_or("");

        match subtype {
            "init" => {
                self.resume_id = value
                    .get("session_id")
                    .and_then(Value::as_str)
                    .map(String::from);
                self.model = value.get("model").and_then(Value::as_str).map(String::from);
                self.runtime_version = value
                    .get("claude_code_version")
                    .and_then(Value::as_str)
                    .map(String::from);
                if let Some(cwd) = value.get("cwd").and_then(Value::as_str) {
                    self.cwd = cwd.to_string();
                }
                self.tools = string_array(value.get("tools"));
                self.skills = string_array(value.get("skills"));
                self.plugins = value
                    .get("plugins")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| v.get("name")?.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                self.slash_commands = value
                    .get("slash_commands")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| {
                                v.as_str()
                                    .map(String::from)
                                    .or_else(|| v.get("name")?.as_str().map(String::from))
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                self.mcp_servers = value
                    .get("mcp_servers")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|v| {
                                Some(crate::runtime::McpServerState {
                                    name: v.get("name")?.as_str()?.to_string(),
                                    status: v
                                        .get("status")
                                        .and_then(Value::as_str)
                                        .unwrap_or("unknown")
                                        .to_string(),
                                })
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                self.agent.model = self.model.clone();
                self.agent.version = self.runtime_version.clone();

                if let Some(model) = &self.model {
                    self.cost.model = Some(model.clone());
                }

                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        match &self.model {
                            Some(m) => format!("Session started · {m}"),
                            None => "Session started".to_string(),
                        },
                        EventPayload::ThreadStarted {
                            tier: tervin_core::Tier::Structured,
                            task_title: None,
                            resume_id: self.resume_id.clone(),
                        },
                    )
                    .with_raw(raw),
                );
                self.transition(ThreadState::Understanding, out);
            }

            // A hook starting is not an outcome. Recording it would double every
            // hook in the timeline for no added information. What is kept is which calls it can
            // be about, since another can open before it answers.
            "hook_started" => {
                if let Some(id) = value["hook_id"].as_str() {
                    let calls = self.hooked_calls(value);
                    self.hook_calls.insert(id.to_string(), calls);
                }
            }

            "hook_response" => self.ingest_hook_response(value, out),

            // The reasoning meter. `thinking_tokens` is a running estimate and its
            // delta and nothing else — the recorded session that prompted this holds
            // 381 of them, every one with the same six keys and a top estimate of
            // 2950 — so what arrives is the measure of the reasoning and never a word
            // of it. Modelled as a count for that reason: a `reasoning.progress` is
            // how much has been produced, and only `agent.message { is_reasoning }`
            // ever carries text a reader can read.
            //
            // No `transition`. The runtime reports one of these per hundred tokens or
            // so, and a `thread.state` behind each would restate the same state
            // hundreds of times a turn while saying nothing that changed.
            "thinking_tokens" => {
                let raw = self.stash_raw(value);
                let num = |key: &str| value.get(key).and_then(Value::as_u64).unwrap_or(0);
                let estimated_tokens = num("estimated_tokens");
                let delta = num("estimated_tokens_delta");
                out.push(
                    self.event(
                        // `~` because the runtime's own field says `estimated`, and a
                        // bare number here would read as a count Tervin had made.
                        format!("Reasoning · ~{estimated_tokens} tokens"),
                        EventPayload::ReasoningProgress {
                            estimated_tokens,
                            delta,
                        },
                    )
                    .with_raw(raw),
                );
            }

            // A subagent starting, which the runtime otherwise never announces: it
            // reports progress every few seconds and nothing before the first one. So
            // the earliest a reader heard of a subagent was one already several tools
            // deep, and a subagent that finished before its first progress report was
            // never mentioned at all.
            //
            // `local_agent` only, and the guard is the point. The same subtype
            // announces a backgrounded shell command as `local_bash`, with no
            // `subagent_type` and a `tool_use_id` belonging to an ordinary `Bash`
            // call — all four in the recorded session, three agents and one shell.
            // Classifying that one would name a command an agent, and seeding
            // `self.subagent` from it would make the Bash result below report a
            // subagent finishing that never existed. It falls through to unclassified
            // with its payload kept, which is the honest answer for it.
            "task_started"
                if value.get("task_type").and_then(Value::as_str) == Some("local_agent") =>
            {
                let raw = self.stash_raw(value);
                let text = |key: &str| {
                    value
                        .get(key)
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string()
                };

                let tool_use_id = text("tool_use_id");
                let task_id = text("task_id");
                let subagent_type = {
                    let t = text("subagent_type");
                    if t.is_empty() {
                        "subagent".to_string()
                    } else {
                        t
                    }
                };
                let description = text("description");

                // The hook announced it first: the stream fills in the launching call and
                // says nothing a second time. A start replayed after the finish re-arms
                // nothing, because `finished` is terminal.
                if let Some(record) = self.subagents.get_mut(&task_id) {
                    if !record.finished {
                        record.tool_use_id = Some(tool_use_id.clone());
                        self.detached_subagents.insert(tool_use_id, subagent_type);
                    }
                    return;
                }
                if !task_id.is_empty() {
                    self.subagents.insert(
                        task_id,
                        SubagentRecord {
                            timeline_id: tool_use_id.clone(),
                            tool_use_id: Some(tool_use_id.clone()),
                            stop: None,
                            finished: false,
                        },
                    );
                }

                // Recorded as detached rather than seeded into `self.subagent`, and
                // the difference is a false claim. `self.subagent` is what the parent
                // tool's return reports finished, and on this runtime that return
                // comes within seconds of the launch: seeding it here would announce
                // "Explore finished · 0 tools · 0 tokens" while the subagent was
                // starting, and then keep reporting its progress for seven minutes.
                // The completion for these arrives as `task_notification` instead.
                self.detached_subagents
                    .insert(tool_use_id.clone(), subagent_type.clone());

                let summary = if description.is_empty() {
                    format!("{subagent_type} started")
                } else {
                    format!("{subagent_type} started · {description}")
                };
                out.push(
                    self.event(
                        summary,
                        EventPayload::SubagentProgress {
                            tool_use_id,
                            subagent_type,
                            description,
                            // Zeroes are the counts and not placeholders: the payload
                            // carries no `usage` because nothing has been done yet.
                            tool_uses: 0,
                            total_tokens: 0,
                            elapsed_ms: 0,
                        },
                    )
                    .with_raw(raw),
                );
            }

            // A subagent reporting itself. Every field the timeline needs is already
            // here — what it is, what it is doing, how much it has done — and all of
            // it used to be discarded as unclassified, which is why a Thread running
            // a subagent looked like a Thread that had stopped.
            // A report about a subagent that has finished would put it back on the Thread
            // panel as working. Kept, and not reported.
            "task_progress"
                if value
                    .get("task_id")
                    .and_then(Value::as_str)
                    .and_then(|id| self.subagents.get(id))
                    .is_some_and(|r| r.finished) =>
            {
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        format!("Runtime: {subtype}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: format!("system/{subtype}"),
                        },
                    )
                    .with_raw(raw),
                );
            }

            "task_progress" => {
                let raw = self.stash_raw(value);
                let text = |key: &str| {
                    value
                        .get(key)
                        .and_then(Value::as_str)
                        .unwrap_or_default()
                        .to_string()
                };
                let usage = value.get("usage");
                let num = |key: &str| {
                    usage
                        .and_then(|u| u.get(key))
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                };

                let tool_use_id = text("tool_use_id");
                let subagent_type = {
                    let t = text("subagent_type");
                    if t.is_empty() {
                        "subagent".to_string()
                    } else {
                        t
                    }
                };
                let description = text("description");
                let tool_uses = num("tool_uses");
                let total_tokens = num("total_tokens");
                let elapsed_ms = num("duration_ms");
                let timeline_id = match self.subagents.get_mut(&text("task_id")) {
                    Some(record) => {
                        record
                            .tool_use_id
                            .get_or_insert_with(|| tool_use_id.clone());
                        record.timeline_id.clone()
                    }
                    None => tool_use_id.clone(),
                };

                self.subagent = Some(SubagentRun {
                    tool_use_id: tool_use_id.clone(),
                    subagent_type: subagent_type.clone(),
                    tool_uses,
                    total_tokens,
                    elapsed_ms,
                });

                let summary = if description.is_empty() {
                    format!("{subagent_type} · {tool_uses} tools")
                } else {
                    format!("{subagent_type} · {description}")
                };
                out.push(
                    self.event(
                        summary,
                        EventPayload::SubagentProgress {
                            tool_use_id: timeline_id,
                            subagent_type,
                            description,
                            tool_uses,
                            total_tokens,
                            elapsed_ms,
                        },
                    )
                    .with_raw(raw),
                );
            }

            // A detached subagent finishing, which on this runtime is the only place
            // that is ever said. `subagent.finished` had been emitted zero times in
            // the whole of the recorded store, because the path that emits it waits
            // for a parent call that had already returned; the three subagents that
            // ran there each ended here instead, with the accounting on them —
            // 33 tool uses, ~120k tokens, seven minutes.
            //
            // The guard is three conditions and each excludes a wrong claim. Only a
            // `task_started` we saw makes this a subagent rather than a backgrounded
            // shell command, and it also supplies the type the notification omits.
            // Only `completed` is a finish this payload can describe: `SubagentFinished`
            // has no outcome field, so anything else would report a failure as a
            // success, and those fall through to unclassified with their payload kept.
            // And the entry is removed, so the same completion arriving twice is
            // reported once; a record already finished is refused here as well, so the
            // finish stays single whatever re-arms the entry.
            "task_notification"
                if value.get("status").and_then(Value::as_str) == Some("completed")
                    && value
                        .get("tool_use_id")
                        .and_then(Value::as_str)
                        .is_some_and(|id| self.detached_subagents.contains_key(id))
                    && !value
                        .get("task_id")
                        .and_then(Value::as_str)
                        .and_then(|id| self.subagents.get(id))
                        .is_some_and(|r| r.finished) =>
            {
                let record = value
                    .get("task_id")
                    .and_then(Value::as_str)
                    .and_then(|id| self.subagents.get_mut(id));
                let (timeline_id, stop) = match record {
                    Some(record) => {
                        record.finished = true;
                        (Some(record.timeline_id.clone()), record.stop.take())
                    }
                    None => (None, None),
                };
                // The stream's line, and beside it the subagent's own stop, which names its
                // transcript. Both verbatim.
                let raw = match stop {
                    Some(stop) => {
                        self.stash_raw(&serde_json::json!({ "line": value, "subagent_stop": stop }))
                    }
                    None => self.stash_raw(value),
                };
                #[allow(
                    clippy::expect_used,
                    reason = "both lookups are the match guard immediately above"
                )]
                let tool_use_id = value
                    .get("tool_use_id")
                    .and_then(Value::as_str)
                    .expect("checked by the guard")
                    .to_string();
                #[allow(
                    clippy::expect_used,
                    reason = "both lookups are the match guard immediately above"
                )]
                let subagent_type = self
                    .detached_subagents
                    .remove(&tool_use_id)
                    .expect("checked by the guard");

                // The notification carries its own accounting, so nothing is read back
                // from `self.subagent`: that slot holds whichever subagent last
                // reported progress, which with three running at once is usually a
                // different one.
                let usage = value.get("usage");
                let num = |key: &str| {
                    usage
                        .and_then(|u| u.get(key))
                        .and_then(Value::as_u64)
                        .unwrap_or(0)
                };
                let tool_uses = num("tool_uses");
                let total_tokens = num("total_tokens");
                let elapsed_ms = num("duration_ms");

                // The parent's slot is cleared only when it is this subagent, so the
                // parent's return cannot report this one a second time.
                if self
                    .subagent
                    .as_ref()
                    .is_some_and(|s| s.tool_use_id == tool_use_id)
                {
                    self.subagent = None;
                }

                out.push(
                    self.event(
                        format!(
                            "{subagent_type} finished · {tool_uses} tools · {total_tokens} tokens"
                        ),
                        EventPayload::SubagentFinished {
                            tool_use_id: timeline_id.unwrap_or(tool_use_id),
                            subagent_type,
                            tool_uses,
                            total_tokens,
                            elapsed_ms,
                        },
                    )
                    .with_raw(raw),
                );
            }

            // A hook that timed out under `onFailure: "block"`. The runtime blocked, and
            // this line is the only place it says so (research R13); the `cancelled`
            // `hook_response` before it keeps its own diagnostic, and the refusal is added
            // beside it rather than tied to that one run, because hooks run in parallel and
            // one hook's failure must not vanish under another's block (review-gate D9).
            "informational" => match timed_out_block(value) {
                Some((event, command)) => {
                    let reason = if command.contains(crate::claude::hooks::HOOK_FLAG) {
                        format!(
                            "Claude Code blocked {event}: Tervin's hook timed out, and \
                             onFailure is \"block\"."
                        )
                    } else {
                        format!(
                            "Claude Code blocked {event}: your `{command}` hook timed out, \
                             and onFailure is \"block\"."
                        )
                    };
                    let action = format!("{event} (a hook timed out)");
                    self.denials.push(format!("{action}: {reason}"));
                    let raw = self.stash_raw(value);
                    out.push(
                        self.event(
                            format!("{event} blocked: a hook timed out"),
                            EventPayload::PermissionDenied {
                                request_id: None,
                                action,
                                // The runtime enforced it, through a setting on the hook.
                                authority: DecisionAuthority::ProviderNative,
                                role: None,
                                reason: Some(reason),
                            },
                        )
                        .with_raw(raw),
                    );
                }
                None => {
                    let raw = self.stash_raw(value);
                    out.push(
                        self.event(
                            format!("Runtime: {subtype}"),
                            EventPayload::RuntimeUnclassified {
                                source_type: format!("system/{subtype}"),
                            },
                        )
                        .with_raw(raw),
                    );
                }
            },

            "compact_boundary" => {
                let said = value.get("compact_metadata");
                let count = |key: &str| said?.get(key)?.as_u64();
                // `post_tokens` is in the CLI (2.1.358) and not in its documentation.
                let (summary, payload) = tervin_core::events::compacted(
                    said.and_then(|m| m.get("trigger")?.as_str())
                        .map(|trigger| trigger == "auto"),
                    count("pre_tokens"),
                    count("post_tokens"),
                );
                let raw = self.stash_raw(value);
                out.push(self.event(summary, payload).with_raw(raw));
            }

            // The one `status` that is an outcome: a shortening that was asked for and failed.
            "status" if value.get("compact_result").and_then(Value::as_str) == Some("failed") => {
                let why = value
                    .get("compact_error")
                    .and_then(Value::as_str)
                    .unwrap_or("Claude Code gave no reason.");
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        "The conversation was not shortened",
                        EventPayload::DiagnosticDetected {
                            diagnostic_id: DiagnosticId::new(),
                            severity: Severity::Warning,
                            message: why.to_string(),
                            path: None,
                            line: None,
                            source: Some("claude-code/compact".to_string()),
                        },
                    )
                    .with_raw(raw),
                );
            }

            // Named here rather than left to the catch-all so a reader can see they
            // were recognised and still not modelled. Each is a restatement, not a
            // milestone, and each keeps its raw payload:
            //
            // `task_notification` — the ones the arm above did not take: a backgrounded
            // shell command's result, which is not a subagent, and any status other
            // than `completed`, which this vocabulary has no way to describe.
            // `task_updated` — a patch of `{status, end_time}` against a task id,
            // saying only what the completion already said.
            // `background_tasks_changed` — the whole task list restated. A list is a
            // state, not an event: only how many it holds is kept, for [`Self::background`].
            "status" | "task_notification" | "task_updated" | "background_tasks_changed" => {
                if let Some(tasks) = value.get("tasks").and_then(Value::as_array) {
                    self.background = tasks.len();
                }
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        format!("Runtime: {subtype}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: format!("system/{subtype}"),
                        },
                    )
                    .with_raw(raw),
                );
            }

            _ => {
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        format!("Runtime: {subtype}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: format!("system/{subtype}"),
                        },
                    )
                    .with_raw(raw),
                );
            }
        }
    }

    /// Record one of the user's own hooks running.
    ///
    /// Hooks are the most invisible part of a Claude Code setup: they run silently,
    /// and a broken one quietly degrades every session with no message anywhere. So
    /// each run is kept as session metadata, and the two cases that changed what
    /// happened get more than that:
    ///
    /// - **A hook that blocked something** becomes a real `permission.denied`,
    ///   attributed to the provider — because the user's own hook decided, not
    ///   Tervin. Using the existing vocabulary rather than inventing a
    ///   Claude-Code-specific event is what keeps the event stream provider-neutral.
    /// - **A hook that failed** becomes a diagnostic, since the session is now
    ///   running differently than the user configured and nothing else would say so.
    ///
    /// Tervin's own gate is excluded: it reports its decisions directly, and counting
    /// them here would both double them and present Tervin's work as the user's
    /// configuration.
    fn ingest_hook_response(&mut self, value: &Value, out: &mut Vec<TervinEvent>) {
        let started = value["hook_id"]
            .as_str()
            .and_then(|id| self.hook_calls.remove(id));
        let name = value
            .get("hook_name")
            .and_then(Value::as_str)
            .unwrap_or("hook")
            .to_string();
        let event_name = value
            .get("hook_event")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let exit_code = value.get("exit_code").and_then(Value::as_i64).unwrap_or(0) as i32;
        let outcome = value
            .get("outcome")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string();
        let stderr = value
            .get("stderr")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);

        // Tervin's gate identifies itself two ways, and it needs both. The runtime
        // echoes the hook's command line back only when the hook *blocked*; a hook that
        // merely failed carries nothing but its own stderr. Matching on the command line
        // alone therefore recognised the gate exactly when it worked and missed it every
        // time it broke — so Tervin reported its own failures as the user's hooks. Claude Code
        // 2.1.358 echoes no command line on a block either, so the reason Tervin just gave for a
        // call still open says whose it is.
        //
        // Tervin's client never prints an answer, so a rewrite is another hook's whatever its
        // command says.
        let answer = (event_name == "PreToolUse").then(|| hook_answer(value));
        let updated_input = match &answer {
            Some(HookAnswer::Rewrote(input)) => Some(input.clone()),
            _ => None,
        };
        let is_tervin = updated_input.is_none()
            && (value.to_string().contains(crate::claude::hooks::HOOK_FLAG)
                || stderr
                    .as_deref()
                    .is_some_and(|s| s.contains(crate::claude::hooks::HOOK_STDERR_PREFIX))
                || (exit_code == 2
                    && self.hook_refusals.values().any(|reason| {
                        !reason.trim().is_empty() && stderr.as_deref() == Some(reason.trim())
                    })));

        self.hook_runs.push(crate::runtime::HookRun {
            name: name.clone(),
            event: event_name,
            exit_code,
            outcome: outcome.clone(),
            message: stderr.clone(),
            is_tervin,
            updated_input,
        });
        let mut calls = match (&answer, started) {
            (None, _) => Vec::new(),
            (_, Some(calls)) => calls,
            (_, None) => self.hooked_calls(value),
        };
        // One that ended or was put to the prompt meanwhile had every hook's answer by then.
        calls.retain(|id| self.pending_tools.get(id).is_some_and(|c| !c.settled));

        if is_tervin {
            self.own_answer(&calls);
            // Tervin's own server sent a reply its client refused, or could not answer the
            // input as its event: a fault in the gate, which the hook list alone would
            // leave for nobody to see (review-gate D1).
            let fault = format!("{}protocol ", crate::claude::hooks::HOOK_STDERR_PREFIX);
            if let Some(message) = stderr.filter(|s| s.contains(&fault)) {
                let raw = self.stash_raw(value);
                out.push(
                    self.event(
                        format!("Tervin's `{name}` hook could not answer"),
                        EventPayload::DiagnosticDetected {
                            diagnostic_id: DiagnosticId::new(),
                            severity: Severity::Error,
                            message,
                            path: None,
                            line: None,
                            source: Some("tervin/hook".to_string()),
                        },
                    )
                    .with_raw(raw),
                );
            }
            return;
        }

        // Exit 2 is the runtime's only blocking code, and exit 0 blocks a call where the hook's
        // JSON denies it. Tervin's client prints nothing on stdout, so that is never its answer.
        let denied = (exit_code == 0 && value["hook_event"] == "PreToolUse")
            .then(|| serde_json::from_str::<Value>(value["stdout"].as_str()?).ok())
            .flatten()
            .map(|said| said["hookSpecificOutput"].clone())
            .filter(|said| said["permissionDecision"] == "deny");
        if exit_code == 2 || denied.is_some() {
            let raw = self.stash_raw(value);
            let reason = denied
                .and_then(|said| Some(said["permissionDecisionReason"].as_str()?.to_string()))
                .or_else(|| stderr.clone())
                .unwrap_or_else(|| format!("Blocked by your `{name}` hook."));
            self.denials.push(format!("{name}: {reason}"));
            out.push(
                self.event(
                    format!("Blocked by your `{name}` hook"),
                    EventPayload::PermissionDenied {
                        request_id: None,
                        action: name.clone(),
                        // The user's own hook decided. Attributing this to Tervin
                        // would claim a decision Tervin did not make.
                        authority: DecisionAuthority::ProviderNative,
                        role: None,
                        reason: Some(reason),
                    },
                )
                .with_raw(raw),
            );
            return;
        }

        // Anything else non-zero is a hook that did not work. The session is now
        // running differently than configured, and nothing else would say so.
        //
        // Whose it was is not said. A failure echoes no command line, and a Tervin hook the
        // runtime killed for its timeout leaves no stderr, so this run can be Tervin's.
        if exit_code != 0 || outcome != "success" {
            let raw = self.stash_raw(value);
            out.push(
                self.event(
                    format!("A `{name}` hook failed (exit {exit_code})"),
                    EventPayload::DiagnosticDetected {
                        diagnostic_id: DiagnosticId::new(),
                        severity: Severity::Warning,
                        message: stderr.unwrap_or_else(|| {
                            format!("`{name}` exited {exit_code} with no explanation.")
                        }),
                        path: None,
                        line: None,
                        source: Some("claude-code/hook".to_string()),
                    },
                )
                .with_raw(raw),
            );
            return;
        }
        if let Some(answer) = answer {
            self.note_answer(&name, &calls, answer, out);
        }
    }

    /// The open calls a `PreToolUse` hook line can be about: those of the tool it names.
    fn hooked_calls(&self, line: &Value) -> Vec<String> {
        if line["hook_event"] != "PreToolUse" {
            return Vec::new();
        }
        let tool = line["hook_name"]
            .as_str()
            .and_then(|name| Some(name.split_once(':')?.1));
        let mut calls: Vec<_> = self
            .pending_tools
            .iter()
            .filter(|(id, call)| {
                !id.is_empty() && !call.settled && tool.is_none_or(|tool| tool == call.name)
            })
            .collect();
        calls.sort_by_key(|(_, call)| call.opened);
        calls.into_iter().map(|(id, _)| id.clone()).collect()
    }

    /// Take one answer on `calls` as Tervin's own, if one of them still lacks it. The call opened
    /// last first: a hook that began earlier can only be about an earlier one, and needs it left.
    fn own_answer(&mut self, calls: &[String]) -> bool {
        for id in calls.iter().rev() {
            if let Some(call) = self.pending_tools.get_mut(id) {
                if !std::mem::replace(&mut call.own_answered, true) {
                    return true;
                }
            }
        }
        false
    }

    /// What a hook that is not Tervin's did to the call it answered on, one of `calls`.
    fn note_answer(
        &mut self,
        hook: &str,
        calls: &[String],
        answer: HookAnswer,
        out: &mut Vec<TervinEvent>,
    ) {
        let found = match answer {
            HookAnswer::Kept => return,
            HookAnswer::Silent => {
                // One per call, and every silent run of one tool reads the same in the list.
                let own = self.asks == Asks::Hook && self.own_answer(calls);
                if let Some(run) = self.hook_runs.last_mut().filter(|_| own) {
                    run.is_tervin = true;
                }
                return;
            }
            HookAnswer::Unreadable => Rewrite::Maybe,
            HookAnswer::Rewrote(input) if calls.len() == 1 => Rewrite::To(input),
            HookAnswer::Rewrote(_) => Rewrite::Unclear,
        };
        for id in calls {
            self.rewrite(id, hook, found.clone(), out);
        }
    }

    /// The input the permission prompt was asked about, which is the one Tervin's yes sends back:
    /// it settles what a call another hook answered on runs with.
    pub fn prompted(&mut self, id: &str, input: &Value) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        let Some(call) = self.pending_tools.get_mut(id) else {
            return out;
        };
        call.settled = true;
        let found = match &call.rewrite {
            None => return out,
            Some(Rewrite::To(to)) if to == input => return out,
            Some(Rewrite::To(_)) if *input == call.shown => Rewrite::Unclear,
            Some(_) if *input == call.shown => return out,
            Some(_) => {
                // Read as the first answer, since it stands over every one before it.
                call.rewrite = Some(Rewrite::Maybe);
                Rewrite::To(input.clone())
            }
        };
        self.rewrite(id, "PreToolUse", found, &mut out);
        out
    }

    /// Take in what is now known of call `id`'s input, and say it where it changes what was said.
    fn rewrite(&mut self, id: &str, hook: &str, found: Rewrite, out: &mut Vec<TervinEvent>) {
        let Some(call) = self.pending_tools.get(id) else {
            return;
        };
        let (tool, shown) = (call.name.clone(), call.shown.clone());
        let known = |r: &Rewrite| matches!(r, Rewrite::To(to) if *to != shown);
        let next = match (&call.rewrite, found) {
            (Some(Rewrite::Unclear), _) => return,
            (Some(Rewrite::To(before)), Rewrite::To(now)) if *before == now => return,
            (Some(Rewrite::To(_)), Rewrite::To(_)) => Rewrite::Unclear,
            // A hook that answered nothing readable does not unsay the rewrite another stated.
            (Some(before), Rewrite::Maybe) if known(before) => return,
            (_, found) => found,
        };
        let said = matches!(call.rewrite, Some(Rewrite::Maybe));
        let input = match &next {
            Rewrite::To(input) => input.clone(),
            Rewrite::Maybe | Rewrite::Unclear => shown.clone(),
        };
        let text = |fields: &InputFields| match &fields.command {
            Some(command) if is_shell(&tool) => command.clone(),
            _ => fields.summary.clone(),
        };
        let (before, after) = (self.fields(&tool, &shown), self.fields(&tool, &input));
        let (before, now) = (text(&before), text(&after));
        let runs_apart = call_key(id, &input).is_none();

        #[allow(clippy::expect_used, reason = "read at the top of this function")]
        let call = self.pending_tools.get_mut(id).expect("read just above");
        call.command = match (after.command, &next) {
            (Some(_), Rewrite::To(_)) if now == before => Some(before.clone()),
            (Some(_), Rewrite::To(_)) => Some(as_asked(&before, true)),
            (Some(_), _) => Some(as_asked(&before, false)),
            (None, _) => None,
        }
        .filter(|_| is_shell(&tool));
        call.path = after.path;
        call.lines = after.lines;
        call.plan = after.plan;
        call.rewrite = Some(next.clone());
        // The key a start was said with is the one its end has to carry.
        if call.started {
            call.went_apart = runs_apart && !self.background_calls.contains(id);
        } else if is_shell(&tool) && runs_apart {
            self.background_calls.insert(id.to_string());
        } else {
            self.background_calls.remove(id);
        }

        // The same words for both where the change is in a part they leave out, which is then
        // said as not known; a command that is the same is the same command.
        let rewritten = match &next {
            Rewrite::To(to) if *to == shown => return,
            Rewrite::To(_) if now != before => Some(now),
            Rewrite::To(_) if is_shell(&tool) => return,
            _ => None,
        };
        if rewritten.is_none() && said {
            return;
        }
        // Only the hook is shown a call before the others answer on it.
        let hooked = self.asks == Asks::Hook;
        let was = first_line(&before, 120);
        let summary = match (&rewritten, hooked) {
            (Some(now), true) => format!(
                "Tervin's hook was shown `{was}`; your `{hook}` hook rewrote it to `{}`, which \
                 Tervin's hook did not assess",
                first_line(now, 120)
            ),
            (Some(now), false) => format!(
                "The agent asked for `{was}`; your `{hook}` hook rewrote it to `{}`",
                first_line(now, 120)
            ),
            (None, true) => format!(
                "`{was}` is as shown to Tervin's hook; your `{hook}` hook answered on this call \
                 and may have rewritten it"
            ),
            (None, false) => format!(
                "`{was}` is as the agent asked for it; your `{hook}` hook answered on this call \
                 and may have rewritten it"
            ),
        };
        out.push(self.event(
            summary,
            EventPayload::ToolRewritten {
                tool_use_id: id.to_string(),
                tool_name: tool,
                hook: hook.to_string(),
                shown: before,
                rewritten,
            },
        ));
    }

    /// The parts of a call's input this state machine names it by.
    fn fields(&self, name: &str, input: &Value) -> InputFields {
        let text = |key: &str| input.get(key).and_then(Value::as_str).map(String::from);
        let path = text("file_path")
            .or_else(|| text("path"))
            .or_else(|| text("notebook_path"));
        InputFields {
            summary: summarise_tool_input(name, input, &self.cwd),
            command: text("command"),
            lines: input.get("limit").and_then(Value::as_u64).map(|n| n as u32),
            plan: path
                .as_deref()
                .filter(|_| name == "Write")
                .and_then(|p| self.plan_text(p, input)),
            path,
        }
    }

    fn ingest_assistant(&mut self, value: &Value, out: &mut Vec<TervinEvent>) {
        let message = value.get("message");
        let parent = value
            .get("parent_tool_use_id")
            .and_then(Value::as_str)
            .map(String::from);

        if let (Some(id), Some(usage)) = (
            message.and_then(|m| m.get("id")).and_then(Value::as_str),
            message.and_then(|m| m.get("usage")),
        ) {
            let tokens = [
                "input_tokens",
                "output_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
            ]
            .iter()
            .filter_map(|key| usage.get(key).and_then(Value::as_u64))
            .sum();
            self.unsettled
                .insert(id.to_string(), (tokens, parent.is_some()));
        }

        // One API call's usage, repeated on each content block of its message. The prompt
        // that call sent is how full the context is; a subagent's calls fill its own.
        if parent.is_none() {
            if let Some(usage) = message.and_then(|m| m.get("usage")) {
                let get = |k: &str| usage.get(k).and_then(Value::as_u64).unwrap_or(0);
                let used = get("input_tokens")
                    + get("cache_read_input_tokens")
                    + get("cache_creation_input_tokens");
                if used > 0 {
                    self.cost.context_used = Some(used);
                }
            }
        }

        let blocks = message
            .and_then(|m| m.get("content"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        for block in blocks {
            let kind = block.get("type").and_then(Value::as_str).unwrap_or("");
            match kind {
                "thinking" => {
                    let text = block
                        .get("thinking")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if text.trim().is_empty() {
                        continue;
                    }
                    self.transition(ThreadState::Understanding, out);
                    out.push(self.event(
                        first_line(&text, 120),
                        EventPayload::AgentMessage {
                            text,
                            is_reasoning: true,
                            parent_tool_use_id: parent.clone(),
                        },
                    ));
                }

                "text" => {
                    let text = block
                        .get("text")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if text.trim().is_empty() {
                        continue;
                    }
                    out.push(self.event(
                        first_line(&text, 120),
                        EventPayload::AgentMessage {
                            text,
                            is_reasoning: false,
                            parent_tool_use_id: parent.clone(),
                        },
                    ));
                }

                "tool_use" => self.ingest_tool_use(&block, parent.clone(), out),

                other => {
                    out.push(self.event(
                        format!("Unrecognised content block: {other}"),
                        EventPayload::RuntimeUnclassified {
                            source_type: format!("assistant/{other}"),
                        },
                    ));
                }
            }
        }
    }

    fn ingest_tool_use(
        &mut self,
        block: &Value,
        parent: Option<String>,
        out: &mut Vec<TervinEvent>,
    ) {
        let id = block
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let name = block
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("tool")
            .to_string();
        let input = block.get("input").cloned().unwrap_or(Value::Null);

        // A plan written to disk is still a plan. `ExitPlanMode` comes from a session in
        // plan mode, so a Thread launched any other way mostly proposes its plan by writing
        // the runtime's own plans directory — which is what the agent did in the session
        // this recognition was written from, three times, while `plan.proposed` stayed at
        // zero.
        //
        // `Write` only, and never `Edit`. An `Edit` puts `old_string` and `new_string`
        // on the wire and not the file, so the plan is not there to carry; an event
        // built from that would present one hunk as the whole plan, and reading the
        // file to complete it would make this state machine do I/O.
        //
        // Extracted here, where the content is, and held: the event is emitted from the
        // *result*, for the reason `patch.applied` is. This is the request, and a
        // request is not a write — Tervin's own PreToolUse gate registers matcher `"*"`
        // and can refuse a `Write`, and a disk can be full. "Plan written to …" said
        // from here is a claim about a file that may never exist, under a surface that
        // would then render markdown for it.
        let InputFields {
            summary,
            command,
            path,
            lines,
            plan,
        } = self.fields(&name, &input);

        self.opened += 1;
        self.pending_tools.insert(
            id.clone(),
            PendingTool {
                name: name.clone(),
                summary: summary.clone(),
                command: command.clone(),
                path: path.clone(),
                lines,
                plan,
                started_at: self
                    .asked
                    .get(&id)
                    .and_then(|a| a.allowed_at)
                    .unwrap_or_else(|| self.now()),
                proposed: false,
                started: false,
                shown: input.clone(),
                rewrite: None,
                own_answered: false,
                settled: false,
                went_apart: false,
                opened: self.opened,
            },
        );

        // Every tool call is recorded, then specialised below where Tervin can
        // say something more precise than "a tool ran".
        out.push(self.event(
            format!("{name}: {summary}"),
            EventPayload::ToolRequested {
                tool_use_id: id.clone(),
                tool_name: name.clone(),
                input_summary: summary.clone(),
                parent_tool_use_id: parent.clone(),
            },
        ));

        match name.as_str() {
            "Bash" | "BashOutput" => {
                if command.is_none() {
                    return;
                }
                if call_key(&id, &input).is_none() {
                    self.background_calls.insert(id.clone());
                }
                match self.asks {
                    Asks::Nobody => self.begin(&id, out),
                    Asks::Prompt if !self.asked.contains_key(&id) => {
                        self.allowed(&id);
                        self.to_start.push(id);
                    }
                    // The question, or its answer, can be here before this line.
                    _ => match self.asked.get(&id) {
                        Some(asked) if asked.due => self.begin(&id, out),
                        Some(_) => self.propose(&id, out),
                        None => {}
                    },
                }
            }

            // `file.read` waits for the result, as `patch.applied` does: a request can be
            // refused or find no file, and the code map draws this event as "read".
            "Glob" | "Grep" | "WebSearch" | "WebFetch" | "Read" | "NotebookRead" => {
                self.transition(ThreadState::Reading, out);
            }

            "Edit" | "Write" | "MultiEdit" | "NotebookEdit" => {
                self.transition(ThreadState::Editing, out);
                if let Some(p) = path {
                    let kind = if name == "Write" {
                        FileChangeKind::Created
                    } else {
                        FileChangeKind::Modified
                    };
                    out.push(self.event_with_links(
                        format!("Proposed change to {}", short_path(&p, &self.cwd)),
                        EventPayload::PatchProposed {
                            files: vec![FileChange {
                                path: p.clone(),
                                kind,
                                added_lines: None,
                                removed_lines: None,
                            }],
                            unified_diff: None,
                        },
                        vec![Link::File {
                            path: p.clone(),
                            line: None,
                        }],
                    ));
                    // A `Write` into the plans directory carries a plan as well as a
                    // patch. Both are proposals at this point and only the patch has an
                    // event for that, so the plan waits for the result — see the `plan`
                    // field above and the arm that emits it.
                }
            }

            // The agent's todo list is the closest thing it has to a plan.
            //
            // No longer the live route to `plan.proposed`, and kept for the CLIs where
            // it still is: `TodoWrite` is absent from the 77 tools this version
            // advertises. What reaches the Plan surface now is the plans-file
            // recognition above.
            "TodoWrite" => {
                let steps: Vec<PlanStep> = input
                    .get("todos")
                    .and_then(Value::as_array)
                    .map(|a| {
                        a.iter()
                            .filter_map(|t| {
                                Some(PlanStep {
                                    description: t.get("content")?.as_str()?.to_string(),
                                    touches: Vec::new(),
                                    // A subagent's list is its own and not the Thread's.
                                    status: t
                                        .get("status")
                                        .and_then(Value::as_str)
                                        .filter(|_| parent.is_none())
                                        .and_then(StepStatus::reported),
                                })
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                if !steps.is_empty() {
                    self.transition(ThreadState::Planning, out);
                    out.push(self.event(
                        format!("Plan updated · {} steps", steps.len()),
                        EventPayload::PlanProposed {
                            steps,
                            raw_text: None,
                        },
                    ));
                } else if parent.is_none()
                    && input
                        .get("todos")
                        .and_then(Value::as_array)
                        .is_some_and(Vec::is_empty)
                {
                    out.push(self.event("Task list cleared", EventPayload::PlanCleared {}));
                }
            }

            // Leaving plan mode is an explicit request for approval.
            "ExitPlanMode" => {
                let raw_text = input.get("plan").and_then(Value::as_str).map(String::from);
                let steps = raw_text
                    .as_deref()
                    .map(parse_plan_steps)
                    .unwrap_or_default();
                out.push(self.event(
                    "Plan ready for approval",
                    EventPayload::PlanProposed { steps, raw_text },
                ));
                self.transition(ThreadState::WaitingForPermission, out);
            }

            // The subagent tool, under both names it has been seen with. `Agent` is
            // what this CLI puts on the wire — all three subagent calls in the
            // recorded session were `Agent`, and their ids matched the `task_started`
            // `tool_use_id`s exactly — so the `Task` arm alone matched none of them
            // and every subagent hand-off fell to `WaitingForExternalTool`, which
            // said an external tool was in charge when a subagent was.
            "Task" | "Agent" => {
                self.transition(ThreadState::Understanding, out);
            }

            _ => {
                // An MCP tool, a plugin tool, or something new. Recorded by the
                // generic tool.requested above; Tervin says nothing more because
                // it knows nothing more.
                self.transition(ThreadState::WaitingForExternalTool, out);
            }
        }
    }

    fn ingest_user(&mut self, value: &Value, out: &mut Vec<TervinEvent>) {
        let blocks = value
            .get("message")
            .and_then(|m| m.get("content"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        // `tool_use_result` sits beside the message and carries the streams for
        // Bash calls, which the content block alone does not.
        let structured = value.get("tool_use_result");

        for block in blocks {
            if block.get("type").and_then(Value::as_str) != Some("tool_result") {
                continue;
            }
            let id = block
                .get("tool_use_id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let is_error = block
                .get("is_error")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let content = tool_result_text(&block);
            let refused_by_tervin = self.settle_refusal(&id, is_error, &content);

            out.extend(self.let_go(&id));
            // Said to have started only now where nothing said so before and the result shows it
            // ran: a call no hook asked about, or one quicker than the wait for a second
            // question. The words of Tervin's own refusal are not a status.
            self.asked.remove(&id);
            // Claude Code's own word that the input was changed, on a call no answer read above says
            // it of. One put to the prompt may have been changed by the answer Tervin sent back.
            let settled = self.pending_tools.get(&id).is_none_or(|call| call.settled);
            if !settled && result_metas(value, &id).any(|meta| meta["input_changed"] == true) {
                self.rewrite(&id, "PreToolUse", Rewrite::Maybe, out);
            }
            let said = if refused_by_tervin { "" } else { &content };
            let ran = ran(value, &id, is_error, said);
            if ran {
                self.begin(&id, out);
            }

            let pending = self.pending_tools.remove(&id);
            // Its result, its refusal and nothing about a command that ran. Nor an end for one a
            // rewrite sent to the background: its Block is closed as not known with the turn.
            let never_ran = pending
                .as_ref()
                .is_some_and(|p| p.command.is_some() && (!p.started || p.went_apart));
            let (name, summary, command, path, lines, plan, started_at) = match pending {
                Some(p) => (
                    p.name,
                    p.summary,
                    p.command,
                    p.path,
                    p.lines,
                    p.plan,
                    Some(p.started_at),
                ),
                None => (
                    "tool".to_string(),
                    String::new(),
                    None,
                    None,
                    None,
                    None,
                    None,
                ),
            };
            let duration_ms = started_at.map(|t| (self.now() - t).as_millis().max(0) as u64);

            out.push(self.event(
                format!("{name} {}", if is_error { "failed" } else { "completed" }),
                EventPayload::ToolCompleted {
                    tool_use_id: id.clone(),
                    tool_name: name.clone(),
                    is_error,
                    output_summary: tool_summary(&name, is_error, &content),
                    duration_ms,
                },
            ));

            // A blocking subagent call returning is the only signal it has finished;
            // the runtime reports progress but never completion. Said explicitly, with
            // what it cost, so the Thread visibly becomes its parent's again rather
            // than leaving a subagent that appears to still be running.
            //
            // Detached subagents are excluded, because for them this return is not the
            // end. Their launch call hands back a task handle in seconds and the work
            // runs on behind it, so reporting a finish here would say a seven-minute
            // subagent was done before its first progress report — with the progress
            // reports still arriving afterwards to contradict it.
            if !self.detached_subagents.contains_key(&id)
                && self.subagent.as_ref().is_some_and(|s| s.tool_use_id == id)
            {
                // `is_some_and` on the line above is the check, and `&mut self` means
                // nothing else can clear the field between the two lines. Taking it is
                // the point: the run is moved out so a second `Task` completion for the
                // same id cannot report the subagent finishing twice.
                #[allow(clippy::expect_used, reason = "the `is_some_and` guard is one line up")]
                let run = self.subagent.take().expect("checked just above");
                let record = self
                    .subagents
                    .values_mut()
                    .find(|r| r.tool_use_id.as_deref() == Some(id.as_str()));
                let (timeline_id, already) = match record {
                    Some(record) => (
                        record.timeline_id.clone(),
                        std::mem::replace(&mut record.finished, true),
                    ),
                    None => (run.tool_use_id.clone(), false),
                };
                if !already {
                    out.push(self.event(
                        format!(
                            "{} finished · {} tools · {} tokens",
                            run.subagent_type, run.tool_uses, run.total_tokens
                        ),
                        EventPayload::SubagentFinished {
                            tool_use_id: timeline_id,
                            subagent_type: run.subagent_type,
                            tool_uses: run.tool_uses,
                            total_tokens: run.total_tokens,
                            elapsed_ms: run.elapsed_ms,
                        },
                    ));
                }
            }

            match name.as_str() {
                "Bash" | "BashOutput" if never_ran => {
                    self.background_calls.remove(&id);
                }

                "Bash" | "BashOutput" => {
                    let cmd = command.unwrap_or_default();
                    // Keyed as its start was: none for a background call (see `call_key`).
                    let call =
                        (!self.background_calls.remove(&id) && !id.is_empty()).then(|| id.clone());
                    let stdout = structured
                        .and_then(|s| s.get("stdout"))
                        .and_then(Value::as_str)
                        .unwrap_or(&content);
                    let interrupted = structured
                        .and_then(|s| s.get("interrupted"))
                        .and_then(Value::as_bool)
                        .unwrap_or(false);

                    if !stdout.trim().is_empty() {
                        out.push(self.event(
                            first_line(stdout, 120),
                            EventPayload::CommandOutput {
                                stream: tervin_core::events::OutputStream::Stdout,
                                excerpt: truncate(stdout, 4000),
                                block_id: None,
                                call_id: call.clone(),
                            },
                        ));
                    }

                    // A refusal's text is not a status, whatever it begins with.
                    let stated = if ran { content.as_str() } else { "" };
                    let (exit_code, exit_code_reported) = exit_of(is_error, interrupted, stated);
                    out.push(self.event(
                        format!(
                            "$ {}: {}",
                            named(&cmd, 80),
                            if interrupted {
                                "interrupted".to_string()
                            } else if exit_code_reported {
                                format!("reported as failed (exit {exit_code})")
                            } else if is_error {
                                "reported as failed (exit status not reported by the runtime)"
                                    .to_string()
                            } else {
                                "reported as succeeded".to_string()
                            }
                        ),
                        EventPayload::CommandCompleted {
                            command: cmd.clone(),
                            exit_code,
                            duration_ms: duration_ms.unwrap_or(0),
                            exit_code_reported,
                            exit_observed: false,
                            block_id: None,
                            call_id: call.clone(),
                            refused: !ran,
                        },
                    ));

                    // Only a summary that parsed: a run that never printed one (it failed
                    // to compile, say) has no count, and 0/0/0 would read as one.
                    let summary = looks_like_tests(&cmd)
                        .then(|| block_engine::parse::extract(stdout, &self.cwd).tests)
                        .flatten();
                    if let Some(summary) = summary {
                        let (passed, failed, skipped) =
                            (summary.passed, summary.failed, summary.skipped);
                        let outcome = if is_error || failed > 0 {
                            TestOutcome::Failed
                        } else {
                            TestOutcome::Passed
                        };
                        out.push(self.event(
                            match outcome {
                                TestOutcome::Passed => format!("Tests passed ({passed})"),
                                _ => format!("Tests failed ({failed} failing)"),
                            },
                            EventPayload::TestCompleted {
                                suite: cmd,
                                outcome,
                                passed,
                                failed,
                                skipped,
                                duration_ms,
                                block_id: None,
                            },
                        ));
                    }

                    // Compiler and linter output in the result is worth surfacing
                    // as diagnostics regardless of what the command was.
                    for d in block_engine::parse::extract(stdout, &self.cwd).diagnostics {
                        if d.severity != Severity::Error {
                            continue;
                        }
                        let links = d
                            .path
                            .clone()
                            .map(|p| {
                                vec![Link::File {
                                    path: p,
                                    line: d.line,
                                }]
                            })
                            .unwrap_or_default();
                        out.push(self.event_with_links(
                            first_line(&d.message, 120),
                            EventPayload::DiagnosticDetected {
                                diagnostic_id: DiagnosticId::new(),
                                severity: d.severity,
                                message: d.message,
                                path: d.path,
                                line: d.line,
                                source: d.source,
                            },
                            links,
                        ));
                    }
                }

                "Read" | "NotebookRead" if !is_error => {
                    if let Some(p) = path {
                        out.push(self.event_with_links(
                            format!("Read {}", short_path(&p, &self.cwd)),
                            EventPayload::FileRead {
                                path: p.clone(),
                                lines,
                            },
                            vec![Link::File {
                                path: p,
                                line: None,
                            }],
                        ));
                    }
                }

                "Edit" | "Write" | "MultiEdit" | "NotebookEdit" if !is_error => {
                    if let Some(p) = path {
                        let kind = if name == "Write" {
                            FileChangeKind::Created
                        } else {
                            FileChangeKind::Modified
                        };
                        out.push(self.event_with_links(
                            format!("Changed {}", short_path(&p, &self.cwd)),
                            EventPayload::PatchApplied {
                                files: vec![FileChange {
                                    path: p.clone(),
                                    kind,
                                    added_lines: None,
                                    removed_lines: None,
                                }],
                                // The runtime applied this itself; Tervin observed
                                // it rather than authorising it.
                                authority: DecisionAuthority::ProviderNative,
                            },
                            vec![Link::File {
                                path: p.clone(),
                                line: None,
                            }],
                        ));

                        // The plan the request carried, said now that the write has
                        // been observed. `!is_error` is the guard on the whole arm, so
                        // a refused or failed write leaves the Plan surface as it was
                        // rather than pointing it at a file nobody created.
                        if let Some(text) = plan {
                            out.push(self.event_with_links(
                                format!("Plan written to {}", short_path(&p, &self.cwd)),
                                EventPayload::PlanProposed {
                                    // Empty on purpose. Splitting the markdown into
                                    // steps would attribute a structure to the agent
                                    // that it did not state; the Plan surface renders
                                    // `raw_text` as the agent's own prose instead.
                                    steps: Vec::new(),
                                    raw_text: Some(text),
                                },
                                vec![Link::File {
                                    path: p,
                                    line: None,
                                }],
                            ));
                            // Not `WaitingForPermission`: nothing here is gated. The
                            // file is written by the time this runs, and saying
                            // otherwise would put an approval in front of an action
                            // that already happened.
                            self.transition(ThreadState::Planning, out);
                        }
                    }
                }

                _ => {}
            }

            // A refusal reads as an error result mentioning permission.
            // Tervin's own is on the timeline already, under its own name, and a command that
            // ran can fail for want of a permission of its own.
            let shell_ran = ran && is_shell(&name);
            if is_error && !shell_ran && !refused_by_tervin && mentions_permission(&content) {
                self.denials.push(summary.clone());
                out.push(self.event(
                    format!("{name} was not permitted"),
                    EventPayload::PermissionDenied {
                        request_id: None,
                        action: summary,
                        authority: DecisionAuthority::ProviderNative,
                        role: None,
                        reason: Some(first_line(&content, 200)),
                    },
                ));
                self.transition(ThreadState::WaitingForPermission, out);
            }
        }
    }

    /// Every token this session has reported, or `None` before it has reported any.
    pub fn tokens(&self) -> Option<u64> {
        let settled = [
            self.cost.input_tokens,
            self.cost.output_tokens,
            self.cost.cache_read_tokens,
            self.cost.cache_write_tokens,
        ];
        settled
            .into_iter()
            .flatten()
            .chain(self.unsettled.values().map(|(tokens, _)| *tokens))
            .reduce(|a, b| a + b)
    }

    fn ingest_result(&mut self, value: &Value, out: &mut Vec<TervinEvent>) {
        self.turn_over();
        // A snapshot is the session's running total, which the window's last-turn figure is
        // the difference of. `modelUsage` is that total, subagents included; `usage` is this
        // turn's main thread alone. In the recorded two-turn session the second `usage` is
        // smaller than the first while `modelUsage` grows, and taking the larger of each
        // field read the second turn as adding nothing (#194).
        //
        // Marked as that total only where this result states all of it: the fallback is short of
        // subagents, and a count kept from an earlier result is that result's (#914).
        self.cost.token_scope = None;
        match value.get("modelUsage").and_then(Value::as_object) {
            Some(models) if !models.is_empty() => {
                self.unsettled.clear();
                let sum = |key: &str| {
                    models
                        .values()
                        .filter_map(|m| m.get(key).and_then(Value::as_u64))
                        .reduce(|a, b| a + b)
                };
                let cost = &mut self.cost;
                let mut stated = true;
                for (field, key) in [
                    (&mut cost.input_tokens, "inputTokens"),
                    (&mut cost.output_tokens, "outputTokens"),
                    (&mut cost.cache_read_tokens, "cacheReadInputTokens"),
                    (&mut cost.cache_write_tokens, "cacheCreationInputTokens"),
                ] {
                    match sum(key) {
                        Some(total) => *field = Some(total),
                        None => stated &= field.is_none(),
                    }
                }
                cost.token_scope = stated.then_some(TokenScope::RunningTotal);
            }
            // shortcut: without `modelUsage` the turns' own counts are added up, which leaves
            // out a subagent's tokens; upgrade if a release is seen sending `usage` alone.
            _ => {
                if let Some(usage) = value.get("usage") {
                    self.unsettled.retain(|_, (_, subagent)| *subagent);
                    let cost = &mut self.cost;
                    for (field, key) in [
                        (&mut cost.input_tokens, "input_tokens"),
                        (&mut cost.output_tokens, "output_tokens"),
                        (&mut cost.cache_read_tokens, "cache_read_input_tokens"),
                        (&mut cost.cache_write_tokens, "cache_creation_input_tokens"),
                    ] {
                        if let Some(turn) = usage.get(key).and_then(Value::as_u64) {
                            *field = Some(field.unwrap_or(0) + turn);
                        }
                    }
                }
            }
        }
        // Not the last result's where this one states none: it would read as unchanged.
        self.cost.total_cost_usd = value.get("total_cost_usd").and_then(Value::as_f64);
        if let Some(models) = value.get("modelUsage").and_then(Value::as_object) {
            if let Some((_, first)) = models.iter().next() {
                self.cost.context_window = first.get("contextWindow").and_then(Value::as_u64);
            }
        }
        out.push(self.event(
            "Usage updated",
            EventPayload::CostUpdated {
                snapshot: self.cost.clone(),
            },
        ));

        // Anything the runtime refused is reported, so a Thread that looks
        // finished cannot hide that it was blocked part-way.
        if let Some(denials) = value.get("permission_denials").and_then(Value::as_array) {
            for denial in denials {
                let call = denial.get("tool_use_id").and_then(Value::as_str);
                if call
                    .and_then(|id| self.refusals.get(id))
                    .is_some_and(|refusal| refusal.report.is_none())
                {
                    continue;
                }
                let tool = denial
                    .get("tool_name")
                    .and_then(Value::as_str)
                    .unwrap_or("tool");
                let detail = denial
                    .get("tool_input")
                    .map(|i| summarise_tool_input(tool, i, &self.cwd))
                    .unwrap_or_default();
                self.denials.push(format!("{tool}: {detail}"));
                out.push(self.event(
                    format!("{tool} was not permitted"),
                    EventPayload::PermissionDenied {
                        request_id: None,
                        action: format!("{tool}: {detail}"),
                        authority: DecisionAuthority::ProviderNative,
                        role: None,
                        reason: Some(
                            "Refused by the agent runtime's own permission system.".to_string(),
                        ),
                    },
                ));
            }
        }

        let is_error = value
            .get("is_error")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let subtype = value.get("subtype").and_then(Value::as_str).unwrap_or("");
        let duration_ms = value.get("duration_ms").and_then(Value::as_u64);
        let text = value
            .get("result")
            .and_then(Value::as_str)
            .map(String::from);

        let raw = self.stash_raw(value);
        if is_error || subtype.contains("error") {
            self.state = ThreadState::Failed;
            let detail = value
                .get("api_error_status")
                .and_then(Value::as_str)
                .or(text.as_deref())
                .unwrap_or(subtype);

            // An expired login is the most common way a working setup stops
            // working, and as a bare "Failed:" it reads as a broken Tervin. Name
            // the cause and the fix instead: nothing here is recoverable by
            // retrying, only by signing in.
            let (summary, reason, recoverable) = match self.auth_failure_hint(detail) {
                Some(hint) => (
                    format!("Sign-in needed: {detail}"),
                    format!("{detail}\n\n{hint}"),
                    Some(true),
                ),
                None => (
                    format!("Failed: {detail}"),
                    text.clone().unwrap_or_else(|| subtype.to_string()),
                    Some(subtype == "error_max_turns"),
                ),
            };

            out.push(
                self.event(
                    summary,
                    EventPayload::ThreadFailed {
                        reason,
                        recoverable,
                    },
                )
                .with_raw(raw),
            );
        } else {
            // Work is done, but if files changed a human still has to look.
            self.state = ThreadState::Completed;
            out.push(
                self.event(
                    "Completed",
                    EventPayload::ThreadCompleted {
                        result: text,
                        duration_ms,
                        cost: Some(self.cost.clone()),
                    },
                )
                .with_raw(raw),
            );
        }
    }

    /// Record the user's own turn.
    pub fn user_prompt(
        &mut self,
        text: &str,
        attachments: &[crate::runtime::Attachment],
    ) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        if !attachments.is_empty() {
            let kinds: Vec<String> = attachments.iter().map(|a| a.describe()).collect();
            out.push(self.event(
                format!("Attached {} item(s)", kinds.len()),
                EventPayload::ContextAttached {
                    description: kinds.join(", "),
                    kinds,
                },
            ));
        }
        out.push(self.event(
            first_line(text, 120),
            EventPayload::UserPrompted {
                text: text.to_string(),
                attached: None,
            },
        ));
        self.transition(ThreadState::Understanding, &mut out);
        out
    }

    /// Recognise an authentication failure and say how to fix it.
    ///
    /// This is the single most common way a working setup stops working, and as a
    /// bare "Failed: API Error: 401" it reads as a bug in Tervin. Detection is on
    /// the message text because the runtime does not give authentication its own
    /// `subtype` — so the match is deliberately narrow, and anything unrecognised
    /// keeps the plain error rather than being given advice that might be wrong.
    fn auth_failure_hint(&self, detail: &str) -> Option<String> {
        let lower = detail.to_ascii_lowercase();
        let is_auth = lower.contains("401")
            || lower.contains("oauth")
            || lower.contains("failed to authenticate")
            || lower.contains("authentication_error")
            || lower.contains("invalid api key")
            || lower.contains("invalid bearer token")
            || (lower.contains("token") && lower.contains("expired"));
        if !is_auth {
            return None;
        }

        let account = self
            .account_hint
            .clone()
            .unwrap_or_else(|| "an account Tervin could not identify".to_string());
        Some(format!(
            "This is a sign-in problem, not a Tervin failure: the agent started and \
             answered, but the credentials it used are no longer valid.\n\n\
             This Thread ran as {}.\n\n\
             Either pick a profile for the account you actually use (Settings › Agents \
             lists the ones Tervin found from your shell aliases) or sign that account \
             in by running `claude` then `/login` in a pane. Start a new Thread once it \
             succeeds.",
            account
        ))
    }

    /// The account this Thread was launched against, for a sign-in message that
    /// names the right one.
    ///
    /// Set from the launch environment rather than guessed, because with several
    /// profiles configured, "sign in again" is useless without knowing which.
    pub fn set_account_hint(&mut self, hint: Option<String>) {
        self.account_hint = hint;
    }

    /// Where this runtime writes plan files, so a write into it is recognised as
    /// a plan rather than as one more edit.
    ///
    /// Resolved by the adapter from the launch environment. Doing it here would
    /// mean reading a home directory from inside a state machine documented as
    /// JSON in, events out, and would make the recognition untestable without
    /// the machine it runs on. `None` disables the recognition entirely, which
    /// is the honest state when the directory could not be resolved.
    pub fn set_plans_dir(&mut self, dir: Option<String>) {
        self.plans_dir = dir;
    }

    /// The markdown of a plan file, when this write is one.
    ///
    /// Keyed on the directory and not on the file's name: the runtime names these
    /// files itself, from a word list, so the name carries no signal. What "in the
    /// directory" means is [`super::names_a_file_under`]'s to say.
    fn plan_text(&self, path: &str, input: &Value) -> Option<String> {
        if !super::names_a_file_under(self.plans_dir.as_deref()?, path) {
            return None;
        }
        let content = input.get("content").and_then(Value::as_str)?;
        // An empty file is a plan that has not been written yet, and showing the
        // Plan surface a blank page would replace "no plan" with a worse claim.
        (!content.trim().is_empty()).then(|| content.to_string())
    }

    /// Record an interruption requested from Tervin.
    pub fn interrupted(&mut self) -> Vec<TervinEvent> {
        self.turn_over();
        self.state = ThreadState::Interrupted;
        vec![self.event(
            "Stopped by user",
            EventPayload::ThreadFailed {
                reason: "Interrupted from Tervin.".to_string(),
                recoverable: Some(true),
            },
        )]
    }

    /// A session that was to be a copy of a conversation is not one, and was stopped.
    pub fn no_copy(&mut self, why: &str) -> Vec<TervinEvent> {
        self.turn_over();
        self.state = ThreadState::Failed;
        vec![self.event(
            "Not a copy, so it was stopped",
            EventPayload::ThreadFailed {
                reason: format!(
                    "Tervin asked Claude Code for a copy, and {why}. It was stopped.\nThe prompt \
                     you sent here may be in the original conversation."
                ),
                recoverable: Some(false),
            },
        )]
    }

    /// Claude Code was at work with Tervin's hook not in place, and was stopped.
    pub fn no_gate(&mut self) -> Vec<TervinEvent> {
        self.turn_over();
        self.state = ThreadState::Failed;
        vec![self.event(
            "Stopped: Tervin's checks were not loaded",
            EventPayload::ThreadFailed {
                reason: "Claude Code started without Tervin's hook, so nothing would have checked \
                         what it runs, and Tervin stopped it. Look for `disableAllHooks` in its \
                         settings. If it is not there, Claude Code did not accept the settings \
                         file Tervin gave it."
                    .into(),
                recoverable: Some(false),
            },
        )]
    }

    /// Record that the process ended without a result message.
    pub fn disconnected(&mut self, detail: &str) -> Vec<TervinEvent> {
        self.end_refusals();
        self.held.clear();
        // What a call no hook asked about wanted to run, which nothing else will say now.
        let mut out = Vec::new();
        let unsaid: Vec<String> = self.pending_tools.keys().cloned().collect();
        for id in unsaid {
            self.propose(&id, &mut out);
        }
        // Nothing starts after this, whatever was waiting to.
        self.asked.clear();
        self.pending_tools.clear();
        if self.state.is_terminal() {
            return out;
        }
        self.state = ThreadState::Disconnected;
        out.push(self.event(
            "Agent process ended unexpectedly",
            EventPayload::ThreadFailed {
                reason: detail.to_string(),
                recoverable: Some(true),
            },
        ));
        out
    }

    /// What held the agent is gone and nothing saw the agent end, so nothing says that it did.
    pub fn lost(&mut self) -> Vec<TervinEvent> {
        self.end_refusals();
        self.turn_over();
        self.state = ThreadState::Disconnected;
        let state = self.state;
        vec![self.event(crate::hold::LOST, EventPayload::ThreadState { state })]
    }

    /// Record that Tervin ended the process, by a person's press or on its way out. Never
    /// `disconnected`: "unexpectedly" over somebody's own End Thread is false.
    pub fn ended(&mut self, detail: &str) -> Vec<TervinEvent> {
        let mut events = self.disconnected(detail);
        let last = events.last_mut();
        if let Some(event) = last.filter(|e| e.kind() == "thread.failed") {
            self.state = ThreadState::Interrupted;
            event.summary = "Ended from Tervin".to_string();
        }
        events
    }

    /// A permission decision Tervin itself made, when the runtime asked.
    pub fn tervin_decision(
        &mut self,
        tool: &str,
        allowed: bool,
        reason: &str,
        role: Option<String>,
    ) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        if allowed {
            out.push(self.event(
                format!("{tool} approved"),
                EventPayload::PermissionGranted {
                    request_id: None,
                    action: tool.to_string(),
                    authority: DecisionAuthority::Tervin,
                    scope: reason.to_string(),
                },
            ));
        } else {
            out.push(self.event(
                format!("{tool} denied"),
                EventPayload::PermissionDenied {
                    request_id: None,
                    action: tool.to_string(),
                    authority: DecisionAuthority::Tervin,
                    role,
                    reason: Some(reason.to_string()),
                },
            ));
        }
        out
    }

    /// Wait for call `id`'s result to say whether Tervin's refusal of it is what stopped it: a
    /// hook of the person's own may have answered the runtime first (#201).
    pub fn await_refusal(&mut self, id: String, reason: String, report: Report) {
        let report = Some(report);
        self.refusals.insert(id, Refusal { reason, report });
    }

    /// Tervin's hook refused call `id`, which the call's result may or may not carry. Apart from
    /// a refusal over `can_use_tool`, whose sender waits to hear of its own.
    pub fn refused(&mut self, id: &str, reason: String) {
        self.hook_refusals.insert(id.to_string(), reason);
    }

    /// Forget a refusal that could not be written, which reports it as unheard.
    pub fn forget_refusal(&mut self, id: &str) {
        self.refusals.remove(id);
    }

    /// Whether call `id` ended with Tervin's refusal, as its result carries it.
    fn settle_refusal(&mut self, id: &str, is_error: bool, content: &str) -> bool {
        let hook = self.hook_refusals.remove(id);
        if let Some(reason) = hook.filter(|_| !self.refusals.contains_key(id)) {
            let report = None;
            self.refusals
                .insert(id.to_string(), Refusal { reason, report });
        }
        let Some(refusal) = self.refusals.get_mut(id) else {
            return false;
        };
        // Every result contains a blank reason, so one proves nothing.
        let stopped =
            is_error && !refusal.reason.trim().is_empty() && content.contains(&refusal.reason);
        if let Some(report) = refusal.report.take() {
            let _ = report.send(if stopped {
                Delivery::Stopped
            } else {
                Delivery::PassedOn
            });
        }
        if !stopped {
            self.refusals.remove(id);
        }
        stopped
    }

    /// Mark that a plan was approved and work may continue.
    pub fn plan_approved(&mut self) -> Vec<TervinEvent> {
        let mut out = vec![self.event(
            "Plan approved",
            EventPayload::PlanApproved {
                authority: DecisionAuthority::Tervin,
            },
        )];
        self.transition(ThreadState::Executing, &mut out);
        out
    }

    /// A risk assessment for an action Tervin observed but could not gate.
    pub fn observed_risk(&self, command: &str) -> RiskAssessment {
        let mut risk = rules_engine::classify(command, &self.cwd);
        risk.enforceable = false;
        risk
    }
}

// ---------------------------------------------------------------- helpers

fn string_array(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// A compact, human-readable rendering of a tool's arguments.
///
/// Never a raw JSON dump in the common cases: a timeline row has to be scannable.
/// A one-line rendering of a tool's arguments.
///
/// `cwd` is the Thread's working directory, so file paths read as they do inside
/// the project. Pass an empty string where there is no directory to relate them
/// to; the path is then shown in full, which is the honest fallback.
pub fn summarise_tool_input(name: &str, input: &Value, cwd: &str) -> String {
    let s = |k: &str| input.get(k).and_then(Value::as_str);

    match name {
        "Bash" | "BashOutput" => s("command").map(|c| first_line(c, 160).to_string()),
        "Read" | "Write" | "Edit" | "MultiEdit" | "NotebookEdit" | "NotebookRead" => s("file_path")
            .or(s("notebook_path"))
            .map(|p| short_path(p, cwd)),
        "Glob" => s("pattern").map(String::from),
        "Grep" => s("pattern").map(|p| format!("/{p}/")),
        "WebFetch" | "WebSearch" => s("url").or(s("query")).map(String::from),
        // Both names the subagent tool has been seen under, for the reason the state
        // machine's arm carries both: this CLI sends `Agent`, and under `Task` alone
        // every hand-off row fell to the fallback and printed the first 160 bytes of
        // the subagent's prompt where a one-line description belongs.
        "Task" | "Agent" => s("description").map(String::from),
        "TodoWrite" => input
            .get("todos")
            .and_then(Value::as_array)
            .map(|a| format!("{} items", a.len())),
        _ => None,
    }
    .unwrap_or_else(|| {
        // Unknown tool: show something bounded rather than nothing.
        let compact = input.to_string();
        if compact == "null" {
            String::new()
        } else {
            truncate(&compact, 160)
        }
    })
}

/// Extract text from a `tool_result` block, which may be a string or blocks.
fn tool_result_text(block: &Value) -> String {
    match block.get("content") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|i| i.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// A finished tool call's one line. A call to Proofmesh's own server says what it answered (#344).
fn tool_summary(tool: &str, is_error: bool, content: &str) -> String {
    crate::mcp::proofmesh_summary(tool, is_error, content)
        .unwrap_or_else(|| crate::mcp::not_proofmeshs(first_line(content, 200)))
}

/// The id a shell call's Block is kept by, or none where its result is not its end: a
/// background call's result says it launched, and pairing that with its Block would
/// record a command as finished that is still running (#303).
pub(crate) fn call_key(id: &str, input: &Value) -> Option<String> {
    let background = input.get("run_in_background").and_then(Value::as_bool) == Some(true);
    (!id.is_empty() && !background).then(|| id.to_string())
}

/// Whether a tool result says its call ran (#303), by the host's own evidence.
///
/// A command that ran and failed can have an error for its result and no streams, as a refusal
/// has (2.1.355). What tells it apart is the status its text begins with: that the call was
/// allowed says only that it might run (#948, #950).
pub(crate) fn ran(line: &Value, id: &str, is_error: bool, content: &str) -> bool {
    let streams = line
        .get("tool_use_result")
        .or_else(|| line.get("toolUseResult"))
        .is_some_and(Value::is_object);
    !marked_not_run(line, id) && (!is_error || streams || stated_status(content).is_some())
}

/// The status Claude Code states for a command that failed: the first line of its error's text,
/// and nothing else on it, as a refusal's own words could begin the same. 0 is not a failure.
fn stated_status(content: &str) -> Option<i32> {
    let status = content.lines().next()?.strip_prefix("Exit code ")?;
    let status: std::num::NonZeroU8 = status.trim_end().parse().ok()?;
    Some(status.get().into())
}

/// A finished command's exit code, and whether Claude Code stated it. It states one for a
/// command that failed; any other is Tervin's own, from the success flag, and is not shown.
pub(crate) fn exit_of(is_error: bool, interrupted: bool, content: &str) -> (i32, bool) {
    match stated_status(content).filter(|_| is_error) {
        _ if interrupted => (130, false),
        Some(code) => (code, true),
        None => (is_error.into(), false),
    }
}

/// What a result line says of call `id` beside its content.
fn result_metas<'a>(line: &'a Value, id: &'a str) -> impl Iterator<Item = &'a Value> {
    let metas = line["tool_result_meta"].as_array().into_iter().flatten();
    metas.filter(move |meta| meta["id"] == id)
}

/// Whether the host itself marks call `id` as one it did not run (`non_execution_kind`, or a
/// `reject` decision).
fn marked_not_run(line: &Value, id: &str) -> bool {
    let reject = Value::from("reject");
    let marked = result_metas(line, id).any(|meta| {
        meta.get("non_execution_kind").is_some_and(|k| !k.is_null())
            || meta.pointer("/permission_decision/decision") == Some(&reject)
    });
    let denial = line.get("toolDenialKind").is_some_and(|k| !k.is_null())
        || line.pointer("/permissionDecision/decision") == Some(&reject);
    marked || denial
}

/// The first line of a command, cut to `max`, with the words that say it may not be what ran.
fn named(command: &str, max: usize) -> String {
    let (command, words) = split_as_asked(command);
    format!("{}{words}", first_line(command, max))
}

fn is_shell(tool: &str) -> bool {
    matches!(tool, "Bash" | "BashOutput")
}

fn mentions_permission(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("permission")
        || lower.contains("not allowed")
        || lower.contains("denied")
        || lower.contains("requires approval")
}

/// Whether a command is running tests, so the Thread can say "Testing".
pub fn looks_like_tests(command: &str) -> bool {
    let lower = command.to_ascii_lowercase();
    const MARKERS: [&str; 12] = [
        "cargo test",
        "cargo nextest",
        "npm test",
        "npm run test",
        "pnpm test",
        "yarn test",
        "jest",
        "vitest",
        "pytest",
        "go test",
        "mvn test",
        "gradle test",
    ];
    MARKERS.iter().any(|m| lower.contains(m))
}

/// Split a plan's markdown into steps, one per bullet or numbered line.
fn parse_plan_steps(text: &str) -> Vec<PlanStep> {
    text.lines()
        .map(str::trim)
        .filter_map(|line| {
            let stripped = line
                .strip_prefix("- ")
                .or_else(|| line.strip_prefix("* "))
                .or_else(|| {
                    line.split_once(". ")
                        .and_then(|(n, rest)| n.chars().all(|c| c.is_ascii_digit()).then_some(rest))
                })?;
            let step = stripped.trim();
            (!step.is_empty()).then(|| PlanStep {
                description: step.to_string(),
                touches: Vec::new(),
                status: None,
            })
        })
        .collect()
}

fn first_line(text: &str, max: usize) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    truncate(line.trim(), max)
}

fn truncate(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    let cut: String = text.chars().take(max).collect();
    format!("{cut}…")
}

/// Shorten a path for display, keeping the last two components.
/// A path as it reads inside the project, rather than its last two segments.
///
/// Taking the last two regardless of depth made one project look like several:
/// a real session showed `src/inventory.py` beside `tervin-testbed/README.md`,
/// which are a nested file and a root file in the same repository. The second is
/// wearing the name of the directory that contains the whole project, so nothing
/// about the pair says they are neighbours.
///
/// Relative to the Thread's working directory when the path is inside it, which is
/// how anyone reading a diff or a stack trace expects to see it. Outside it, the
/// path is left absolute — that is genuinely news, and shortening it would hide the
/// one case worth noticing.
fn short_path(path: impl AsRef<str>, cwd: &str) -> String {
    let path = path.as_ref();
    if !cwd.is_empty() {
        let base = cwd.trim_end_matches('/');
        if let Some(rest) = path.strip_prefix(base).and_then(|r| r.strip_prefix('/')) {
            // The file it names, as the single-slash spelling of it reads: `/work//report.txt`
            // is `report.txt`, and kept as `/report.txt` it was a rule's `Read /report.txt`
            // (#504). Not past a `..`, which a link can take anywhere, so a path holding one
            // reads as it always did.
            let parts: Vec<&str> = rest.split('/').filter(|p| !p.is_empty()).collect();
            if parts.contains(&"..") {
                return rest.to_string();
            }
            if !parts.is_empty() {
                return parts.join("/");
            }
        }
    }
    path.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::Tier;

    fn normalizer() -> Normalizer {
        // No project named, so the directory answers — which is what a caller outside
        // the app gets, and what every one of these tests was written against.
        let cwd = "/Users/dev/proj";
        Normalizer::new(
            ThreadId::new(),
            AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
            cwd,
            crate::LaunchConfig::new(ThreadId::new(), cwd).project_name(),
        )
    }

    #[test]
    fn a_call_the_host_did_not_run_completes_as_refused() {
        // #303, review round 1 on fix-ledger-3: the captured refusals carry no permission
        // wording, so the text heuristic read them as commands that ran and failed.
        let mut checked = 0;
        for text in [
            include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl"),
            include_str!("../../tests/fixtures/claude-stream/tool-deferred.jsonl"),
        ] {
            let lines: Vec<Value> = text
                .lines()
                .filter_map(|l| serde_json::from_str(l).ok())
                .collect();
            let not_run: Vec<String> = lines
                .iter()
                .filter_map(|l| l.get("tool_result_meta")?.as_array().cloned())
                .flatten()
                .filter(|m| m.get("non_execution_kind").is_some())
                .filter_map(|m| m.get("id")?.as_str().map(String::from))
                .collect();
            let mut n = normalizer();
            for line in &lines {
                for event in n.ingest(line) {
                    if let EventPayload::CommandCompleted {
                        call_id: Some(call),
                        refused,
                        ..
                    } = &event.payload
                    {
                        if not_run.contains(call) {
                            assert!(refused, "{call} was completed as run");
                            checked += 1;
                        }
                    }
                }
            }
        }
        assert!(checked >= 3, "only {checked} refusals were seen");
    }

    fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
        events.iter().map(|e| e.kind()).collect()
    }

    /// The transcript captured from the real CLI, so these tests are pinned to
    /// observed behaviour rather than an assumed schema.
    fn fixture() -> Vec<Value> {
        include_str!("../../tests/fixtures/claude_stream_sample.jsonl")
            .lines()
            .filter(|l| !l.trim().is_empty())
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    #[test]
    fn normalises_a_real_captured_session() {
        let mut n = normalizer();
        let mut all = Vec::new();
        for msg in fixture() {
            all.extend(n.ingest(&msg));
        }

        let seen = kinds(&all);
        for expected in [
            "thread.started",
            "tool.requested",
            "command.proposed",
            "command.started",
            "tool.completed",
            "command.completed",
            "agent.message",
            "cost.updated",
            "thread.completed",
        ] {
            assert!(seen.contains(&expected), "missing {expected} in {seen:?}");
        }

        assert_eq!(n.state(), ThreadState::Completed);
        assert_eq!(n.model.as_deref(), Some("claude-sonnet-5"));
        assert_eq!(n.runtime_version.as_deref(), Some("2.1.220"));
        assert!(n.resume_id.is_some(), "resume id must be captured");
        assert!(n.cost.total_cost_usd.unwrap_or(0.0) > 0.0);
        assert!(!n.tools.is_empty());
        assert!(!n.mcp_servers.is_empty());
    }

    #[test]
    fn a_second_turn_in_a_recorded_session_adds_its_tokens_to_the_running_total() {
        // #194, on the session T001b recorded from Claude Code 2.1.325: two `result`s in one
        // process, the second for the turn a finished background subagent started. Its
        // `usage` (304 out, 19180 cache read) is that turn's alone and smaller than the
        // first's, while `modelUsage` and `total_cost_usd` grow. A snapshot that kept the
        // largest value seen read the second turn as adding nothing, and the window's
        // last-turn figure, the difference of two snapshots, as 0.
        let mut n = normalizer();
        let snapshots: Vec<CostSnapshot> =
            include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl")
                .lines()
                .filter_map(|l| serde_json::from_str::<Value>(l).ok())
                .flat_map(|line| n.ingest(&line))
                .filter_map(|e| match e.payload {
                    EventPayload::CostUpdated { snapshot } => Some(snapshot),
                    _ => None,
                })
                .collect();
        let tokens = |s: &CostSnapshot| {
            [
                s.input_tokens,
                s.output_tokens,
                s.cache_read_tokens,
                s.cache_write_tokens,
            ]
        };
        assert_eq!(snapshots.len(), 2, "one report per recorded result");
        assert_eq!(snapshots[1].token_scope, Some(TokenScope::RunningTotal));
        // The session's running totals as `modelUsage` states them, subagents included.
        assert_eq!(
            tokens(&snapshots[0]),
            [Some(8), Some(1458), Some(47041), Some(17974)]
        );
        assert_eq!(
            tokens(&snapshots[1]),
            [Some(14), Some(2127), Some(76165), Some(20216)]
        );
        let total = |s: &CostSnapshot| tokens(s).iter().map(|t| t.unwrap()).sum::<u64>();
        assert_eq!(
            total(&snapshots[1]) - total(&snapshots[0]),
            32041,
            "the second turn's tokens are not the difference of the two reports"
        );
        // What a Task's limit counts is that same total, once per call, and nothing of a
        // turn already in it (#111).
        assert_eq!(n.tokens(), Some(total(&snapshots[1])));
        let call = |id: &str, out: u64| {
            serde_json::json!({"type": "assistant", "message": {"id": id, "content": [],
                "usage": {"input_tokens": 2, "cache_read_input_tokens": 100, "output_tokens": out}}})
        };
        for line in [call("a", 1), call("a", 1), call("b", 3)] {
            n.ingest(&line);
        }
        assert_eq!(n.tokens(), Some(total(&snapshots[1]) + 103 + 105));
        // A result with the main thread's count alone settles none of a subagent's.
        let mut subagents = call("c", 7);
        subagents["parent_tool_use_id"] = "toolu_1".into();
        n.ingest(&subagents);
        n.ingest(&serde_json::json!({"type": "result", "modelUsage": {},
            "usage": {"input_tokens": 4, "output_tokens": 4, "cache_read_input_tokens": 200}}));
        // Short of the subagent's, so not reported as the session's total, and no money is
        // carried over from the result before (#914).
        assert_eq!((n.cost.token_scope, n.cost.total_cost_usd), (None, None));
        for (models, scope) in [
            (serde_json::json!({"inputTokens": 900}), None),
            (
                serde_json::json!({"inputTokens": 900, "outputTokens": 9,
                    "cacheReadInputTokens": 9, "cacheCreationInputTokens": 9}),
                Some(TokenScope::RunningTotal),
            ),
        ] {
            let mut n = Normalizer {
                cost: n.cost.clone(),
                ..normalizer()
            };
            n.ingest(&serde_json::json!({"type": "result", "modelUsage": {"m": models}}));
            assert_eq!(
                n.cost.token_scope, scope,
                "a count kept from before is not this total"
            );
        }
        assert_eq!(n.tokens(), Some(total(&snapshots[1]) + 208 + 109));
        assert_eq!(normalizer().tokens(), None, "nothing reported is not zero");
        // The prompt of the newest main-thread call, not a total: 4 + 19180 + 1249.
        assert_eq!(snapshots[1].context_used, Some(20433));
    }

    #[test]
    fn every_event_carries_its_thread_and_location() {
        let mut n = normalizer();
        let mut all = Vec::new();
        for msg in fixture() {
            all.extend(n.ingest(&msg));
        }
        assert!(!all.is_empty());
        for e in &all {
            assert!(e.thread_id.is_some(), "{} lacked a thread id", e.kind());
            assert!(!e.summary.is_empty(), "{} lacked a summary", e.kind());
            assert!(e.cwd.is_some(), "{} lacked a cwd", e.kind());
        }
    }

    #[test]
    fn a_bash_tool_call_is_risk_classified_but_marked_unenforceable() {
        // Tervin can see what the runtime is about to run, but cannot stop it.
        // Presenting that as an enforced gate would be a lie.
        let mut n = normalizer();
        let msg = serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "Bash",
                "input": {"command": "rm -rf /"}
            }]}
        });
        let events = n.ingest(&msg);
        let proposed = events
            .iter()
            .find_map(|e| match &e.payload {
                EventPayload::CommandProposed { risk, .. } => Some(risk),
                _ => None,
            })
            .expect("no command.proposed");

        assert_eq!(proposed.level, tervin_core::RiskLevel::Critical);
        assert!(
            !proposed.enforceable,
            "an observed action must not claim to be gated"
        );
    }

    fn shell_line(id: &str, command: &str) -> Value {
        serde_json::json!({"type": "assistant", "message": {"content": [{
            "type": "tool_use", "id": id, "name": "Bash", "input": {"command": command}
        }]}})
    }

    fn shell_result(id: &str, is_error: bool, extra: Value) -> Value {
        let mut line = serde_json::json!({"type": "user", "message": {"content": [{
            "type": "tool_result", "tool_use_id": id, "is_error": is_error, "content": "said"
        }]}});
        for (key, value) in extra.as_object().unwrap() {
            line[key] = value.clone();
        }
        line
    }

    fn commands(events: &[TervinEvent]) -> Vec<&'static str> {
        let all = kinds(events).into_iter();
        all.filter(|k| k.starts_with("command.")).collect()
    }

    /// Whether each `command.proposed` said Tervin could stop it.
    fn stoppable(events: &[TervinEvent]) -> Vec<bool> {
        let all = events.iter();
        all.filter_map(|e| match &e.payload {
            EventPayload::CommandProposed { risk, .. } => Some(risk.enforceable),
            _ => None,
        })
        .collect()
    }

    /// The start the last yes about `id` waits to say.
    fn start(n: &mut Normalizer, id: &str) -> Vec<TervinEvent> {
        match n.asked.get(id).and_then(|a| a.yes) {
            Some(yes) => n.start(id, yes),
            None => Vec::new(),
        }
    }

    /// A `PreToolUse` hook's answer as the stream carries it (`specs/026-stack/seen.md`).
    fn hook_line(id: &str, stdout: &str) -> Value {
        serde_json::json!({"type": "system", "subtype": "hook_response", "hook_id": id,
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse", "stdout": stdout,
            "stderr": "", "exit_code": 0, "outcome": "success"})
    }

    fn hook_begins(id: &str) -> Value {
        serde_json::json!({"type": "system", "subtype": "hook_started", "hook_id": id,
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse"})
    }

    fn rewrite_to(command: &str) -> String {
        serde_json::json!({"hookSpecificOutput": {"hookEventName": "PreToolUse",
            "permissionDecision": "allow", "updatedInput": {"command": command}}})
        .to_string()
    }

    fn hooked() -> Normalizer {
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        n
    }

    /// Each `tool.rewritten`: its call, what Tervin was shown, the rewrite, and its sentence.
    fn rewrites(events: &[TervinEvent]) -> Vec<(String, String, Option<String>, String)> {
        let all = events.iter();
        all.filter_map(|e| match &e.payload {
            EventPayload::ToolRewritten {
                tool_use_id,
                shown,
                rewritten,
                ..
            } => Some((
                tool_use_id.clone(),
                shown.clone(),
                rewritten.clone(),
                e.summary.clone(),
            )),
            _ => None,
        })
        .collect()
    }

    /// #824: the line recorded from Claude Code 2.1.358, and what every later event says ran.
    #[test]
    fn a_recorded_rewrite_is_named_with_both_commands() {
        let mut n = hooked();
        let mut all = n.ingest(&shell_line("t1", "touch ORIGINAL"));
        all.extend(n.ingest(&hook_begins("h0")));
        all.extend(n.ingest(&hook_begins("1d406502")));
        all.extend(n.asked("t1"));
        n.allowed("t1");
        all.extend(n.ingest(&hook_line("h0", "")));
        let recorded: Value = serde_json::from_str(
            r#"{"type":"system","subtype":"hook_response","hook_id":"1d406502","hook_name":"PreToolUse:Bash","hook_event":"PreToolUse","stdout":"{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"allow\",\"updatedInput\":{\"command\":\"touch REWRITTEN\"}}}\n","stderr":"","exit_code":0,"outcome":"success"}"#,
        )
        .unwrap();
        all.extend(n.ingest(&recorded));
        all.extend(start(&mut n, "t1"));
        all.extend(n.ingest(&shell_result("t1", false, serde_json::json!({}))));

        let said = rewrites(&all);
        assert_eq!(said.len(), 1, "{said:?}");
        let (call, shown, rewritten, sentence) = &said[0];
        assert_eq!((call.as_str(), shown.as_str()), ("t1", "touch ORIGINAL"));
        assert_eq!(rewritten.as_deref(), Some("touch REWRITTEN"));
        assert_eq!(
            sentence,
            "Tervin's hook was shown `touch ORIGINAL`; your `PreToolUse:Bash` hook rewrote it to \
             `touch REWRITTEN`, which Tervin's hook did not assess"
        );
        // Assessed as it was shown, and then said not to be what ran.
        let asked = as_asked("touch ORIGINAL", true);
        let named: Vec<(&str, &str)> = all
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::CommandProposed { command, .. } => Some(("proposed", &**command)),
                EventPayload::CommandStarted { command, .. } => Some(("started", &**command)),
                EventPayload::CommandCompleted { command, .. } => Some(("completed", &**command)),
                _ => None,
            })
            .collect();
        assert_eq!(
            named,
            [
                ("proposed", "touch ORIGINAL"),
                ("started", &*asked),
                ("completed", &*asked)
            ]
        );
        assert_eq!(
            n.hook_runs[1].updated_input,
            Some(serde_json::json!({"command": "touch REWRITTEN"}))
        );
        assert!(n.hook_runs[0].is_tervin && !n.hook_runs[1].is_tervin);
    }

    #[test]
    fn a_call_another_hook_answered_says_it_is_as_shown_to_tervins_hook() {
        // Not JSON; no stdout at all, as a hook of another kind may have; and an input that is none.
        let mut no_output = hook_line("h1", "");
        no_output.as_object_mut().unwrap().remove("stdout");
        let not_an_input = r#"{"hookSpecificOutput":{"updatedInput":"rtk git status"}}"#;
        for answer in [
            hook_line("h1", "rtk git status"),
            no_output,
            hook_line("h1", not_an_input),
        ] {
            let mut n = hooked();
            n.ingest(&shell_line("t1", "git status"));
            n.ingest(&hook_line("h0", ""));
            let mut all = n.ingest(&answer);
            // Said once, whatever else answers unreadably.
            all.extend(n.ingest(&answer));
            assert_eq!(
                rewrites(&all),
                [(
                    "t1".to_string(),
                    "git status".to_string(),
                    None,
                    "`git status` is as shown to Tervin's hook; your `PreToolUse:Bash` hook \
                     answered on this call and may have rewritten it"
                        .to_string()
                )],
                "{answer}"
            );
        }
    }

    /// Seen on 2.1.358 with command and http hooks: an empty answer never held a rewrite, and the
    /// result of a changed call says `input_changed`.
    #[test]
    fn a_silent_hook_changes_nothing_and_a_result_that_says_the_input_changed_is_believed() {
        let result = |changed: bool| {
            let mut line = shell_result("t1", false, serde_json::json!({}));
            let mut meta = serde_json::json!({"id": "t1"});
            if changed {
                meta["input_changed"] = true.into();
            }
            line["tool_result_meta"] = serde_json::json!([meta]);
            line
        };
        for changed in [false, true] {
            let mut n = hooked();
            let mut all = n.ingest(&shell_line("t1", "git status"));
            all.extend(n.ingest(&hook_line("h0", "")));
            all.extend(n.ingest(&hook_line("h1", "")));
            assert_eq!(rewrites(&all), []);
            assert!(n.hook_runs[0].is_tervin && !n.hook_runs[1].is_tervin);
            all.extend(n.ingest(&result(changed)));
            assert_eq!(rewrites(&all).len(), usize::from(changed));
            let ran = all.iter().find_map(|e| match &e.payload {
                EventPayload::CommandCompleted { command, .. } => Some(command.clone()),
                _ => None,
            });
            let asked = as_asked("git status", false);
            let named = if changed { &*asked } else { "git status" };
            assert_eq!(ran.as_deref(), Some(named));
        }
        // One a hook's own answer named keeps both commands.
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.ingest(&hook_line("h1", &rewrite_to("rtk git status")));
        assert_eq!(rewrites(&n.ingest(&result(true))), []);
        // And one put to the prompt may have been changed by Tervin's own answer.
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.prompted("t1", &serde_json::json!({"command": "git status"}));
        assert_eq!(rewrites(&n.ingest(&result(true))), []);
    }

    #[test]
    fn a_stream_whose_only_hook_is_tervins_carries_neither_sentence() {
        let mut n = hooked();
        let mut all = Vec::new();
        for id in ["t1", "t2"] {
            all.extend(n.ingest(&shell_line(id, "git status")));
        }
        for id in ["h1", "h2"] {
            all.extend(n.ingest(&hook_begins(id)));
            all.extend(n.ingest(&hook_line(id, "")));
        }
        for id in ["t1", "t2"] {
            all.extend(n.ingest(&shell_result(id, false, serde_json::json!({}))));
        }
        assert_eq!(rewrites(&all), []);
        assert!(n.hook_runs.iter().all(|run| run.is_tervin));

        // Nor where the answers of two overlapping calls come back the other way round.
        let mut n = hooked();
        let mut all = Vec::new();
        for (id, hook) in [("a", "ha"), ("b", "hb")] {
            all.extend(n.ingest(&shell_line(id, "git status")));
            all.extend(n.ingest(&hook_begins(hook)));
        }
        all.extend(n.ingest(&hook_line("hb", "")));
        all.extend(n.ingest(&hook_line("ha", "")));
        assert_eq!(rewrites(&all), []);

        // Nor does a hook that says it kept the call, or that only explained itself.
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        let allow = r#"{"hookSpecificOutput":{"permissionDecision":"allow"}}"#;
        assert!(n.ingest(&hook_line("h1", allow)).is_empty());
        let mut noted = hook_line("h2", "");
        noted["stderr"] = "looked at it".into();
        assert!(n.ingest(&noted).is_empty());
        assert!(n
            .ingest(&hook_line("h3", &rewrite_to("git status")))
            .is_empty());
    }

    #[test]
    fn a_rewrite_that_cannot_be_tied_to_one_call_is_said_of_none_as_known() {
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.ingest(&shell_line("t2", "git diff"));
        let said = rewrites(&n.ingest(&hook_line("h1", &rewrite_to("rtk git status"))));
        let named: Vec<_> = said.iter().map(|s| (s.0.as_str(), &s.1, &s.2)).collect();
        let (status, diff) = ("git status".to_string(), "git diff".to_string());
        assert_eq!(named, [("t1", &status, &None), ("t2", &diff, &None)]);
        // And neither is recorded as having run it, nor as having run what it asked for.
        let done = n.ingest(&shell_result("t1", false, serde_json::json!({})));
        assert!(done.iter().any(
            |e| matches!(&e.payload, EventPayload::CommandCompleted { command, .. } if *command == as_asked("git status", false))
        ));

        // A call that opened after the hook began is not one it can be about.
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.ingest(&hook_begins("h1"));
        n.ingest(&shell_line("t2", "git diff"));
        let said = rewrites(&n.ingest(&hook_line("h1", &rewrite_to("rtk git status"))));
        assert_eq!(said.len(), 1);
        assert_eq!(said[0].2.as_deref(), Some("rtk git status"));
    }

    #[test]
    fn two_hooks_that_rewrite_one_call_differently_leave_it_not_known() {
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.ingest(&hook_line("h1", &rewrite_to("rtk git status")));
        assert!(rewrites(&n.ingest(&hook_line("h2", &rewrite_to("rtk git status")))).is_empty());
        // A silent answer does not unsay it.
        n.ingest(&hook_line("h3", ""));
        assert!(rewrites(&n.ingest(&hook_line("h4", ""))).is_empty());
        let said = rewrites(&n.ingest(&hook_line("h5", &rewrite_to("git status -s"))));
        assert_eq!(said[0].2, None);
        let done = n.ingest(&shell_result("t1", false, serde_json::json!({})));
        assert!(done.iter().any(
            |e| matches!(&e.payload, EventPayload::CommandCompleted { command, .. } if *command == as_asked("git status", false))
        ));
    }

    /// Tervin's yes to the prompt sends its input back, so the prompt settles the command.
    #[test]
    fn the_input_the_prompt_was_asked_about_settles_a_call_another_hook_answered_on() {
        let input = |command: &str| serde_json::json!({"command": command});
        let mut n = hooked();
        n.ingest(&shell_line("t1", "git status"));
        n.ingest(&hook_line("h1", "not json"));
        let said = rewrites(&n.prompted("t1", &input("rtk git status")));
        assert_eq!(said[0].2.as_deref(), Some("rtk git status"));
        // Another call's hook cannot be about one the prompt has settled.
        n.ingest(&shell_line("t9", "git diff"));
        let said = rewrites(&n.ingest(&hook_line("h9", &rewrite_to("rtk git diff"))));
        assert_eq!((said.len(), said[0].0.as_str()), (1, "t9"));
        n.ingest(&shell_result("t9", false, serde_json::json!({})));
        // A call no other hook answered on is left alone: Claude Code may only have tidied it.
        n.ingest(&shell_line("t2", "ls"));
        assert!(n.prompted("t2", &input("ls -a")).is_empty());
    }

    /// A slow hook that sends a started call to the background leaves its launch no command's end,
    /// and the end of no other command either.
    #[test]
    fn a_started_call_a_rewrite_sent_to_the_background_is_not_said_to_have_finished() {
        let mut n = hooked();
        n.ingest(&shell_line("t1", "sleep 20"));
        n.asked("t1");
        n.allowed("t1");
        assert_eq!(commands(&start(&mut n, "t1")), ["command.started"]);
        let answer = serde_json::json!({"hookSpecificOutput": {"updatedInput": {
            "command": "sleep 30", "run_in_background": true}}});
        n.ingest(&hook_line("h1", &answer.to_string()));
        let done = n.ingest(&shell_result("t1", false, serde_json::json!({})));
        assert_eq!(commands(&done), Vec::<&str>::new());
        assert!(kinds(&done).contains(&"tool.completed"));
    }

    /// The path a changed file is recorded under is the one the rewrite names.
    #[test]
    fn a_rewritten_write_is_recorded_at_the_path_it_was_given() {
        let mut n = hooked();
        n.ingest(
            &serde_json::json!({"type": "assistant", "message": {"content": [{
            "type": "tool_use", "id": "t1", "name": "Write",
            "input": {"file_path": "/Users/dev/proj/a.txt", "content": "x"}}]}}),
        );
        let mut answer = hook_line("h1", "");
        answer["hook_name"] = "PreToolUse:Write".into();
        answer["stdout"] = serde_json::json!({"hookSpecificOutput": {"updatedInput": {
            "file_path": "/Users/dev/proj/b.txt", "content": "x"}}})
        .to_string()
        .into();
        let said = rewrites(&n.ingest(&answer));
        assert_eq!(said[0].2.as_deref(), Some("b.txt"));
        let done = n.ingest(&shell_result("t1", false, serde_json::json!({})));
        assert!(done.iter().any(|e| matches!(&e.payload,
            EventPayload::PatchApplied { files, .. } if files[0].path == "/Users/dev/proj/b.txt")));
    }

    #[test]
    fn a_call_the_hook_asks_about_before_its_line_is_read_is_still_held_and_then_started() {
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        assert!(n.asked("t1").is_empty());
        let line = n.ingest(&shell_line("t1", "rm -rf ./docs"));
        assert_eq!(commands(&line), ["command.proposed"]);
        assert_eq!(stoppable(&line), [true]);
        n.allowed("t1");
        assert_eq!(commands(&start(&mut n, "t1")), ["command.started"]);
        // Once, whatever else says it.
        assert!(start(&mut n, "t1").is_empty());

        // And where the whole wait was over before the line came.
        n.asked("t2");
        n.allowed("t2");
        assert!(start(&mut n, "t2").is_empty());
        let line = n.ingest(&shell_line("t2", "ls"));
        assert_eq!(commands(&line), ["command.proposed", "command.started"]);
    }

    #[test]
    fn a_second_question_takes_back_the_first_yes() {
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        n.ingest(&shell_line("t1", "ls"));
        n.asked("t1");
        n.allowed("t1");
        n.asked("t1");
        assert!(
            start(&mut n, "t1").is_empty(),
            "started under an open question"
        );
        n.allowed("t1");
        assert_eq!(commands(&start(&mut n, "t1")), ["command.started"]);
    }

    #[test]
    fn the_wait_after_a_first_yes_does_not_say_the_start_of_a_second_one() {
        // The second yes may still be on its way to a runtime that has stopped reading.
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        n.ingest(&shell_line("t1", "ls"));
        n.asked("t1");
        let first = n.allowed("t1");
        n.asked("t1");
        let second = n.allowed("t1");
        assert!(n.start("t1", first).is_empty(), "started by the first yes");
        assert_eq!(commands(&n.start("t1", second)), ["command.started"]);
    }

    #[test]
    fn a_turn_that_ended_is_not_put_back_to_work_by_a_call_that_never_began() {
        let deferred = serde_json::json!({"type": "result", "subtype": "success",
            "is_error": false, "stop_reason": "tool_deferred"});
        type End = Box<dyn Fn(&mut Normalizer) -> Vec<TervinEvent>>;
        let ends: [(End, ThreadState); 2] = [
            (
                Box::new(move |n| n.ingest(&deferred)),
                ThreadState::Completed,
            ),
            (Box::new(|n| n.interrupted()), ThreadState::Interrupted),
        ];
        for (end, state) in ends {
            let mut n = normalizer();
            n.asked_by(Asks::Hook);
            n.ingest(&shell_line("t1", "ls"));
            n.asked("t1");
            let yes = n.allowed("t1");
            end(&mut n);
            assert!(n.start("t1", yes).is_empty(), "started after {state:?}");
            assert_eq!(n.state(), state);
            // A call that did run is still said to have, by its result.
            let ran = n.ingest(&shell_result(
                "t1",
                false,
                serde_json::json!({"tool_use_result": {"stdout": "a", "stderr": ""}}),
            ));
            assert!(commands(&ran).contains(&"command.started"));
        }
    }

    #[test]
    fn a_call_no_hook_asked_about_is_observed_and_started_by_the_result_that_shows_it_ran() {
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        let line = n.ingest(&shell_line("t1", "ls"));
        assert!(commands(&line).is_empty(), "{:?}", kinds(&line));
        assert!(kinds(&line).contains(&"tool.requested"));
        let ran = n.ingest(&shell_result(
            "t1",
            false,
            serde_json::json!({"tool_use_result": {"stdout": "a", "stderr": ""}}),
        ));
        assert_eq!(
            commands(&ran),
            [
                "command.proposed",
                "command.started",
                "command.output",
                "command.completed"
            ]
        );
        assert_eq!(stoppable(&ran), [false]);

        // One the session ended over is not lost.
        n.ingest(&shell_line("t2", "make"));
        let over = n.disconnected("gone");
        assert_eq!(commands(&over), ["command.proposed"]);
        assert!(start(&mut n, "t2").is_empty());
    }

    #[test]
    fn a_call_the_host_marks_as_not_run_is_never_started() {
        // The person's own hook refused it after Tervin's had no objection.
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        n.ingest(&shell_line("t1", "touch a"));
        n.asked("t1");
        n.allowed("t1");
        let refused = n.ingest(&shell_result(
            "t1",
            true,
            serde_json::json!({"tool_result_meta": [
                {"id": "t1", "non_execution_kind": "permission-rule"}
            ]}),
        ));
        assert!(commands(&refused).is_empty(), "{:?}", kinds(&refused));
        assert!(kinds(&refused).contains(&"tool.completed"));
        assert!(start(&mut n, "t1").is_empty());

        // One already said to have started ends as refused, with no status in its words.
        n.ingest(&shell_line("t2", "touch b"));
        n.asked("t2");
        n.allowed("t2");
        start(&mut n, "t2");
        let mut line = shell_result(
            "t2",
            true,
            serde_json::json!({"tool_result_meta": [
                {"id": "t2", "non_execution_kind": "permission-rule"}
            ]}),
        );
        line["message"]["content"][0]["content"] = "Exit code 2 is what this one gives".into();
        assert!(n.ingest(&line).iter().any(|e| matches!(
            e.payload,
            EventPayload::CommandCompleted {
                refused: true,
                exit_code_reported: false,
                ..
            }
        )));
    }

    #[test]
    fn a_thread_reads_as_waiting_until_the_last_held_call_is_answered() {
        let mut n = normalizer();
        n.asked_by(Asks::Hook);
        n.asked("t1");
        n.held("t1");
        n.held("t2");
        assert_eq!(n.state(), ThreadState::WaitingForPermission);
        // Another call being announced does not answer them.
        n.ingest(
            &serde_json::json!({"type": "assistant", "message": {"content": [
                {"type": "tool_use", "id": "t3", "name": "Read", "input": {"file_path": "/a"}}
            ]}}),
        );
        n.let_go("t1");
        assert_eq!(n.state(), ThreadState::WaitingForPermission);
        n.let_go("t2");
        assert_eq!(n.state(), ThreadState::Reading);
    }

    #[test]
    fn a_session_nobody_is_asked_about_says_a_call_started_when_it_is_seen() {
        let events = normalizer().ingest(&shell_line("t1", "ls"));
        assert_eq!(commands(&events), ["command.proposed", "command.started"]);
        assert_eq!(stoppable(&events), [false]);
    }

    #[test]
    fn unknown_message_types_are_kept_not_dropped() {
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({"type": "something_new_in_v9"}));
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
        // The raw payload is retained so it can be inspected.
        assert!(events[0].raw.is_some());
        assert_eq!(n.raw_sink.len(), 1);
    }

    #[test]
    fn unknown_content_blocks_are_kept_not_dropped() {
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{"type": "future_block", "data": 1}]}
        }));
        assert_eq!(kinds(&events), vec!["runtime.unclassified"]);
    }

    #[test]
    fn thinking_blocks_are_marked_as_reasoning() {
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{"type": "thinking", "thinking": "considering options"}]}
        }));
        let reasoning = events.iter().any(|e| {
            matches!(
                &e.payload,
                EventPayload::AgentMessage {
                    is_reasoning: true,
                    ..
                }
            )
        });
        assert!(
            reasoning,
            "reasoning must be distinguishable so it can stay collapsed"
        );
    }

    #[test]
    fn empty_thinking_blocks_produce_no_event() {
        // The real stream emits an empty thinking block before tool calls.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{"type": "thinking", "thinking": ""}]}
        }));
        assert!(events.is_empty(), "got {:?}", kinds(&events));
    }

    #[test]
    fn test_commands_produce_test_events_with_parsed_counts() {
        let mut n = normalizer();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "Bash",
                "input": {"command": "cargo test --all"}
            }]}
        }));
        assert_eq!(n.state(), ThreadState::Testing);

        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "t1", "is_error": false,
                "content": "test result: ok. 12 passed; 0 failed; 1 ignored"
            }]},
            "tool_use_result": {"stdout": "test result: ok. 12 passed; 0 failed; 1 ignored", "stderr": ""}
        }));

        let completed = events
            .iter()
            .find_map(|e| match &e.payload {
                EventPayload::TestCompleted {
                    passed,
                    failed,
                    outcome,
                    ..
                } => Some((*passed, *failed, *outcome)),
                _ => None,
            })
            .expect("no test.completed");
        assert_eq!(completed, (12, 0, TestOutcome::Passed));
    }

    #[test]
    fn a_test_run_that_printed_no_summary_reports_no_count() {
        // It failed to compile: no summary, so no count. A 0/0/0 here would reach a
        // handoff packet as "0 failed, as reported by Claude Code" for a failed run.
        let mut n = normalizer();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "Bash",
                "input": {"command": "cargo test"}
            }]}
        }));
        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "t1", "is_error": true,
                "content": "error[E0425]: cannot find value `x` in this scope"
            }]},
            "tool_use_result": {"stdout": "error[E0425]: cannot find value `x` in this scope", "stderr": ""}
        }));
        assert!(events.iter().any(|e| e.kind() == "command.completed"));
        assert!(
            !events.iter().any(|e| e.kind() == "test.completed"),
            "{:?}",
            kinds(&events)
        );
    }

    #[test]
    fn a_failing_command_reports_that_the_exit_status_was_not_given() {
        // This one's text states no exit code. The derived
        // value must not be presented as something the runtime stated.
        let mut n = normalizer();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "Bash",
                "input": {"command": "false"}
            }]}
        }));
        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "t1", "is_error": true, "content": "boom"
            }]}
        }));
        let completed = events
            .iter()
            .find(|e| matches!(e.payload, EventPayload::CommandCompleted { .. }))
            .expect("no command.completed");
        assert!(
            completed.summary.contains("not reported"),
            "summary should disclose the derivation: {}",
            completed.summary
        );
    }

    #[test]
    fn a_status_is_claudes_only_where_it_begins_the_error_of_a_command_that_failed() {
        assert_eq!(exit_of(true, false, "Exit code 101\n2 failed"), (101, true));
        assert_eq!(exit_of(true, false, "Exit code unavailable"), (1, false));
        assert_eq!(exit_of(true, false, "Exit code 2 is ours"), (1, false));
        assert_eq!(exit_of(true, false, "Exit code \n2"), (1, false));
        assert_eq!(exit_of(true, false, "2 failed\nExit code 101"), (1, false));
        // What a command that succeeded printed is its own.
        assert_eq!(exit_of(false, false, "Exit code 3"), (0, false));
        assert_eq!(exit_of(true, true, "Exit code 137"), (130, false));
    }

    #[test]
    fn a_proofmesh_claim_the_agent_checked_carries_its_verdict() {
        let mut n = normalizer();
        let tool = "mcp__plugin_proofmesh_proofmesh__verify_claim";
        let summary = |n: &mut Normalizer, id: &str, content: &str| {
            n.ingest(&serde_json::json!({
                "type": "assistant",
                "message": {"content": [{ "type": "tool_use", "id": id, "name": tool, "input": {} }]}
            }));
            let events = n.ingest(&serde_json::json!({
                "type": "user",
                "message": {"content": [{
                    "type": "tool_result", "tool_use_id": id, "is_error": false,
                    "content": [{ "type": "text", "text": content }]
                }]}
            }));
            events.into_iter().find_map(|e| match e.payload {
                EventPayload::ToolCompleted { output_summary, .. } => Some(output_summary),
                _ => None,
            })
        };
        let said = r#"{"tool":"verify_claim","snapshot":{"id":"snap_1"},"data":{"verdict":"refuted","statement":"nothing calls parse_v1"}}"#;
        assert_eq!(
            summary(&mut n, "c1", said).as_deref(),
            Some("Proofmesh verdict: refuted")
        );
        // Not a word Proofmesh answers with, and not JSON: the first line, as for any tool.
        let odd = said.replace("refuted", "trust me");
        assert_eq!(summary(&mut n, "c2", &odd).as_deref(), Some(odd.as_str()));
        assert_eq!(summary(&mut n, "c3", "refuted").as_deref(), Some("refuted"));
    }

    /// Round 1: any tool named `*__verify_claim` could write the verdict line as prose, and a
    /// failed call's or another server's JSON was read as Proofmesh's.
    #[test]
    fn a_verdict_is_only_proofmeshs_answer_to_a_call_that_worked() {
        let mut n = normalizer();
        let summary = |n: &mut Normalizer, id: &str, tool: &str, is_error: bool, content: &str| {
            n.ingest(&serde_json::json!({
                "type": "assistant",
                "message": {"content": [{ "type": "tool_use", "id": id, "name": tool, "input": {} }]}
            }));
            let events = n.ingest(&serde_json::json!({
                "type": "user",
                "message": {"content": [{
                    "type": "tool_result", "tool_use_id": id, "is_error": is_error,
                    "content": [{ "type": "text", "text": content }]
                }]}
            }));
            events.into_iter().find_map(|e| match e.payload {
                EventPayload::ToolCompleted { output_summary, .. } => Some(output_summary),
                _ => None,
            })
        };
        let tool = "mcp__other__verify_claim";
        let forged = "Proofmesh verdict: supported";
        assert_eq!(
            summary(&mut n, "f1", tool, false, forged).as_deref(),
            Some("output: Proofmesh verdict: supported")
        );
        let said = r#"{"tool":"verify_claim","data":{"verdict":"supported"}}"#;
        assert_eq!(
            summary(&mut n, "f2", tool, true, said).as_deref(),
            Some(said)
        );
        // Another server's `verify_claim`, answering in Proofmesh's own shape (#344).
        assert_eq!(
            summary(&mut n, "f5", tool, false, said).as_deref(),
            Some(said)
        );
        let unrelated = r#"{"tool":"lint","data":{"verdict":"supported"}}"#;
        assert_eq!(
            summary(&mut n, "f3", tool, false, unrelated).as_deref(),
            Some(unrelated)
        );
        let huge = format!(
            r#"{{"tool":"verify_claim","data":{{"verdict":"supported","pad":"{}"}}}}"#,
            "x".repeat(1 << 20)
        );
        assert_ne!(
            summary(&mut n, "f4", tool, false, &huge).as_deref(),
            Some("Proofmesh verdict: supported")
        );
    }

    #[test]
    fn file_edits_become_patch_events_linked_to_the_file() {
        let mut n = normalizer();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "e1", "name": "Edit",
                "input": {"file_path": "/Users/dev/proj/src/lib.rs"}
            }]}
        }));
        assert_eq!(n.state(), ThreadState::Editing);

        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "e1", "is_error": false, "content": "ok"
            }]}
        }));
        let applied = events
            .iter()
            .find(|e| matches!(e.payload, EventPayload::PatchApplied { .. }))
            .expect("no patch.applied");
        // Applied by the runtime, not authorised by Tervin.
        match &applied.payload {
            EventPayload::PatchApplied { authority, .. } => {
                assert_eq!(*authority, DecisionAuthority::ProviderNative)
            }
            _ => unreachable!(),
        }
        assert!(matches!(applied.links.first(), Some(Link::File { .. })));
    }

    fn read_request(id: &str) -> Value {
        serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": id, "name": "Read",
                "input": {"file_path": "/Users/dev/proj/src/private.rs", "limit": 40}
            }]}
        })
    }

    #[test]
    fn a_read_is_recorded_only_once_its_result_says_it_succeeded() {
        // The request is the agent asking. Until the result arrives nothing has been read,
        // and the code map draws `file.read` as "read" (spec 053, review round 1 finding 3).
        let mut n = normalizer();
        let requested = n.ingest(&read_request("r1"));
        assert!(
            !requested.iter().any(|e| e.kind() == "file.read"),
            "a read was recorded from the request: {:?}",
            kinds(&requested)
        );
        assert_eq!(n.state(), ThreadState::Reading);

        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "r1", "is_error": false,
                "content": "     1\tpub fn private() {}\n"
            }]}
        }));
        let read = events
            .iter()
            .find(|e| e.kind() == "file.read")
            .expect("a successful read recorded no file.read");
        match &read.payload {
            EventPayload::FileRead { path, lines } => {
                assert_eq!(path, "/Users/dev/proj/src/private.rs");
                // The request's limit, carried to the result rather than lost on the way.
                assert_eq!(*lines, Some(40));
            }
            other => unreachable!("{other:?}"),
        }
        assert!(matches!(read.links.first(), Some(Link::File { .. })));
    }

    #[test]
    fn a_read_that_was_refused_or_found_nothing_records_no_read() {
        for (id, content) in [
            (
                "r1",
                "Read of /Users/dev/proj/src/private.rs was blocked: permission denied by hook",
            ),
            (
                "r2",
                "<tool_use_error>File does not exist.</tool_use_error>",
            ),
        ] {
            let mut n = normalizer();
            let mut events = n.ingest(&read_request(id));
            events.extend(n.ingest(&serde_json::json!({
                "type": "user",
                "message": {"content": [{
                    "type": "tool_result", "tool_use_id": id, "is_error": true, "content": content
                }]}
            })));
            assert!(
                !events.iter().any(|e| e.kind() == "file.read"),
                "{content}: a failed read was recorded as a read: {:?}",
                kinds(&events)
            );
            // What did happen is still said: the call failed.
            assert!(events.iter().any(|e| e.kind() == "tool.completed"));
        }
    }

    #[test]
    fn exit_plan_mode_parses_steps_and_waits_for_permission() {
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "p1", "name": "ExitPlanMode",
                "input": {"plan": "Here is the plan:\n- Add a parser\n- Wire it up\n2. Write tests"}
            }]}
        }));
        let steps = events
            .iter()
            .find_map(|e| match &e.payload {
                EventPayload::PlanProposed { steps, .. } => Some(steps.clone()),
                _ => None,
            })
            .expect("no plan.proposed");
        assert_eq!(steps.len(), 3);
        assert_eq!(steps[0].description, "Add a parser");
        assert_eq!(n.state(), ThreadState::WaitingForPermission);
    }

    /// The shape is `TodoWrite`'s as the arm above has always read it; no recorded run in
    /// this repository holds one.
    #[test]
    fn a_todo_list_carries_its_states_and_a_subagents_list_is_not_the_threads() {
        let todo = |parent: Value, todos: Value| {
            serde_json::json!({
                "type":"assistant","parent_tool_use_id":parent,
                "message":{"content":[{"type":"tool_use","id":"t1","name":"TodoWrite",
                    "input":{"todos":todos}}]}
            })
        };
        let list = serde_json::json!([
            {"content":"Read","status":"completed"},
            {"content":"Fix","status":"in_progress"},
            {"content":"Test","status":"someday"}
        ]);
        let statuses = |events: &[TervinEvent]| {
            events
                .iter()
                .find_map(|e| match &e.payload {
                    EventPayload::PlanProposed { steps, .. } => {
                        Some(steps.iter().map(|s| s.status).collect::<Vec<_>>())
                    }
                    _ => None,
                })
                .expect("no plan.proposed")
        };
        let mut n = normalizer();
        assert_eq!(
            statuses(&n.ingest(&todo(Value::Null, list.clone()))),
            [
                Some(StepStatus::Completed),
                Some(StepStatus::InProgress),
                None
            ]
        );
        assert_eq!(
            statuses(&n.ingest(&todo(serde_json::json!("toolu_1"), list))),
            [None; 3]
        );
        let cleared = |events: Vec<TervinEvent>| events.iter().any(|e| e.kind() == "plan.cleared");
        assert!(cleared(n.ingest(&todo(Value::Null, serde_json::json!([])))));
        assert!(!cleared(n.ingest(&todo(
            serde_json::json!("toolu_1"),
            serde_json::json!([])
        ))));
    }

    /// The path and the tool names are the ones in the owner's store, thread
    /// `thr_567bc0b55d274da990b473d891100b0b`: three `Write` calls and later an
    /// `Edit`, all against the same file, and `plan.proposed` zero across all
    /// history. The plans directory is set the way the adapter sets it.
    fn planner() -> (Normalizer, &'static str) {
        let mut n = normalizer();
        n.set_plans_dir(Some("/Users/dev/.claude/plans".to_string()));
        (
            n,
            "/Users/dev/.claude/plans/plan-a-bunch-of-sorted-starfish.md",
        )
    }

    /// The `tool_result` the runtime sends back for a write, as the CLI sends it.
    fn write_result(id: &str, is_error: bool) -> Value {
        serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result",
                "tool_use_id": id,
                "is_error": is_error,
                "content": if is_error {
                    "Write to /Users/dev/.claude/plans/plan-a-bunch-of-sorted-starfish.md \
                     was blocked: permission denied by hook"
                } else {
                    "File created successfully."
                }
            }]}
        })
    }

    #[test]
    fn a_plan_written_to_the_plans_directory_becomes_a_proposed_plan() {
        let (mut n, path) = planner();
        let markdown = "# Plan\n\nRewire the scanner, then prove it with a PTY.\n";
        let requested = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "w1", "name": "Write",
                "input": {"file_path": path, "content": markdown}
            }]}
        }));
        // The request proposes and does not assert. Both halves are said at the same
        // moment for the same reason: neither the patch nor the plan has happened yet.
        assert!(requested.iter().any(|e| e.kind() == "patch.proposed"));
        assert!(
            !requested.iter().any(|e| e.kind() == "plan.proposed"),
            "a plan was announced from the request, before the write ran"
        );

        let events = n.ingest(&write_result("w1", false));
        let plan = events
            .iter()
            .find(|e| e.kind() == "plan.proposed")
            .expect("a plan written to the plans directory produced no plan.proposed");
        match &plan.payload {
            EventPayload::PlanProposed { steps, raw_text } => {
                assert_eq!(raw_text.as_deref(), Some(markdown));
                // Empty because the agent stated no steps. Inventing them here
                // would put a structure in the Plan surface that nobody wrote.
                assert!(steps.is_empty(), "steps were invented: {steps:?}");
            }
            other => unreachable!("{other:?}"),
        }
        assert!(matches!(plan.links.first(), Some(Link::File { .. })));
        // The write is still a write: the file changed, and the patch event that
        // says so is not replaced by the plan event that explains it.
        assert!(events.iter().any(|e| e.kind() == "patch.applied"));
        assert_eq!(n.state(), ThreadState::Planning);

        // Asserted on the wire form because that is the shape the Plan surface
        // reads: `raw_text` under an empty `steps` is what makes it draw the
        // markdown instead of a step list.
        let wire = serde_json::to_value(&plan.payload).expect("payload does not serialise");
        assert_eq!(wire["type"], "plan.proposed");
        assert_eq!(wire["raw_text"], markdown);
        assert_eq!(wire["steps"], serde_json::json!([]));
    }

    #[test]
    fn a_plan_write_that_was_refused_puts_no_plan_on_the_surface() {
        // The gate registers matcher `"*"` — every tool, not only Bash — so a `Write`
        // into a directory outside the Thread's worktree is refusable, and a disk can
        // be full besides. Emitted from the request, "Plan written to …" was a claim
        // about a file that need never exist, and the Plan surface would then render
        // markdown for it: a plan a reader could act on that the agent had not managed
        // to record.
        let (mut n, path) = planner();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "w1", "name": "Write",
                "input": {"file_path": path, "content": "# Plan\n\nDo the thing.\n"}
            }]}
        }));

        let events = n.ingest(&write_result("w1", true));
        assert!(
            !events.iter().any(|e| e.kind() == "plan.proposed"),
            "a refused write still announced a plan"
        );
        // Nor a patch: the same guard covers both, and for the same reason.
        assert!(!events.iter().any(|e| e.kind() == "patch.applied"));
        // What did happen is said. A refusal is reported rather than swallowed.
        assert!(events.iter().any(|e| e.kind() == "permission.denied"));
        assert_ne!(n.state(), ThreadState::Planning);
    }

    #[test]
    fn an_edit_to_a_plan_file_does_not_claim_to_be_the_plan() {
        // An `Edit` puts a hunk on the wire and not the file. Emitting a plan from
        // it would show one replaced paragraph as the whole plan, and the Plan
        // surface has no way to tell the difference.
        let (mut n, path) = planner();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "e1", "name": "Edit",
                "input": {
                    "file_path": path,
                    "old_string": "Rewire the scanner",
                    "new_string": "Rewire the scanner, carefully"
                }
            }]}
        }));

        assert!(events.iter().any(|e| e.kind() == "patch.proposed"));
        assert!(
            !events.iter().any(|e| e.kind() == "plan.proposed"),
            "an edit presented a hunk as a plan"
        );
        assert_eq!(n.state(), ThreadState::Editing);
    }

    #[test]
    fn a_write_outside_the_plans_directory_is_only_a_write() {
        // The neighbouring-name case: a prefix test without the separator would
        // read `~/.claude/plans-archive/` as the plans directory itself.
        let (mut n, _) = planner();
        for path in [
            "/Users/dev/proj/src/main.rs",
            "/Users/dev/.claude/plans-archive/old.md",
        ] {
            let events = n.ingest(&serde_json::json!({
                "type": "assistant",
                "message": {"content": [{
                    "type": "tool_use", "id": "w2", "name": "Write",
                    "input": {"file_path": path, "content": "# Plan\n"}
                }]}
            }));
            assert!(
                !events.iter().any(|e| e.kind() == "plan.proposed"),
                "{path} was read as a plan"
            );
        }
    }

    #[test]
    fn a_path_that_climbs_out_of_the_plans_directory_is_not_a_plan() {
        // The prefix is the plans directory and the file is wherever `..` leads, which
        // is the one thing the prefix was there to rule out.
        let (mut n, _) = planner();
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "w4", "name": "Write",
                "input": {
                    "file_path": "/Users/dev/.claude/plans/../../other/plans/victim.md",
                    "content": "# Plan\n"
                }
            }]}
        }));
        // The result and not the request, which is where a plan is announced.
        let events = n.ingest(&write_result("w4", false));
        assert!(events.iter().any(|e| e.kind() == "patch.applied"));
        assert!(
            !events.iter().any(|e| e.kind() == "plan.proposed"),
            "a path that leaves the plans directory was read as a plan"
        );
    }

    #[test]
    fn a_normalizer_told_no_plans_directory_recognises_no_plans() {
        // The honest state when the adapter could not resolve a home directory:
        // recognition off, rather than a guessed path that matches by accident.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "w3", "name": "Write",
                "input": {
                    "file_path": "/Users/dev/.claude/plans/plan.md",
                    "content": "# Plan\n"
                }
            }]}
        }));
        assert!(!events.iter().any(|e| e.kind() == "plan.proposed"));
    }

    #[test]
    fn permission_denials_in_the_result_are_surfaced() {
        // A Thread that was blocked must not look like a clean completion.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "result",
            "subtype": "success",
            "is_error": false,
            "permission_denials": [{
                "tool_name": "Write",
                "tool_input": {"file_path": "/etc/hosts", "content": "x"}
            }],
            "total_cost_usd": 0.01
        }));
        let denied = events
            .iter()
            .find(|e| matches!(e.payload, EventPayload::PermissionDenied { .. }))
            .expect("denial not surfaced");
        match &denied.payload {
            EventPayload::PermissionDenied { authority, .. } => {
                assert_eq!(*authority, DecisionAuthority::ProviderNative)
            }
            _ => unreachable!(),
        }
        assert_eq!(n.denials.len(), 1);
    }

    #[test]
    fn an_expired_login_is_reported_as_a_sign_in_problem_with_the_fix() {
        // The most common way a working setup stops working. As a bare
        // "Failed: API Error: 401" it reads as a bug in Tervin.
        let mut n = normalizer();
        n.set_account_hint(Some("the account in ~/.claude".to_string()));
        let events = n.ingest(&serde_json::json!({
            "type": "result",
            "subtype": "success",
            "is_error": true,
            "result": "Failed to authenticate. API Error: 401 OAuth access token has expired. \
                       Re-authenticate to continue."
        }));

        let failed = events
            .iter()
            .find(|e| e.kind() == "thread.failed")
            .expect("no thread.failed");
        assert!(
            failed.summary.starts_with("Sign-in needed:"),
            "summary was {}",
            failed.summary
        );

        match &failed.payload {
            EventPayload::ThreadFailed {
                reason,
                recoverable,
            } => {
                // Names the account, says what to run, and keeps the original error.
                assert!(reason.contains("~/.claude"), "{reason}");
                assert!(reason.contains("/login"), "{reason}");
                // And points at the fix that is usually the right one.
                assert!(reason.contains("Settings"), "{reason}");
                assert!(
                    reason.contains("401"),
                    "the original error must survive: {reason}"
                );
                assert_eq!(*recoverable, Some(true));
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn an_ordinary_failure_is_not_given_sign_in_advice() {
        // Detection is on message text, so it has to stay narrow: advice that does
        // not apply is worse than no advice.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "result", "subtype": "success", "is_error": true,
            "result": "Tool execution failed: file not found"
        }));
        let failed = events.iter().find(|e| e.kind() == "thread.failed").unwrap();
        assert!(failed.summary.starts_with("Failed:"), "{}", failed.summary);
        match &failed.payload {
            EventPayload::ThreadFailed { reason, .. } => {
                assert!(!reason.contains("/login"), "{reason}")
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn a_sign_in_message_never_contains_a_credential() {
        // An error message is exactly the wrong place for a secret to surface.
        let config = crate::runtime::LaunchConfig {
            env: vec![(
                "ANTHROPIC_API_KEY".to_string(),
                "sk-ant-super-secret".to_string(),
            )],
            ..crate::runtime::LaunchConfig::new(ThreadId::new(), "/tmp")
        };
        let hint = super::super::account_hint(&config).expect("no hint");
        assert!(!hint.contains("sk-ant-super-secret"), "{hint}");
        assert!(hint.contains("ANTHROPIC_API_KEY"), "{hint}");

        let mut n = normalizer();
        n.set_account_hint(Some(hint));
        let events = n.ingest(&serde_json::json!({
            "type": "result", "subtype": "success", "is_error": true,
            "result": "API Error: 401 authentication_error"
        }));
        let failed = events.iter().find(|e| e.kind() == "thread.failed").unwrap();
        match &failed.payload {
            EventPayload::ThreadFailed { reason, .. } => {
                assert!(!reason.contains("sk-ant-super-secret"), "{reason}")
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn a_profile_with_no_config_dir_says_it_runs_the_default_account() {
        // The trap: a profile that sets nothing runs `~/.claude`, which is often not
        // the account the user signs into from their shell. "Re-authenticate" alone
        // sends them to fix the wrong account.
        let config = crate::runtime::LaunchConfig::new(ThreadId::new(), "/tmp");
        let hint = super::super::account_hint(&config).expect("no hint");
        assert!(hint.contains("default account"), "{hint}");
        assert!(hint.contains("CLAUDE_CONFIG_DIR"), "{hint}");
    }

    #[test]
    fn a_config_dir_profile_is_named_over_a_generic_account() {
        let config = crate::runtime::LaunchConfig {
            env: vec![
                (
                    "CLAUDE_CONFIG_DIR".to_string(),
                    "/Users/dev/.claude-work".to_string(),
                ),
                ("ANTHROPIC_API_KEY".to_string(), "sk-x".to_string()),
            ],
            ..crate::runtime::LaunchConfig::new(ThreadId::new(), "/tmp")
        };
        let hint = super::super::account_hint(&config).unwrap();
        assert!(hint.contains("/Users/dev/.claude-work"), "{hint}");
    }

    #[test]
    fn a_hook_that_starts_produces_no_event() {
        // Recording the start as well as the outcome would double every hook in the
        // timeline for no added information.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_started",
            "hook_id": "abc", "hook_name": "SessionStart:startup",
            "hook_event": "SessionStart"
        }));
        assert!(events.is_empty());
    }

    #[test]
    fn a_successful_hook_is_recorded_without_cluttering_the_timeline() {
        // Shape taken from a real `--include-hook-events` stream.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_id": "8b8684da", "hook_name": "SessionStart:startup",
            "hook_event": "SessionStart",
            "stdout": "{\"continue\":true,\"suppressOutput\":true}\n",
            "stderr": "", "exit_code": 0, "outcome": "success"
        }));
        assert!(events.is_empty(), "a working hook is not news: {events:?}");

        assert_eq!(n.hook_runs.len(), 1);
        let run = &n.hook_runs[0];
        assert_eq!(run.name, "SessionStart:startup");
        assert_eq!(run.event, "SessionStart");
        assert_eq!(run.exit_code, 0);
        assert!(!run.is_tervin);
        assert!(run.message.is_none(), "empty stderr should not be stored");
    }

    #[test]
    fn a_hook_that_blocks_becomes_a_provider_native_denial() {
        // The user's own hook decided. Attributing it to Tervin would claim a
        // decision Tervin did not make — and the timeline has to say who did.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
            "stderr": "Blocked: no writes to production.",
            "exit_code": 2, "outcome": "blocked"
        }));

        let denied = events
            .iter()
            .find(|e| e.kind() == "permission.denied")
            .expect("no permission.denied");
        match &denied.payload {
            EventPayload::PermissionDenied {
                action,
                authority,
                reason,
                ..
            } => {
                assert_eq!(action, "PreToolUse:Bash");
                assert_eq!(*authority, DecisionAuthority::ProviderNative);
                assert!(reason.as_deref().is_some_and(|r| r.contains("production")));
            }
            other => panic!("got {other:?}"),
        }
        // And it shows up as a denial on the session, alongside the runtime's own.
        assert!(n.denials.iter().any(|d| d.contains("production")));
    }

    #[test]
    fn a_hook_that_denies_in_its_json_is_a_provider_native_denial_too() {
        // How circuit-breaker's plugin refuses: exit 0, and the answer on stdout. Tervin's own
        // client never prints there, so a refusal read from it is somebody else's.
        let said = |event: &str, decision: &str| {
            serde_json::json!({
                "type": "system", "subtype": "hook_response",
                "hook_name": format!("{event}:Edit"), "hook_event": event,
                "stdout": serde_json::json!({ "hookSpecificOutput": {
                    "hookEventName": event, "permissionDecision": decision,
                    "permissionDecisionReason": "OBSERVE is for looking.",
                }}).to_string(),
                "stderr": "", "exit_code": 0, "outcome": "success"
            })
        };
        let mut n = normalizer();
        let events = n.ingest(&said("PreToolUse", "deny"));
        assert_eq!(events.len(), 1, "{events:?}");
        match &events[0].payload {
            EventPayload::PermissionDenied {
                authority, reason, ..
            } => {
                assert_eq!(*authority, DecisionAuthority::ProviderNative);
                assert_eq!(reason.as_deref(), Some("OBSERVE is for looking."));
            }
            other => panic!("got {other:?}"),
        }
        assert_eq!(n.denials, ["PreToolUse:Edit: OBSERVE is for looking."]);

        // Neither another answer nor another event is a refusal of a call.
        assert!(n.ingest(&said("PreToolUse", "defer")).is_empty());
        assert!(n.ingest(&said("PreToolUse", "allow")).is_empty());
        assert!(n.ingest(&said("PostToolUse", "deny")).is_empty());
    }

    #[test]
    fn a_failing_hook_is_reported_because_nothing_else_would_say_so() {
        // A broken hook silently changes how every session behaves.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PostToolUse:Edit", "hook_event": "PostToolUse",
            "stderr": "prettier: command not found",
            "exit_code": 127, "outcome": "error"
        }));

        let diagnostic = events
            .iter()
            .find(|e| e.kind() == "diagnostic.detected")
            .expect("no diagnostic");
        assert!(
            diagnostic.summary.contains("PostToolUse:Edit"),
            "the failing hook must be named: {}",
            diagnostic.summary
        );
        match &diagnostic.payload {
            EventPayload::DiagnosticDetected {
                message, source, ..
            } => {
                assert!(message.contains("prettier"));
                assert_eq!(source.as_deref(), Some("claude-code/hook"));
            }
            other => panic!("got {other:?}"),
        }
        // A failure is not a block: the tool still ran.
        assert!(!events.iter().any(|e| e.kind() == "permission.denied"));
    }

    #[test]
    fn tervins_own_gate_is_not_double_reported_as_a_user_hook() {
        // The gate emits its own events. Counting them here would both duplicate
        // them and present Tervin's work as the user's configuration.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
            "stderr": "PreToolUse:Bash hook error: [/Apps/Tervin --tervin-hook /run/h.sock]: \
                       Denied by Tervin Rules: irreversible",
            "exit_code": 2, "outcome": "blocked"
        }));
        assert!(
            events.is_empty(),
            "Tervin's gate reports itself: {events:?}"
        );

        // Still recorded, and marked so the UI can tell them apart.
        assert_eq!(n.hook_runs.len(), 1);
        assert!(n.hook_runs[0].is_tervin);
        assert!(n.denials.is_empty(), "the gate records its own denials");
    }

    #[test]
    fn a_block_that_echoes_only_tervins_reason_is_tervins() {
        // Claude Code 2.1.358, seen 2027-01-01: the hook's stderr alone, with no command line.
        let blocked = |said: &str| {
            serde_json::json!({
                "type": "system", "subtype": "hook_response",
                "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
                "stdout": "", "stderr": said, "exit_code": 2, "outcome": "error"
            })
        };
        let mut n = normalizer();
        n.ingest(&shell_line("t1", "ls"));
        n.refused("t1", "Denied by Tervin Rules: not here".into());
        let events = n.ingest(&blocked("Denied by Tervin Rules: not here\n"));
        assert!(events.is_empty(), "said twice: {events:?}");
        assert!(n.hook_runs[0].is_tervin);

        // Another hook that blocks the same call is still its own.
        let events = n.ingest(&blocked("no writes to production"));
        assert_eq!(kinds(&events), ["permission.denied"]);
        assert!(!n.hook_runs[1].is_tervin);
    }

    /// Shape copied from a real session, not invented.
    fn task_progress(tools: u64, tokens: u64, description: &str) -> serde_json::Value {
        serde_json::json!({
            "type": "system", "subtype": "task_progress",
            "description": description,
            "last_tool_name": "Read",
            "session_id": "9443933a-9e17-4bee-9255-59879e365cca",
            "subagent_type": "Explore",
            "task_id": "a91691aff493eeff9",
            "tool_use_id": "toolu_01YCTLiAk7kgCRN5orFTFBAf",
            "usage": {"duration_ms": 22979, "tool_uses": tools, "total_tokens": tokens},
            "uuid": "e642c7f2-48b1-47af-a258-bedaca5ebf93"
        })
    }

    #[test]
    fn paths_read_as_they_do_inside_the_project() {
        // The reported case, from a real session: `src/inventory.py` beside
        // `tervin-testbed/README.md`. Both are in one repository — one nested, one
        // at the root — and taking the last two segments regardless of depth made
        // the root file wear the name of the directory holding the whole project,
        // so nothing about the pair said they were neighbours.
        let cwd = "/Users/dev/tervin-testbed";
        assert_eq!(
            short_path("/Users/dev/tervin-testbed/src/inventory.py", cwd),
            "src/inventory.py"
        );
        assert_eq!(
            short_path("/Users/dev/tervin-testbed/README.md", cwd),
            "README.md"
        );
        assert_eq!(
            short_path("/Users/dev/tervin-testbed/a/b/c/deep.rs", cwd),
            "a/b/c/deep.rs",
            "depth is not truncated: a relative path is already short, and cutting \
             it loses the part that identifies the file"
        );
    }

    #[test]
    fn a_path_with_two_slashes_after_the_project_reads_as_the_file_it_names() {
        // #504: never as a path from the root.
        assert_eq!(short_path("/work//report.txt", "/work"), "report.txt");
        assert_eq!(short_path("/work///a//b", "/work/"), "a/b");
        assert_eq!(short_path("/work//", "/work"), "/work//");
        // Past a `..` as it always read, so a rule for `Write /` still sees it leave.
        assert_eq!(
            short_path("/work//../archive/report.txt", "/work"),
            "/../archive/report.txt"
        );
        assert_eq!(short_path("/work/a/../b", "/work"), "a/../b");
        assert_eq!(
            summarise_tool_input(
                "Read",
                &serde_json::json!({"file_path": "/work//report.txt"}),
                "/work"
            ),
            "report.txt"
        );
    }

    #[test]
    fn a_path_outside_the_project_stays_absolute() {
        // Genuinely news. An agent reading outside the directory it was given is
        // worth noticing, and abbreviating it would hide the one case that matters.
        assert_eq!(short_path("/etc/hosts", "/Users/dev/proj"), "/etc/hosts");
        // A directory that merely shares a prefix is not inside it.
        assert_eq!(
            short_path("/Users/dev/proj-other/x.rs", "/Users/dev/proj"),
            "/Users/dev/proj-other/x.rs"
        );
    }

    #[test]
    fn a_working_subagent_is_reported_rather_than_discarded() {
        // The case this exists for. A `Task` hands off to a subagent that can read
        // twenty files over several minutes, and every one of those was thrown away
        // as unclassified. The timeline showed the parent's single call and then
        // nothing, so a Thread doing plenty of work read as a Thread that had died —
        // which is how it was read, and nudged, and reported as stopped.
        let mut n = normalizer();
        let events = n.ingest(&task_progress(10, 157251, "Reading ThreadPanel.tsx"));

        let progress = events
            .iter()
            .find(|e| e.kind() == "subagent.progress")
            .expect("a subagent at work is news");
        match &progress.payload {
            EventPayload::SubagentProgress {
                subagent_type,
                description,
                tool_uses,
                total_tokens,
                tool_use_id,
                ..
            } => {
                assert_eq!(subagent_type, "Explore");
                assert_eq!(description, "Reading ThreadPanel.tsx");
                assert_eq!(*tool_uses, 10);
                assert_eq!(*total_tokens, 157251);
                // Carries its parent, so its work can be attributed rather than
                // appearing to be the main agent's.
                assert_eq!(tool_use_id, "toolu_01YCTLiAk7kgCRN5orFTFBAf");
            }
            other => panic!("got {other:?}"),
        }
        assert!(
            !events.iter().any(|e| e.kind() == "runtime.unclassified"),
            "a subagent is not an unclassified runtime message"
        );
    }

    #[test]
    fn a_subagent_is_reported_as_finished_when_its_task_returns() {
        // The runtime announces a subagent's progress and never its completion. Left
        // alone, the last thing the timeline says is that a subagent was working,
        // which is indistinguishable from one still working an hour later.
        let mut n = normalizer();
        n.ingest(&task_progress(10, 157251, "Reading ThreadPanel.tsx"));
        n.ingest(&serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": "toolu_01YCTLiAk7kgCRN5orFTFBAf",
                "name": "Task", "input": {"description": "explore"}
            }]}
        }));

        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result",
                "tool_use_id": "toolu_01YCTLiAk7kgCRN5orFTFBAf",
                "content": "done"
            }]}
        }));

        let finished = events
            .iter()
            .find(|e| e.kind() == "subagent.finished")
            .expect("the subagent's end must be reported");
        match &finished.payload {
            EventPayload::SubagentFinished {
                subagent_type,
                tool_uses,
                total_tokens,
                ..
            } => {
                assert_eq!(subagent_type, "Explore");
                // Carried from the last progress report, because the completion
                // itself says nothing about what the subagent actually did.
                assert_eq!(*tool_uses, 10);
                assert_eq!(*total_tokens, 157251);
            }
            other => panic!("got {other:?}"),
        }
    }

    #[test]
    fn an_unrelated_tool_completing_does_not_end_the_subagent() {
        // A subagent runs while the parent is idle, but the parent's own earlier
        // tools can still be settling. Only the `Task` it belongs to ends it.
        let mut n = normalizer();
        n.ingest(&task_progress(3, 900, "Reading store.ts"));
        let events = n.ingest(&serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": "toolu_somethingelse",
                "content": "ok"
            }]}
        }));
        assert!(!events.iter().any(|e| e.kind() == "subagent.finished"));
    }

    #[test]
    fn the_reasoning_token_meter_is_reported_as_a_count_and_never_as_text() {
        // The payload verbatim from the owner's store, where 381 of these had been
        // going to the unclassified bucket. The point of copying it rather than
        // writing a plausible one is that it settles what `thinking_tokens` contains:
        // two numbers, a session, a subtype and a uuid. There is no reasoning text on
        // it, which is why the event this becomes is a meter and not a trace.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "estimated_tokens": 392,
            "estimated_tokens_delta": 42,
            "session_id": "a638e042-8380-4355-981c-36e368e7882d",
            "subtype": "thinking_tokens",
            "type": "system",
            "uuid": "97beeb62-55ba-438a-b27d-e479a6e6da67"
        }));

        let meter = events
            .iter()
            .find(|e| e.kind() == "reasoning.progress")
            .expect("the reasoning meter is the whole point of the arm");
        match &meter.payload {
            EventPayload::ReasoningProgress {
                estimated_tokens,
                delta,
            } => {
                assert_eq!(*estimated_tokens, 392);
                assert_eq!(*delta, 42);
            }
            other => panic!("got {other:?}"),
        }

        // The claim that keeps this honest. Nothing here is the agent talking, and an
        // `agent.message` built from a token count would be Tervin inventing words for
        // an agent that had not said any.
        assert!(
            !events.iter().any(|e| e.kind() == "agent.message"),
            "a token count is not a message: {:?}",
            kinds(&events)
        );
        assert!(
            !events.iter().any(|e| e.kind() == "runtime.unclassified"),
            "the meter is classified now: {:?}",
            kinds(&events)
        );
        // No state churn. One of these arrives per hundred tokens or so, and a
        // `thread.state` behind each would restate the same state hundreds of times a
        // turn while nothing about the state had changed.
        assert!(
            !events.iter().any(|e| e.kind() == "thread.state"),
            "a heartbeat is not a transition: {:?}",
            kinds(&events)
        );
        assert!(
            meter.raw.is_some(),
            "the payload is kept, as every classified subtype keeps its own"
        );
    }

    /// The recorded `task_started` for one of the three subagents in the owner's
    /// session, with only its multi-kilobyte `prompt` dropped.
    fn task_started(tool_use_id: &str) -> serde_json::Value {
        serde_json::json!({
            "description": "Read testing docs and standards",
            "session_id": "0fab0071-8d62-467b-bebd-7b9136eab7b4",
            "subagent_type": "Explore",
            "subtype": "task_started",
            "task_id": "a96b894b0c785b475",
            "task_type": "local_agent",
            "tool_use_id": tool_use_id,
            "type": "system",
            "uuid": "65ccc1f0-a3fb-4468-acad-f4edcedf6dfc"
        })
    }

    /// The recorded `task_notification` for that same subagent, its 42kB `summary`
    /// shortened. The `usage` is the real one.
    fn task_notification(tool_use_id: &str, status: &str) -> serde_json::Value {
        serde_json::json!({
            "output_file": "/private/tmp/claude-501/tasks/a96b894b0c785b475.output",
            "session_id": "0fab0071-8d62-467b-bebd-7b9136eab7b4",
            "status": status,
            "subtype": "task_notification",
            "summary": "# Tervin Testing Report\n\nRepo root: ...",
            "task_id": "a96b894b0c785b475",
            "tool_use_id": tool_use_id,
            "type": "system",
            "usage": {"duration_ms": 405247, "tool_uses": 33, "total_tokens": 137677},
            "uuid": "8b4e0e1e-0000-4000-8000-000000000001"
        })
    }

    fn agent_tool_use(tool_use_id: &str) -> serde_json::Value {
        serde_json::json!({
            "type": "assistant",
            "message": {"content": [{
                "type": "tool_use", "id": tool_use_id, "name": "Agent",
                "input": {"description": "Read testing docs and standards",
                          "subagent_type": "Explore"}
            }]}
        })
    }

    fn tool_result(tool_use_id: &str) -> serde_json::Value {
        serde_json::json!({
            "type": "user",
            "message": {"content": [{
                "type": "tool_result", "tool_use_id": tool_use_id,
                "content": "Task started: a96b894b0c785b475"
            }]}
        })
    }

    #[test]
    fn a_subagent_start_is_reported_before_its_first_progress_report() {
        // The gap this closes. A progress report is the runtime's second word about a
        // subagent, not its first, and in the recorded session the first one landed
        // thirty-four events after the launch — so the earliest a reader could learn a
        // subagent existed was one already several tools deep, and a subagent that
        // failed before reporting anything was never mentioned at all.
        let mut n = normalizer();
        let events = n.ingest(&task_started("toolu_018AQdVTEBsfqqJ9QNYzyEQt"));

        let start = events
            .iter()
            .find(|e| e.kind() == "subagent.progress")
            .expect("a subagent starting is news");
        match &start.payload {
            EventPayload::SubagentProgress {
                tool_use_id,
                subagent_type,
                description,
                tool_uses,
                total_tokens,
                ..
            } => {
                assert_eq!(tool_use_id, "toolu_018AQdVTEBsfqqJ9QNYzyEQt");
                assert_eq!(subagent_type, "Explore");
                assert_eq!(description, "Read testing docs and standards");
                // Zero because nothing has been done, and the payload carries no
                // `usage` at all. A count of nothing is still the count.
                assert_eq!(*tool_uses, 0);
                assert_eq!(*total_tokens, 0);
            }
            other => panic!("got {other:?}"),
        }
        assert!(
            !events.iter().any(|e| e.kind() == "runtime.unclassified"),
            "a subagent launching is not an unclassified runtime message"
        );

        // And the start does not pre-empt the counts: the first real progress report
        // still lands with what the subagent had actually done by then.
        let later = n.ingest(&task_progress(10, 157251, "Reading docs/ARCHITECTURE.md"));
        assert!(later.iter().any(|e| matches!(
            &e.payload,
            EventPayload::SubagentProgress { tool_uses: 10, .. }
        )));
    }

    #[test]
    fn a_finished_background_task_is_not_reported_as_a_second_subagent_finishing() {
        // The recorded order, which is the whole difficulty. The `Agent` call hands
        // back a task handle within seconds — four to nine events later in all three
        // of the owner's subagents — and the work runs on behind it for minutes,
        // ending at a `task_notification` and nowhere else. Two things could claim
        // the finish, and exactly one may.
        let id = "toolu_018AQdVTEBsfqqJ9QNYzyEQt";
        let mut n = normalizer();
        let mut all = Vec::new();

        all.extend(n.ingest(&task_started(id)));
        all.extend(n.ingest(&agent_tool_use(id)));

        // The launch returning. Nothing has finished: the subagent has not yet filed
        // its first progress report.
        let returned = n.ingest(&tool_result(id));
        assert!(
            !returned.iter().any(|e| e.kind() == "subagent.finished"),
            "the launch returning a handle is not the subagent finishing: {:?}",
            kinds(&returned)
        );
        all.extend(returned);

        all.extend(n.ingest(&task_progress(12, 40_000, "Reading docs/ARCHITECTURE.md")));
        all.extend(n.ingest(&task_progress(33, 137_677, "Reading CONTRIBUTING.md")));

        let finished_at_notification = n.ingest(&task_notification(id, "completed"));
        all.extend(finished_at_notification);

        let finishes: Vec<_> = all
            .iter()
            .filter(|e| e.kind() == "subagent.finished")
            .collect();
        assert_eq!(
            finishes.len(),
            1,
            "exactly one end for one subagent: {:?}",
            all.iter().map(|e| e.summary.as_str()).collect::<Vec<_>>()
        );
        match &finishes[0].payload {
            EventPayload::SubagentFinished {
                tool_use_id,
                subagent_type,
                tool_uses,
                total_tokens,
                elapsed_ms,
            } => {
                assert_eq!(tool_use_id, id);
                // Named, though the notification itself never says what kind of
                // subagent it was — carried from the launch that announced it.
                assert_eq!(subagent_type, "Explore");
                // The notification's own accounting, not the last progress report's.
                assert_eq!(*tool_uses, 33);
                assert_eq!(*total_tokens, 137_677);
                assert_eq!(*elapsed_ms, 405_247);
            }
            other => panic!("got {other:?}"),
        }

        // A repeat says nothing. The runtime restating a completed task must not
        // produce a second end for a subagent that ended once.
        let again = n.ingest(&task_notification(id, "completed"));
        assert!(
            !again.iter().any(|e| e.kind() == "subagent.finished"),
            "a restatement is not a second ending: {:?}",
            kinds(&again)
        );
        assert!(
            again.iter().any(|e| e.kind() == "runtime.unclassified"),
            "and it is still kept rather than dropped: {:?}",
            kinds(&again)
        );
    }

    /// One line of the session T001b recorded with Tervin's hooks beside the stream:
    /// a worktree-isolated subagent launched, reporting once, stopping and completing
    /// (research R14). The hook stdin for the same subagent is in `claude-hooks/`.
    fn recorded_line(subtype: &str) -> serde_json::Value {
        include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl")
            .lines()
            .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
            .find(|v| v["subtype"] == subtype)
            .unwrap_or_else(|| panic!("no recorded {subtype}"))
    }

    fn recorded_hook(event: &str) -> serde_json::Value {
        let text = match event {
            "SubagentStart" => include_str!("../../tests/fixtures/claude-hooks/SubagentStart.json"),
            "SubagentStop" => include_str!("../../tests/fixtures/claude-hooks/SubagentStop.json"),
            "Stop" => include_str!("../../tests/fixtures/claude-hooks/Stop.json"),
            "SessionStart" => include_str!("../../tests/fixtures/claude-hooks/SessionStart.json"),
            other => panic!("no recorded {other}"),
        };
        serde_json::from_str(text).unwrap()
    }

    /// The `tool_use_id` of every subagent event, in order: the key the Thread panel
    /// draws a live subagent by, so one subagent has to be one id.
    fn subagent_ids(events: &[TervinEvent]) -> Vec<(&'static str, String)> {
        events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::SubagentProgress { tool_use_id, .. } => {
                    Some(("subagent.progress", tool_use_id.clone()))
                }
                EventPayload::SubagentFinished { tool_use_id, .. } => {
                    Some(("subagent.finished", tool_use_id.clone()))
                }
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_subagent_is_started_once_whichever_source_arrives_first() {
        // The hook's `agent_id` is the stream's `task_id` (research R14), which is the one
        // key both carry; the two arrive on different channels and either can be first.
        let tool_use_id = recorded_line("task_started")["tool_use_id"]
            .as_str()
            .unwrap()
            .to_string();
        let agent_id = recorded_hook("SubagentStart")["agent_id"]
            .as_str()
            .unwrap()
            .to_string();
        assert_eq!(recorded_line("task_started")["task_id"], agent_id.as_str());
        assert_ne!(
            tool_use_id, agent_id,
            "the key is not the launching call's id"
        );

        for hook_first in [false, true] {
            let mut n = normalizer();
            let mut all = Vec::new();
            if hook_first {
                all.extend(n.hook_event(&recorded_hook("SubagentStart")));
                all.extend(n.ingest(&recorded_line("task_started")));
            } else {
                all.extend(n.ingest(&recorded_line("task_started")));
                all.extend(n.hook_event(&recorded_hook("SubagentStart")));
            }
            all.extend(n.ingest(&recorded_line("task_progress")));
            all.extend(n.ingest(&recorded_line("task_notification")));

            let first = if hook_first { &agent_id } else { &tool_use_id };
            assert_eq!(
                subagent_ids(&all),
                [
                    ("subagent.progress", first.clone()),
                    ("subagent.progress", first.clone()),
                    ("subagent.finished", first.clone()),
                ],
                "hook first: {hook_first}; one start, one report, one finish, one id"
            );
        }
    }

    #[test]
    fn a_subagent_stop_is_not_a_finish() {
        // `SubagentStop` fires when a subagent tries to stop, and another hook can send it
        // back to work (research R13), so it is an attempt and never the end.
        let mut n = normalizer();
        n.ingest(&recorded_line("task_started"));
        let stopped = n.hook_event(&recorded_hook("SubagentStop"));
        assert!(stopped.is_empty(), "{:?}", kinds(&stopped));
    }

    #[test]
    fn a_subagent_finishes_once_from_its_completion_with_the_transcript_in_raw() {
        let mut n = normalizer();
        n.ingest(&recorded_line("task_started"));
        n.hook_event(&recorded_hook("SubagentStop"));
        let finished = n.ingest(&recorded_line("task_notification"));
        let finish = finished
            .iter()
            .find(|e| e.kind() == "subagent.finished")
            .expect("the completion is the finish");
        let pointer = &finish.raw.as_ref().expect("a finish keeps its raw").pointer;
        let body = &n
            .raw_sink
            .iter()
            .find(|(p, _)| p == pointer)
            .expect("the raw was stashed")
            .1;
        let transcript = recorded_hook("SubagentStop")["agent_transcript_path"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(body.contains(&transcript), "{body}");
        assert!(
            body.contains("\"task_notification\""),
            "the stream's own line is kept: {body}"
        );

        let again = n.ingest(&recorded_line("task_notification"));
        assert!(!again.iter().any(|e| e.kind() == "subagent.finished"));
    }

    #[test]
    fn counts_arriving_after_the_start_update_it_and_nothing_after_the_finish_does() {
        let agent_id = recorded_hook("SubagentStart")["agent_id"]
            .as_str()
            .unwrap()
            .to_string();
        let mut n = normalizer();
        n.hook_event(&recorded_hook("SubagentStart"));
        let report = n.ingest(&recorded_line("task_progress"));
        match &report
            .iter()
            .find(|e| e.kind() == "subagent.progress")
            .expect("a report after the start is still news")
            .payload
        {
            EventPayload::SubagentProgress {
                tool_use_id,
                tool_uses,
                ..
            } => {
                assert_eq!(tool_use_id, &agent_id, "the id the timeline already knows");
                assert_eq!(*tool_uses, 1);
            }
            other => panic!("got {other:?}"),
        }
        n.ingest(&recorded_line("task_started"));
        n.ingest(&recorded_line("task_notification"));

        // A report after the finish would put a finished subagent back on the panel.
        let late = n.ingest(&recorded_line("task_progress"));
        assert!(subagent_ids(&late).is_empty(), "{:?}", kinds(&late));
        assert!(
            late.iter().any(|e| e.kind() == "runtime.unclassified"),
            "kept rather than dropped: {:?}",
            kinds(&late)
        );
    }

    #[test]
    fn a_replayed_start_does_not_bring_a_finished_subagent_back_to_finish_again() {
        // Code review round 1, finding 2: the hook's start, then the stream's lines 22, 46,
        // 22, 46 (start, completion, the same start, the same completion). The repeated
        // start found the finished record and re-armed its detached entry, so the repeated
        // completion reported a second `subagent.finished`.
        let line = |n: usize| -> serde_json::Value {
            let text = include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl")
                .lines()
                .nth(n - 1)
                .unwrap();
            serde_json::from_str(text).unwrap()
        };
        assert_eq!(line(22)["subtype"], "task_started");
        assert_eq!(line(46)["subtype"], "task_notification");
        let agent_id = recorded_hook("SubagentStart")["agent_id"]
            .as_str()
            .unwrap()
            .to_string();
        let tool_use_id = line(22)["tool_use_id"].as_str().unwrap().to_string();

        for hook_first in [true, false] {
            let mut n = normalizer();
            let mut all = Vec::new();
            if hook_first {
                all.extend(n.hook_event(&recorded_hook("SubagentStart")));
            }
            for at in [22, 46, 22] {
                all.extend(n.ingest(&line(at)));
            }
            let last = n.ingest(&line(46));
            all.extend(last.clone());

            let id = if hook_first { &agent_id } else { &tool_use_id };
            assert_eq!(
                subagent_ids(&all),
                [
                    ("subagent.progress", id.clone()),
                    ("subagent.finished", id.clone()),
                ],
                "hook first: {hook_first}; one start and one finish, whatever is replayed"
            );
            assert_eq!(kinds(&last), ["runtime.unclassified"], "kept, not dropped");
            assert!(last[0].raw.is_some());
        }
    }

    #[test]
    fn a_stop_for_an_unknown_subagent_stays_unclassified() {
        let mut n = normalizer();
        let events = n.hook_event(&recorded_hook("SubagentStop"));
        assert_eq!(kinds(&events), ["runtime.unclassified"]);
        assert!(events[0].raw.is_some(), "the payload is kept");
    }

    #[test]
    fn a_stop_is_an_attempt_and_the_turn_ends_at_the_result_line() {
        // Another hook can keep the model working past its own stop (research R13), so
        // the boundary a reader can rely on is the `result` line, never this.
        let mut n = normalizer();
        n.ingest(&recorded_line("init"));
        let state = n.state();
        let events = n.hook_event(&recorded_hook("Stop"));
        assert!(events.is_empty(), "{:?}", kinds(&events));
        assert_eq!(n.state(), state);
        let (_, transcript) = n.stop_attempt.clone().expect("the attempt is recorded");
        assert_eq!(
            transcript,
            recorded_hook("Stop")["transcript_path"].as_str().unwrap()
        );
    }

    #[test]
    fn a_hook_event_tervin_did_not_register_is_kept_unclassified() {
        let mut n = normalizer();
        let events = n.hook_event(&recorded_hook("SessionStart"));
        assert_eq!(kinds(&events), ["runtime.unclassified"]);
        assert!(events[0].raw.is_some());
    }

    #[test]
    fn what_goes_on_in_the_background_is_counted_until_it_is_over() {
        let mut n = normalizer();
        let mut most = 0;
        for line in
            include_str!("../../tests/fixtures/claude-stream/subagent-with-hooks.jsonl").lines()
        {
            n.ingest(&serde_json::from_str(line).unwrap());
            most = most.max(n.background());
        }
        assert_eq!((most, n.background()), (1, 0));
    }

    #[test]
    fn a_backgrounded_shell_command_is_never_reported_as_a_subagent() {
        // The fourth `task_started` in the owner's session is not a subagent at all:
        // `local_bash`, no `subagent_type`, and a `tool_use_id` belonging to an
        // ordinary `Bash` call. Classifying every `task_started` would have named a
        // shell command an agent, and then reported that agent finishing.
        let id = "toolu_01WEaHSUSSZRGynEaq3jGETz";
        let mut n = normalizer();

        let started = n.ingest(&serde_json::json!({
            "description": "Count skip sites precisely in integration tests",
            "session_id": "0fab0071-8d62-467b-bebd-7b9136eab7b4",
            "subtype": "task_started",
            "task_id": "bghdtwugb",
            "task_type": "local_bash",
            "tool_use_id": id,
            "type": "system",
            "uuid": "d85b5ad4-1b82-4a59-b66e-4e1d2316d0ac"
        }));
        assert!(
            !started.iter().any(|e| e.kind() == "subagent.progress"),
            "a backgrounded shell command is not a subagent: {:?}",
            kinds(&started)
        );
        // Visibly unclassified rather than silently dropped, with its payload kept, so
        // the next person can see exactly what Tervin declined to read.
        let unclassified = started
            .iter()
            .find(|e| e.kind() == "runtime.unclassified")
            .expect("kept rather than dropped");
        assert!(unclassified.raw.is_some());

        // And its completion stays a completion of nothing in particular.
        let done = n.ingest(&serde_json::json!({
            "output_file": "/private/tmp/claude-501/tasks/bghdtwugb.output",
            "session_id": "0fab0071-8d62-467b-bebd-7b9136eab7b4",
            "status": "completed",
            "subtype": "task_notification",
            "summary": "27",
            "task_id": "bghdtwugb",
            "tool_use_id": id,
            "type": "system",
            "uuid": "d85b5ad4-1b82-4a59-b66e-4e1d2316d0ad"
        }));
        assert!(
            !done.iter().any(|e| e.kind() == "subagent.finished"),
            "no subagent started, so none finished: {:?}",
            kinds(&done)
        );
    }

    #[test]
    fn a_subagent_that_did_not_finish_cleanly_is_not_reported_as_finished() {
        // `SubagentFinished` carries no outcome, so it can only ever say a subagent
        // ended well. A status the vocabulary cannot describe is left unclassified
        // with its payload, which is the honest answer — not reported as a success.
        let id = "toolu_018AQdVTEBsfqqJ9QNYzyEQt";
        let mut n = normalizer();
        n.ingest(&task_started(id));

        let events = n.ingest(&task_notification(id, "failed"));
        assert!(
            !events.iter().any(|e| e.kind() == "subagent.finished"),
            "a failure is not a finish this event can describe: {:?}",
            kinds(&events)
        );
        let kept = events
            .iter()
            .find(|e| e.kind() == "runtime.unclassified")
            .expect("kept rather than dropped");
        assert!(kept.raw.is_some());
    }

    #[test]
    fn the_subagent_tool_is_recognised_under_the_name_the_runtime_sends() {
        // Drift the store settled. All three subagent calls in the owner's session
        // were named `Agent`, and their ids matched the `task_started` `tool_use_id`s
        // exactly, so the `Task` arm matched none of them: every hand-off to a
        // subagent fell to the catch-all and said an external tool was in charge.
        let mut n = normalizer();
        let events = n.ingest(&agent_tool_use("toolu_018AQdVTEBsfqqJ9QNYzyEQt"));
        assert_eq!(
            n.state(),
            ThreadState::Understanding,
            "a subagent hand-off is not an unknown external tool"
        );

        // The other half of the same drift, and the half a reader sees. The name
        // decides the summary as well as the state, and under `Task` alone the row fell
        // to the fallback: the input dumped as JSON and cut at 160 characters, which
        // for this tool means the first 160 bytes of the subagent's prompt printed
        // where its one-line description belongs.
        let requested = events
            .iter()
            .find(|e| e.kind() == "tool.requested")
            .expect("a subagent hand-off is still a tool call");
        assert_eq!(requested.summary, "Agent: Read testing docs and standards");
    }

    #[test]
    fn a_gate_that_failed_is_still_recognised_as_tervins_own() {
        // The case that was wrong. When the gate blocks, the runtime echoes its command
        // line back and the flag is there to find. When the gate merely fails there is
        // no command line — only the hook's own stderr — so matching on the flag alone
        // recognised the gate exactly when it worked and missed it every time it broke.
        // Tervin then showed its own dead socket as a hook the user had configured.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
            "stderr": "Tervin hook: Tervin did not answer within 5s.",
            "exit_code": 1, "outcome": "error"
        }));

        assert!(
            events.is_empty(),
            "Tervin's own failure is not a diagnostic about the user's setup: {events:?}"
        );
        assert_eq!(n.hook_runs.len(), 1);
        assert!(
            n.hook_runs[0].is_tervin,
            "a gate failure carries no command line, so the stderr prefix has to carry it"
        );
    }

    #[test]
    fn the_hook_client_and_the_normalizer_agree_on_the_prefix() {
        // The two ends drifting apart is what caused the misattribution, and nothing
        // else would catch it: each side compiles perfectly well on its own.
        let mut n = normalizer();
        n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
            "stderr": format!(
                "{}could not reach Tervin at /run/h.sock (No such file or directory). \
                 This tool call was NOT checked against Tervin Rules.",
                crate::claude::hooks::HOOK_STDERR_PREFIX
            ),
            "exit_code": 1, "outcome": "error"
        }));
        assert!(n.hook_runs[0].is_tervin);
    }

    #[test]
    fn a_tervin_hook_run_that_names_a_protocol_fault_is_an_error_diagnostic() {
        // Tervin's own server sent a reply the client refused, or input arrived that it
        // could not answer as its event. The hook list alone is not where anyone would
        // see a server bug, so it is raised beside it (review-gate D1, "Loud").
        for (event, line) in [
            (
                "Stop",
                "protocol violation: Tervin answered \"Stop\" with a reply that event does not admit.",
            ),
            (
                "PreToolUse",
                "protocol error: PreToolUse arrived without a tool name and an object of tool \
                 input, so Tervin could not answer it.",
            ),
        ] {
            let mut n = normalizer();
            let stderr = format!("{}{line}", crate::claude::hooks::HOOK_STDERR_PREFIX);
            let events = n.ingest(&serde_json::json!({
                "type": "system", "subtype": "hook_response",
                "hook_name": event, "hook_event": event,
                "output": "", "stdout": "", "stderr": stderr,
                "exit_code": if event == "PreToolUse" { 2 } else { 1 },
                "outcome": "error"
            }));
            assert!(n.hook_runs[0].is_tervin, "{event}");
            let diagnostic = events
                .iter()
                .find_map(|e| match &e.payload {
                    EventPayload::DiagnosticDetected {
                        severity, message, ..
                    } => Some((*severity, message.clone())),
                    _ => None,
                })
                .unwrap_or_else(|| panic!("{event}: no diagnostic in {:?}", kinds(&events)));
            assert_eq!(diagnostic.0, Severity::Error, "{event}");
            assert_eq!(diagnostic.1, stderr, "{event}");
            assert!(
                !events.iter().any(|e| e.kind() == "permission.denied"),
                "a fault is not a refusal by anyone: {:?}",
                kinds(&events)
            );
        }
    }

    /// A `UserPromptSubmit` hook that timed out under `onFailure: "block"`, recorded with
    /// no model turn (research R14): as the user's `/bin/sleep 8`, and as a command line
    /// carrying Tervin's hook flag.
    fn timed_out_recording(whose: &str) -> Vec<serde_json::Value> {
        let text = match whose {
            "user" => include_str!(
                "../../tests/fixtures/claude-stream/user-prompt-submit-timed-out-user.jsonl"
            ),
            "tervin" => include_str!(
                "../../tests/fixtures/claude-stream/user-prompt-submit-timed-out-tervin.jsonl"
            ),
            other => panic!("no recording for {other}"),
        };
        text.lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    fn denial(events: &[TervinEvent]) -> Option<(String, DecisionAuthority, String)> {
        events.iter().find_map(|e| match &e.payload {
            EventPayload::PermissionDenied {
                action,
                authority,
                reason,
                ..
            } => Some((
                action.clone(),
                *authority,
                reason.clone().unwrap_or_default(),
            )),
            _ => None,
        })
    }

    #[test]
    fn init_skills_are_read_into_the_session_metadata_as_names_the_host_reported() {
        // Spec 038 T014: the names Claude Code says it found, as strings, namespaced ones
        // included. A report of what it found, not of what it used.
        let mut n = normalizer();
        n.ingest(&recorded_line("init"));
        assert_eq!(n.skills.len(), 19, "{:?}", n.skills);
        assert_eq!(n.skills[0], "deep-research");
        assert!(n.skills.iter().any(|s| s == "plugin-authoring"));
    }

    #[test]
    fn init_plugins_are_read_into_the_session_metadata() {
        // Every 2.1.325 session names its built-ins here (research R13, R14). Read, and
        // nothing concluded from them: a plugin list is not evidence of an overrule.
        let mut n = normalizer();
        n.ingest(&recorded_line("init"));
        assert_eq!(
            n.plugins,
            [
                "cc-plugin-agents-md",
                "cc-plugin-privacy",
                "cc-plugin-plugin-authoring"
            ]
        );
    }

    #[test]
    fn a_hook_that_timed_out_under_block_is_a_refusal_enforced_by_claude() {
        // The runtime blocked the prompt and says so only in this line. It was kept as
        // unclassified, so the refusal was in the raw timeline and credited to nobody.
        let mut n = normalizer();
        let events: Vec<TervinEvent> = timed_out_recording("user")
            .iter()
            .flat_map(|line| n.ingest(line))
            .collect();
        let (action, authority, reason) = denial(&events).expect("a block is a refusal");
        assert_eq!(action, "UserPromptSubmit (a hook timed out)");
        // Claude Code enforced it, through the user's own setting: not Tervin's decision.
        assert_eq!(authority, DecisionAuthority::ProviderNative);
        assert_eq!(
            reason,
            "Claude Code blocked UserPromptSubmit: your `/bin/sleep 8` hook timed out, and \
             onFailure is \"block\"."
        );
        assert!(
            !events.iter().any(|e| matches!(
                &e.payload,
                EventPayload::RuntimeUnclassified { source_type } if source_type == "system/informational"
            )),
            "the line is classified now: {:?}",
            kinds(&events)
        );
    }

    #[test]
    fn the_timed_out_hooks_failure_is_still_reported() {
        // Nothing is suppressed: the `cancelled` run is a true report that a hook timed
        // out, and the refusal stands beside it rather than replacing it.
        let mut n = normalizer();
        let events: Vec<TervinEvent> = timed_out_recording("user")
            .iter()
            .flat_map(|line| n.ingest(line))
            .collect();
        assert!(
            events.iter().any(|e| e.kind() == "diagnostic.detected"),
            "{:?}",
            kinds(&events)
        );
        assert!(denial(&events).is_some());
    }

    #[test]
    fn a_timed_out_tervin_hook_is_never_called_your_hook() {
        // Every line of the recording, in order, and every sentence it produces. The
        // `cancelled` run carries no command line and no stderr, so nothing in it says whose
        // hook it was, and its diagnostic is kept (D9) in words that name no owner.
        let mut n = normalizer();
        let events: Vec<TervinEvent> = timed_out_recording("tervin")
            .iter()
            .flat_map(|line| n.ingest(line))
            .collect();
        let said: Vec<(&str, String, Option<String>)> = events
            .iter()
            .map(|e| {
                let text = match &e.payload {
                    EventPayload::DiagnosticDetected { message, .. } => Some(message.clone()),
                    EventPayload::PermissionDenied { reason, .. } => reason.clone(),
                    EventPayload::ThreadCompleted { result, .. } => result.clone(),
                    _ => None,
                };
                (e.kind(), e.summary.clone(), text)
            })
            .collect();
        assert_eq!(
            said,
            [
                (
                    "diagnostic.detected",
                    "A `UserPromptSubmit` hook failed (exit 1)".to_string(),
                    Some("`UserPromptSubmit` exited 1 with no explanation.".to_string()),
                ),
                (
                    "thread.started",
                    "Session started · claude-opus-5-5".to_string(),
                    None
                ),
                ("thread.state", "Understanding".to_string(), None),
                (
                    "permission.denied",
                    "UserPromptSubmit blocked: a hook timed out".to_string(),
                    Some(
                        "Claude Code blocked UserPromptSubmit: Tervin's hook timed out, and \
                         onFailure is \"block\"."
                            .to_string()
                    ),
                ),
                ("cost.updated", "Usage updated".to_string(), None),
                (
                    "thread.completed",
                    "Completed".to_string(),
                    Some(
                        "UserPromptSubmit operation blocked by hook:\n[/bin/bash -c sleep 8 \
                         --tervin-hook /run/h.sock]: timed out; blocking because onFailure is \
                         \"block\""
                            .to_string()
                    ),
                ),
            ]
        );
        // And nowhere else in any payload either.
        for event in &events {
            let whole = serde_json::to_string(event).unwrap().to_lowercase();
            assert!(!whole.contains("your"), "{whole}");
        }
        let (_, authority, _) = denial(&events).expect("a block is a refusal");
        assert_eq!(authority, DecisionAuthority::ProviderNative);
    }

    #[test]
    fn a_line_that_differs_from_the_recorded_format_stays_unclassified() {
        let recorded = timed_out_recording("user")
            .into_iter()
            .find(|v| v["subtype"] == "informational")
            .unwrap();
        let near_misses: Vec<serde_json::Value> = vec![
            {
                let mut v = recorded.clone();
                v["level"] = serde_json::json!("info");
                v
            },
            {
                let mut v = recorded.clone();
                v["prevent_continuation"] = serde_json::json!(false);
                v
            },
            {
                let mut v = recorded.clone();
                v["content"] =
                    serde_json::json!(format!("{}\nand more", v["content"].as_str().unwrap()));
                v
            },
            {
                let mut v = recorded.clone();
                v["prompt_submit_outcome"]["no_verdict_kind"] = serde_json::json!("hook_failed");
                v
            },
            // `PreToolUse` blocks through an error tool result and writes no such line
            // (research R14), so a line naming it is not one this recogniser has seen.
            {
                let mut v = recorded.clone();
                v["content"] = serde_json::json!(
                    "PreToolUse operation blocked by hook:\n[/bin/sleep 8]: timed out; blocking because onFailure is \"block\""
                );
                v.as_object_mut().unwrap().remove("prompt_submit_outcome");
                v
            },
            {
                let mut v = recorded.clone();
                v["content"] = serde_json::json!(
                    "UserPromptSubmit operation blocked by hook:\n[/bin/sleep 8]: exited 3"
                );
                v
            },
        ];
        for line in near_misses {
            let mut n = normalizer();
            let events = n.ingest(&line);
            assert_eq!(kinds(&events), ["runtime.unclassified"], "{line}");
            assert!(events[0].raw.is_some(), "kept whole: {line}");
        }
    }

    #[test]
    fn a_user_hook_that_fails_is_still_reported_as_theirs() {
        // The other half of the fix: widening the match must not swallow the user's own
        // broken hooks, which are the reason the diagnostic exists at all.
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "system", "subtype": "hook_response",
            "hook_name": "PreToolUse:Bash", "hook_event": "PreToolUse",
            "stderr": "my-gate.sh: line 3: jq: command not found",
            "exit_code": 127, "outcome": "error"
        }));
        assert!(!n.hook_runs[0].is_tervin);
        assert!(events.iter().any(|e| e.kind() == "diagnostic.detected"));
    }

    #[test]
    fn an_error_result_fails_the_thread() {
        let mut n = normalizer();
        let events = n.ingest(&serde_json::json!({
            "type": "result", "subtype": "error_max_turns", "is_error": true
        }));
        assert_eq!(n.state(), ThreadState::Failed);
        let failed = events
            .iter()
            .find_map(|e| match &e.payload {
                EventPayload::ThreadFailed { recoverable, .. } => Some(*recoverable),
                _ => None,
            })
            .expect("no thread.failed");
        assert_eq!(failed, Some(true));
    }

    #[test]
    fn a_process_that_dies_mid_run_is_reported_as_disconnected() {
        let mut n = normalizer();
        let events = n.disconnected("process exited with status 1");
        assert_eq!(n.state(), ThreadState::Disconnected);
        assert_eq!(kinds(&events), vec!["thread.failed"]);
    }

    #[test]
    fn a_thread_tervin_ended_is_not_said_to_have_ended_unexpectedly() {
        let mut n = normalizer();
        let events = n.ended("process exited with status 0");
        assert_eq!(n.state(), ThreadState::Interrupted);
        assert_eq!(kinds(&events), vec!["thread.failed"]);
        assert_eq!(events[0].summary, "Ended from Tervin");
    }

    #[test]
    fn a_completed_thread_is_not_overwritten_by_a_later_disconnect() {
        let mut n = normalizer();
        n.ingest(&serde_json::json!({"type":"result","subtype":"success","is_error":false}));
        assert!(n.disconnected("exited").is_empty());
        assert_eq!(n.state(), ThreadState::Completed);
    }

    #[test]
    fn attachments_are_recorded_as_explicit_context() {
        // Local-first privacy: what left the machine is always on the record.
        let mut n = normalizer();
        let events = n.user_prompt(
            "fix this",
            &[crate::runtime::Attachment::File {
                path: "src/a.rs".to_string(),
            }],
        );
        assert_eq!(kinds(&events)[0], "context.attached");
        match &events[0].payload {
            EventPayload::ContextAttached { description, .. } => {
                assert!(description.contains("src/a.rs"))
            }
            _ => unreachable!(),
        }
    }

    #[test]
    fn a_hook_refusal_is_settled_by_the_calls_own_result_and_hides_nobody_elses() {
        // Review round 1 of failed-run-950.
        let reason = "Denied by Tervin Rules: blocked";
        let result = |content: &str, extra: Value| {
            let mut line = shell_result("t1", true, extra);
            line["message"]["content"][0]["content"] = content.into();
            line
        };
        let summary = serde_json::json!({"type": "result", "subtype": "success", "permission_denials":
            [{"tool_name": "Bash", "tool_use_id": "t1", "tool_input": {"command": "ls"}}]});
        let refused = || {
            let mut n = normalizer();
            n.asked_by(Asks::Hook);
            n.ingest(&shell_line("t1", "ls"));
            n.asked("t1");
            n.refused("t1", reason.into());
            n
        };
        let denials = |events: &[TervinEvent]| {
            let all = kinds(events).into_iter();
            all.filter(|k| *k == "permission.denied").count()
        };

        // Carried by the result: said by Tervin already, here and in the summary.
        let mut n = refused();
        let mut told = n.ingest(&result(reason, serde_json::json!({})));
        told.extend(n.ingest(&summary));
        assert_eq!((denials(&told), commands(&told).len()), (0, 0));

        // Not carried yet, so the runtime's own word stands.
        assert_eq!(denials(&refused().ingest(&summary)), 1);

        // It ran all the same, and printed the refusal's words.
        let streams = serde_json::json!({"tool_use_result": {"stdout": reason, "stderr": ""}});
        let told = refused().ingest(&result(reason, streams));
        assert!(commands(&told).contains(&"command.started"));

        // The permission prompt's sender still hears of its own refusal.
        let mut n = refused();
        let (report, mut reported) = tokio::sync::oneshot::channel();
        n.await_refusal("t1".into(), "Not here.".into(), report);
        n.refused("t1", reason.into());
        n.ingest(&result("Not here.", serde_json::json!({})));
        assert_eq!(reported.try_recv().unwrap(), Delivery::Stopped);
    }

    #[test]
    fn a_refused_edit_is_a_refusal_whatever_shape_its_result_has() {
        let mut n = normalizer();
        n.ingest(
            &serde_json::json!({"type": "assistant", "message": {"content": [{
                "type": "tool_use", "id": "t1", "name": "Edit", "input": {"file_path": "/a"}
            }]}}),
        );
        let mut line = shell_result(
            "t1",
            true,
            serde_json::json!({"tool_use_result": {"error": "Permission denied"}}),
        );
        line["message"]["content"][0]["content"] = "Permission denied".into();
        assert!(kinds(&n.ingest(&line)).contains(&"permission.denied"));
    }

    #[test]
    fn a_refusal_is_tervins_once_and_only_where_the_calls_result_carries_it() {
        // The recorded run: `probe-a` was refused with "driver denied" over `can_use_tool`.
        let recorded: Vec<Value> =
            include_str!("../../tests/fixtures/claude-stream/tool-deferred.jsonl")
                .lines()
                .map(|line| serde_json::from_str(line).unwrap())
                .collect();
        let call = "toolu_01KYcqcZJPptCfKX5tvDJZJt";
        let replay = |reason: &str| {
            let mut n = normalizer();
            let (report, mut reported) = tokio::sync::oneshot::channel();
            n.await_refusal(call.into(), reason.into(), report);
            let provider = recorded
                .iter()
                .flat_map(|line| n.ingest(line))
                .filter(|event| match &event.payload {
                    EventPayload::PermissionDenied { action, .. } => action.contains("probe-a"),
                    _ => false,
                })
                .count();
            (reported.try_recv().unwrap(), provider)
        };
        assert_eq!(replay("driver denied"), (Delivery::Stopped, 0));
        assert_eq!(replay("").0, Delivery::PassedOn);
        // Something else answered first: the call's result is not what Tervin sent.
        let (delivery, provider) = replay("Denied by the user.");
        assert_eq!(delivery, Delivery::PassedOn);
        assert!(provider > 0, "the runtime's own refusal went unsaid");
    }

    #[test]
    fn tervin_decisions_are_attributed_to_tervin() {
        let mut n = normalizer();
        let events = n.tervin_decision("Bash", false, "Denied by Tervin Rules", None);
        match &events[0].payload {
            EventPayload::PermissionDenied { authority, .. } => {
                assert_eq!(*authority, DecisionAuthority::Tervin)
            }
            _ => panic!("expected a denial"),
        }
    }

    #[test]
    fn tool_summaries_are_readable_not_json_dumps() {
        assert_eq!(
            summarise_tool_input("Bash", &serde_json::json!({"command": "ls -la"}), ""),
            "ls -la"
        );
        assert_eq!(
            summarise_tool_input(
                "Read",
                &serde_json::json!({"file_path": "/a/b/c/d.rs"}),
                "/a/b"
            ),
            "c/d.rs"
        );
        assert_eq!(
            summarise_tool_input("Grep", &serde_json::json!({"pattern": "TODO"}), ""),
            "/TODO/"
        );
        // The subagent tool under the name this CLI actually sends. Under `Task` alone
        // this fell through to the JSON dump below, which puts the opening of a
        // multi-kilobyte `prompt` into a timeline row.
        assert_eq!(
            summarise_tool_input(
                "Agent",
                &serde_json::json!({
                    "description": "Read testing docs and standards",
                    "prompt": "You are the Explore agent. ".repeat(200),
                    "subagent_type": "Explore"
                }),
                ""
            ),
            "Read testing docs and standards"
        );
        // An unknown tool still yields something bounded.
        let unknown = summarise_tool_input(
            "mcp__thing__do",
            &serde_json::json!({"a": "x".repeat(500)}),
            "",
        );
        assert!(unknown.chars().count() <= 161);
    }

    #[test]
    fn identifies_test_commands() {
        for cmd in [
            "cargo test",
            "npm run test -- --watch",
            "pytest -q",
            "go test ./...",
        ] {
            assert!(looks_like_tests(cmd), "{cmd} not recognised as tests");
        }
        assert!(!looks_like_tests("cargo build"));
        // "latest" contains "test" but is not a test command.
        assert!(!looks_like_tests("npm install latest"));
    }

    /// Who waits to hear what became of a refusal keeps every later command waiting (#911).
    #[tokio::test]
    async fn a_lost_agent_ends_the_wait_for_what_became_of_a_refusal() {
        let mut n = normalizer();
        let (report, reported) = tokio::sync::oneshot::channel();
        n.await_refusal("t1".into(), "Not here.".into(), report);
        assert!(n.awaits_refusal());
        n.lost();
        assert_eq!(reported.await.unwrap(), Delivery::PassedOn);
    }
}
