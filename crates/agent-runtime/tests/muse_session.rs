//! The Muse adapter, driven against a peer that speaks MSP over a real pipe.
//!
//! The peer is a Python program run as the `muse` binary. It answers the handshake and
//! every command with the schema's shapes (research R5), sends the server messages a
//! test scripts, and writes everything it received, and how it was started, to a log the
//! test reads. Nothing is mocked at the transport. What the peer sends was not recorded
//! from a real host for the approval and question paths, because no session has asked
//! Tervin anything yet (spec 003 T002); `muse_echo.rs` drives the real host where an echo
//! turn can.

use agent_runtime::muse::MuseRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, LaunchedSession,
    PermissionArbiter, RuntimeError,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};

/// Long enough for a Python interpreter to start on a loaded machine.
const TIMEOUT: Duration = Duration::from_secs(30);

/// The profile these tests start sessions on. A name the peer accepts; which real profile
/// gates is T002's question, and nothing here answers it.
const PROFILE: &str = ":test-profile";

const PEER: &str = r#"
import json, os, sys, threading, time

LOG = os.environ["PEER_LOG"]
STEPS = json.loads(os.environ.get("PEER_STEPS", "[]"))
OVERRIDES = json.loads(os.environ.get("PEER_OVERRIDES", "[]"))
log_lock = threading.Lock()
out_lock = threading.Lock()
cond = threading.Condition()
received = []

def log(obj):
    with log_lock:
        with open(LOG, "a") as f:
            f.write(json.dumps(obj) + "\n")

log({"argv": sys.argv[1:], "cwd": os.getcwd(),
     "env": {k: os.environ.get(k) for k in ("MUSE_NO_AUTO_UPDATE", "HOME")}})

def send(msg):
    with out_lock:
        sys.stdout.write(json.dumps(msg) + "\n")
        sys.stdout.flush()

def answer(m, p):
    if m == "initialize":
        return {"serverInfo": {"name": "muse", "version": "1.4.20"},
                "schema": {"version": 1, "fingerprint": "sha256:283b1b125dcc9172928fb5d6711a92a353796d030a7c186988ed527a13cf07f0"},
                "grantedCapabilities": [], "sessionDurability": "durable",
                "sandboxAvailability": "available"}
    if m in ("session/start", "session/resume"):
        result = {"session": {"sessionId": p.get("sessionId", "s-1"),
                              "workspaceRoot": p.get("workspaceRoot", os.getcwd()),
                              "modelId": None}, "viewCursor": "v0"}
        if m == "session/resume":
            result["pendingRequests"] = []
        return result
    if m == "turn/start":
        return {"commandId": p["commandId"], "turnId": "t-1", "status": "accepted",
                "disposition": "started", "startedNewTurn": True}
    if m == "approval/decide":
        return {"approvalId": p["approvalId"], "commandId": p["commandId"],
                "status": "accepted", "terminal": True}
    if m == "userInput/answer":
        return {"commandId": p["commandId"], "status": "accepted", "userInputId": p["userInputId"]}
    if m == "skill/list":
        return {"skills": []}
    if m == "hook/list":
        return {"hooks": []}
    return {}

def count(method):
    return sum(1 for r in received if r.get("method") == method)

def run_steps():
    for step in STEPS:
        if "send" in step:
            send(step["send"])
        elif "wait" in step:
            with cond:
                cond.wait_for(lambda: count(step["wait"]) >= step.get("count", 1), timeout=20)
        elif "sleep" in step:
            time.sleep(step["sleep"])
    log({"steps": "done"})

started = False
for line in sys.stdin:
    msg = json.loads(line)
    log({"recv": msg})
    m = msg.get("method")
    if m is not None and "id" in msg:
        override = next((o for o in OVERRIDES if o["on"] == m and not o.get("used")), None)
        if override is not None:
            override["used"] = True
            body = {"error": override["error"]} if "error" in override else {"result": override["result"]}
            send(dict({"jsonrpc": "2.0", "id": msg["id"]}, **body))
        else:
            send({"jsonrpc": "2.0", "id": msg["id"], "result": answer(m, msg.get("params") or {})})
    with cond:
        received.append(msg)
        cond.notify_all()
    if m in ("session/start", "session/resume") and not started:
        started = True
        threading.Thread(target=run_steps, daemon=True).start()
log({"eof": True})
"#;

/// A peer in its own directory, and the launch that runs it.
struct Peer {
    _dir: tempfile::TempDir,
    log: PathBuf,
}

impl Peer {
    fn new(steps: Value, overrides: Value) -> (Self, LaunchConfig) {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("peer.py");
        std::fs::write(&script, PEER).unwrap();
        let program = dir.path().join("muse");
        std::fs::write(
            &program,
            format!(
                "#!/bin/sh\nexec /usr/bin/python3 -I '{}' \"$@\"\n",
                script.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let workspace = dir.path().join("worktree");
        std::fs::create_dir(&workspace).unwrap();
        let log = dir.path().join("peer.log");
        let mut config = LaunchConfig::new(ThreadId::new(), workspace.to_str().unwrap());
        config.binary = Some(program.to_str().unwrap().to_string());
        config.env = vec![
            ("PEER_LOG".into(), log.to_str().unwrap().into()),
            ("PEER_STEPS".into(), steps.to_string()),
            ("PEER_OVERRIDES".into(), overrides.to_string()),
        ];
        (Self { _dir: dir, log }, config)
    }

    fn lines(&self) -> Vec<Value> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }

    fn started(&self) -> bool {
        self.log.exists()
    }

    /// What the peer received, in order.
    fn received(&self) -> Vec<Value> {
        self.lines()
            .into_iter()
            .filter_map(|l| l.get("recv").cloned())
            .collect()
    }

    fn calls(&self, method: &str) -> Vec<Value> {
        self.received()
            .into_iter()
            .filter(|m| m["method"] == method)
            .collect()
    }

    /// Wait until the peer has logged a line that satisfies `done`.
    async fn until(&self, done: impl Fn(&[Value]) -> bool) -> Vec<Value> {
        let deadline = tokio::time::Instant::now() + TIMEOUT;
        loop {
            let lines = self.lines();
            if done(&lines) {
                return lines;
            }
            assert!(
                tokio::time::Instant::now() < deadline,
                "the peer never got there: {lines:#?}"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

/// An arbiter that answers one way and keeps every request it was asked.
#[derive(Default)]
struct Arbiter {
    answer: Option<ArbiterDecision>,
    asked: Mutex<Vec<Value>>,
}

#[async_trait]
impl PermissionArbiter for Arbiter {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.asked.lock().unwrap().push(json!({
            "runtime": request.runtime_id,
            "tool": request.tool_name,
            "input": request.input,
            "wait": request.wait.map(|w| w.as_millis() as u64),
            "human_once": request.answering == tervin_core::Answering::HumanOnce,
        }));
        match &self.answer {
            Some(answer) => answer.clone(),
            // Nobody answers: the request waits as long as the session does.
            None => std::future::pending().await,
        }
    }
}

fn runtime(arbiter: Arc<Arbiter>) -> MuseRuntime {
    MuseRuntime::new()
        .with_arbiter(arbiter)
        .with_gating_profile(PROFILE)
}

/// Events until one satisfies `done`, or the timeout.
async fn events_until(
    session: &mut LaunchedSession,
    done: impl Fn(&TervinEvent) -> bool,
) -> Vec<TervinEvent> {
    let mut seen = Vec::new();
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while let Ok(Some(event)) = tokio::time::timeout_at(deadline, session.events.recv()).await {
        let stop = done(&event);
        seen.push(event);
        if stop {
            return seen;
        }
    }
    panic!(
        "the event never came: {:#?}",
        seen.iter().map(|e| &e.summary).collect::<Vec<_>>()
    );
}

// ------------------------------------------------------------------ the launch

#[tokio::test]
async fn the_child_is_serve_in_the_worktree_with_auto_update_off_and_home_kept() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let cwd = config.cwd.clone();
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    let start = &peer.lines()[0];
    assert_eq!(start["argv"], json!(["serve"]));
    assert_eq!(
        std::fs::canonicalize(start["cwd"].as_str().unwrap()).unwrap(),
        std::fs::canonicalize(&cwd).unwrap()
    );
    assert_eq!(start["env"]["MUSE_NO_AUTO_UPDATE"], "1");
    assert_eq!(
        start["env"]["HOME"],
        std::env::var("HOME").unwrap(),
        "HOME is the launcher's credential path"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn the_spawn_never_passes_a_disable_listen_or_no_session_log_flag() {
    for flag in [
        "--no-session-log",
        "--listen",
        "--disable-sandbox",
        "--disable-shell=true",
        "--trust-workspace",
    ] {
        let (peer, mut config) = Peer::new(json!([]), json!([]));
        config.extra_args = vec![flag.to_string()];
        let refused = runtime(Arc::default()).launch(config).await.err().unwrap();
        assert!(refused.to_string().contains(flag), "{refused}");
        assert!(
            !peer.started(),
            "{flag} was refused before anything was spawned"
        );
    }
}

#[tokio::test]
async fn initialize_names_tervin_and_offers_user_input_dialogs() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    let init = &peer.calls("initialize")[0]["params"];
    assert_eq!(init["clientInfo"]["name"], "tervin");
    assert_eq!(init["capabilities"]["userInputDialogs"], true);
    assert_eq!(peer.calls("initialized").len(), 1);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn session_start_carries_prompt_unmatched_and_an_explicit_profile() {
    let (peer, mut config) = Peer::new(json!([]), json!([]));
    config.model = Some("muse-spark-1.3".into());
    let cwd = config.cwd.clone();
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    let start = &peer.calls("session/start")[0]["params"];
    assert_eq!(start["approvalMode"], "promptUnmatched");
    assert_eq!(start["permissionProfile"], PROFILE);
    assert_eq!(start["workspaceRoot"], cwd.as_str());
    assert_eq!(start["modelId"], "muse-spark-1.3");
    let command = start["commandId"].as_str().unwrap();
    assert_eq!(
        uuid::Uuid::parse_str(command).unwrap().get_version_num(),
        7,
        "{command}"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_launch_is_refused_until_the_gating_profile_is_known() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let refused = MuseRuntime::new().launch(config).await.err().unwrap();
    assert!(refused.to_string().contains("T002"), "{refused}");
    assert!(
        !peer.started(),
        "nothing is spawned on the host's default profile"
    );
}

#[tokio::test]
async fn a_profile_or_tervin_file_naming_allow_all_on_request_or_deny_unmatched_is_refused_with_the_sentence(
) {
    // `permission_mode` is where a profile's or a launch's mode arrives
    // (`commands.rs` takes the request's, else the profile's), so the launch is the one
    // place every route passes.
    for (mode, sentence) in [
        ("allowAll", "Muse allowAll would run every stage without asking Tervin"),
        ("onRequest", "Muse onRequest would let its own pre-filter pass stages without asking Tervin"),
        (
            "denyUnmatched",
            "Muse denyUnmatched would refuse every stage no saved rule allows, without presenting it to Tervin",
        ),
    ] {
        let (peer, mut config) = Peer::new(json!([]), json!([]));
        config.permission_mode = Some(mode.into());
        let refused = runtime(Arc::default()).launch(config).await.err().unwrap();
        assert!(refused.to_string().contains(sentence), "{refused}");
        assert!(!peer.started());
    }
}

#[tokio::test]
async fn a_prompt_is_sent_as_turn_start_and_queued_when_busy() {
    let (peer, mut config) = Peer::new(json!([]), json!([]));
    config.prompt = Some("hello".into());
    config.effort = Some("low".into());
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    let turn = &peer.calls("turn/start")[0]["params"];
    assert_eq!(turn["sessionId"], "s-1");
    assert_eq!(turn["input"], json!([{"type": "text", "text": "hello"}]));
    assert_eq!(turn["ifBusy"], "queue");
    assert_eq!(
        turn["reasoningEffort"], "low",
        "the first turn carries the requested effort"
    );
    session
        .session
        .send_input("again".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(peer.calls("turn/start").len(), 2);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_binary_that_is_not_there_is_not_installed_in_the_shared_words() {
    let (_peer, mut config) = Peer::new(json!([]), json!([]));
    config.binary = Some("/nonexistent/tervin-test/muse".into());
    let refused = runtime(Arc::default()).launch(config).await.err().unwrap();
    assert!(
        matches!(refused, RuntimeError::NotInstalled { .. }),
        "{refused:?}"
    );
}
