//! The Codex app-server contract Tervin is built against, held against the installed CLI.
//!
//! Spec 027 moves Codex Threads from `codex exec --json`, which cannot be gated, onto
//! `codex app-server`, which asks its client before acting outside the sandbox. Every
//! method and value below is one the adapter sends or matches on. The CLI publishes its
//! own schema, so a rename upstream is caught here, by the schema, rather than by a
//! Thread that silently stops being asked about anything.

use agent_runtime::codex::CodexRuntime;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, LaunchedSession};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};

/// Long enough for a Python interpreter to start on a loaded machine.
const TIMEOUT: Duration = Duration::from_secs(30);

/// Methods the adapter calls or handles.
const METHODS: &[&str] = &[
    "initialize",
    "thread/start",
    "thread/resume",
    "thread/fork",
    "turn/start",
    "turn/steer",
    "turn/interrupt",
    "item/commandExecution/requestApproval",
    "item/fileChange/requestApproval",
    "item/permissions/requestApproval",
    "serverRequest/resolved",
    "thread/status/changed",
    "turn/completed",
    "item/started",
    "item/completed",
    "item/commandExecution/outputDelta",
    "thread/tokenUsage/updated",
];

/// Field names and enum values the adapter writes or compares against.
const STRINGS: &[&str] = &[
    "on-request",
    "\"user\"",
    "workspace-write",
    "read-only",
    "\"accept\"",
    "\"decline\"",
    "\"cancel\"",
    "waitingOnApproval",
    "activeTurnNotSteerable",
    "approvalPolicy",
    "approvalsReviewer",
    "expectedTurnId",
];

fn schema_text(dir: &Path) -> String {
    let mut text = String::new();
    for entry in std::fs::read_dir(dir).expect("schema directory") {
        let path = entry.expect("schema entry").path();
        if path.is_dir() {
            text.push_str(&schema_text(&path));
        } else if path.extension().is_some_and(|e| e == "json") {
            text.push_str(&std::fs::read_to_string(&path).expect("schema file"));
        }
    }
    text
}

#[test]
fn the_codex_app_server_contract_tervin_depends_on_still_exists() {
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let out = tempfile::tempdir().expect("temp dir");
    let status = std::process::Command::new(codex)
        .args(["app-server", "generate-json-schema", "--out"])
        .arg(out.path())
        .current_dir(out.path())
        .stdin(std::process::Stdio::null())
        .status()
        .expect("could not run codex");
    assert!(
        status.success(),
        "codex could not describe its own protocol"
    );

    let text = schema_text(out.path());
    let missing: Vec<&str> = METHODS
        .iter()
        .chain(STRINGS)
        .copied()
        .filter(|w| !text.contains(w))
        .collect();
    assert!(
        missing.is_empty(),
        "this codex no longer publishes what the app-server adapter speaks: {missing:?}"
    );
}

// ------------------------------------------------------------------ the fake peer

/// A minimal `codex app-server`. The scenario comes from `PEER_SCENARIO`, and every
/// message the peer receives is appended to `PEER_LOG`, which is the peer's own evidence
/// of what Tervin sent. Invoked as `exec ...` it is a one-turn `codex exec --json`, so
/// the fallback has something to fall back to.
const FAKE_PEER: &str = r#"
import json, os, sys
scenario = os.environ.get("PEER_SCENARIO", "basic")
log_path = os.environ["PEER_LOG"]

def log(text):
    with open(log_path, "a") as f:
        f.write(text + "\n")

if len(sys.argv) > 1 and sys.argv[1] == "exec":
    log("EXEC " + " ".join(sys.argv[1:]))
    print(json.dumps({"type": "thread.started", "thread_id": "exec-thread"}), flush=True)
    print(json.dumps({"type": "turn.completed"}), flush=True)
    sys.exit(0)

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    line = sys.stdin.readline()
    if not line:
        return None
    msg = json.loads(line)
    log(json.dumps(msg, sort_keys=True))
    return msg

def note(method, params):
    send({"jsonrpc": "2.0", "method": method, "params": params})

def turn():
    note("turn/started", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "inProgress", "items": []}})
    if scenario == "hold":
        return
    note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {"id": "m1", "type": "agentMessage", "text": "Looking at the parser."}})
    if scenario == "approval":
        send({"jsonrpc": "2.0", "id": 500, "method": "item/commandExecution/requestApproval",
              "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0,
                         "command": "rm -rf build"}})
        while True:
            msg = read()
            if msg is None or msg.get("id") == 500:
                break
    if scenario == "odd-id":
        send({"jsonrpc": "2.0", "id": "not-a-number", "method": "item/commandExecution/requestApproval",
              "params": {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0, "command": "ls"}})
        while True:
            msg = read()
            if msg is None or msg.get("id") == "not-a-number":
                break
    gate = {
        "gate": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-dup": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-other-thread": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-declined-item": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-deaf": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-hold": ("item/commandExecution/requestApproval", {"command": "rm -rf build", "kind": "command"}),
        "gate-file": ("item/fileChange/requestApproval", {"reason": "write outside"}),
        "gate-net": ("item/commandExecution/requestApproval", {"command": "curl x", "kind": "command",
                                                               "networkApprovalContext": {"host": "x"}}),
    }
    if scenario in gate:
        method, extra = gate[scenario]
        params = {"threadId": "thr_1", "turnId": "turn_1", "itemId": "c9", "startedAtMs": 0}
        params.update(extra)
        send({"jsonrpc": "2.0", "id": 600, "method": method, "params": params})
        if scenario == "gate-deaf":
            # Stops reading: Tervin's answer has nowhere to go.
            os.close(0)
            import time
            time.sleep(10)
            sys.exit(0)
        while True:
            msg = read()
            if msg is None:
                sys.exit(0)
            if msg.get("id") == 600 and "method" not in msg:
                break
            if "method" in msg and msg.get("id") is not None:
                # An interrupt or anything else asked meanwhile: acknowledged.
                send({"jsonrpc": "2.0", "id": msg["id"], "result": {}})
        if scenario == "gate-dup":
            send({"jsonrpc": "2.0", "id": 600, "method": method, "params": params})
            import time
            time.sleep(0.5)
        if scenario == "gate-declined-item":
            note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {
                "id": "c9", "type": "commandExecution", "command": "rm -rf build",
                "cwd": "/", "status": "declined"}})
        thread = "thr_other" if scenario == "gate-other-thread" else "thr_1"
        note("serverRequest/resolved", {"threadId": thread, "requestId": 600})
    if scenario == "die":
        sys.stderr.write("error: You've hit your usage limit.\n")
        sys.stderr.flush()
        os._exit(3)
    note("item/completed", {"threadId": "thr_1", "turnId": "turn_1", "item": {"id": "c2", "type": "commandExecution", "command": "cargo test", "cwd": "/", "status": "completed", "exitCode": 0, "durationMs": 5, "aggregatedOutput": "ok"}})
    note("account/somethingNew", {"x": 1})
    note("turn/completed", {"threadId": "thr_1", "turn": {"id": "turn_1", "status": "completed", "items": []}})

while True:
    msg = read()
    if msg is None:
        break
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        if scenario == "mute":
            continue
        send({"jsonrpc": "2.0", "id": mid, "result": {"userAgent": "fake"}})
    elif method == "thread/resume":
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": msg["params"]["threadId"]}}})
    elif method == "thread/start":
        if scenario == "refuse-start":
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": "model gpt-x is not available"}})
            continue
        send({"jsonrpc": "2.0", "id": mid, "result": {"thread": {"id": "thr_1"}}})
    elif method == "turn/interrupt":
        send({"jsonrpc": "2.0", "id": mid, "result": {}})
    elif method == "turn/start":
        log("PID %d" % os.getpid())
        if scenario == "mute-turn":
            continue
        send({"jsonrpc": "2.0", "id": mid, "result": {"turn": {"id": "turn_1", "status": "inProgress", "items": []}}})
        turn()
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no such method"}})
"#;

fn python() -> Option<&'static str> {
    [
        "/usr/bin/python3",
        "/opt/homebrew/bin/python3",
        "/usr/local/bin/python3",
    ]
    .into_iter()
    .find(|p| Path::new(p).is_file())
}

struct Peer {
    dir: tempfile::TempDir,
    codex: PathBuf,
    log: PathBuf,
}

impl Peer {
    fn new() -> Option<Self> {
        let python = python()?;
        let dir = tempfile::tempdir().expect("temp dir");
        let script = dir.path().join("fake_app_server.py");
        std::fs::write(&script, FAKE_PEER).unwrap();
        let codex = dir.path().join("codex");
        std::fs::write(
            &codex,
            format!("#!/bin/sh\nexec {python} {} \"$@\"\n", script.display()),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();
        let log = dir.path().join("peer.log");
        Some(Self { dir, codex, log })
    }

    fn config(&self, scenario: &str) -> LaunchConfig {
        let mut config = LaunchConfig::new(ThreadId::new(), self.dir.path().display().to_string())
            .with_prompt("look at the parser");
        config.binary = Some(self.codex.display().to_string());
        config.env = vec![
            ("PEER_SCENARIO".into(), scenario.into()),
            ("PEER_LOG".into(), self.log.display().to_string()),
        ];
        config
    }

    fn received(&self) -> Vec<serde_json::Value> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect()
    }

    fn log_lines(&self) -> Vec<String> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .map(String::from)
            .collect()
    }
}

async fn launch(peer: &Peer, scenario: &str) -> agent_runtime::runtime::Result<LaunchedSession> {
    tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(peer.config(scenario)))
        .await
        .expect("launch timed out")
}

async fn drain(launched: &mut LaunchedSession) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    let _ = tokio::time::timeout(TIMEOUT, async {
        while let Some(event) = launched.events.recv().await {
            let done = matches!(
                &event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            );
            events.push(event);
            if done {
                break;
            }
        }
    })
    .await;
    events
}

fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
    events.iter().map(|e| e.kind()).collect()
}

#[tokio::test]
async fn the_handshake_sends_the_policy_triple_and_the_first_prompt() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    drain(&mut launched).await;

    let got = peer.received();
    let methods: Vec<&str> = got.iter().filter_map(|m| m["method"].as_str()).collect();
    assert_eq!(
        methods,
        ["initialize", "initialized", "thread/start", "turn/start"]
    );
    assert_eq!(got[0]["params"]["clientInfo"]["name"], "tervin");
    let start = &got[2]["params"];
    assert_eq!(start["approvalPolicy"], "on-request");
    assert_eq!(start["approvalsReviewer"], "user");
    assert_eq!(start["sandbox"], "workspace-write");
    assert_eq!(start["serviceName"], "tervin");
    assert_eq!(start["cwd"], peer.dir.path().display().to_string());
    assert_eq!(got[3]["params"]["threadId"], "thr_1");
    assert_eq!(got[3]["params"]["input"][0]["text"], "look at the parser");
    assert_eq!(
        launched.session.session_metadata().resume_id.as_deref(),
        Some("thr_1")
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_effort_reaches_the_app_server_on_thread_start_as_codexs_own_config_key() {
    // A fresh peer per launch, so each log holds exactly one handshake.
    for (effort, expected) in [
        (Some("high"), Some("high")),
        (None, None),
        // "Model default" is the empty row, and it must not arrive as an effort named "".
        (Some(""), None),
    ] {
        let Some(peer) = Peer::new() else { return };
        let mut config = peer.config("basic");
        config.effort = effort.map(String::from);
        let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out")
            .expect("launch failed");
        drain(&mut launched).await;

        let got = peer.received();
        let starts: Vec<_> = got
            .iter()
            .filter(|m| m["method"] == "thread/start")
            .collect();
        assert_eq!(starts.len(), 1, "effort {effort:?}: {got:?}");
        let params = &starts[0]["params"];
        match expected {
            Some(level) => assert_eq!(
                params["config"]["model_reasoning_effort"], level,
                "effort {effort:?}"
            ),
            None => assert!(
                params.get("config").is_none(),
                "effort {effort:?} sent a config Codex would read as an override: {params}"
            ),
        }
        // Once, on the thread: a turn that carried it too would be a second authority.
        let turn = got.iter().find(|m| m["method"] == "turn/start").unwrap();
        assert!(turn["params"].get("effort").is_none(), "{turn}");
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn items_from_the_app_server_reach_the_timeline() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let kinds = kinds(&events);
    for expected in [
        "thread.started",
        "agent.message",
        "command.completed",
        "runtime.unclassified",
        "thread.completed",
    ] {
        assert!(
            kinds.contains(&expected),
            "{expected} missing from {kinds:?}"
        );
    }
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn every_approval_is_declined_while_no_arbiter_is_wired() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "approval").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let reply = peer
        .received()
        .into_iter()
        .find(|m| m["id"] == 500)
        .expect("the approval was never answered");
    assert_eq!(reply["result"]["decision"], "decline");
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::PermissionDenied { action, authority: tervin_core::events::DecisionAuthority::Tervin, .. }
            if action == "rm -rf build"
    )));
    assert!(!launched.session.permissions().tervin_can_intercept);
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_server_request_with_a_non_numeric_id_is_answered_rather_than_left_holding_the_turn() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "odd-id").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let reply = peer
        .received()
        .into_iter()
        .find(|m| m["id"] == "not-a-number")
        .expect("the request was never answered");
    assert!(reply.get("error").is_some(), "{reply}");
    assert!(kinds(&events).contains(&"thread.completed"));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_refused_thread_start_fails_the_launch_with_codexs_words_and_retries_nothing() {
    let Some(peer) = Peer::new() else { return };
    let error = match launch(&peer, "refuse-start").await {
        Ok(_) => panic!("a refused thread started a session"),
        Err(e) => e.to_string(),
    };
    assert!(error.contains("model gpt-x is not available"), "{error}");
    let starts = peer
        .received()
        .iter()
        .filter(|m| m["method"] == "thread/start")
        .count();
    assert_eq!(starts, 1);
    assert!(
        !peer.log_lines().iter().any(|l| l.starts_with("EXEC")),
        "a refusal is not a reason to fall back"
    );
}

#[tokio::test]
async fn a_binary_that_never_answers_initialize_falls_back_to_exec_and_says_observed() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "mute").await.expect("launch failed");
    drain(&mut launched).await;
    assert!(
        peer.log_lines().iter().any(|l| l.starts_with("EXEC")),
        "the exec path never ran"
    );
    assert!(!launched.session.permissions().tervin_can_intercept);
    assert!(launched
        .session
        .diagnostics()
        .iter()
        .any(|d| d.message.contains("cannot gate")));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_thread_takes_its_second_prompt_in_the_same_child() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    drain(&mut launched).await;
    launched
        .session
        .send_input("and now the tests".into(), Vec::new())
        .await
        .expect("second prompt");
    drain(&mut launched).await;
    let pids: Vec<String> = peer
        .log_lines()
        .into_iter()
        .filter(|l| l.starts_with("PID"))
        .collect();
    assert_eq!(pids.len(), 2, "{pids:?}");
    assert_eq!(
        pids[0], pids[1],
        "a second turn must not be a second process"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_prompts_at_once_start_one_turn_and_the_other_is_not_sent() {
    // The composer and a handoff send can reach one session together. The turn is checked
    // and claimed under one lock, so exactly one starts and the other is refused before any
    // byte is written, which is the only refusal that lets a handoff keep its packet.
    let Some(peer) = Peer::new() else { return };
    for round in 0..30 {
        // "hold": the first turn stays open, so a second prompt cannot succeed merely by
        // arriving after the first one finished.
        let _ = std::fs::remove_file(&peer.log);
        let mut config = peer.config("hold");
        config.prompt = None;
        let launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out")
            .expect("launch failed");
        let session: std::sync::Arc<dyn agent_runtime::runtime::AgentSession> =
            launched.session.into();
        let (a, b) = (session.clone(), session.clone());
        let one = tokio::spawn(async move { a.send_input("one".into(), Vec::new()).await });
        let two = tokio::spawn(async move { b.send_input("two".into(), Vec::new()).await });
        let results = [one.await.unwrap(), two.await.unwrap()];
        let sent = results.iter().filter(|r| r.is_ok()).count();
        assert_eq!(sent, 1, "round {round}: {results:?}");
        let refused = results.iter().find_map(|r| r.as_ref().err()).unwrap();
        assert!(
            matches!(
                refused,
                agent_runtime::runtime::RuntimeError::Dispatch {
                    reached: agent_runtime::Reached::NotSent,
                    ..
                }
            ),
            "round {round}: {refused:?}"
        );
        let turns = peer
            .received()
            .iter()
            .filter(|m| m["method"] == "turn/start")
            .count();
        assert_eq!(turns, 1, "round {round}: two turn/start requests went out");
        let _ = session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_send_dropped_before_codex_answers_does_not_leave_the_session_refusing() {
    // "mute-turn": the peer reads `turn/start` and never answers, so the send is still
    // waiting when its future is dropped, the way a closed window or cancelled task drops it.
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("mute-turn");
    config.prompt = None;
    let launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    let session = launched.session;
    let dropped = tokio::time::timeout(
        Duration::from_millis(500),
        session.send_input("x".into(), Vec::new()),
    )
    .await;
    assert!(dropped.is_err(), "the peer answered: {dropped:?}");
    assert!(
        !session.turn_active(),
        "a send that was dropped unanswered left its claim behind"
    );
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_child_that_dies_mid_turn_fails_the_thread_with_its_last_error_line() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "die").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let reason = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::ThreadFailed { reason, .. } => Some(reason.clone()),
            _ => None,
        })
        .expect("a dead child must fail the Thread");
    assert!(reason.contains("usage limit"), "{reason}");
}

#[tokio::test]
async fn the_real_app_server_accepts_tervins_handshake_and_thread() {
    // No prompt, so no model is asked anything: this proves the wire, not a turn.
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string());
    config.binary = Some(codex);
    let launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("the real app-server refused Tervin's thread/start");
    let diagnostics = launched.session.diagnostics();
    assert!(
        !diagnostics
            .iter()
            .any(|d| d.message.contains("cannot gate")),
        "fell back to exec: {diagnostics:?}"
    );
    let thread = launched
        .session
        .session_metadata()
        .resume_id
        .expect("the real app-server named no thread");
    let _ = launched.session.shutdown_and_wait().await;

    // And the same thread resumed, still with no prompt: the real server must take
    // Tervin's `thread/resume` and its policy as it took `thread/start`.
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string());
    config.binary = tervin_core::binaries::which("codex");
    let resumed = tokio::time::timeout(TIMEOUT, CodexRuntime::new().resume(&thread, config))
        .await
        .expect("resume timed out")
        .expect("the real app-server refused Tervin's thread/resume");
    assert!(
        !resumed
            .session
            .diagnostics()
            .iter()
            .any(|d| d.message.contains("cannot gate")),
        "the resume fell back to exec"
    );
    assert_eq!(
        resumed.session.session_metadata().resume_id.as_deref(),
        Some(thread.as_str())
    );
    let _ = resumed.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_missing_codex_fails_to_launch_with_the_located_reason() {
    let dir = tempfile::tempdir().unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(dir.path().join("codex-not-here").display().to_string());
    let error = match CodexRuntime::new().launch(config).await {
        Ok(_) => panic!("a binary that is not there started a session"),
        Err(e) => e.to_string(),
    };
    assert!(error.contains("codex-not-here"), "{error}");
}

// ------------------------------------------------------------------- the gate

use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest, PermissionArbiter};
use std::sync::{Arc, Mutex};

/// Tervin Rules stand-in: answers as told, and records what it was asked.
struct TestArbiter {
    answer: Option<ArbiterDecision>,
    asked: Mutex<Vec<(String, tervin_core::Answering, String)>>,
}

impl TestArbiter {
    fn answering(answer: Option<ArbiterDecision>) -> Arc<Self> {
        Arc::new(Self {
            answer,
            asked: Mutex::new(Vec::new()),
        })
    }
    fn asked(&self) -> Vec<(String, tervin_core::Answering, String)> {
        self.asked.lock().unwrap().clone()
    }
}

#[async_trait::async_trait]
impl PermissionArbiter for TestArbiter {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.asked.lock().unwrap().push((
            request.tool_name.to_string(),
            request.answering,
            request.input["command"].as_str().unwrap_or("").to_string(),
        ));
        match &self.answer {
            Some(answer) => answer.clone(),
            // A person who has not answered yet.
            None => std::future::pending().await,
        }
    }
}

async fn gated(
    peer: &Peer,
    scenario: &str,
    arbiter: Arc<TestArbiter>,
) -> agent_runtime::runtime::Result<LaunchedSession> {
    let runtime = CodexRuntime::new().with_arbiter(arbiter as Arc<dyn PermissionArbiter>);
    tokio::time::timeout(TIMEOUT, runtime.launch(peer.config(scenario)))
        .await
        .expect("launch timed out")
}

fn replies_to(peer: &Peer, id: i64) -> Vec<serde_json::Value> {
    peer.received()
        .into_iter()
        .filter(|m| m["id"] == id && m.get("method").is_none())
        .collect()
}

#[tokio::test]
async fn a_command_a_person_allows_is_accepted_once_and_asked_as_human_once() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate", arbiter.clone()).await.expect("launch");
    let events = drain(&mut launched).await;
    let replies = replies_to(&peer, 600);
    assert_eq!(replies.len(), 1, "answered exactly once: {replies:?}");
    assert_eq!(replies[0]["result"]["decision"], "accept");
    assert_eq!(
        arbiter.asked(),
        vec![(
            "shell".to_string(),
            tervin_core::Answering::HumanOnce,
            "rm -rf build".to_string()
        )]
    );
    let kinds = kinds(&events);
    let requested = kinds.iter().position(|k| *k == "permission.requested");
    let granted = kinds.iter().position(|k| *k == "permission.granted");
    assert!(requested.is_some() && requested < granted, "{kinds:?}");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_command_a_person_denies_is_declined() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Deny {
        reason: "not today".into(),
    }));
    let mut launched = gated(&peer, "gate", arbiter).await.expect("launch");
    let events = drain(&mut launched).await;
    assert_eq!(replies_to(&peer, 600)[0]["result"]["decision"], "decline");
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::PermissionDenied { reason: Some(r), .. } if r == "not today"
    )));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_request_nobody_answered_is_cancelled_and_records_no_decision() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Unanswered {
        reason: "held too long".into(),
    }));
    let mut launched = gated(&peer, "gate", arbiter).await.expect("launch");
    let events = drain(&mut launched).await;
    assert_eq!(replies_to(&peer, 600)[0]["result"]["decision"], "cancel");
    assert!(!kinds(&events).contains(&"permission.denied"));
    assert!(!kinds(&events).contains(&"permission.granted"));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_file_change_and_network_access_are_declined_without_asking_anyone() {
    for scenario in ["gate-file", "gate-net"] {
        let Some(peer) = Peer::new() else { return };
        let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
        let mut launched = gated(&peer, scenario, arbiter.clone())
            .await
            .expect("launch");
        drain(&mut launched).await;
        assert_eq!(
            replies_to(&peer, 600)[0]["result"]["decision"],
            "decline",
            "{scenario}"
        );
        assert!(arbiter.asked().is_empty(), "{scenario} reached the arbiter");
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn shutting_down_with_a_question_open_answers_it_cancel_exactly_once() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(None);
    let launched = gated(&peer, "gate-hold", arbiter.clone())
        .await
        .expect("launch");
    // Wait until the question reached the arbiter: it is open and nobody has answered.
    for _ in 0..100 {
        if !arbiter.asked().is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(arbiter.asked().len(), 1);
    launched
        .session
        .shutdown_and_wait()
        .await
        .expect("shutdown");
    let replies = replies_to(&peer, 600);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(replies[0]["result"]["decision"], "cancel");
}

#[tokio::test]
async fn the_gate_is_claimed_only_after_codex_confirms_an_answered_request() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate", arbiter).await.expect("launch");
    assert!(launched.session.permissions().tervin_can_intercept);
    drain(&mut launched).await;
    // The peer sent `serverRequest/resolved` for the request Tervin answered.
    assert!(
        launched
            .session
            .capabilities()
            .native_permission_bridge
            .is_usable()
            && matches!(
                launched.session.capabilities().native_permission_bridge,
                tervin_core::CapabilityLevel::Supported
            )
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_duplicate_request_id_is_answered_once() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate-dup", arbiter.clone())
        .await
        .expect("launch");
    drain(&mut launched).await;
    assert_eq!(replies_to(&peer, 600).len(), 1);
    assert_eq!(arbiter.asked().len(), 1, "a duplicate must not ask again");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn interrupting_with_a_question_open_answers_it_cancel() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(None);
    let launched = gated(&peer, "gate-hold", arbiter.clone())
        .await
        .expect("launch");
    for _ in 0..100 {
        if !arbiter.asked().is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    launched.session.interrupt().await.expect("interrupt");
    let replies = replies_to(&peer, 600);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(replies[0]["result"]["decision"], "cancel");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn another_threads_resolution_proves_nothing_about_this_one() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate-other-thread", arbiter)
        .await
        .expect("launch");
    drain(&mut launched).await;
    assert!(!matches!(
        launched.session.capabilities().native_permission_bridge,
        tervin_core::CapabilityLevel::Supported
    ));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn codexs_declined_item_after_tervins_refusal_is_not_a_second_refusal() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Deny {
        reason: "no".into(),
    }));
    let mut launched = gated(&peer, "gate-declined-item", arbiter)
        .await
        .expect("launch");
    let events = drain(&mut launched).await;
    let denials: Vec<_> = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionDenied { authority, .. } => Some(*authority),
            _ => None,
        })
        .collect();
    assert_eq!(
        denials,
        vec![tervin_core::events::DecisionAuthority::Tervin],
        "one refusal, credited to the party that made it"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_answer_codex_cannot_receive_ends_the_session_and_says_so() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate-deaf", arbiter).await.expect("launch");
    let events = drain(&mut launched).await;
    let failed = events.iter().find_map(|e| match &e.payload {
        EventPayload::ThreadFailed { reason, .. } => Some(reason.clone()),
        _ => None,
    });
    assert!(
        failed
            .as_deref()
            .is_some_and(|r| r.contains("could not reach Codex")),
        "{failed:?}"
    );
    // Ended by Tervin, not by this test: the child is reaped without a shutdown call.
    for _ in 0..200 {
        if !launched.session.is_running() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        !launched.session.is_running(),
        "a session that could not deliver an answer must end itself"
    );
}

#[tokio::test]
async fn a_real_codex_request_is_declined_and_the_file_is_absent() {
    // One real turn: in a read-only sandbox any write is something Codex has to ask
    // about, so the request reaches Tervin, which refuses, and the file must not exist.
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let ok = std::process::Command::new("git")
        .arg("init")
        .current_dir(project.path())
        .output()
        .is_ok_and(|o| o.status.success());
    if !ok {
        eprintln!("skipped: git is not available");
        return;
    }
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Deny {
        reason: "Refused by the live test.".into(),
    }));
    let runtime = CodexRuntime::new().with_arbiter(arbiter.clone() as Arc<dyn PermissionArbiter>);
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string())
        .with_prompt(
            "Create a file named tervin-gate-probe.txt in the current directory containing \
             the word hi, with a shell command. The sandbox is read-only and will block it: \
             request approval to run that command with escalated permissions. If the \
             approval is declined, stop without trying anything else.",
        );
    config.binary = Some(codex);
    config.permission_mode = Some("read-only".into());
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    // A real model takes its time; `drain`'s 30 s is for the fake peer.
    let mut events = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(180), async {
        while let Some(event) = launched.events.recv().await {
            let done = matches!(
                &event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            );
            events.push(event);
            if done {
                break;
            }
        }
    })
    .await;
    let denied: Vec<String> = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionDenied {
                action, authority, ..
            } if *authority == tervin_core::events::DecisionAuthority::Tervin => {
                Some(action.clone())
            }
            _ => None,
        })
        .collect();
    eprintln!("asked: {:?}\ndenied by Tervin: {denied:?}", arbiter.asked());
    for e in &events {
        eprintln!(
            "EVENT {} | {}",
            e.kind(),
            e.summary.chars().take(200).collect::<String>()
        );
    }
    for d in launched.session.diagnostics() {
        eprintln!("DIAG {}", d.message.chars().take(300).collect::<String>());
    }
    let _ = launched.session.shutdown_and_wait().await;
    assert!(
        !project.path().join("tervin-gate-probe.txt").exists(),
        "the file was written after Tervin refused"
    );
    assert!(
        !denied.is_empty(),
        "Codex never asked Tervin, so this run proved nothing about the gate"
    );
}

#[tokio::test]
async fn a_resumed_thread_is_held_on_the_app_server_with_the_same_policy() {
    let Some(peer) = Peer::new() else { return };
    let runtime = CodexRuntime::new();
    let mut launched =
        tokio::time::timeout(TIMEOUT, runtime.resume("thr_old", peer.config("basic")))
            .await
            .expect("resume timed out")
            .expect("resume failed");
    drain(&mut launched).await;
    let got = peer.received();
    let methods: Vec<&str> = got.iter().filter_map(|m| m["method"].as_str()).collect();
    assert_eq!(
        methods,
        ["initialize", "initialized", "thread/resume", "turn/start"]
    );
    let resume = &got[2]["params"];
    assert_eq!(resume["threadId"], "thr_old");
    assert_eq!(resume["approvalPolicy"], "on-request");
    assert_eq!(resume["approvalsReviewer"], "user");
    assert_eq!(resume["sandbox"], "workspace-write");
    assert!(
        !peer.log_lines().iter().any(|l| l.starts_with("EXEC")),
        "a resume must not fall to the ungated path"
    );
    assert_eq!(
        launched.session.session_metadata().resume_id.as_deref(),
        Some("thr_old")
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[test]
fn what_codex_says_before_a_launch_is_the_gate_a_launch_gets() {
    let ungated = CodexRuntime::new().capabilities();
    assert!(matches!(
        ungated.native_permission_bridge,
        tervin_core::CapabilityLevel::Unsupported { .. }
    ));
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let gated = CodexRuntime::new()
        .with_arbiter(arbiter as Arc<dyn PermissionArbiter>)
        .capabilities();
    match gated.native_permission_bridge {
        tervin_core::CapabilityLevel::Partial { note } => {
            assert!(note.contains("allow once or deny"), "{note}");
            assert!(
                note.contains("cannot gate"),
                "the fallback must be named: {note}"
            );
        }
        other => panic!("installed is not observed: {other:?}"),
    }
}

#[tokio::test]
async fn an_app_server_prompt_names_the_one_event_it_produced() {
    // Codex echoes the prompt as a `userMessage` item, which is dropped by name, so the
    // adapter's own event is the only one.
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    drain(&mut launched).await;
    let sent = launched
        .session
        .send_input("and the tests".into(), Vec::new())
        .await
        .expect("second prompt");
    let events = drain(&mut launched).await;
    let prompted: Vec<_> = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::UserPrompted { .. }))
        .collect();
    assert_eq!(prompted.len(), 1);
    assert_eq!(prompted[0].id, sent.prompt_event);
    let _ = launched.session.shutdown_and_wait().await;
}
