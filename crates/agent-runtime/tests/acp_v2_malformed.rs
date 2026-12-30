//! What an ACP 2 agent can send that the official SDK will not (spec 033 US2).
//!
//! Hand-written for that one reason; what a well-made agent does is in `acp_v2_sdk.rs`.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, Delivery, LaunchConfig, PermissionArbiter,
    Unconfirmed,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::{Answering, EventPayload, TervinEvent, ThreadId};

const TIMEOUT: Duration = Duration::from_secs(30);
const PYTHON: &str = "/usr/bin/python3";

/// Sends the lines of `SEND` once prompted, waits for an answer to each request among them, says
/// what each answer was, and ends the turn.
const AGENT: &str = r#"
import json, os, sys
def send(o): print(json.dumps(dict(o, jsonrpc="2.0")), flush=True)
def update(body): send({"method": "session/update", "params": {"sessionId": "s", "update": body}})
def read(): return json.loads(sys.stdin.readline() or sys.exit(0))
while True:
    m = read()
    if m.get("method") == "initialize":
        send({"id": m["id"], "result": {"protocolVersion": 2, "info": {"name": "f", "version": "0"}}})
    elif m.get("method") == "session/new":
        send({"id": m["id"], "result": {"sessionId": "s"}})
    elif m.get("method") == "session/prompt":
        send({"id": m["id"], "result": {"messageId": "u"}})
        update({"sessionUpdate": "state_update", "state": "running"})
        for line in json.loads(os.environ["SEND"]):
            send(line)
            if "id" in line:
                a = read()
                update({"sessionUpdate": "agent_message_chunk", "messageId": "m", "content":
                        {"type": "text", "text": json.dumps(a.get("result") or a.get("error"))}})
        update({"sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn"})
"#;

type Asked = Vec<(String, Answering, Vec<String>, tervin_core::RiskLevel)>;

/// Says yes to everything, so what is refused was refused for want of a yes to send.
#[derive(Default)]
struct Yes(Mutex<Asked>);

#[async_trait]
impl PermissionArbiter for Yes {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        panic!("a version 2 request is never put as one Tervin can confirm");
    }

    async fn decide_unconfirmed(
        &self,
        request: ArbiterRequest<'_>,
        asked: &Unconfirmed<'_>,
        _delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        let ground = rules_engine::Ground {
            cwd: request.cwd.into(),
            ..Default::default()
        };
        let risk = match request.input["command"].as_str() {
            Some(line) if asked.subjects.is_empty() => rules_engine::classify(line, request.cwd),
            _ => (asked.subjects.iter())
                .map(|subject| rules_engine::classify_subject(subject, &ground))
                .max_by_key(|risk| risk.level)
                .expect("a request about nothing"),
        };
        (asked.rated)(&risk);
        let notes = asked.notes.to_vec();
        let row = (
            asked.words.to_string(),
            request.answering,
            notes,
            risk.level,
        );
        self.0.lock().unwrap().push(row);
        ArbiterDecision::Allow
    }
}

async fn send(lines: Value) -> Option<(Vec<TervinEvent>, Asked)> {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the hand-written ACP 2 agent needs {PYTHON}");
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let person = Arc::new(Yes::default());
    let args = vec!["-c".into(), AGENT.into()];
    let runtime = AcpRuntime::custom("fake", "Fake", PYTHON, args).with_arbiter(person.clone());
    let mut config =
        LaunchConfig::new(ThreadId::new(), dir.path().display().to_string()).with_prompt("go");
    config.acp_protocol = Some(2);
    config.env = vec![("SEND".into(), lines.to_string())];
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("the launch timed out")
        .expect("the launch failed");
    let mut events = Vec::new();
    let turn = async {
        while let Some(event) = launched.events.recv().await {
            let last = matches!(event.payload, EventPayload::ThreadCompleted { .. });
            events.push(event);
            if last {
                break;
            }
        }
    };
    tokio::time::timeout(TIMEOUT, turn)
        .await
        .expect("the turn never ended");
    let _ = launched.session.shutdown().await;
    let asked = person.0.lock().unwrap().clone();
    Some((events, asked))
}

fn said(events: &[TervinEvent]) -> String {
    let text = |event: &TervinEvent| match &event.payload {
        EventPayload::AgentMessage { text, .. } => Some(text.clone()),
        _ => None,
    };
    events.iter().filter_map(text).collect()
}

fn ask(id: u64, subject: Value, options: Value) -> Value {
    let params =
        json!({ "sessionId": "s", "title": "Tidy up", "subject": subject, "options": options });
    json!({ "id": id, "method": "session/request_permission", "params": params })
}

fn option(id: &str, kind: &str) -> Value {
    json!({ "optionId": id, "name": id, "kind": kind })
}

#[tokio::test]
async fn a_request_that_cannot_be_placed_is_rated_high_and_shown_as_the_agents_own_words() {
    let yes = json!([option("yes", "allow_once")]);
    let lines = json!([
        ask(1, json!({ "type": "_vendor", "what": "?" }), yes.clone()),
        ask(2, Value::Null, yes.clone()),
        // A command Tervin cannot read is no command it can rate.
        ask(
            3,
            json!({ "type": "tool_call", "toolCall":
            { "toolCallId": "c", "kind": "read", "rawInput": { "command": { "a": 1 } } } }),
            yes
        ),
    ]);
    let Some((events, asked)) = send(lines).await else {
        return;
    };
    assert_eq!(asked.len(), 3);
    for (words, _, notes, level) in &asked {
        assert_eq!(words, "Tidy up");
        assert!(notes[0].contains("cannot tell what Fake asks"), "{notes:?}");
        assert!(*level >= tervin_core::RiskLevel::High, "{level:?}");
    }
    let unread = events.iter().any(|e| e.kind() == "runtime.unclassified");
    assert!(unread, "what Tervin could not read is on the timeline");
}

#[tokio::test]
async fn a_yes_is_sent_only_where_exactly_one_option_means_it() {
    let subject = json!({ "type": "command", "command": "ls", "cwd": "/tmp" });
    let lines = json!([
        ask(
            1,
            subject.clone(),
            json!([
                option("always", "allow_always"),
                option("no", "reject_once")
            ])
        ),
        ask(
            2,
            subject.clone(),
            json!([option("x", "allow_once"), option("x", "reject_once")])
        ),
        ask(3, subject, Value::Null),
    ]);
    let Some((events, asked)) = send(lines).await else {
        return;
    };
    let answering: Vec<_> = asked.iter().map(|(_, answering, ..)| *answering).collect();
    assert_eq!(answering, [Answering::RefuseOnly; 3]);
    let said = said(&events);
    assert!(!said.contains("selected"), "{said}");
    assert_eq!(said.matches("cancelled").count(), 3, "{said}");
}

#[tokio::test]
async fn a_command_with_no_usable_folder_says_so_and_one_elsewhere_is_named() {
    let yes = json!([option("yes", "allow_once")]);
    let lines = json!([
        ask(
            1,
            json!({ "type": "command", "command": "ls" }),
            yes.clone()
        ),
        ask(
            2,
            json!({ "type": "command", "command": "ls", "cwd": "sub" }),
            yes.clone()
        ),
        ask(
            3,
            json!({ "type": "command", "command": "ls", "cwd": "/usr" }),
            yes
        ),
    ]);
    let Some((_, asked)) = send(lines).await else {
        return;
    };
    assert!(asked[0].2[0].contains("did not say in which directory"));
    assert!(asked[1].2[0].contains("did not say in which directory"));
    assert!(asked[2].2[0].contains("run this in /usr, outside"));
}

/// Version 1's methods are gone, and an agent that calls one is told so rather than served.
#[tokio::test]
async fn a_version_1_method_is_refused_and_writes_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("made");
    let write = json!({ "sessionId": "s", "path": path, "content": "x" });
    let run = json!({ "sessionId": "s", "command": "touch", "args": [path] });
    let lines = json!([
        { "id": 1, "method": "fs/write_text_file", "params": write },
        { "id": 2, "method": "terminal/create", "params": run },
        { "method": "session/update", "params": { "sessionId": "s", "update":
            { "sessionUpdate": "tool_call_update", "status": "completed", "kind": "execute" } } },
    ]);
    let Some((events, asked)) = send(lines).await else {
        return;
    };
    assert!(asked.is_empty());
    assert_eq!(said(&events).matches("-32601").count(), 2);
    assert!(!path.exists());
    let done = events.iter().any(|e| e.kind() == "command.completed");
    assert!(!done, "a report that names no call is no command");
}
