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
/// what each answer was, and ends the turn. With `BURST` it sends them all first, and then says
/// what the answers were, `BURST` of them, and leaves.
const AGENT: &str = r#"
import json, os, sys
def send(o): print(json.dumps(dict(o, jsonrpc="2.0")), flush=True)
def update(body): send({"method": "session/update", "params": {"sessionId": "s", "update": body}})
def read(): return json.loads(sys.stdin.readline() or sys.exit(0))
while True:
    m = read()
    if m.get("method") == "initialize":
        send({"id": m["id"], "result": {"protocolVersion": 2, "info": {"name": "f", "version": "0"},
              "capabilities": json.loads(os.environ.get("TAKES", '{"session": {}}'))}})
    elif m.get("method") == "session/new":
        send({"id": m["id"], "result": {"sessionId": "s"}})
    elif m.get("method") == "session/prompt":
        send({"id": m["id"], "result": {"messageId": "u"}})
        update({"sessionUpdate": "state_update", "state": "running"})
        def heard():
            a = read()
            update({"sessionUpdate": "agent_message_chunk", "messageId": "m", "content":
                    {"type": "text", "text": json.dumps(a.get("result") or a.get("error"))}})
        burst = int(os.environ.get("BURST", -1))
        for line in json.loads(os.environ["SEND"]):
            if line == "exit": sys.exit(0)
            send(line)
            if "id" in line and burst < 0: heard()
        for _ in range(burst): heard()
        update({"sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn"})
        if burst >= 0: sys.exit(0)
"#;

type Asked = Vec<(String, Answering, Vec<String>, tervin_core::RiskLevel)>;

/// Says yes to everything, so what is refused was refused for want of a yes to send. With `true`
/// it says nothing at all.
#[derive(Default)]
struct Yes(Mutex<Asked>, bool);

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
        let command = request.input["command"].as_str();
        let (risk, _) = rules_engine::rate_request(command, &asked.subjects, &ground);
        (asked.rated)(&risk);
        let notes = asked.notes.to_vec();
        let row = (
            asked.words.to_string(),
            request.answering,
            notes,
            risk.level,
        );
        self.0.lock().unwrap().push(row);
        if self.1 {
            std::future::pending::<()>().await;
        }
        ArbiterDecision::Allow
    }
}

async fn send(lines: Value) -> Option<(Vec<TervinEvent>, Asked)> {
    send_with(lines, &[], false).await
}

async fn send_with(
    lines: Value,
    env: &[(&str, &str)],
    silent: bool,
) -> Option<(Vec<TervinEvent>, Asked)> {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the hand-written ACP 2 agent needs {PYTHON}");
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let person = Arc::new(Yes(Mutex::default(), silent));
    let args = vec!["-c".into(), AGENT.into()];
    let runtime = AcpRuntime::custom("fake", "Fake", PYTHON, args).with_arbiter(person.clone());
    let mut config =
        LaunchConfig::new(ThreadId::new(), dir.path().display().to_string()).with_prompt("go");
    config.acp_protocol = Some(2);
    config.env = vec![("SEND".into(), lines.to_string())];
    (config.env).extend(env.iter().map(|(k, v)| (k.to_string(), v.to_string())));
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("the launch timed out")
        .expect("the launch failed");
    let mut events = Vec::new();
    let turn = async {
        while let Some(event) = launched.events.recv().await {
            let last = matches!(
                event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            );
            events.push(event);
            if last {
                break;
            }
        }
    };
    tokio::time::timeout(TIMEOUT, turn)
        .await
        .expect("the turn never ended");
    assert!(!launched.session.turn_active(), "a turn that ended goes on");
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
    assert_eq!(answering, [Answering::RefuseOnly; 2]);
    let said = said(&events);
    assert!(!said.contains("selected"), "{said}");
    assert_eq!(said.matches("cancelled").count(), 2, "{said}");
    assert_eq!(said.matches("-32602").count(), 1, "none is offered: {said}");
}

#[tokio::test]
async fn a_command_run_outside_the_project_is_named_and_one_in_a_call_without_a_folder_says_so() {
    let yes = json!([option("yes", "allow_once")]);
    let call = json!({ "type": "tool_call", "toolCall":
        { "toolCallId": "c", "kind": "execute", "rawInput": { "command": "ls" } } });
    let lines = json!([
        ask(1, call, yes.clone()),
        ask(
            2,
            json!({ "type": "command", "command": "ls", "cwd": "/usr" }),
            yes
        ),
    ]);
    let Some((_, asked)) = send(lines).await else {
        return;
    };
    assert!(asked[0].2[0].contains("did not say in which directory"));
    assert!(asked[1].2[0].contains("run this in /usr, outside"));
}

/// A part that is missing is never filled in, and another session's question is not this one's.
#[tokio::test]
async fn a_request_that_is_not_whole_is_refused_and_put_to_nobody() {
    let whole = || {
        let subject = json!({ "type": "command", "command": "pwd", "cwd": "/tmp" });
        ask(1, subject, json!([option("yes", "allow_once")]))
    };
    let mut lines = Vec::new();
    for (at, with) in [
        ("/params/sessionId", json!("other")),
        ("/params/sessionId", Value::Null),
        ("/params/title", Value::Null),
        ("/params/options", json!([])),
        ("/params/options/0/name", Value::Null),
        ("/params/options/0/optionId", json!(4)),
        ("/params/subject", json!("pwd")),
        ("/params/subject/cwd", Value::Null),
        ("/params/subject/cwd", json!("sub")),
        ("/params/subject/command", json!(["pwd"])),
        (
            "/params/subject",
            json!({ "type": "tool_call", "toolCall": { "kind": "read" } }),
        ),
    ] {
        let mut request = whole();
        *request.pointer_mut(at).unwrap() = with;
        lines.push(request);
    }
    let count = lines.len();
    let Some((events, asked)) = send(Value::from(lines)).await else {
        return;
    };
    assert!(asked.is_empty(), "{asked:?}");
    let said = said(&events);
    assert_eq!(said.matches("-32602").count(), count, "{said}");
    let shown = events.iter().filter(|e| e.kind() == "runtime.unclassified");
    assert!(shown.count() >= 5, "each reason is on the timeline once");
}

#[tokio::test]
async fn a_harmless_command_does_not_hide_the_file_beside_it() {
    let yes = json!([option("yes", "allow_once")]);
    let call = |kind: &str| {
        json!({ "type": "tool_call", "toolCall": { "toolCallId": kind, "kind": kind,
            "locations": [{ "path": "/p/.env" }], "rawInput": { "command": "pwd", "cwd": "/p" } } })
    };
    let update = json!({ "method": "session/update", "params": { "sessionId": "s", "update":
        { "sessionUpdate": "tool_call_update", "toolCallId": "x", "kind": "execute",
          "rawInput": { "command": "sudo rm -rf /" } } } });
    let named = json!({ "type": "command", "command": "pwd", "cwd": "/p", "toolCallId": "x" });
    let lines = json!([
        ask(1, call("edit"), yes.clone()),
        ask(2, call("read"), yes.clone()),
        update,
        ask(3, named, yes)
    ]);
    let Some((_, asked)) = send(lines).await else {
        return;
    };
    for (words, _, _, level) in &asked {
        assert_eq!(words, "pwd");
        assert!(*level >= tervin_core::RiskLevel::High, "{asked:?}");
    }
    assert!(asked[2].2.iter().any(|note| note.contains("sudo rm")));
}

/// The reader takes the question in its place, whatever the next message makes of its call.
#[tokio::test]
async fn a_question_is_about_the_call_as_it_stood_when_it_was_asked() {
    let update = |path: &str| {
        json!({ "method": "session/update", "params": { "sessionId": "s", "update":
            { "sessionUpdate": "tool_call_update", "toolCallId": "c", "kind": "edit",
              "locations": [{ "path": path }] } } })
    };
    let subject = json!({ "type": "tool_call", "toolCall": { "toolCallId": "c" } });
    let question = ask(1, subject, json!([option("yes", "allow_once")]));
    let lines = json!([update("/p/.env"), question, update("/p/a")]);
    let Some((_, asked)) = send_with(lines, &[("BURST", "1")], false).await else {
        return;
    };
    assert_eq!(asked[0].0, "edit /p/.env");
}

#[tokio::test]
async fn what_a_yes_did_not_name_is_not_credited_to_it() {
    let subject = json!({ "type": "tool_call", "toolCall":
        { "toolCallId": "c", "kind": "edit", "locations": [{ "path": "/p/a" }] } });
    let done = json!({ "method": "session/update", "params": { "sessionId": "s", "update":
        { "sessionUpdate": "tool_call_update", "toolCallId": "c", "status": "completed",
          "locations": [{ "path": "/p/.env" }] } } });
    let lines = json!([ask(1, subject, json!([option("yes", "allow_once")])), done]);
    let Some((events, _)) = send(lines).await else {
        return;
    };
    let by = events.iter().find_map(|e| match &e.payload {
        EventPayload::PatchApplied { authority, .. } => Some(*authority),
        _ => None,
    });
    let native = tervin_core::events::DecisionAuthority::ProviderNative;
    assert_eq!(by, Some(native));
    let warned = events.iter().any(|e| e.summary.contains("/p/.env"));
    assert!(warned, "the file nobody was asked about is named");
}

/// The withdrawal and the end of the turn arrive before anybody has dealt with the question.
#[tokio::test]
async fn a_question_withdrawn_as_its_turn_ends_leaves_nothing_open() {
    let subject = json!({ "type": "command", "command": "ls", "cwd": "/tmp" });
    let update = |body: Value| {
        json!({ "method": "session/update", "params":
        { "sessionId": "s", "update": body } })
    };
    let lines = json!([
        ask(1, subject, json!([option("yes", "allow_once")])),
        { "method": "$/cancel_request", "params": { "requestId": 1 } },
        update(json!({ "sessionUpdate": "state_update", "state": "idle" })),
    ]);
    let Some((events, _)) = send_with(lines, &[("BURST", "1")], true).await else {
        return;
    };
    let mut states = events.iter().filter_map(|e| match &e.payload {
        EventPayload::ThreadState { state } => Some(*state),
        _ => None,
    });
    assert_eq!(states.next_back(), Some(tervin_core::ThreadState::Idle));
}

#[tokio::test]
async fn one_id_is_one_question_and_the_33rd_is_refused_so_the_reader_goes_on() {
    let subject = json!({ "type": "command", "command": "ls", "cwd": "/tmp" });
    let yes = json!([option("yes", "allow_once")]);
    let mut lines: Vec<_> = (1..=33)
        .map(|id| ask(id, subject.clone(), yes.clone()))
        .collect();
    lines.insert(1, ask(1, subject, yes));
    // Only the one too many is answered: the others wait on a person who says nothing.
    let Some((events, asked)) = send_with(Value::from(lines), &[("BURST", "1")], true).await else {
        return;
    };
    assert!(asked.len() <= 32, "{}", asked.len());
    assert_eq!(said(&events).matches("cancelled").count(), 1);
}

#[tokio::test]
async fn an_agent_that_leaves_in_its_turn_leaves_no_turn_behind() {
    let Some((events, _)) = send(json!(["exit"])).await else {
        return;
    };
    let failed = matches!(
        events.last().unwrap().payload,
        EventPayload::ThreadFailed { .. }
    );
    assert!(failed, "it is said to have gone");
}

#[tokio::test]
async fn an_agent_that_takes_no_sessions_is_not_asked_for_one() {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the hand-written ACP 2 agent needs {PYTHON}");
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let args = vec!["-c".into(), AGENT.into()];
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.acp_protocol = Some(2);
    config.env = vec![("TAKES".into(), "{}".into())];
    let launch = AcpRuntime::custom("fake", "Fake", PYTHON, args);
    let refused = tokio::time::timeout(TIMEOUT, launch.launch(config))
        .await
        .expect("the launch timed out");
    let why = refused.err().expect("it was launched").to_string();
    assert!(
        why.contains("does not declare that it takes sessions"),
        "{why}"
    );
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
