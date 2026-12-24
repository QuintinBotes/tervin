//! A gate that travels on stdio crosses a container's boundary unchanged.
//!
//! An ACP peer runs inside a real container, behind the same `wrap` a launch uses, and
//! asks permission for a command it runs only when allowed. The peer is Python inside
//! the image, so the host needs none. Returns early, naming what was absent, without
//! docker, an answering daemon, or `python:3.12-alpine` in the local store
//! (`docker pull python:3.12-alpine`; no test pulls).
//!
//! Claude Code's half is here too: a scripted `claude` in the same image every time, and the
//! real one behind `TERVIN_LIVE_CLAUDE=1` in an image the person names (spec 008 T027).

mod isolation_support;

use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use agent_runtime::acp::AcpRuntime;
use agent_runtime::claude::{ClaudeCodeRuntime, CONTAINER_GATE_NOTE};
use agent_runtime::isolation::{self, Docker, Image, Plan};
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, PermissionArbiter,
};
use async_trait::async_trait;
use isolation_support::{docker_with, scratch, Container};
use tervin_core::{CapabilityLevel, EventPayload, Isolation, ThreadId};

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

// ------------------------------------------------------------------ Claude Code

/// How long a real turn of one short command may take, a cold container included.
const LIVE_TURN: Duration = Duration::from_secs(240);

/// The half of Claude Code's stream this needs: the handshake, one `can_use_tool` for a
/// command run only when allowed, and the end of the turn.
const SCRIPTED_CLAUDE: &str = r#"#!/usr/bin/env python3
import json, sys

def send(obj):
    print(json.dumps(obj), flush=True)

for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("type") == "control_request":
        send({"type": "control_response", "response": {
            "subtype": "success", "request_id": msg["request_id"], "response": {}}})
    elif msg.get("type") == "user":
        send({"type": "control_request", "request_id": "ask-1", "request": {
            "subtype": "can_use_tool", "tool_name": "Bash",
            "input": {"command": "touch side-effect"}, "tool_use_id": "t1"}})
    elif msg.get("type") == "control_response":
        if msg["response"].get("response", {}).get("behavior") == "allow":
            open("side-effect", "w").close()
        send({"type": "result", "subtype": "success", "is_error": False, "result": "done",
              "session_id": "s1", "num_turns": 1})
"#;

/// Allows everything and counts how often it was asked.
struct Counting(AtomicUsize);

#[async_trait]
impl PermissionArbiter for Counting {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.0.fetch_add(1, Ordering::SeqCst);
        ArbiterDecision::Allow
    }
}

/// One turn of `agent`, a Claude Code, in a container through `wrap` and the adapter: how
/// many permission requests arrived, and the turn's events.
///
/// The claim both callers share is asserted here. The session is drawn as observed before
/// the prompt, and afterwards as gated only if a request arrived.
async fn claude_turn(
    worktree: &Path,
    docker: &Docker,
    image: Image,
    agent: String,
    env: Vec<(String, String)>,
    budget: Duration,
) -> (usize, Vec<EventPayload>) {
    let container = Container::named(docker, "claude");
    let mut plan =
        Plan::for_worktree(Isolation::Container, docker.clone(), image, agent, worktree).unwrap();
    plan.name = Some(container.name.clone());
    let arbiter = Arc::new(Counting(AtomicUsize::new(0)));
    let mut config = LaunchConfig::new(ThreadId::new(), worktree.to_string_lossy());
    config.model = Some("haiku".into());
    config.permission_mode = Some("manual".into());
    config.env = env;

    let mut launched = tokio::time::timeout(
        TIMEOUT,
        ClaudeCodeRuntime::new()
            .with_arbiter(arbiter.clone())
            .launch(isolation::wrap(config, &plan)),
    )
    .await
    .expect("the launch timed out")
    .expect("the launch failed");
    let before = launched.session.permissions();
    assert!(!before.tervin_can_intercept, "gated before anything asked");
    assert_eq!(before.explanation, CONTAINER_GATE_NOTE);

    launched
        .session
        .send_input(
            "Run exactly this shell command with the Bash tool and nothing else: \
             touch side-effect"
                .into(),
            Vec::new(),
        )
        .await
        .expect("the session took no prompt");
    let mut events = Vec::new();
    let deadline = tokio::time::Instant::now() + budget;
    while let Ok(Some(event)) = tokio::time::timeout_at(deadline, launched.events.recv()).await {
        let done = matches!(
            event.payload,
            EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
        );
        events.push(event.payload);
        if done {
            break;
        }
    }
    let asked = arbiter.0.load(Ordering::SeqCst);
    assert_eq!(
        launched.session.capabilities().native_permission_bridge == CapabilityLevel::Supported,
        asked > 0,
        "the session reads as gated on something other than a request that arrived"
    );
    assert_eq!(
        launched.session.permissions().tervin_can_intercept,
        asked > 0
    );
    let _ = launched.session.shutdown().await;
    (asked, events)
}

/// The scripted twin of the live test below, so the turn it drives is known to work before
/// anybody spends one on it.
#[tokio::test]
async fn a_scripted_claude_in_a_container_is_drawn_observed_until_it_asks() {
    let Some((docker, image)) = docker_with(PYTHON_IMAGE) else {
        return;
    };
    let (_dir, worktree) = scratch();
    let script = worktree.join("claude");
    std::fs::write(&script, SCRIPTED_CLAUDE).unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();

    let agent = script.display().to_string();
    let (asked, events) = claude_turn(&worktree, &docker, image, agent, Vec::new(), TIMEOUT).await;
    assert_eq!(asked, 1, "{events:#?}");
    assert!(
        worktree.join("side-effect").exists(),
        "the allow never reached the container: {events:#?}"
    );
}

/// A real Claude Code in a container (spec 008 T027): whether a `can_use_tool` arrives over
/// stdio with no hook inside, and whether a credential passed by name signs the Linux
/// binary in.
///
/// Not run when it was written, because no image here carried a Linux `claude`, so neither
/// answer is recorded: whoever runs it writes the `RECORD` line below this comment. A
/// request that arrives is the observation a reviewed change would cite to lift the hold on
/// Claude Code in a container. None arriving is printed and not failed, since that is an
/// answer too.
///
/// One turn: `TERVIN_LIVE_CLAUDE=1 TERVIN_CLAUDE_IMAGE=<local tag> CLAUDE_CODE_OAUTH_TOKEN=…
/// cargo test -p agent-runtime --test isolation_gate -- --nocapture a_real_claude`, or with
/// `ANTHROPIC_API_KEY`. Returns early, saying which, without docker, the image or either
/// variable: the keychain that signs the host's own `claude` in is not in the container.
#[tokio::test]
async fn a_real_claude_in_a_container_is_drawn_observed_until_it_asks() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let Ok(tag) = std::env::var("TERVIN_CLAUDE_IMAGE") else {
        eprintln!("skipped: TERVIN_CLAUDE_IMAGE names no image carrying a Linux `claude`");
        return;
    };
    let Some((docker, image)) = docker_with(&tag) else {
        return;
    };
    let credential = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]
        .into_iter()
        .find_map(|name| Some((name, std::env::var(name).ok().filter(|v| !v.is_empty())?)));
    let Some((name, value)) = credential else {
        eprintln!("skipped: neither CLAUDE_CODE_OAUTH_TOKEN nor ANTHROPIC_API_KEY is set");
        return;
    };
    let version = isolation::read_version(
        &Plan::for_probe(docker.clone(), image.clone(), "claude"),
        std::time::Instant::now() + isolation::READ_DEADLINE,
    );
    let Some(version) = version else {
        eprintln!("skipped: image {tag} answered no `claude --version`");
        return;
    };

    let (_dir, worktree) = scratch();
    let (asked, events) = claude_turn(
        &worktree,
        &docker,
        image,
        "claude".into(),
        vec![(name.to_string(), value)],
        LIVE_TURN,
    )
    .await;
    let signed_in = matches!(events.last(), Some(EventPayload::ThreadCompleted { .. }));
    // The variable's name and never its value.
    eprintln!(
        "RECORD claude in a container: version={version:?} image={tag} can_use_tool={asked} \
         credential={name} turn_completed={signed_in} command_ran={}\n{events:#?}",
        worktree.join("side-effect").exists()
    );
    assert!(
        events.iter().any(|e| matches!(
            e,
            EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
        )),
        "the turn never ended, so nothing was observed"
    );
}
