//! A gate that travels on stdio crosses a container's boundary unchanged.
//!
//! An ACP peer runs inside a real container, behind the same `wrap` a launch uses, and
//! asks permission for a command it runs only when allowed. The peer is Python inside
//! the image, so the host needs none. Returns early, naming what was absent, without
//! docker, an answering daemon, or `python:3.12-alpine` in the local store
//! (`docker pull python:3.12-alpine`; no test pulls).

mod isolation_support;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::acp::AcpRuntime;
use agent_runtime::isolation::{self, Plan};
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, PermissionArbiter,
};
use async_trait::async_trait;
use isolation_support::{docker_with, scratch, Container};
use tervin_core::{EventPayload, Isolation, ThreadId};

const PYTHON_IMAGE: &str = "python:3.12-alpine";

/// A container start on a cold VM plus one turn.
const TIMEOUT: Duration = Duration::from_secs(60);

/// The smallest ACP agent that can be refused: it asks before its one command, runs
/// it only on an allow, and writes down the answer it was given. The protocol half is
/// the one `acp_session.rs` drives over a bare pipe.
const PEER: &str = r#"
import json, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    while True:
        line = sys.stdin.readline()
        if not line:
            return None
        if line.strip():
            return json.loads(line)

def ask_then_maybe_run():
    send({"jsonrpc": "2.0", "id": 1000, "method": "session/request_permission", "params": {
        "sessionId": "s1",
        "toolCall": {"title": "Run `touch side-effect`", "kind": "execute",
                     "rawInput": {"command": "touch side-effect"}},
        "options": [
            {"optionId": "once", "name": "Allow once", "kind": "allow_once"},
            {"optionId": "no", "name": "Reject", "kind": "reject_once"},
        ]}})
    while True:
        reply = read()
        if reply is None or reply.get("id") == 1000:
            break
    option = ((reply or {}).get("result", {}).get("outcome", {}) or {}).get("optionId")
    with open("peer.log", "w") as log:
        log.write("OPTION=%s\n" % option)
    if option == "once":
        open("side-effect", "w").close()

while True:
    msg = read()
    if msg is None:
        break
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        ask_then_maybe_run()
        send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no such method"}})
"#;

struct Answer(ArbiterDecision);

#[async_trait]
impl PermissionArbiter for Answer {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.0.clone()
    }
}

/// One turn of the peer inside a container, answered with `decision`. Returns whether
/// Tervin recorded a denial, or `None` after saying what was absent.
async fn one_turn(worktree: &Path, what: &str, decision: ArbiterDecision) -> Option<bool> {
    let (docker, image) = docker_with(PYTHON_IMAGE)?;
    std::fs::write(worktree.join("peer.py"), PEER).unwrap();
    let container = Container::named(&docker, what);
    let mut plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image,
        "python3",
        worktree,
    )
    .unwrap();
    plan.name = Some(container.name.clone());

    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent in a container",
        "python3",
        vec![worktree.join("peer.py").display().to_string()],
    )
    .with_arbiter(Arc::new(Answer(decision)));
    let config =
        LaunchConfig::new(ThreadId::new(), worktree.to_string_lossy()).with_prompt("do the thing");

    let mut launched =
        tokio::time::timeout(TIMEOUT, runtime.launch(isolation::wrap(config, &plan)))
            .await
            .expect("the launch timed out")
            .expect("the launch failed");
    let mut denied = false;
    tokio::time::timeout(TIMEOUT, async {
        while let Some(event) = launched.events.recv().await {
            match event.payload {
                EventPayload::PermissionDenied { .. } => denied = true,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. } => break,
                _ => {}
            }
        }
    })
    .await
    .expect("the turn never ended");
    let _ = launched.session.shutdown().await;
    Some(denied)
}

#[tokio::test]
async fn a_denial_answered_to_an_agent_inside_a_container_stopped_the_command() {
    let (_dir, worktree) = scratch();
    let deny = ArbiterDecision::Deny {
        reason: "Denied by test policy".into(),
        role: None,
    };
    let Some(denied) = one_turn(&worktree, "gate-deny", deny).await else {
        return;
    };
    assert!(denied, "Tervin recorded the denial it answered");
    assert_eq!(
        std::fs::read_to_string(worktree.join("peer.log")).unwrap(),
        "OPTION=no\n",
        "the peer inside the container received the rejection"
    );
    assert!(!worktree.join("side-effect").exists());
}

/// The control for the test above: the same peer, the same container, the other
/// answer. Without it, a peer that never runs its command would pass a denial test.
#[tokio::test]
async fn an_allow_answered_to_the_same_agent_let_the_command_run() {
    let (_dir, worktree) = scratch();
    let Some(denied) = one_turn(&worktree, "gate-allow", ArbiterDecision::Allow).await else {
        return;
    };
    assert!(!denied);
    assert_eq!(
        std::fs::read_to_string(worktree.join("peer.log")).unwrap(),
        "OPTION=once\n"
    );
    assert!(worktree.join("side-effect").exists());
}
