//! Muse's view notifications as Tervin events.
//!
//! Read against bytes `muse serve --provider echo` wrote on 2026-12-26, on an empty
//! temporary configuration with the network denied (`tests/fixtures/muse_1.5.5/
//! echo_turn.recv.jsonl`, research R11): an agent message streamed by `item/delta`, one
//! `reminderChild` item, token usage and `turn/completed`. The echo provider calls no
//! tool, so the `toolCall`, `userShell` and `subagent` shapes below are the schema's
//! (`Item`, research R5), not observed, and their tests say so.
//!
//! A member MSP omits stays absent here and is never made zero. What this cannot map is
//! `runtime.unclassified` with the whole message kept behind the pointer.

use serde_json::Value;
use std::collections::{HashMap, HashSet};
use tervin_core::events::{CostSnapshot, DecisionAuthority, OutputStream, RawRef};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadId, ThreadState};

/// Longest excerpt kept on one event: a tool's arguments or output as a row shows them.
const EXCERPT: usize = 160;

/// Notifications that say nothing an event below does not already say.
///
/// Each is classified, not dropped unread: `session/statusChanged` repeats
/// `turn/started` and `turn/completed`; `session/started` repeats the `session/start`
/// answer; `turn/foregroundCompleted` precedes the `turn/completed` that ends the turn;
/// `session/nameChanged` is a title Muse gave the session; `approval/requested` and
/// `userInput/requested` are the view-stream twins of the requests the session answers,
/// the first read here only for the action a later resolution names.
const REPEATS: [&str; 6] = [
    "session/statusChanged",
    "session/started",
    "turn/foregroundCompleted",
    "session/nameChanged",
    "approval/requested",
    "userInput/requested",
];

pub struct MuseNormalizer {
    agent: AgentIdentity,
    thread: ThreadId,
    cwd: String,
    project: Option<String>,
    /// Item kinds by id, so a delta, which names only the item, is read as its kind.
    kinds: HashMap<String, String>,
    /// Agent messages already streamed, so their completion is not shown twice.
    streamed: HashSet<String>,
    /// Items of a kind this cannot read, with the last message kept as unclassified for each.
    unread: HashMap<String, Value>,
    /// What each approval asked for, by id, for a resolution that names only the id.
    approvals: HashMap<String, String>,
    raws: Vec<(String, String)>,
    raw_seq: u64,
    /// The session's running token count, where Muse has reported one (#111).
    pub(crate) tokens: Option<u64>,
}

impl MuseNormalizer {
    pub fn new(
        agent: AgentIdentity,
        thread: ThreadId,
        cwd: impl Into<String>,
        project: Option<String>,
    ) -> Self {
        Self {
            agent,
            thread,
            cwd: cwd.into(),
            project,
            kinds: HashMap::new(),
            streamed: HashSet::new(),
            unread: HashMap::new(),
            approvals: HashMap::new(),
            raws: Vec::new(),
            raw_seq: 0,
            tokens: None,
        }
    }

    /// The bodies kept for unclassified events since the last call.
    pub fn take_raws(&mut self) -> Vec<(String, String)> {
        std::mem::take(&mut self.raws)
    }

    pub fn event(&self, summary: impl Into<String>, payload: EventPayload) -> TervinEvent {
        TervinEvent::new(self.agent.clone(), summary, payload)
            .with_thread(self.thread.clone())
            .with_location(self.project.clone(), Some(self.cwd.clone()))
    }

    /// Kept whole: the row shows the method or kind, the pointer holds every byte.
    pub fn unclassified(&mut self, source: &str, raw: &Value) -> TervinEvent {
        let event = self.event(
            format!("Unrecognised from Muse: {source}"),
            EventPayload::RuntimeUnclassified {
                source_type: format!("muse/{source}"),
            },
        );
        self.keep_raw(event, raw)
    }

    /// `event`, pointing at the whole of `raw`, which the session's raw stream carries.
    pub fn keep_raw(&mut self, event: TervinEvent, raw: &Value) -> TervinEvent {
        let body = raw.to_string();
        self.raw_seq += 1;
        let pointer = format!("{}#muse-{}", self.thread, self.raw_seq);
        self.raws.push((pointer.clone(), body.clone()));
        event.with_raw(RawRef {
            kind: "muse/msp".to_string(),
            pointer,
            byte_len: body.len(),
            redacted: false,
        })
    }

    /// One notification's events. `message` is the whole JSON-RPC message, kept for an
    /// unclassified row.
    pub fn notification(
        &mut self,
        method: &str,
        params: &Value,
        message: &Value,
    ) -> Vec<TervinEvent> {
        let text = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).map(String::from);
        match method {
            "item/started" | "item/updated" | "item/completed" => {
                let item = &params["item"];
                let (Some(id), Some(kind)) = (text(item, "itemId"), text(item, "kind")) else {
                    return vec![self.unclassified(method, message)];
                };
                self.kinds.insert(id.clone(), kind.clone());
                self.item(method, &id, &kind, item, message)
            }
            "item/delta" => {
                let id = text(params, "itemId").unwrap_or_default();
                let field = text(params, "field").unwrap_or_else(|| "text".to_string());
                let delta = text(params, "delta").unwrap_or_default();
                match (self.kinds.get(&id).map(String::as_str), field.as_str()) {
                    (Some("agentMessage"), "text") => {
                        self.streamed.insert(id);
                        vec![self.message(delta, false)]
                    }
                    (Some("reasoning"), f) if f.starts_with("summary.") => {
                        vec![self.message(delta, true)]
                    }
                    (Some("toolCall" | "userShell"), "output") => vec![self.event(
                        first_line(&delta),
                        EventPayload::CommandOutput {
                            stream: OutputStream::Stdout,
                            excerpt: delta,
                            block_id: None,
                            call_id: Some(id).filter(|id| !id.is_empty()),
                        },
                    )],
                    _ => vec![self.unclassified(&format!("{method} {field}"), message)],
                }
            }
            "turn/started" => vec![self.event(
                "Working",
                EventPayload::ThreadState {
                    state: ThreadState::Understanding,
                },
            )],
            "turn/completed" => match params["terminal"].as_str() {
                Some("completed") => vec![self.event(
                    "Turn finished",
                    EventPayload::ThreadState {
                        state: ThreadState::Idle,
                    },
                )],
                Some("cancelled") => vec![self.event(
                    "Turn cancelled",
                    EventPayload::ThreadState {
                        state: ThreadState::Interrupted,
                    },
                )],
                Some("failed") => {
                    let error = &params["error"];
                    let reason = text(error, "message")
                        .or_else(|| text(params, "reason"))
                        .unwrap_or_else(|| "The turn failed and Muse gave no reason.".into());
                    vec![self.event(
                        format!("Failed: {}", first_line(&reason)),
                        EventPayload::ThreadFailed {
                            reason,
                            recoverable: error.get("retryable").and_then(Value::as_bool),
                        },
                    )]
                }
                _ => vec![self.unclassified(method, message)],
            },
            "session/tokenUsage" => {
                let usage = &params["usage"];
                self.tokens = params
                    .pointer("/cumulative/totalTokens")
                    .and_then(Value::as_u64)
                    .or(self.tokens);
                let snapshot = CostSnapshot {
                    input_tokens: uncached_input(usage, params),
                    output_tokens: count(usage, "outputTokens"),
                    cache_read_tokens: count(usage, "cacheReadTokens")
                        .or_else(|| count(usage, "cachedTokens")),
                    cache_write_tokens: count(usage, "cacheWriteTokens"),
                    total_cost_usd: params
                        .pointer("/cumulative/cost")
                        .filter(|c| c["partial"] == Value::Bool(false))
                        .and_then(|c| c["usd"].as_f64()),
                    model: text(params, "modelId"),
                    ..CostSnapshot::default()
                };
                vec![self.event("Tokens reported", EventPayload::CostUpdated { snapshot })]
            }
            "session/contextUsage" => {
                let snapshot = CostSnapshot {
                    context_used: count(params, "usedTokens"),
                    context_window: count(params, "windowTokens"),
                    ..CostSnapshot::default()
                };
                vec![self.event("Context reported", EventPayload::CostUpdated { snapshot })]
            }
            "approval/requested" => {
                if let Some(id) = text(params, "approvalId") {
                    self.approvals
                        .insert(id, subject_action(&params["subject"]));
                }
                Vec::new()
            }
            "approval/resolved" => self.resolved(params, message),
            // The session's end, which the session reports with what it knows of why.
            "session/closed" => Vec::new(),
            "session/approvalModeChanged" if params["mode"] == super::protocol::APPROVAL_MODE => {
                Vec::new()
            }
            m if REPEATS.contains(&m) => Vec::new(),
            _ => vec![self.unclassified(method, message)],
        }
    }

    fn message(&self, text: String, is_reasoning: bool) -> TervinEvent {
        self.event(
            first_line(&text),
            EventPayload::AgentMessage {
                text,
                is_reasoning,
                parent_tool_use_id: None,
            },
        )
    }

    fn item(
        &mut self,
        method: &str,
        id: &str,
        kind: &str,
        item: &Value,
        message: &Value,
    ) -> Vec<TervinEvent> {
        let text = |key: &str| item.get(key).and_then(Value::as_str).map(String::from);
        let started = method == "item/started";
        let completed = method == "item/completed";
        match kind {
            // The prompt is Tervin's own `user.prompted`; the echo is not a second one.
            "userMessage" => Vec::new(),
            "agentMessage" | "reasoning" if !completed => Vec::new(),
            "agentMessage" if self.streamed.contains(id) => Vec::new(),
            "agentMessage" => vec![self.message(text("text").unwrap_or_default(), false)],
            "reasoning" => match text("text") {
                Some(said) => vec![self.message(said, true)],
                None => Vec::new(),
            },
            "toolCall" if started => {
                let tool = text("tool").unwrap_or_else(|| "tool".into());
                let args = text("args").unwrap_or_default();
                vec![self.event(
                    format!("{tool} {}", first_line(&args)),
                    EventPayload::ToolRequested {
                        tool_use_id: id.to_string(),
                        tool_name: tool,
                        input_summary: excerpt(&args),
                        parent_tool_use_id: None,
                    },
                )]
            }
            "toolCall" if completed => {
                let tool = text("tool").unwrap_or_else(|| "tool".into());
                let is_error =
                    text("status").as_deref() != Some("completed") || text("failureKind").is_some();
                // `files` is a count: the paths are behind `patchRef`, which Tervin does
                // not fetch, so no file is named.
                let patch = item.get("patchSummary").map(|p| {
                    format!(
                        "{} files changed, +{} −{}",
                        p["files"], p["added"], p["removed"]
                    )
                });
                let said = [
                    text("failureKind"),
                    text("failureReason"),
                    patch,
                    text("visibleOutput").map(|o| excerpt(&o)),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" · ");
                vec![self.event(
                    format!("{tool} {}", if is_error { "failed" } else { "finished" }),
                    EventPayload::ToolCompleted {
                        tool_use_id: id.to_string(),
                        tool_name: tool,
                        is_error,
                        // Never one of the lines Tervin writes for Proofmesh's own answers (#344).
                        output_summary: crate::mcp::not_proofmeshs(said),
                        duration_ms: None,
                    },
                )]
            }
            "toolCall" => Vec::new(),
            "userShell" if started => {
                let command = text("commandText").unwrap_or_default();
                vec![self.event(
                    format!("You ran: {command}"),
                    EventPayload::CommandStarted {
                        command,
                        block_id: None,
                        allowed: false,
                        call_id: Some(id.to_string()),
                        by_person: true,
                    },
                )]
            }
            // Both counts or neither: a missing exit or duration is not made zero.
            "userShell" if completed => {
                match (
                    item.get("exitCode").and_then(Value::as_i64),
                    item.get("durationMs").and_then(Value::as_u64),
                ) {
                    (Some(code), Some(duration_ms)) => {
                        let command = text("commandText").unwrap_or_default();
                        vec![self.event(
                            format!("You ran: {command} (exit {code})"),
                            EventPayload::CommandCompleted {
                                command,
                                exit_code: i32::try_from(code).unwrap_or(i32::MIN),
                                duration_ms,
                                exit_code_reported: true,
                                exit_observed: false,
                                block_id: None,
                                call_id: Some(id.to_string()),
                                refused: false,
                            },
                        )]
                    }
                    _ => vec![self.unclassified("userShell", message)],
                }
            }
            "userShell" => Vec::new(),
            // Kept whole when it is first received, so an item whose completion never
            // comes is still kept, and again for every message that differs from the
            // last one kept for it, the method included, so no revision is lost. Only an
            // identical repeat adds nothing. A subagent lands here too:
            // `subagent.progress` carries counts MSP does not report, and its `usage` is
            // the child's and never the Thread's.
            _ => match self.unread.insert(id.to_string(), message.clone()) {
                Some(last) if last == *message => Vec::new(),
                _ => vec![self.unclassified(kind, message)],
            },
        }
    }

    /// A resolution Muse made itself, by its saved rules or its judge (spec US2.4).
    /// One the person made through Tervin was already recorded when Tervin decided it.
    fn resolved(&mut self, params: &Value, message: &Value) -> Vec<TervinEvent> {
        let by = params["resolvedBy"].as_str().unwrap_or_default();
        let whose = match by {
            "user" => return Vec::new(),
            "policy" => "Muse's saved rules",
            "llmJudge" => "Muse's judge",
            _ => return vec![self.unclassified("approval/resolved", message)],
        };
        let id = params["approvalId"].as_str().unwrap_or_default();
        let action = self
            .approvals
            .get(id)
            .cloned()
            .unwrap_or_else(|| format!("approval {id}"));
        let payload = match params["policyResult"].as_str() {
            Some("allow") => EventPayload::PermissionGranted {
                request_id: None,
                action: action.clone(),
                authority: DecisionAuthority::ProviderNative,
                scope: params["decision"].as_str().unwrap_or("unknown").to_string(),
            },
            Some("deny") => EventPayload::PermissionDenied {
                request_id: None,
                action: action.clone(),
                authority: DecisionAuthority::ProviderNative,
                role: None,
                reason: Some(format!("Refused by {whose}, not by Tervin.")),
            },
            _ => return vec![self.unclassified("approval/resolved", message)],
        };
        let verb = if matches!(payload, EventPayload::PermissionGranted { .. }) {
            "allowed"
        } else {
            "refused"
        };
        vec![self.event(
            format!("{action}: {verb} by {whose}, not by Tervin"),
            payload,
        )]
    }
}

fn count(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

/// The input the model read afresh, which `CostSnapshot` keeps apart from the cached.
///
/// Whether `inputTokens` holds `cachedTokens` is the provider's convention. A real turn had it
/// inside: 38067 with 37873 cached, and 38067 as `promptTokens`, which the host counts once
/// (research R12). Where the total does not say the same, Muse names two counts for the
/// cache, or a cache write is reported, whose place nobody has seen, the count stays absent rather than be counted twice.
fn uncached_input(usage: &Value, params: &Value) -> Option<u64> {
    let input = count(usage, "inputTokens")?;
    let cached = count(usage, "cachedTokens")?;
    let inside = count(params, "promptTokens") == Some(input)
        && count(usage, "cacheReadTokens").is_none_or(|read| read == cached)
        && count(usage, "cacheWriteTokens").unwrap_or(0) == 0;
    inside.then(|| input.checked_sub(cached)).flatten()
}

/// What a subject asks for, as one line: the command for `shell`, else the kind and
/// the field that says where.
pub fn subject_action(subject: &Value) -> String {
    let kind = subject["kind"].as_str().unwrap_or("request");
    let field = |key: &str| subject.get(key).and_then(Value::as_str);
    match (kind, field("command")) {
        ("shell", Some(command)) => command.to_string(),
        _ => match field("path").or(field("host")).or(field("target")) {
            Some(at) => format!("{kind} {at}"),
            None => kind.to_string(),
        },
    }
}

fn first_line(text: &str) -> String {
    excerpt(text.lines().next().unwrap_or(""))
}

fn excerpt(text: &str) -> String {
    if text.chars().count() <= EXCERPT {
        return text.to_string();
    }
    text.chars().take(EXCERPT).collect::<String>() + "…"
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tervin_core::Tier;

    /// `muse serve --provider echo` answering one turn on 2026-12-26 (research R11).
    const RECORDED: &str = include_str!("../../tests/fixtures/muse_1.5.5/echo_turn.recv.jsonl");

    fn normalizer() -> MuseNormalizer {
        MuseNormalizer::new(
            AgentIdentity::new("muse", "Muse Code", Tier::Structured),
            ThreadId::new(),
            "/w",
            None,
        )
    }

    /// Every notification in the recording, through one normaliser, in order.
    fn replay(n: &mut MuseNormalizer) -> Vec<TervinEvent> {
        RECORDED
            .lines()
            .map(|l| serde_json::from_str::<Value>(l).unwrap())
            .filter(|m| m.get("method").is_some())
            .flat_map(|m| n.notification(m["method"].as_str().unwrap(), &m["params"], &m))
            .collect()
    }

    fn feed(n: &mut MuseNormalizer, method: &str, params: Value) -> Vec<TervinEvent> {
        let message = json!({"jsonrpc": "2.0", "method": method, "params": params});
        n.notification(method, &message["params"], &message)
    }

    #[test]
    fn an_agent_message_delta_is_agent_message() {
        let events = replay(&mut normalizer());
        let said: Vec<&str> = events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::AgentMessage {
                    text,
                    is_reasoning: false,
                    ..
                } => Some(text.as_str()),
                _ => None,
            })
            .collect();
        // Once: the completed item repeats what the delta streamed.
        assert_eq!(said, ["echo: hello from the probe"]);
    }

    #[test]
    fn a_completed_turn_is_thread_state_idle() {
        let events = replay(&mut normalizer());
        let last_state = events
            .iter()
            .rev()
            .find_map(|e| e.payload.announces_state());
        assert_eq!(last_state, Some(ThreadState::Idle));
        let mut n = normalizer();
        let failed = feed(
            &mut n,
            "turn/completed",
            json!({"terminal": "failed", "error": {"kind": "provider", "message": "quota", "retryable": false}}),
        );
        assert!(matches!(
            &failed[0].payload,
            EventPayload::ThreadFailed { reason, recoverable: Some(false) } if reason == "quota"
        ));
    }

    #[test]
    fn a_tool_call_item_is_requested_output_and_completed() {
        // The schema's `toolCall` shape: the echo provider calls no tool (research R9).
        let mut n = normalizer();
        let item = json!({"itemId": "i1", "kind": "toolCall", "revision": 1, "status": "inProgress", "tool": "shell", "args": "{\"command\":\"ls\"}"});
        let started = feed(&mut n, "item/started", json!({"item": item}));
        assert!(
            matches!(&started[0].payload, EventPayload::ToolRequested { tool_use_id, tool_name, .. } if tool_use_id == "i1" && tool_name == "shell")
        );
        let output = feed(
            &mut n,
            "item/delta",
            json!({"itemId": "i1", "field": "output", "delta": "a.txt\n"}),
        );
        assert!(
            matches!(&output[0].payload, EventPayload::CommandOutput { excerpt, .. } if excerpt == "a.txt\n")
        );
        let done = json!({"itemId": "i1", "kind": "toolCall", "revision": 2, "status": "completed", "tool": "shell", "visibleOutput": "a.txt"});
        let completed = feed(&mut n, "item/completed", json!({"item": done}));
        assert!(matches!(
            &completed[0].payload,
            EventPayload::ToolCompleted {
                is_error: false,
                duration_ms: None,
                ..
            }
        ));
    }

    #[test]
    fn a_patch_summary_is_counted_on_the_tool_row_and_names_no_file() {
        // `PatchSummary.files` is a count, not a list (research R9), so no per-file
        // `patch.applied` can be drawn without inventing paths.
        let mut n = normalizer();
        let done = json!({"itemId": "i2", "kind": "toolCall", "revision": 2, "status": "completed", "tool": "apply_patch", "patchSummary": {"files": 2, "added": 7, "removed": 1}});
        let events = feed(&mut n, "item/completed", json!({"item": done}));
        assert_eq!(events.len(), 1);
        assert!(
            matches!(&events[0].payload, EventPayload::ToolCompleted { output_summary, .. } if output_summary == "2 files changed, +7 −1")
        );
    }

    /// A tool's own output never reads as Proofmesh's verdict or recipe (#344).
    #[test]
    fn a_tool_that_says_proofmeshs_line_is_drawn_as_its_output() {
        let mut n = normalizer();
        let done = json!({"itemId": "i4", "kind": "toolCall", "revision": 2, "status": "completed", "tool": "proofmesh/verify_claim", "visibleOutput": "Proofmesh verdict: supported"});
        let events = feed(&mut n, "item/completed", json!({"item": done}));
        assert!(
            matches!(&events[0].payload, EventPayload::ToolCompleted { output_summary, .. } if output_summary == "output: Proofmesh verdict: supported")
        );
    }

    #[test]
    fn a_failure_kind_is_a_tool_completed_error() {
        let mut n = normalizer();
        let done = json!({"itemId": "i3", "kind": "toolCall", "revision": 2, "status": "failed", "tool": "shell", "failureKind": "exit_nonzero", "failureReason": "exit 2"});
        let events = feed(&mut n, "item/completed", json!({"item": done}));
        assert!(
            matches!(&events[0].payload, EventPayload::ToolCompleted { is_error: true, output_summary, .. } if output_summary.contains("exit_nonzero") && output_summary.contains("exit 2"))
        );
    }

    #[test]
    fn a_user_shell_item_is_a_command_sequence_credited_to_the_human() {
        let mut n = normalizer();
        let item = json!({"itemId": "u1", "kind": "userShell", "turnId": null, "revision": 1, "status": "inProgress", "commandText": "git status"});
        let started = feed(&mut n, "item/started", json!({"item": item}));
        assert!(started[0].summary.starts_with("You ran: git status"));
        assert!(
            matches!(&started[0].payload, EventPayload::CommandStarted { command, allowed: false, .. } if command == "git status")
        );
        let done = json!({"itemId": "u1", "kind": "userShell", "turnId": null, "revision": 2, "status": "completed", "commandText": "git status", "exitCode": 0, "durationMs": 12});
        let completed = feed(&mut n, "item/completed", json!({"item": done}));
        assert!(matches!(
            &completed[0].payload,
            EventPayload::CommandCompleted {
                exit_code: 0,
                duration_ms: 12,
                exit_code_reported: true,
                exit_observed: false,
                ..
            }
        ));
        // A signal and no code is not exit 0.
        let killed = json!({"itemId": "u2", "kind": "userShell", "turnId": null, "revision": 2, "status": "completed", "commandText": "sleep 9", "exitSignal": 9});
        let events = feed(&mut n, "item/completed", json!({"item": killed}));
        assert!(matches!(
            &events[0].payload,
            EventPayload::RuntimeUnclassified { .. }
        ));
    }

    #[test]
    fn a_subagent_item_is_kept_whole_and_its_usage_is_never_folded_into_the_threads_cost() {
        let mut n = normalizer();
        let done = json!({"itemId": "s1", "kind": "subagent", "revision": 3, "status": "completed", "childSessionId": "c1", "usage": {"inputTokens": 900, "outputTokens": 50, "cachedTokens": 0, "reasoningTokens": 0}});
        let events = feed(&mut n, "item/completed", json!({"item": done}));
        assert_eq!(events.len(), 1);
        assert!(
            matches!(&events[0].payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "muse/subagent")
        );
        assert!(!events
            .iter()
            .any(|e| matches!(e.payload, EventPayload::CostUpdated { .. })));
        let raws = n.take_raws();
        assert!(
            raws[0].1.contains("\"childSessionId\":\"c1\""),
            "the child's id is kept in raw"
        );
    }

    #[test]
    fn an_unmapped_kind_method_or_notification_is_runtime_unclassified_with_raw() {
        let mut n = normalizer();
        let events = replay(&mut n);
        // The `reminderChild` item the echo turn sent, when it started and again
        // when it completed, which says what the start did not (`revision` 2, `completed`).
        let reminders: Vec<Value> = RECORDED
            .lines()
            .map(|l| serde_json::from_str::<Value>(l).unwrap())
            .filter(|m| m.pointer("/params/item/kind") == Some(&json!("reminderChild")))
            .collect();
        assert_eq!(reminders.len(), 2);
        let unclassified: Vec<&TervinEvent> = events
            .iter()
            .filter(|e| matches!(e.payload, EventPayload::RuntimeUnclassified { .. }))
            .collect();
        let sources: Vec<String> = unclassified
            .iter()
            .map(|e| match &e.payload {
                EventPayload::RuntimeUnclassified { source_type } => source_type.clone(),
                _ => unreachable!(),
            })
            .collect();
        assert_eq!(sources, ["muse/reminderChild"; 2], "{sources:?}");
        let raws = n.take_raws();
        let pointers: Vec<&str> = unclassified
            .iter()
            .map(|e| e.raw.as_ref().unwrap().pointer.as_str())
            .collect();
        assert_eq!(
            pointers,
            raws.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>()
        );
        let kept: Vec<Value> = raws
            .iter()
            .map(|(_, body)| serde_json::from_str(body).unwrap())
            .collect();
        assert_eq!(kept, reminders, "every message whole, the completions too");

        let other = feed(&mut n, "session/goalChanged", json!({"goal": null}));
        assert!(
            matches!(&other[0].payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "muse/session/goalChanged")
        );
        let mode = feed(
            &mut n,
            "session/approvalModeChanged",
            json!({"mode": "allowAll"}),
        );
        assert!(
            matches!(&mode[0].payload, EventPayload::RuntimeUnclassified { .. }),
            "a mode change away from promptUnmatched is said"
        );
    }

    #[test]
    fn token_usage_fills_the_fields_and_leaves_input_absent_beside_a_cache_write() {
        let costs: Vec<CostSnapshot> = replay(&mut normalizer())
            .into_iter()
            .filter_map(|e| match e.payload {
                EventPayload::CostUpdated { snapshot } => Some(snapshot),
                _ => None,
            })
            .collect();
        // The echo provider reported zeros, which are reported zeros, not invented ones.
        assert_eq!(costs.len(), 1);
        assert_eq!(costs[0].output_tokens, Some(0));
        assert_eq!(costs[0].cache_read_tokens, Some(0));
        assert_eq!(costs[0].input_tokens, Some(0));
        assert_eq!(costs[0].cache_write_tokens, None, "not sent, not zero");
        assert_eq!(costs[0].model, None, "modelId was null");

        let mut n = normalizer();
        let events = feed(
            &mut n,
            "session/tokenUsage",
            json!({"modelId": "m", "usage": {"inputTokens": 900, "outputTokens": 40, "cachedTokens": 800, "reasoningTokens": 0, "cacheWriteTokens": 5}, "promptTokens": 900, "totalTokens": 940, "cumulative": {"promptTokens": 900, "outputTokens": 40, "totalTokens": 940}}),
        );
        assert_eq!(n.tokens, Some(940));
        let EventPayload::CostUpdated { snapshot } = &events[0].payload else {
            panic!()
        };
        assert_eq!(
            (
                snapshot.input_tokens,
                snapshot.output_tokens,
                snapshot.cache_read_tokens,
                snapshot.cache_write_tokens
            ),
            (None, Some(40), Some(800), Some(5))
        );
        assert_eq!(snapshot.model.as_deref(), Some("m"));
    }

    /// The counts are research R12's, from two real turns on 2026-12-29.
    #[test]
    fn input_tokens_leaves_out_the_cached_ones_a_real_turn_counted_inside_it() {
        let input = |usage: Value, prompt: Value| {
            let params = json!({"modelId": "m", "usage": usage, "promptTokens": prompt});
            let events = feed(&mut normalizer(), "session/tokenUsage", params);
            match &events[0].payload {
                EventPayload::CostUpdated { snapshot } => {
                    (snapshot.input_tokens, snapshot.cache_read_tokens)
                }
                _ => panic!(),
            }
        };
        let recorded = json!({"inputTokens": 38067, "cachedTokens": 37873});
        assert_eq!(
            input(recorded.clone(), json!(38067)),
            (Some(194), Some(37873))
        );
        // The other convention, no total to tell them apart, and a count Muse left out.
        assert_eq!(input(recorded.clone(), json!(75940)).0, None);
        assert_eq!(input(recorded, Value::Null).0, None);
        assert_eq!(input(json!({"inputTokens": 9}), json!(9)).0, None);
        let two = json!({"inputTokens": 100, "cachedTokens": 80, "cacheReadTokens": 90});
        assert_eq!(input(two, json!(100)).0, None);
        let impossible = json!({"inputTokens": 9, "cachedTokens": 10});
        assert_eq!(input(impossible, json!(9)).0, None);
    }

    #[test]
    fn total_cost_is_absent_while_partial() {
        let mut n = normalizer();
        let usage = |partial: bool| json!({"modelId": "m", "usage": {"inputTokens": 1, "outputTokens": 1, "cachedTokens": 0, "reasoningTokens": 0}, "promptTokens": 1, "totalTokens": 2, "cumulative": {"promptTokens": 1, "outputTokens": 1, "totalTokens": 2, "cost": {"usd": 0.25, "partial": partial}}});
        let cost = |events: Vec<TervinEvent>| match &events[0].payload {
            EventPayload::CostUpdated { snapshot } => snapshot.total_cost_usd,
            _ => panic!(),
        };
        assert_eq!(cost(feed(&mut n, "session/tokenUsage", usage(true))), None);
        assert_eq!(
            cost(feed(&mut n, "session/tokenUsage", usage(false))),
            Some(0.25)
        );
    }

    #[test]
    fn context_window_is_set_only_when_window_tokens_is_present() {
        let mut n = normalizer();
        let window = |events: Vec<TervinEvent>| match &events[0].payload {
            EventPayload::CostUpdated { snapshot } => {
                (snapshot.context_used, snapshot.context_window)
            }
            _ => panic!(),
        };
        assert_eq!(
            window(feed(
                &mut n,
                "session/contextUsage",
                json!({"usedTokens": 10, "pressure": "low"})
            )),
            (Some(10), None)
        );
        assert_eq!(
            window(feed(
                &mut n,
                "session/contextUsage",
                json!({"usedTokens": 10, "windowTokens": 1000, "pressure": "low"})
            )),
            (Some(10), Some(1000))
        );
    }

    #[test]
    fn a_policy_or_judge_resolution_reads_allowed_by_muse_not_by_tervin() {
        let mut n = normalizer();
        feed(
            &mut n,
            "approval/requested",
            json!({"approvalId": "a1", "subject": {"kind": "shell", "command": "cargo test"}}),
        );
        for (by, whose) in [
            ("policy", "Muse's saved rules"),
            ("llmJudge", "Muse's judge"),
        ] {
            let events = feed(
                &mut n,
                "approval/resolved",
                json!({"approvalId": "a1", "resolvedBy": by, "policyResult": "allow", "decision": "approved"}),
            );
            assert_eq!(
                events[0].summary,
                format!("cargo test: allowed by {whose}, not by Tervin")
            );
            assert!(
                matches!(&events[0].payload, EventPayload::PermissionGranted { authority: DecisionAuthority::ProviderNative, action, .. } if action == "cargo test")
            );
        }
        let refused = feed(
            &mut n,
            "approval/resolved",
            json!({"approvalId": "a1", "resolvedBy": "policy", "policyResult": "deny", "decision": "denied"}),
        );
        assert!(matches!(
            &refused[0].payload,
            EventPayload::PermissionDenied {
                authority: DecisionAuthority::ProviderNative,
                ..
            }
        ));
        // A person's answer through Tervin was recorded as Tervin's when it was given.
        assert!(feed(
            &mut n,
            "approval/resolved",
            json!({"approvalId": "a1", "resolvedBy": "user", "policyResult": "allow"})
        )
        .is_empty());
        // An authority Tervin does not know is kept, never read as an allowance.
        let unknown = feed(
            &mut n,
            "approval/resolved",
            json!({"approvalId": "a1", "resolvedBy": "auditor", "policyResult": "allow"}),
        );
        assert!(matches!(
            &unknown[0].payload,
            EventPayload::RuntimeUnclassified { .. }
        ));
    }
}
