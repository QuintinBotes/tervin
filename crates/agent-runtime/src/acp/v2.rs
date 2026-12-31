//! Version 2 of the Agent Client Protocol, read at schema 2.0.0-beta.9 (spec 033, `plan.md`,
//! "Re-read and re-plan, 2026-12-30").
//!
//! Asked for only where a person confirmed it for a profile. What sets it apart from version 1 is
//! who acts: the agent runs its own commands and writes its own files. It asks, it waits, and then
//! **nothing in the protocol says what it did with the answer**. So Tervin's answer is binding only
//! by the agent's word, and every sentence here says that much and no more: a refusal is never
//! recorded as having stopped anything, and the gate is never more than `Partial`.
//!
//! The two versions share the pipe, the envelopes and the session. Nothing is read as one version
//! under the other: a session has one version, settled before its first message is acted on.

use super::normalize::{first_line, plan_steps, short_path, truncate, Normalizer};
use super::protocol::{
    agent_method, client_method, command_of, content_text, permission_options, PermissionOption,
    PlanEntry, StopReason,
};
use super::{names_another_session, record_modes, Conn, RpcError, Shared};
use crate::runtime::{ArbiterDecision, Attachment, Delivery, RuntimeError, Sent, Unconfirmed};
use rules_engine::Subject;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tervin_core::events::{DecisionAuthority, FileChange, FileChangeKind, OutputStream, Severity};
use tervin_core::{
    Answering, Capabilities, CapabilityLevel, DiagnosticId, EventPayload, Link, RequestId,
    RiskAssessment, TervinEvent, ThreadState,
};

pub const VERSION: u32 = 2;

/// JSON-RPC's code for a request withdrawn before it was done.
const REQUEST_CANCELLED: i64 = -32800;

/// How long a refusal may take to reach the pipe before its delivery is written down as unknown.
/// The write itself goes on. Without a bound, an agent that stopped reading would hold up the
/// records behind this one (#688).
const REFUSAL_WRITE: std::time::Duration = std::time::Duration::from_secs(5);

/// The most of an agent's own title and description a sheet repeats beside the action. A paragraph
/// is read; a page is a way to push the rating out of sight.
const MOST_WORDS: usize = 500;

/// The most of a request Tervin could not place that is kept among the Thread's diagnostics.
const MOST_RAW: usize = 4000;

/// The longest question read. A person answers it, and nobody reads a megabyte; with
/// [`MOST_OPEN`] it keeps what waits on a person well under what the reader may hold, so the reader
/// always gets to the withdrawal behind it.
const LONGEST_QUESTION: usize = 1024 * 1024;

/// The most questions open at once. Past it each is refused unasked.
const MOST_OPEN: usize = 32;

/// The most calls followed at once. Finished ones make room first.
const MOST_CALLS: usize = 1024;

/// The most kinds of thing reported once as unmodelled.
const MOST_ONCE: usize = 64;

// ------------------------------------------------------------------ handshake

pub(super) fn initialize_params() -> Value {
    json!({
        "protocolVersion": VERSION,
        "info": { "name": "tervin", "title": "Tervin", "version": env!("CARGO_PKG_VERSION") },
        // Version 2 has no file or terminal method for a client to offer.
        "capabilities": {},
    })
}

/// What the agent said it takes. Support is an object's presence, never a boolean.
pub(super) struct Takes {
    pub sessions: bool,
    pub images: bool,
    pub stdio: bool,
    pub http: bool,
    pub sign_ins: Vec<String>,
}

impl Takes {
    pub fn read(init: &Value) -> Self {
        let has = |at: &str| init.pointer(at).is_some_and(Value::is_object);
        Self {
            sessions: has("/capabilities/session"),
            images: has("/capabilities/session/prompt/image"),
            stdio: has("/capabilities/session/mcp/stdio"),
            http: has("/capabilities/session/mcp/http"),
            sign_ins: init["authMethods"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|m| m["name"].as_str().map(String::from))
                .collect(),
        }
    }
}

/// `mcp.json`'s servers as version 2 spells them, with what was left out and why.
pub(super) fn mcp_servers(
    entries: Vec<Value>,
    stdio: bool,
    agent: &str,
) -> (Vec<Value>, Vec<String>) {
    let mut said = Vec::new();
    let kept = entries
        .into_iter()
        .filter_map(|mut entry| {
            if entry.get("type").is_some() {
                return Some(entry);
            }
            let name = entry["name"].as_str().unwrap_or_default().to_string();
            if !stdio {
                said.push(format!(
                    "MCP server `{name}` was not passed on: {agent} did not advertise MCP over \
                     stdio."
                ));
                return None;
            }
            // Version 2 takes an absolute path only.
            let command = entry["command"].as_str().unwrap_or_default();
            let found = crate::path::spawn_name_for(command, &[]);
            if !std::path::Path::new(&found).is_absolute() {
                said.push(format!(
                    "MCP server `{name}` was not passed on: ACP 2 takes a program by its whole \
                     path, and Tervin did not find `{command}`."
                ));
                return None;
            }
            entry["command"] = Value::from(found);
            entry["type"] = Value::from("stdio");
            Some(entry)
        })
        .collect();
    (kept, said)
}

/// The mode, which version 2 carries as the configuration option in the category `mode`, in the
/// shape [`record_modes`] reads, so a bypass mode is taken out and reported in one place.
pub(super) fn record_config(shared: &Arc<Shared>, options: &Value) {
    let Some(mode) = options.as_array().into_iter().flatten().find(|option| {
        option["category"] == "mode" && option["type"] == "select" && option["configId"].is_string()
    }) else {
        // The list is whole each time, so one without a mode takes the mode away.
        if options.is_array() {
            *shared.mode_config.lock() = None;
            shared.available_modes.lock().clear();
            shared.normalizer.lock().mode = None;
        }
        return;
    };
    // Choices stand in a list, or in groups that each hold one.
    let choices: Vec<Value> = (mode["options"].as_array().into_iter().flatten())
        .flat_map(|item| match item["options"].as_array() {
            Some(group) => group.clone(),
            None => vec![item.clone()],
        })
        .map(|c| json!({ "id": c["value"], "name": c["name"], "description": c["description"] }))
        .collect();
    *shared.mode_config.lock() = mode["configId"].as_str().map(String::from);
    record_modes(
        shared,
        &json!({ "modes": { "availableModes": choices, "currentModeId": mode["currentValue"] } }),
    );
}

// ------------------------------------------------------------------ capabilities

/// Before any contradiction, whatever the session has answered.
const BRIDGE: &str =
    "Under ACP 2 the agent runs its own commands and writes its own files. It asks \
     Tervin about the actions it chooses, and waits. Tervin passes the answer on, and nothing in \
     the protocol confirms that a refusal stopped anything. What it does without asking is \
     observed.";

/// A version 2 session's capabilities, from version 1's.
pub(super) fn capabilities(caps: &mut Capabilities, contradicted: Option<String>) {
    caps.native_permission_bridge = match contradicted {
        Some(seen) => CapabilityLevel::unsupported(seen),
        None => CapabilityLevel::partial(BRIDGE),
    };
    caps.resume = CapabilityLevel::partial(
        "Tervin asks the agent to take the session up again and does not ask it to repeat what was \
         said. No vendor's agent has been seen doing it over ACP 2.",
    );
    caps.file_edits = CapabilityLevel::partial(
        "The agent writes files itself and reports it. Tervin shows the report and did not make \
         the change.",
    );
    caps.concurrent_turns = CapabilityLevel::partial(
        "A prompt sent while the agent works is sent at once. The agent adds it to the running turn \
         or keeps it for the next one, and does not say which.",
    );
    caps.steer = CapabilityLevel::partial(
        "Tervin sends the prompt while the agent works. The agent adds it to the running turn or \
         keeps it for the next one, and does not say which.",
    );
}

pub(super) fn explanation(asks: u64) -> String {
    let asked = match asks {
        0 => "It has not asked yet.".to_string(),
        n => format!("It has asked {n} time(s)."),
    };
    format!(
        "This agent speaks ACP 2: it asks about the actions it chooses and then does them itself. \
         Tervin passes your answer on and cannot confirm that a refusal stops anything. {asked}"
    )
}

// ------------------------------------------------------------------ the timeline

/// What became of the agent's question about one call.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum Answer {
    /// The agent never asked about it.
    #[default]
    NotAsked,
    Waiting,
    Allowed,
    Refused,
    Unanswered,
}

/// One tool call, kept for the session: a report can follow its end, and what was answered decides
/// what may be said of it.
#[derive(Debug, Clone, Default)]
struct Call {
    title: Option<String>,
    name: Option<String>,
    kind: Option<String>,
    status: Option<String>,
    input: Value,
    locations: Vec<String>,
    changes: Vec<String>,
    output: String,
    started: Option<tervin_core::Timestamp>,
    answer: Answer,
    requested: bool,
    proposed: bool,
    unasked: bool,
    /// What it was going to do when a person was asked about it.
    asked_about: Vec<String>,
    /// It reported something the question did not name.
    strayed: bool,
    /// Its going on after a refusal was said, or cannot be held against it.
    told_off: bool,
    done: bool,
}

impl Call {
    /// A field left out is unchanged, and `null` clears it.
    fn merge(&mut self, patch: &Value) {
        let text = |slot: &mut Option<String>, key: &str| {
            if let Some(value) = patch.get(key) {
                *slot = value.as_str().filter(|s| !s.is_empty()).map(String::from);
            }
        };
        text(&mut self.title, "title");
        text(&mut self.name, "name");
        text(&mut self.kind, "kind");
        text(&mut self.status, "status");
        if let Some(input) = patch.get("rawInput") {
            self.input = input.clone();
        }
        if let Some(locations) = patch.get("locations") {
            self.locations = paths(locations.as_array().into_iter().flatten(), &["path"]);
        }
        if let Some(content) = patch.get("content") {
            (self.output, self.changes) = (String::new(), Vec::new());
            for item in content.as_array().into_iter().flatten() {
                self.add(item);
            }
        }
    }

    fn add(&mut self, item: &Value) {
        if item["type"] == "diff" {
            let changed = item["changes"].as_array().into_iter().flatten();
            self.changes.extend(paths(changed, &["path", "oldPath"]));
        } else if let Some(text) = content_text(item) {
            // The timeline shows an excerpt, so a flood of chunks is not kept for it.
            if self.output.len() < 64 * 1024 {
                self.output.push_str(&text);
            }
        }
    }

    fn kind(&self) -> &str {
        self.kind.as_deref().unwrap_or("other")
    }

    fn title(&self) -> String {
        (self.title.clone().or_else(|| self.name.clone()))
            .unwrap_or_else(|| format!("an action of the kind `{}`", self.kind()))
    }

    /// Every file it names, each once: a diff's, then its locations, then its input's.
    fn files(&self) -> Vec<String> {
        let mut seen = HashSet::new();
        let input = paths(
            std::iter::once(&self.input),
            &["path", "abs_path", "file_path"],
        );
        (self.changes.iter().chain(&self.locations).chain(&input))
            .filter(|path| seen.insert(path.as_str()))
            .cloned()
            .collect()
    }

    fn changes_files(&self) -> bool {
        matches!(self.kind(), "edit" | "delete" | "move") || !self.changes.is_empty()
    }

    /// What it does, as a question about it is answered for: its command, or the files it changes.
    fn does(&self) -> Vec<String> {
        match command_of(&self.input) {
            Ok(Some(line)) => vec![line],
            _ if self.changes_files() => self.files(),
            _ => Vec::new(),
        }
    }

    /// What is kept of one that is over: what was answered, and that nothing more is said of it.
    fn over(&self) -> Self {
        Self {
            answer: self.answer,
            done: true,
            ..Self::default()
        }
    }
}

fn paths<'a>(items: impl Iterator<Item = &'a Value>, keys: &[&str]) -> Vec<String> {
    items
        .flat_map(|item| keys.iter().filter_map(|key| item.get(*key)?.as_str()))
        .filter(|path| !path.is_empty())
        .map(String::from)
        .collect()
}

#[derive(Debug)]
struct Message {
    id: String,
    reasoning: bool,
    text: String,
}

/// What a version 2 session has reported, beside what the normaliser keeps for both versions.
#[derive(Debug, Default)]
pub struct Seen {
    /// By the session that reported it, which is a sub-agent's for its own calls, and its id.
    calls: HashMap<(String, String), Call>,
    open: Option<Message>,
    /// The messages of this turn already on the timeline, so a whole one sent after its chunks is
    /// not drawn twice.
    said: HashMap<String, String>,
    plan: Option<String>,
    /// What was already reported once as unmodelled.
    once: HashSet<String>,
    /// The agent said it is working, or waits for something.
    working: bool,
    /// It took a prompt.
    inserted: bool,
    /// Prompts it has not answered yet.
    prompts: u32,
    /// The agent last said it is idle, which it also says of a session it takes up again.
    pub(super) rests: bool,
    /// How many turns ended, so an answer to a prompt that came after its turn opens none.
    ends: u64,
    asks: usize,
    /// It reported doing something it was told not to, in the sentence that says so.
    contradicted: Option<String>,
}

impl Normalizer {
    pub(super) fn contradicted(&self) -> Option<String> {
        self.two.contradicted.clone()
    }

    /// Whether a question of the agent's is open, which a prompt sent meanwhile does not end.
    pub(super) fn asks_open(&self) -> bool {
        self.two.asks > 0
    }

    pub(super) fn turn_open(&self) -> bool {
        self.two.working || self.two.inserted || self.two.prompts > 0
    }

    /// The agent is gone, and no turn of its goes on.
    pub(super) fn gone(&mut self) {
        (self.two.working, self.two.inserted, self.two.prompts) = (false, false, 0);
    }

    /// Whether there is room to follow the call `key`.
    fn follows(&mut self, key: &(String, String)) -> bool {
        let calls = &mut self.two.calls;
        if !calls.contains_key(key) && calls.len() >= MOST_CALLS {
            calls.retain(|_, call| !call.done);
        }
        calls.contains_key(key) || calls.len() < MOST_CALLS
    }

    /// `ours` is false for an update of another session, a sub-agent's: what it runs is drawn, and
    /// its text, plan and state are not this Thread's.
    pub(super) fn ingest_v2(
        &mut self,
        session: &str,
        body: &Value,
        ours: bool,
    ) -> Vec<TervinEvent> {
        let kind = body["sessionUpdate"].as_str().unwrap_or_default();
        match kind {
            "tool_call_update" | "tool_call_content_chunk" => {
                return self.call_update(session, body)
            }
            _ if !ours => {
                return self.once(
                    format!("session {session}"),
                    "Another session of this agent reported. Its commands and files are drawn here, \
                     and its text is not"
                        .into(),
                    kind,
                );
            }
            _ => {}
        }
        match kind {
            "agent_message_chunk" | "agent_thought_chunk" => {
                self.chunk(kind == "agent_thought_chunk", body)
            }
            "agent_message" | "agent_thought" => self.whole(kind == "agent_thought", body),
            // The person's own words, already on the timeline from when Tervin sent them.
            "user_message" | "user_message_chunk" => Vec::new(),
            "state_update" => self.state_update(body),
            "plan_update" => self.plan_update(&body["plan"]),
            "plan_removed" => {
                if self.two.plan.is_none() || self.two.plan.as_deref() != body["planId"].as_str() {
                    return Vec::new();
                }
                self.two.plan = None;
                vec![self.event("Task list cleared", EventPayload::PlanCleared {})]
            }
            _ => self.once(kind.to_string(), format!("Unmodelled update: {kind}"), kind),
        }
    }

    /// One row for each kind of thing Tervin does not model. Some of them arrive many times a
    /// second, as a terminal's output does.
    fn once(&mut self, key: String, summary: String, kind: &str) -> Vec<TervinEvent> {
        if self.two.once.len() >= MOST_ONCE || !self.two.once.insert(key) {
            return Vec::new();
        }
        vec![self.event(
            summary,
            EventPayload::RuntimeUnclassified {
                source_type: format!("acp/{kind}"),
            },
        )]
    }

    // ---------------------------------------------------------------- messages

    fn chunk(&mut self, reasoning: bool, body: &Value) -> Vec<TervinEvent> {
        let id = body["messageId"].as_str().unwrap_or_default();
        let text = content_text(&body["content"]).unwrap_or_default();
        if let Some(open) = &mut self.two.open {
            if open.id == id && open.reasoning == reasoning {
                open.text.push_str(&text);
                return Vec::new();
            }
        }
        let out = self.flush_buffers();
        self.two.open = Some(Message {
            id: id.to_string(),
            reasoning,
            text,
        });
        out
    }

    /// A whole message replaces what was streamed of it.
    fn whole(&mut self, reasoning: bool, body: &Value) -> Vec<TervinEvent> {
        let id = body["messageId"].as_str().unwrap_or_default().to_string();
        let Some(content) = body.get("content") else {
            return Vec::new();
        };
        // `null` and an empty list take back what was streamed.
        let text = content_text(content).unwrap_or_default();
        if self.two.open.as_ref().is_some_and(|open| open.id == id) {
            self.two.open = Some(Message {
                id,
                reasoning,
                text,
            });
            return Vec::new();
        }
        let text = match self.two.said.get(&id) {
            Some(said) => match text.strip_prefix(said.as_str()) {
                Some("") => return Vec::new(),
                // Drawn already as far as it went, so only the rest is news.
                Some(rest) => rest.to_string(),
                None => text,
            },
            None => text,
        };
        let out = self.flush_buffers();
        self.two.open = Some(Message {
            id,
            reasoning,
            text,
        });
        out
    }

    /// The open message as an event; `flush_buffers` calls this for both versions.
    pub(super) fn flush_message(&mut self) -> Vec<TervinEvent> {
        let Some(message) = self.two.open.take() else {
            return Vec::new();
        };
        if message.text.trim().is_empty() {
            return Vec::new();
        }
        (self.two.said.entry(message.id).or_default()).push_str(&message.text);
        vec![self.event(
            first_line(&message.text, 120),
            EventPayload::AgentMessage {
                text: message.text,
                is_reasoning: message.reasoning,
                parent_tool_use_id: None,
            },
        )]
    }

    fn plan_update(&mut self, plan: &Value) -> Vec<TervinEvent> {
        let mut out = self.flush_buffers();
        self.two.plan = plan["planId"].as_str().map(String::from);
        let entries: Vec<PlanEntry> = (plan["entries"].as_array().into_iter().flatten())
            .map(|entry| serde_json::from_value(entry.clone()).unwrap_or_default())
            .collect();
        let steps = plan_steps(&entries);
        let markdown = plan["content"].as_str().filter(|s| !s.trim().is_empty());
        let items = plan["type"] == "items" && plan["entries"].is_array();
        out.push(if !steps.is_empty() || markdown.is_some() {
            let summary = match markdown {
                Some(_) => "Plan".to_string(),
                None => format!("Plan · {} steps", steps.len()),
            };
            self.event(
                summary,
                EventPayload::PlanProposed {
                    steps,
                    raw_text: markdown.map(String::from),
                },
            )
        } else if items && entries.is_empty() {
            self.event("Task list cleared", EventPayload::PlanCleared {})
        } else {
            self.event(
                "A task list Tervin could not read",
                EventPayload::RuntimeUnclassified {
                    source_type: "acp/plan_update".to_string(),
                },
            )
        });
        out
    }

    // -------------------------------------------------------------------- turns

    /// The agent's word on what it is doing, and in version 2 the only end of a turn.
    fn state_update(&mut self, body: &Value) -> Vec<TervinEvent> {
        let mut out = Vec::new();
        match body["state"].as_str().unwrap_or_default() {
            "running" => {
                self.two.working = true;
                self.two.rests = false;
                let resting = matches!(
                    self.state(),
                    ThreadState::WaitingForPermission
                        | ThreadState::Idle
                        | ThreadState::Unknown
                        | ThreadState::Starting
                ) || self.state().is_terminal();
                if self.two.asks == 0 && resting {
                    self.transition(ThreadState::Understanding, &mut out);
                }
            }
            // What it waits for is drawn from the request itself, not from this.
            "requires_action" => self.two.working = true,
            "idle" if self.two.working || self.two.inserted => out = self.idle(body),
            // Also the state a session is taken up in, before there was any turn to end.
            "idle" => {
                self.two.rests = true;
                if self.two.prompts == 0 && self.state() == ThreadState::Understanding {
                    self.transition(ThreadState::Idle, &mut out);
                }
            }
            _ => self.transition(ThreadState::Unknown, &mut out),
        }
        out
    }

    fn idle(&mut self, body: &Value) -> Vec<TervinEvent> {
        self.two.working = false;
        self.two.inserted = false;
        self.two.rests = true;
        self.two.ends += 1;
        let mut out = match body["stopReason"].as_str() {
            Some("error") => {
                let said = body["error"]["message"]
                    .as_str()
                    .unwrap_or("no reason given");
                self.failed(format!("the agent reported an error: {said}"))
            }
            _ => match StopReason::parse(body) {
                // It stopped and did not say how, which is neither a success nor a failure.
                StopReason::Unknown => {
                    let mut out = self.flush_buffers();
                    self.transition(ThreadState::Idle, &mut out);
                    out
                }
                reason => self.turn_ended(reason),
            },
        };
        self.two.said.clear();
        // A question that is still open outlives the turn: background work may ask one.
        if self.two.asks > 0 {
            self.transition(ThreadState::WaitingForPermission, &mut out);
        }
        out
    }

    fn failed(&mut self, reason: String) -> Vec<TervinEvent> {
        let mut out = self.turn_ended(StopReason::Unknown);
        if let Some(event) = out.last_mut() {
            event.summary = first_line(&reason, 120);
            event.payload = EventPayload::ThreadFailed {
                reason,
                recoverable: None,
            };
        }
        out
    }

    fn prompt_sent(&mut self) -> u64 {
        self.two.prompts += 1;
        self.two.ends
    }

    /// The answer to a prompt says it was inserted, or never was. It ends no turn of its own.
    fn prompt_answered(
        &mut self,
        sent_at: u64,
        refused: Option<(i64, String)>,
    ) -> Vec<TervinEvent> {
        self.two.prompts = self.two.prompts.saturating_sub(1);
        // Where a turn ended since it was sent, that end was said, and this ends nothing again.
        let its_own = !self.turn_open() && self.two.ends == sent_at;
        match refused {
            None => {
                // One that was over before its answer came opens nothing.
                self.two.inserted |= self.two.ends == sent_at;
                Vec::new()
            }
            Some((REQUEST_CANCELLED, _)) if its_own => self.turn_ended(StopReason::Cancelled),
            Some((_, why)) if its_own => {
                self.failed(format!("the agent did not take the prompt: {why}"))
            }
            Some((_, why)) => vec![self.warning(format!(
                "The agent did not take a prompt sent during a turn: {why}"
            ))],
        }
    }

    // -------------------------------------------------------------------- calls

    fn call_update(&mut self, session: &str, body: &Value) -> Vec<TervinEvent> {
        let Some(id) = body["toolCallId"].as_str().filter(|id| !id.is_empty()) else {
            return self.once(
                "a call with no id".into(),
                "A tool update that names no call".into(),
                "tool_call_update",
            );
        };
        let key = (session.to_string(), id.to_string());
        if !self.follows(&key) {
            return self.once(
                "too many calls".into(),
                format!(
                    "More than {MOST_CALLS} unfinished calls. The ones after them are not drawn"
                ),
                "tool_call_update",
            );
        }
        let mut call = self.two.calls.remove(&key).unwrap_or_default();
        // A final status is final, and a repeat of it says nothing new.
        if call.done {
            self.two.calls.insert(key, call);
            return Vec::new();
        }
        let before = call.status.clone();
        if body["sessionUpdate"] == "tool_call_content_chunk" {
            call.add(&body["content"]);
        } else {
            call.merge(body);
        }
        call.started.get_or_insert_with(tervin_core::now);

        let mut out = Vec::new();
        self.propose(id, &mut call, &mut out);
        self.strayed(&mut call, &mut out);
        let status = call.status.clone().unwrap_or_default();
        if call.status != before {
            match status.as_str() {
                "in_progress" => self.call_running(&mut call, &mut out),
                "completed" | "failed" | "cancelled" => {
                    self.call_over(id, &mut call, &status, &mut out);
                    call = call.over();
                }
                _ => {}
            }
        }
        self.two.calls.insert(key, call);
        out
    }

    /// What the call is, once it says so. Nothing here says that anything happened.
    fn propose(&mut self, id: &str, call: &mut Call, out: &mut Vec<TervinEvent>) {
        let pending = matches!(call.status.as_deref(), None | Some("pending"));
        let known = call.title.is_some() || call.name.is_some() || call.kind.is_some();
        if !call.requested && (known || !pending) {
            call.requested = true;
            out.extend(self.flush_buffers());
            out.push(self.event(
                format!("{}: {}", call.kind(), call.title()),
                EventPayload::ToolRequested {
                    tool_use_id: id.to_string(),
                    tool_name: call.kind().to_string(),
                    input_summary: call.title(),
                    parent_tool_use_id: None,
                },
            ));
        }
        if call.proposed {
            return;
        }
        if let (true, Ok(Some(command))) = (call.kind() == "execute", command_of(&call.input)) {
            call.proposed = true;
            let cwd = (call.input["cwd"].as_str())
                .filter(|dir| dir.starts_with('/'))
                .unwrap_or(self.cwd())
                .to_string();
            let ground = ground(&cwd, self.cwd());
            let (mut risk, _) = rules_engine::rate_request(Some(&command), &[], &ground);
            risk.enforceable = false;
            out.push(self.event(
                format!("$ {}", first_line(&command, 120)),
                EventPayload::CommandProposed {
                    command,
                    cwd: Some(cwd),
                    risk,
                },
            ));
        } else if call.changes_files() && !call.files().is_empty() {
            call.proposed = true;
            let files = call.files();
            out.push(
                self.event(
                    format!("Proposed change to {}", short_path(&files[0])),
                    EventPayload::PatchProposed {
                        files: changes(call),
                        unified_diff: None,
                    },
                )
                .with_links(links(&files)),
            );
        }
    }

    fn call_running(&mut self, call: &mut Call, out: &mut Vec<TervinEvent>) {
        self.went_on(call, "running", out);
        // Some agents say a call has begun and then ask about it. Until that is answered there is
        // nothing to say of it.
        if call.answer != Answer::Waiting {
            self.nobody_asked(call, out);
        }
        // What it does in the background, between turns, leaves the Thread at rest.
        if self.two.asks == 0 && self.turn_open() {
            let next = match call.kind() {
                "execute" => ThreadState::Executing,
                "read" | "search" | "fetch" => ThreadState::Reading,
                "edit" | "delete" | "move" => ThreadState::Editing,
                "think" => ThreadState::Understanding,
                _ => ThreadState::WaitingForExternalTool,
            };
            self.transition(next, out);
        }
    }

    fn call_over(&mut self, id: &str, call: &mut Call, status: &str, out: &mut Vec<TervinEvent>) {
        let refused = matches!(call.answer, Answer::Refused | Answer::Unanswered);
        // The echo of Tervin's own answer, which is on the timeline already.
        if status == "cancelled" && refused {
            return;
        }
        let ok = status == "completed";
        if ok {
            self.went_on(call, "completed", out);
        }
        if status != "cancelled" {
            self.nobody_asked(call, out);
        }
        out.extend(self.flush_buffers());
        let (title, kind) = (call.title(), call.kind().to_string());
        let output = std::mem::take(&mut call.output);
        let duration_ms = (call.started)
            .map(|at| (tervin_core::now() - at).as_millis().max(0) as u64)
            .unwrap_or_default();
        out.push(self.event(
            format!("{title} {status}"),
            EventPayload::ToolCompleted {
                tool_use_id: id.to_string(),
                tool_name: kind.clone(),
                is_error: !ok,
                output_summary: if status == "cancelled" {
                    "cancelled".into()
                } else {
                    crate::mcp::not_proofmeshs(first_line(&output, 200))
                },
                duration_ms: Some(duration_ms),
            },
        ));
        // A call that was cancelled, or refused and then failed, did not run as far as anyone said.
        if status == "cancelled" || (refused && !ok) {
            return;
        }
        if let (true, Ok(Some(command))) = (kind == "execute", command_of(&call.input)) {
            if !output.trim().is_empty() {
                out.push(self.event(
                    first_line(&output, 120),
                    EventPayload::CommandOutput {
                        stream: OutputStream::Stdout,
                        excerpt: truncate(&output, 4000),
                        block_id: None,
                        call_id: None,
                    },
                ));
            }
            out.push(self.event(
                format!(
                    "$ {}: {}",
                    first_line(&command, 80),
                    if ok {
                        "reported as succeeded"
                    } else {
                        "reported as failed (exit status not reported by the protocol)"
                    }
                ),
                EventPayload::CommandCompleted {
                    command,
                    exit_code: i32::from(!ok),
                    duration_ms,
                    exit_code_reported: false,
                    exit_observed: false,
                    block_id: None,
                    call_id: None,
                    refused: false,
                },
            ));
        }
        let files = call.files();
        if !ok || files.is_empty() {
            return;
        }
        if kind == "read" {
            for path in files {
                out.push(
                    self.event(
                        format!("Read {}", short_path(&path)),
                        EventPayload::FileRead {
                            path: path.clone(),
                            lines: None,
                        },
                    )
                    .with_links(links(std::slice::from_ref(&path))),
                );
            }
        } else if call.changes_files() {
            out.push(
                self.event(
                    format!("Changed {}", short_path(&files[0])),
                    EventPayload::PatchApplied {
                        files: changes(call),
                        // The agent wrote it. Tervin's name stands here only for a change a person
                        // allowed.
                        authority: if call.answer == Answer::Allowed && !call.strayed {
                            DecisionAuthority::TervinUnconfirmed
                        } else {
                            DecisionAuthority::ProviderNative
                        },
                    },
                )
                .with_links(links(&files)),
            );
        }
    }

    /// An action the gate is about that the agent never put to it: seen, and approved by nobody
    /// here.
    fn nobody_asked(&mut self, call: &mut Call, out: &mut Vec<TervinEvent>) {
        let asked = !matches!(call.answer, Answer::NotAsked | Answer::Waiting);
        if asked || call.unasked || !(call.kind() == "execute" || call.changes_files()) {
            return;
        }
        call.unasked = true;
        let action = command_of(&call.input)
            .ok()
            .flatten()
            .unwrap_or_else(|| call.title());
        let scope = if call.answer == Answer::Waiting {
            "The agent went on before Tervin had an answer, so nothing here approved it."
        } else {
            "The agent did not ask Tervin about this, so nothing here approved it."
        };
        out.push(self.event(
            format!("{action} observed, not approved"),
            EventPayload::PermissionGranted {
                request_id: None,
                action,
                authority: DecisionAuthority::ProviderNative,
                scope: scope.into(),
            },
        ));
    }

    /// A yes was for what the question named, and a call can be changed after it.
    fn strayed(&mut self, call: &mut Call, out: &mut Vec<TervinEvent>) {
        if call.answer != Answer::Allowed || call.strayed || call.asked_about.is_empty() {
            return;
        }
        let new = (call.does().into_iter()).find(|does| !call.asked_about.contains(does));
        if let Some(new) = new {
            call.strayed = true;
            out.push(self.warning(format!(
                "This agent reported `{}`, which its question did not name. Nobody here approved \
                 that.",
                first_line(&new, 120)
            )));
        }
    }

    /// The agent reports doing what it was told not to do.
    fn went_on(&mut self, call: &mut Call, status: &str, out: &mut Vec<TervinEvent>) {
        let sent = match call.answer {
            _ if call.told_off => return,
            Answer::Refused => "after it was refused here",
            Answer::Unanswered => "after nobody here answered it",
            _ => return,
        };
        call.told_off = true;
        let seen = format!(
            "This agent reported `{}` as {status} {sent}. Treat an answer given here as advice to \
             it, not as a gate.",
            first_line(&call.title(), 120)
        );
        out.push(self.warning(seen.clone()));
        self.two.contradicted.get_or_insert(seen);
    }

    fn warning(&self, message: String) -> TervinEvent {
        self.event(
            first_line(&message, 160),
            EventPayload::DiagnosticDetected {
                diagnostic_id: DiagnosticId::new(),
                severity: Severity::Warning,
                message,
                path: None,
                line: None,
                source: Some("acp".into()),
            },
        )
    }

    // -------------------------------------------------------------- permissions

    fn asked(&mut self, action: &str, risk: RiskAssessment) -> Vec<TervinEvent> {
        let mut out = self.flush_buffers();
        out.push(self.event(
            format!("Permission requested: {action}"),
            EventPayload::PermissionRequested {
                request_id: RequestId::new(),
                action: action.to_string(),
                risk,
                // It waits for the answer, which reaches it. What it does then is its own.
                interceptable: true,
                unconfirmed: true,
            },
        ));
        self.transition(ThreadState::WaitingForPermission, &mut out);
        out
    }

    fn answered(
        &mut self,
        key: Option<&(String, String)>,
        action: &str,
        answer: Answer,
        reason: &str,
        role: Option<String>,
    ) -> Vec<TervinEvent> {
        self.two.asks = self.two.asks.saturating_sub(1);
        if let Some(call) = key.and_then(|key| self.two.calls.get_mut(key)) {
            call.answer = answer;
        }
        let mut out = Vec::new();
        match answer {
            Answer::Allowed => out.push(self.event(
                format!("{action} approved"),
                EventPayload::PermissionGranted {
                    request_id: None,
                    action: action.to_string(),
                    authority: DecisionAuthority::TervinUnconfirmed,
                    scope: reason.to_string(),
                },
            )),
            Answer::Refused => {
                self.denials.push(action.to_string());
                out.push(self.event(
                    format!("{action} refused"),
                    EventPayload::PermissionDenied {
                        request_id: None,
                        action: action.to_string(),
                        authority: DecisionAuthority::TervinUnconfirmed,
                        role,
                        reason: Some(reason.to_string()),
                    },
                ));
            }
            // Nobody decided, so no event says that somebody did.
            _ => {}
        }
        if self.two.asks == 0 && self.state() == ThreadState::WaitingForPermission {
            // The turn may have ended while the question was still open.
            let next = match self.turn_open() {
                true => ThreadState::Understanding,
                false => ThreadState::Idle,
            };
            self.transition(next, &mut out);
        }
        out
    }

    /// The answer about `key` never reached the agent, so going on is not held against it.
    fn undelivered(&mut self, key: Option<&(String, String)>, action: &str) -> Vec<TervinEvent> {
        if let Some(call) = key.and_then(|key| self.two.calls.get_mut(key)) {
            call.told_off = true;
        }
        vec![self.warning(format!(
            "The answer about `{}` could not be delivered to the agent.",
            first_line(action, 120)
        ))]
    }
}

/// Where a request in `cwd` stands, for a session whose project is `root`.
fn ground(cwd: &str, root: &str) -> rules_engine::Ground {
    rules_engine::Ground {
        cwd: cwd.to_string(),
        project_root: Some(root.to_string()),
        home: std::env::var("HOME").ok(),
        ..Default::default()
    }
}

fn changes(call: &Call) -> Vec<FileChange> {
    let kind = match call.kind() {
        "delete" => FileChangeKind::Deleted,
        "move" => FileChangeKind::Renamed,
        _ => FileChangeKind::Modified,
    };
    call.files()
        .into_iter()
        .map(|path| FileChange {
            path,
            kind,
            added_lines: None,
            removed_lines: None,
        })
        .collect()
}

fn links(files: &[String]) -> Vec<Link> {
    files
        .iter()
        .map(|path| Link::File {
            path: path.clone(),
            line: None,
        })
        .collect()
}

// ------------------------------------------------------------------ the connection

/// A notification from the agent, whichever it is.
pub(super) fn notification(conn: &Conn, method: &str, params: &Value) {
    let shared = &conn.shared;
    if method == "$/cancel_request" {
        // The agent withdrew something it asked. Only a question Tervin still holds waits on it.
        let id = params["requestId"].to_string();
        if let Some(withdrawn) = shared.withdrawn.lock().get(&id) {
            withdrawn.notify_one();
        }
        return;
    }
    if method != client_method::SESSION_UPDATE {
        shared.note(
            Severity::Info,
            format!("Unhandled notification `{method}`."),
        );
        return;
    }
    let ours = !names_another_session(shared, params);
    let body = &params["update"];
    match body["sessionUpdate"].as_str() {
        None => {
            shared.note(
                Severity::Info,
                "Ignored a session update with no `sessionUpdate` field.",
            );
        }
        Some("available_commands_update") => {
            if ours {
                shared.metadata.lock().slash_commands = commands(&body["availableCommands"]);
            }
        }
        Some("config_option_update") => {
            if ours {
                record_config(shared, &body["configOptions"]);
                shared.normalizer.lock().mode_reports += 1;
            }
        }
        Some(_) => {
            let session = params["sessionId"].as_str().unwrap_or_default();
            let mut normalizer = shared.normalizer.lock();
            let events = normalizer.ingest_v2(session, body, ours);
            // Under the lock, so two updates cannot leave the older one's answer standing.
            (shared.turn_active).store(normalizer.turn_open(), Ordering::SeqCst);
            shared.emit(events);
        }
    }
}

pub(super) fn commands(list: &Value) -> Vec<String> {
    (list.as_array().into_iter().flatten())
        .filter_map(|c| c["name"].as_str().map(String::from))
        .collect()
}

/// Send a prompt, into the running turn where there is one: version 2 has the agent insert it or
/// keep it, and never refuse it for being busy.
pub(super) async fn send_prompt(
    conn: &Arc<Conn>,
    session_id: &str,
    content: &str,
    attachments: &[Attachment],
    blocks: Vec<Value>,
    limit: std::time::Duration,
) -> std::result::Result<Sent, RuntimeError> {
    let shared = &conn.shared;
    let (prompt_event, sent_at) = {
        let mut normalizer = shared.normalizer.lock();
        let events = normalizer.user_prompt(content, attachments);
        let Some(prompt_event) = crate::runtime::prompted(&events) else {
            return Err(RuntimeError::not_sent(RuntimeError::Protocol(
                "no prompt event".into(),
            )));
        };
        shared.emit(events);
        let sent_at = normalizer.prompt_sent();
        shared.turn_active.store(true, Ordering::SeqCst);
        (prompt_event, sent_at)
    };
    let answered = move |conn: &Conn, refused| {
        let mut normalizer = conn.shared.normalizer.lock();
        let events = normalizer.prompt_answered(sent_at, refused);
        (conn.shared.turn_active).store(normalizer.turn_open(), Ordering::SeqCst);
        conn.shared.emit(events);
    };
    let sent = conn.dispatch_request(
        agent_method::SESSION_PROMPT,
        json!({ "sessionId": session_id, "prompt": blocks }),
    );
    let sent = match tokio::time::timeout(limit, sent).await {
        Ok(sent) => sent,
        Err(_) => {
            conn.stop("a prompt was not read").await;
            Err(crate::runtime::prompt_not_taken(limit))
        }
    };
    let response = match sent {
        Ok(response) => response,
        Err(error) => {
            // Whether any of it arrived is not known, so no turn is said to have failed.
            let mut normalizer = shared.normalizer.lock();
            normalizer.two.prompts = normalizer.two.prompts.saturating_sub(1);
            (shared.turn_active).store(normalizer.turn_open(), Ordering::SeqCst);
            return Err(RuntimeError::possibly_sent(error));
        }
    };
    let conn = conn.clone();
    tokio::spawn(async move {
        match response.await {
            Ok(Ok(_)) => answered(&conn, None),
            Ok(Err(RpcError { code, message, .. })) => {
                if code != REQUEST_CANCELLED {
                    let said = format!("{}: {message} (code {code})", agent_method::SESSION_PROMPT);
                    conn.shared.note(Severity::Error, said);
                }
                answered(&conn, Some((code, message)));
            }
            // The process went away, which the reaper reports.
            Err(_) => conn.shared.turn_active.store(false, Ordering::SeqCst),
        }
    });
    Ok(Sent {
        prompt_event,
        handed_over: true,
    })
}

// ------------------------------------------------------------------ the question

/// What the agent asks about, typed as far as Tervin can read it.
#[derive(Debug, PartialEq)]
enum Placed {
    Command {
        line: String,
        cwd: Option<String>,
    },
    Writes(Vec<String>),
    Reads(Vec<String>),
    Fetches(Option<String>),
    /// A kind whose effect Tervin does not read.
    Kind(String),
    /// No subject, or one this build does not know.
    Unplaced,
}

/// A question that was read, and waits on an answer.
pub(super) struct Question {
    id: Value,
    placed: Placed,
    /// The files the same request names beside a command line, and how it reaches them.
    beside: (Vec<String>, &'static str),
    /// A command the call names that rates higher than the one asked about.
    other: Option<String>,
    /// The agent's own title and description.
    title: String,
    description: Option<String>,
    call: Option<(String, String)>,
    input: Value,
    options: Vec<PermissionOption>,
    withdrawn: Arc<tokio::sync::Notify>,
}

/// Why a request is not put to anybody.
pub(super) enum Unasked {
    /// It cannot be read as version 2, so it gets an error.
    Unreadable(String),
    /// It gets the protocol's own refusal.
    Refused,
    /// Its id is that of a question still open, and that one's answer is the answer.
    Twice,
}

/// What makes a request one version 2 does not have. A missing part is never filled in: the agent
/// would be told yes to something the person did not read.
fn unreadable(params: &Value) -> Option<&'static str> {
    let text = |value: &Value| value.as_str().is_some_and(|s| !s.trim().is_empty());
    if !text(&params["sessionId"]) {
        return Some("it names no session");
    }
    if !params["title"].is_string() {
        return Some("it has no title");
    }
    let whole = |o: &Value| text(&o["optionId"]) && o["name"].is_string() && text(&o["kind"]);
    if !(params["options"].as_array()).is_some_and(|o| !o.is_empty() && o.iter().all(whole)) {
        return Some("its options cannot be read");
    }
    let subject = &params["subject"];
    match subject["type"].as_str() {
        None if subject.is_null() => None,
        None => Some("its subject has no type"),
        Some("command") if !text(&subject["command"]) => Some("its command cannot be read"),
        Some("command") if !(subject["cwd"].as_str()).is_some_and(|dir| dir.starts_with('/')) => {
            Some("its command has no absolute folder")
        }
        Some("tool_call") if !text(&subject["toolCall"]["toolCallId"]) => {
            Some("its tool call has no id")
        }
        // A type this build does not know is asked about in the agent's own words.
        Some(_) => None,
    }
}

impl Question {
    /// `known` is what the call said before, with this request's patch already in it.
    fn place(subject: &Value, known: Option<&Call>) -> Placed {
        match (subject["type"].as_str(), known) {
            (Some("command"), _) => Placed::Command {
                line: subject["command"].as_str().unwrap_or_default().to_string(),
                cwd: subject["cwd"].as_str().map(String::from),
            },
            (Some("tool_call"), Some(call)) => Self::of_call(call),
            _ => Placed::Unplaced,
        }
    }

    fn of_call(call: &Call) -> Placed {
        // A command in any form is a command whatever the call's kind says (#719).
        match command_of(&call.input) {
            Err(()) => return Placed::Unplaced,
            Ok(Some(line)) => {
                let cwd = call.input["cwd"].as_str().map(String::from);
                return Placed::Command { line, cwd };
            }
            Ok(None) => {}
        }
        match call.kind() {
            _ if call.changes_files() => Placed::Writes(call.files()),
            "read" => Placed::Reads(call.files()),
            "fetch" => Placed::Fetches(
                (call.input["url"]
                    .as_str()
                    .and_then(|url| reqwest::Url::parse(url).ok()))
                .and_then(|url| url.host_str().map(String::from)),
            ),
            kind => Placed::Kind(kind.to_string()),
        }
    }

    /// The tool the arbiter knows it by, and what a Role's tools are matched against.
    fn tool(&self) -> &str {
        match &self.placed {
            Placed::Command { .. } => "execute",
            Placed::Writes(_) => "edit",
            Placed::Reads(_) => "read",
            Placed::Fetches(_) => "fetch",
            Placed::Kind(kind) => kind,
            Placed::Unplaced => "other",
        }
    }

    fn command(&self) -> Option<&str> {
        match &self.placed {
            Placed::Command { line, .. } => Some(line),
            _ => None,
        }
    }

    /// The action as the person reads it, and as a rule's pattern is matched on.
    fn words(&self) -> String {
        match &self.placed {
            Placed::Command { line, .. } => line.clone(),
            Placed::Writes(files) | Placed::Reads(files) if !files.is_empty() => {
                format!("{} {}", self.tool(), files.join(", "))
            }
            Placed::Fetches(Some(host)) => format!("fetch {host}"),
            Placed::Unplaced => first_line(&self.title, MOST_WORDS),
            _ => format!("{}: {}", self.tool(), first_line(&self.title, MOST_WORDS)),
        }
    }

    /// Everything it names beside a command line, so none of it rates the request lower.
    fn subjects(&self) -> Vec<Subject<'_>> {
        match &self.placed {
            Placed::Command { .. } => {
                let (files, access) = &self.beside;
                let mut named = match files.is_empty() {
                    true => Vec::new(),
                    false => file_subjects("edit", files, access),
                };
                if self.other.is_some() {
                    named.push(Subject::Opaque {
                        kind: "another command",
                    });
                }
                named
            }
            Placed::Writes(files) => file_subjects(self.tool(), files, "write"),
            Placed::Reads(files) => file_subjects(self.tool(), files, "read"),
            Placed::Fetches(host) => vec![Subject::Network {
                kind: "fetch",
                host: host.as_deref(),
            }],
            Placed::Kind(kind) => vec![Subject::Opaque { kind }],
            Placed::Unplaced => vec![Subject::Opaque { kind: "unplaced" }],
        }
    }
}

fn file_subjects<'a>(kind: &'a str, files: &'a [String], access: &'a str) -> Vec<Subject<'a>> {
    let file = |path| Subject::File {
        kind,
        access: Some(access),
        path,
    };
    // A file it did not name could be any file.
    if files.is_empty() {
        return vec![file(None)];
    }
    files.iter().map(|path| file(Some(path.as_str()))).collect()
}

/// Read a question on the reader, before the message behind it: that one may change the call this
/// is about, end the turn it is asked in, or withdraw it.
pub(super) fn open_question(
    conn: &Conn,
    id: &Value,
    params: &Value,
    bytes: usize,
) -> std::result::Result<Question, Unasked> {
    let shared = &conn.shared;
    let agent = conn.agent.as_str();
    let not_asked = |why: String| {
        shared.note(
            Severity::Warning,
            format!("{agent} asked for permission and nobody was asked: {why}."),
        );
        let events = shared.normalizer.lock().once(
            format!("not asked: {why}"),
            format!("Refused a permission request: {why}"),
            client_method::REQUEST_PERMISSION,
        );
        shared.emit(events);
    };
    let mut withdrawn = shared.withdrawn.lock();
    if withdrawn.contains_key(&id.to_string()) {
        not_asked("it has the id of a question that is still open".into());
        return Err(Unasked::Twice);
    }
    let wrong = match unreadable(params) {
        Some(why) => Some(why),
        // Only this session's questions are this Thread's to answer.
        None => names_another_session(shared, params).then_some("it is for another session"),
    };
    if let Some(why) = wrong {
        not_asked(why.into());
        return Err(Unasked::Unreadable(why.into()));
    }
    if bytes > LONGEST_QUESTION || withdrawn.len() >= MOST_OPEN {
        not_asked(match bytes > LONGEST_QUESTION {
            true => format!("it is longer than {} KB", LONGEST_QUESTION / 1024),
            false => format!("{MOST_OPEN} others are still open"),
        });
        return Err(Unasked::Refused);
    }

    // A tool call's patch is merged first, so the question is about the call as it now stands.
    let session = params["sessionId"].as_str().unwrap_or_default();
    let subject = &params["subject"];
    let of_call = subject["type"] == "tool_call";
    let at = match of_call {
        true => &subject["toolCall"]["toolCallId"],
        false => &subject["toolCallId"],
    };
    let key = (at.as_str().filter(|id| !id.is_empty())).map(|id| (session.into(), id.to_string()));
    let mut normalizer = shared.normalizer.lock();
    let known = match &key {
        Some(key) if !normalizer.follows(key) => {
            drop(normalizer);
            not_asked(format!(
                "more than {MOST_CALLS} of its calls are unfinished"
            ));
            return Err(Unasked::Refused);
        }
        Some(key) => {
            // One asked about after it was over is begun again.
            let calls = &mut normalizer.two.calls;
            if calls.get(key).is_some_and(|call| call.done) {
                calls.remove(key);
            }
            if of_call {
                let mut patch = subject["toolCall"].clone();
                patch["sessionUpdate"] = Value::from("tool_call_update");
                let events = normalizer.ingest_v2(session, &patch, true);
                shared.emit(events);
            }
            // A command may name a call that has not been reported yet.
            let call = normalizer.two.calls.entry(key.clone()).or_default();
            call.answer = Answer::Waiting;
            call.asked_about = call.does();
            Some(call.clone())
        }
        None => None,
    };
    normalizer.two.asks += 1;
    drop(normalizer);

    let text = |value: &Value| (value.as_str().filter(|s| !s.trim().is_empty())).map(String::from);
    let placed = Question::place(subject, known.as_ref());
    let input = match (&placed, &known) {
        (Placed::Command { line, .. }, _) => json!({ "command": line }),
        (_, Some(call)) if call.input.is_object() => call.input.clone(),
        _ => json!({}),
    };
    let beside = match &known {
        Some(call) if call.changes_files() => (call.files(), "write"),
        Some(call) => (call.files(), "read"),
        None => (Vec::new(), "read"),
    };
    let other = match (&placed, known.as_ref().map(|call| command_of(&call.input))) {
        (Placed::Command { line, .. }, Some(Ok(Some(named)))) if *line != named => {
            let level = |line: &str| rules_engine::classify(line, &shared.cwd).level;
            (level(&named) > level(line)).then_some(named)
        }
        _ => None,
    };
    if placed == Placed::Unplaced {
        shared.note(
            Severity::Warning,
            format!(
                "A permission request Tervin could not place: {}",
                truncate(&params.to_string(), MOST_RAW)
            ),
        );
        let events = shared.normalizer.lock().once(
            "an unplaced request".into(),
            "A permission request Tervin could not place".into(),
            client_method::REQUEST_PERMISSION,
        );
        shared.emit(events);
    }
    let question = Question {
        id: id.clone(),
        placed,
        beside,
        other,
        title: text(&params["title"]).unwrap_or_else(|| "an action it did not name".into()),
        description: text(&params["description"]),
        call: key,
        input,
        options: permission_options(params),
        withdrawn: Arc::default(),
    };
    withdrawn.insert(id.to_string(), question.withdrawn.clone());
    Ok(question)
}

/// Answer a request nobody was asked about.
pub(super) async fn refuse(conn: &Conn, id: &Value, unasked: Unasked) {
    match unasked {
        Unasked::Unreadable(why) => {
            let message = format!("Nobody was asked and nothing was allowed: {why}.");
            conn.respond_error(id, super::ERR_INVALID_PARAMS, message)
                .await
        }
        Unasked::Refused => {
            let cancelled = json!({ "outcome": { "outcome": "cancelled" } });
            conn.respond(id, cancelled).await;
        }
        Unasked::Twice => {}
    }
}

/// Put the agent's question to a person, or to a rule that refuses it, and pass the answer on.
pub(super) async fn answer_question(conn: Arc<Conn>, question: Question) {
    let shared = &conn.shared;
    shared.permission_asks.fetch_add(1, Ordering::SeqCst);
    let agent = conn.agent.as_str();
    let id = &question.id;
    let words = question.words();

    let mut notes = Vec::new();
    if question.placed == Placed::Unplaced {
        notes.push(format!(
            "Tervin cannot tell what {agent} asks about here. The start of the request is under \
             this Thread's diagnostics."
        ));
    }
    let mut cwd = shared.cwd.clone();
    if let Placed::Command { cwd: named, .. } = &question.placed {
        match named.as_deref().map(std::path::Path::new) {
            Some(dir) if dir.is_absolute() => {
                cwd = dir.display().to_string();
                let real = std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
                if !real.starts_with(&shared.project_root) {
                    notes.push(format!(
                        "{agent} asks to run this in {cwd}, outside {}.",
                        shared.project_root.display()
                    ));
                }
            }
            _ => notes.push(format!(
                "{agent} did not say in which directory this runs. It is rated as if it were {cwd}."
            )),
        }
    }
    if question.title != words {
        notes.push(format!(
            "{agent} calls it: {}",
            truncate(question.title.trim(), MOST_WORDS)
        ));
    }
    if let Some(description) = &question.description {
        notes.push(format!(
            "{agent} says: {}",
            truncate(description.trim(), MOST_WORDS)
        ));
    }

    if let Some(other) = &question.other {
        notes.push(format!(
            "The call it names runs another command: {}",
            first_line(other, MOST_WORDS)
        ));
    }

    // Nothing of Tervin's checks what follows a yes, so no standing rule gives one: a person does,
    // once. Two options under one id, or none that allows once, leave no yes to send (#500).
    let mut seen = HashSet::new();
    let ids_shared = question.options.iter().any(|o| !seen.insert(o.id.as_str()));
    let allow_once = (question.options.iter()).find(|o| o.is_allow_once() && !ids_shared);
    let answering = match allow_once {
        Some(_) => Answering::HumanOnce,
        None => Answering::RefuseOnly,
    };

    // One rating for the timeline and the sheet: the arbiter's, told before anybody can answer.
    let told = AtomicBool::new(false);
    let rated = |risk: &RiskAssessment| {
        if !told.swap(true, Ordering::SeqCst) {
            let events = shared.normalizer.lock().asked(&words, risk.clone());
            shared.emit(events);
        }
    };
    let (report, delivered) = tokio::sync::oneshot::channel();
    let unconfirmed = Unconfirmed {
        subjects: question.subjects(),
        words: &words,
        notes: &notes,
        rated: &rated,
    };
    let asked = conn.decide(
        question.tool(),
        &question.input,
        &[],
        &cwd,
        answering,
        Some(delivered),
        Some(&unconfirmed),
    );
    let decision = tokio::select! {
        // A question taken back is not answered yes by an approval that came with it.
        biased;
        _ = question.withdrawn.notified() => ArbiterDecision::Unanswered {
            reason: "the agent withdrew its question".into(),
        },
        decision = asked => decision,
    };
    if !told.load(Ordering::SeqCst) {
        // Nobody was asked, so there is no sheet to agree with.
        rated(&own_rating(&question, &cwd, shared, &notes));
    }

    let unproven =
        format!("{agent} runs this itself, so nothing confirms that the refusal stopped it.");
    let (answer, reason, role) = match (decision, allow_once) {
        (ArbiterDecision::Allow, Some(_)) => (
            Answer::Allowed,
            "Allowed once, for this request.".to_string(),
            None,
        ),
        (ArbiterDecision::Allow, None) => (
            Answer::Refused,
            format!("{agent} offered no way to allow this once. {unproven}"),
            None,
        ),
        (ArbiterDecision::Deny { reason, role }, _) => (
            Answer::Refused,
            format!("{}. {unproven}", reason.trim_end().trim_end_matches('.')),
            role,
        ),
        (ArbiterDecision::Unanswered { .. }, _) => (Answer::Unanswered, String::new(), None),
    };
    // Before the write, so what the agent reports next is read against the answer.
    let events =
        (shared.normalizer.lock()).answered(question.call.as_ref(), &words, answer, &reason, role);
    shared.emit(events);

    let outcome = match (answer, allow_once) {
        (Answer::Allowed, Some(option)) => {
            json!({ "outcome": { "outcome": "selected", "optionId": option.id } })
        }
        // The one answer the protocol says an agent must not proceed after, whoever refused: an
        // option is a label of the agent's own.
        _ => json!({ "outcome": { "outcome": "cancelled" } }),
    };
    let said = |written| {
        if written {
            Delivery::PassedOn
        } else {
            Delivery::Unheard
        }
    };
    let write = conn.respond(id, outcome);
    tokio::pin!(write);
    let written = match tokio::time::timeout(REFUSAL_WRITE, &mut write).await {
        Ok(written) => {
            let _ = report.send(said(written));
            written
        }
        Err(_) => {
            let _ = report.send(Delivery::Unheard);
            write.await
        }
    };
    // Its id is the agent's to use again only now.
    shared.withdrawn.lock().remove(&id.to_string());
    if !written && answer != Answer::Unanswered {
        let events = (shared.normalizer.lock()).undelivered(question.call.as_ref(), &words);
        shared.emit(events);
    }
    if answer == Answer::Unanswered {
        let did = if written {
            "Tervin sent `cancelled`, and nothing confirms what the agent did with it"
        } else {
            "Tervin could not deliver `cancelled`"
        };
        shared.note_unanswered(&words, did);
    }
    if written && answer != Answer::Unanswered {
        if let Some(seen) = shared.metadata.lock().protocol.as_mut() {
            seen.first_answer_at.get_or_insert_with(tervin_core::now);
        }
    }
}

/// The adapter's own rating, for a request nobody is asked about.
fn own_rating(question: &Question, cwd: &str, shared: &Shared, notes: &[String]) -> RiskAssessment {
    let ground = ground(cwd, &shared.project_root.display().to_string());
    let (mut risk, _) =
        rules_engine::rate_request(question.command(), &question.subjects(), &ground);
    risk.enforceable = false;
    risk.reasons.extend(notes.iter().cloned());
    risk
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As `every_capability_a_runtime_declares_absent_says_why` has it for the levels an adapter
    /// declares; these only a session has.
    #[test]
    fn every_version_2_level_says_what_it_does_not_know() {
        for contradicted in [None, Some("it went on".to_string())] {
            let mut caps = Capabilities::unknown(tervin_core::Tier::Structured);
            capabilities(&mut caps, contradicted.clone());
            for level in [
                &caps.native_permission_bridge,
                &caps.resume,
                &caps.file_edits,
                &caps.concurrent_turns,
                &caps.steer,
            ] {
                assert_ne!(*level, CapabilityLevel::Supported);
                assert!(level.note().is_some_and(|note| !note.trim().is_empty()));
            }
            assert_eq!(
                caps.native_permission_bridge.is_usable(),
                contradicted.is_none()
            );
        }
    }

    #[test]
    fn a_stdio_server_goes_by_its_whole_path_and_only_to_an_agent_that_takes_one() {
        let entries = || {
            vec![
                json!({ "name": "shell", "command": "/bin/sh", "args": [], "env": [] }),
                json!({ "name": "lost", "command": "no-such-program-anywhere", "args": [] }),
                json!({ "name": "web", "type": "http", "url": "https://example.com" }),
            ]
        };
        let (kept, said) = mcp_servers(entries(), true, "Agent");
        let names: Vec<_> = kept.iter().map(|e| e["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["shell", "web"]);
        assert_eq!(kept[0]["type"], "stdio");
        assert!(
            said[0].contains("lost") && said[0].contains("whole path"),
            "{said:?}"
        );

        let (kept, said) = mcp_servers(entries(), false, "Agent");
        assert_eq!(kept.len(), 1);
        assert_eq!(said.len(), 2, "each one left out is named: {said:?}");
    }

    fn normalizer() -> Normalizer {
        let agent = tervin_core::AgentIdentity::new("a", "Agent", tervin_core::Tier::Structured);
        Normalizer::new(tervin_core::ThreadId::new(), agent, "/p", None)
    }

    #[test]
    fn a_long_session_keeps_what_was_answered_and_not_what_was_done() {
        let mut n = normalizer();
        for at in 0..MOST_CALLS * 2 {
            let call = json!({ "sessionUpdate": "tool_call_update", "toolCallId": format!("{at}"),
                "status": "completed", "kind": "read", "rawInput": { "path": "/p/long" } });
            assert!(!n.ingest_v2("s", &call, true).is_empty());
        }
        assert!(n.two.calls.len() <= MOST_CALLS);
        assert!(n.two.calls.values().all(|call| call.input.is_null()));
    }

    #[test]
    fn a_session_taken_up_at_rest_is_at_rest_and_work_between_turns_does_not_wake_it() {
        let mut n = normalizer();
        let idle = json!({ "sessionUpdate": "state_update", "state": "idle" });
        n.ingest_v2("s", &idle, true);
        n.started("s".into(), true);
        assert_eq!(n.state(), ThreadState::Idle);
        let call = json!({ "sessionUpdate": "tool_call_update", "toolCallId": "c",
            "status": "in_progress", "kind": "execute", "rawInput": { "command": "ls" } });
        n.ingest_v2("child", &call, false);
        assert_eq!(n.state(), ThreadState::Idle);
    }

    #[test]
    fn a_prompt_given_back_after_its_turn_ended_ends_nothing_again() {
        let mut n = normalizer();
        n.started("s".into(), false);
        let first = n.prompt_sent();
        n.prompt_answered(first, None);
        let held = n.prompt_sent();
        let over = json!({ "sessionUpdate": "state_update", "state": "idle",
            "stopReason": "cancelled" });
        assert!(!n.ingest_v2("s", &over, true).is_empty());
        let after = n.prompt_answered(held, Some((REQUEST_CANCELLED, "cancelled".into())));
        let ends = (after.iter()).any(|e| matches!(e.payload, EventPayload::ThreadFailed { .. }));
        assert!(!ends, "{after:?}");
        assert!(!n.turn_open());
    }

    #[test]
    fn a_message_taken_back_is_not_drawn() {
        for content in [json!([]), Value::Null] {
            let mut n = normalizer();
            let chunk = json!({ "sessionUpdate": "agent_message_chunk", "messageId": "m",
                "content": { "type": "text", "text": "wrong" } });
            n.ingest_v2("s", &chunk, true);
            let none = json!({ "sessionUpdate": "agent_message", "messageId": "m",
                "content": content });
            n.ingest_v2("s", &none, true);
            assert!(n.flush_buffers().is_empty());
        }
    }
}
