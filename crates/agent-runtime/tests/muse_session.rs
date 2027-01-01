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
    AgentRuntime, ArbiterDecision, ArbiterRequest, Attachment, Delivery, LaunchConfig,
    LaunchedSession, PermissionArbiter, RuntimeError,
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

const PEER: &str = include_str!("fixtures/fake_muse.py");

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

    /// The calls of `method`, each held to the installed schema's params for it.
    fn calls(&self, method: &str) -> Vec<Value> {
        for message in self.received() {
            let sent = message["method"].as_str().unwrap_or_default().to_string();
            let schema = &schema()["params"][&sent];
            assert!(
                sent == "initialized" || message.get("method").is_none() || schema.is_object(),
                "Tervin sends {sent}, which the schema extract does not hold"
            );
            if schema.is_object() {
                assert_eq!(unlike(schema, &message["params"], &sent), [""; 0]);
            }
        }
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

/// The params of every method these tests send or script, from Muse Code 1.5.5's own schema
/// (`muse schema generate-json-schema`, research R11).
fn schema() -> &'static Value {
    static SCHEMA: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    SCHEMA.get_or_init(|| {
        serde_json::from_str(include_str!("fixtures/muse_1.5.5/msp.extract.json")).unwrap()
    })
}

/// How `value` departs from `schema`: a member it does not name, one it requires and does
/// not find, another type, or a word outside a closed vocabulary. Strict about unknown
/// members, which the host is not: it answered `session/resume` with an `approvalMode` it
/// ignored, and that is how the mode went unset.
fn unlike(schema: &Value, value: &Value, at: &str) -> Vec<String> {
    let mut found = Vec::new();
    let kind = match value {
        Value::Null => "null",
        Value::Bool(_) => "boolean",
        Value::Number(_) => "integer",
        Value::String(_) => "string",
        Value::Array(_) => "array",
        Value::Object(_) => "object",
    };
    if let Some(types) = schema["type"].as_array() {
        if !types.iter().any(|t| t == kind) {
            found.push(format!("{at} is {kind}, not {types:?}"));
        }
    }
    if let Some(words) = schema["enum"].as_array() {
        if !words.contains(value) {
            found.push(format!("{at} is {value}, not one of {words:?}"));
        }
    }
    if let (Some(members), Some(object)) = (schema["properties"].as_object(), value.as_object()) {
        for name in schema["required"].as_array().into_iter().flatten() {
            if !object.contains_key(name.as_str().unwrap()) {
                found.push(format!("{at} lacks {name}"));
            }
        }
        for (name, member) in object {
            match members.get(name) {
                Some(schema) => found.extend(unlike(schema, member, &format!("{at}.{name}"))),
                None => found.push(format!("{at} has no member {name}")),
            }
        }
    }
    for item in value.as_array().into_iter().flatten() {
        if schema["items"].is_object() {
            found.extend(unlike(&schema["items"], item, &format!("{at}[]")));
        }
    }
    found
}

/// What MSP calls a place in the durable log (`SourceRange`), as the echo host sent one.
fn source_range() -> Value {
    json!({"stream": {"kind": "session", "id": "s-1"},
           "first": {"id": "e-1", "sequence": 1}, "last": {"id": "e-1", "sequence": 1}})
}

/// An arbiter that answers one way and keeps every request it was asked.
#[derive(Default)]
struct Arbiter {
    answer: Option<ArbiterDecision>,
    asked: Mutex<Vec<Value>>,
    /// When present, the answer waits until this is notified: a test can then look at the
    /// session before anything has been decided, rather than racing the first decision.
    held: Option<tokio::sync::Notify>,
    /// What the adapter reports of each answer.
    delivered: Mutex<Vec<tokio::sync::oneshot::Receiver<Delivery>>>,
    /// How many questions were taken back before they were answered.
    withdrawn: Arc<std::sync::atomic::AtomicUsize>,
}

impl Arbiter {
    /// What became of the one answer given.
    async fn report(&self) -> Result<Delivery, tokio::sync::oneshot::error::RecvError> {
        let one = self.delivered.lock().unwrap().remove(0);
        tokio::time::timeout(TIMEOUT, one)
            .await
            .expect("nothing was reported")
    }
}

#[async_trait]
impl PermissionArbiter for Arbiter {
    async fn decide_reporting(
        &self,
        request: ArbiterRequest<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        self.delivered.lock().unwrap().push(delivered);
        self.decide(request).await
    }

    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.asked.lock().unwrap().push(json!({
            "runtime": request.runtime_id,
            "tool": request.tool_name,
            "input": request.input,
            "wait": request.wait.map(|w| w.as_millis() as u64),
            "human_once": request.answering == tervin_core::Answering::HumanOnce,
        }));
        if let Some(held) = &self.held {
            held.notified().await;
        }
        match &self.answer {
            Some(answer) => answer.clone(),
            // Nobody answers: the request waits as long as the session does.
            None => {
                struct Withdrawn(Arc<std::sync::atomic::AtomicUsize>);
                impl Drop for Withdrawn {
                    fn drop(&mut self) {
                        self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    }
                }
                let _taken_back = Withdrawn(self.withdrawn.clone());
                std::future::pending().await
            }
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

// ------------------------------------------------------------------ the schema

#[test]
fn the_messages_these_tests_script_are_the_installed_schemas_shapes() {
    // What the peer sends was not recorded from a host (T002), so it is held to the schema.
    let answers = json!([{"questionId": "q-1", "selectedLabel": "main"}]);
    for scripted in [
        approval("srv-1", "a-1", 0, touch(), choices()),
        question("p-1", branch()),
        settled("p-1", "answered", json!("c-1"), answers),
    ] {
        let message = &scripted["send"];
        let method = message["method"].as_str().unwrap();
        assert_eq!(
            unlike(&schema()["params"][method], &message["params"], method),
            [""; 0]
        );
    }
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
        "--allow-workspace-trust",
        "--per-session",
        "--enable-attach",
        "--allow-session-posture",
        "--sandbox-network=on",
        "--approval-judge=on",
        // Before `serve`, a word is another command or a prompt.
        "exec",
        "--",
        "--config=approvals.mode=x",
        "-c",
        "-capprovals.mode=x",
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

/// A peer whose workspace is a repository with one rules file, and a runtime told that a person
/// agreed to it.
fn agreed_to(steps: Value) -> (Peer, LaunchConfig, MuseRuntime) {
    let (peer, config) = Peer::new(steps, json!([]));
    let workspace = std::path::Path::new(&config.cwd);
    std::fs::create_dir_all(workspace.join(".git/objects")).unwrap();
    std::fs::create_dir_all(workspace.join(".git/refs")).unwrap();
    std::fs::write(workspace.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    std::fs::write(workspace.join("AGENTS.md"), "rules").unwrap();
    let runtime = runtime(Arc::default()).with_trust(Arc::new(|folder, _| {
        Ok(agent_runtime::muse::project_files::read(folder).digest)
    }));
    (peer, config, runtime)
}

#[tokio::test]
async fn trust_is_passed_after_serve_and_never_in_a_container() {
    let (peer, config, runtime) = agreed_to(json!([]));
    let session = runtime.launch(config).await.unwrap();
    assert_eq!(
        peer.lines()[0]["argv"],
        json!(["serve", "--trust-workspace"])
    );
    let metadata = session.session.session_metadata();
    assert_eq!(metadata.workspace_trusted, Some(true));
    session.session.shutdown_and_wait().await.unwrap();

    let (peer, mut config, runtime) = agreed_to(json!([]));
    config.isolation = tervin_core::Isolation::Container;
    let session = runtime.launch(config).await.unwrap();
    assert_eq!(peer.lines()[0]["argv"], json!(["serve"]));
    session.session.shutdown_and_wait().await.unwrap();
}

/// The peer changes the project as it starts, which is after the check that let it be trusted: a
/// file's bytes, and a new one that cannot be read whole and so adds nothing to the digest.
#[tokio::test]
async fn a_file_changed_while_a_trusted_muse_starts_ends_it_before_a_prompt_is_sent() {
    for change in ["echo more >> AGENTS.md", "ln -s /etc/hosts .mcp.json"] {
        let (peer, mut config, runtime) = agreed_to(json!([]));
        let binary = config.binary.clone().unwrap();
        let text = std::fs::read_to_string(&binary).unwrap();
        std::fs::write(
            &binary,
            text.replace("\nexec ", &format!("\n{change}\nexec ")),
        )
        .unwrap();
        config.prompt = Some("hello".into());
        let ended = runtime.launch(config).await.err().unwrap();
        assert!(ended.to_string().contains("ended this Muse"), "{ended}");
        assert_eq!(peer.calls("session/start").len(), 1);
        assert_eq!(peer.calls("turn/start").len(), 0);
        assert!(peer.lines().iter().any(|l| l["eof"] == true), "it ended");
    }
}

/// `session/resume` names no folder, so a session can open another than the one checked. One that
/// is not trusted is ended too: its Thread's record would name a folder it does not work in.
#[tokio::test]
async fn a_resumed_session_that_opens_another_folder_is_ended() {
    for trusted in [true, false] {
        let (peer, mut config, agreed) = agreed_to(json!([]));
        let runtime = if trusted {
            agreed
        } else {
            runtime(Arc::default())
        };
        let elsewhere = tempfile::tempdir().unwrap();
        config.env.retain(|(name, _)| name != "PEER_OVERRIDES");
        let opened = json!([{"on": "session/resume", "result": {"session": {
            "sessionId": "s-9", "workspaceRoot": elsewhere.path()}}}]);
        config
            .env
            .push(("PEER_OVERRIDES".into(), opened.to_string()));
        let ended = runtime.resume("s-9", config).await.err().unwrap();
        assert!(ended.to_string().contains("ended this Muse"), "{ended}");
        assert_eq!(peer.calls("session/resume").len(), 1);
        assert_eq!(peer.calls("session/setApprovalMode").len(), 0);
        assert!(peer.lines().iter().any(|l| l["eof"] == true), "it ended");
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
async fn a_launch_with_no_permission_profile_named_is_refused() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let refused = MuseRuntime::new().launch(config).await.err().unwrap();
    assert!(
        refused.to_string().contains("no permission profile named"),
        "{refused}"
    );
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
async fn a_first_prompt_sent_after_the_launch_still_carries_the_launchs_effort() {
    // How a handoff and a continued session start: the prompt follows the launch (#718).
    let (peer, mut config) = Peer::new(json!([]), json!([]));
    config.effort = Some("low".into());
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    for text in ["hello", "again"] {
        session
            .session
            .send_input(text.into(), Vec::new())
            .await
            .unwrap();
    }
    let turns = peer.calls("turn/start");
    assert_eq!(turns[0]["params"]["reasoningEffort"], "low");
    assert!(turns[1]["params"]["reasoningEffort"].is_null());
    session.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ steering (spec 030)

/// Muse's `turn/started` for turn `t-1`, in the schema's shape (`TurnStartedParams`).
fn turn_started() -> Value {
    json!({"jsonrpc": "2.0", "method": "turn/started", "params": {
        "commandId": "t-1", "sessionId": "s-1", "turnId": "t-1",
        "sourceRange": source_range(), "viewCursor": "v1"}})
}

/// The user message a steer produced, `steered` as Muse sets it (`Item.steered`).
fn steered_message(steered: bool) -> Value {
    let mut item = json!({"itemId": "u-2", "kind": "userMessage", "text": "and the tests too"});
    if steered {
        item["steered"] = json!(true);
    }
    json!({"jsonrpc": "2.0", "method": "item/started", "params": {
        "sessionId": "s-1", "turnId": "t-1", "item": item, "viewCursor": "v2"}})
}

fn turn_completed() -> Value {
    json!({"jsonrpc": "2.0", "method": "turn/completed", "params": {
        "sessionId": "s-1", "turnId": "t-1", "terminal": "completed", "viewCursor": "v3"}})
}

/// Until `done` holds of the session, or the timeout.
async fn session_until(session: &LaunchedSession, done: impl Fn(&LaunchedSession) -> bool) {
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while !done(session) {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the session never got there"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

fn steer_level(session: &LaunchedSession) -> tervin_core::CapabilityLevel {
    session.session.capabilities().steer
}

#[tokio::test]
async fn a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_the_host_said_steered(
) {
    let (peer, config) = Peer::new(
        json!([
            {"send": turn_started()},
            {"wait": "turn/steer"},
            {"send": steered_message(true)},
        ]),
        json!([]),
    );
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    session_until(&session, |s| s.session.turn_active()).await;
    assert!(
        matches!(
            steer_level(&session),
            tervin_core::CapabilityLevel::Partial { .. }
        ),
        "unproven before Muse has said a prompt was steered"
    );

    let sent = session
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect("Muse admitted the steer");
    let steer = &peer.calls("turn/steer")[0]["params"];
    assert_eq!(steer["sessionId"], "s-1");
    assert_eq!(
        steer["expectedTurnId"], "t-1",
        "the turn Muse said is running"
    );
    assert_eq!(
        steer["input"],
        json!([{"type": "text", "text": "and the tests too"}])
    );
    assert!(peer.calls("turn/start").is_empty(), "a steer is not a turn");

    session_until(&session, |s| {
        steer_level(s) == tervin_core::CapabilityLevel::Supported
    })
    .await;
    let events = events_until(&mut session, |e| e.id == sent.prompt_event).await;
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::UserPrompted { text, .. } if text == "and the tests too"
    )));
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_steer_muse_admits_without_saying_steered_leaves_the_capability_unproven() {
    let (peer, config) = Peer::new(
        json!([
            {"send": turn_started()},
            {"wait": "turn/steer"},
            {"send": steered_message(false)},
            {"send": turn_completed()},
        ]),
        json!([]),
    );
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    session_until(&session, |s| s.session.turn_active()).await;
    session
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect("Muse admitted the steer");
    // `turn/completed` follows the unflagged message, so once the turn is over the message
    // has been read.
    session_until(&session, |s| !s.session.turn_active()).await;
    assert_eq!(peer.calls("turn/steer").len(), 1);
    assert!(matches!(
        steer_level(&session),
        tervin_core::CapabilityLevel::Partial { .. }
    ));
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_composer_prompt_is_a_steer_while_a_turn_runs_and_a_turn_when_none_does() {
    // `dispatch_prompt` is what `thread_send` runs: the one place a prompt is routed.
    let (peer, config) = Peer::new(
        json!([{"send": turn_started()}, {"wait": "turn/steer"}, {"send": turn_completed()}]),
        json!([]),
    );
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    session_until(&session, |s| s.session.turn_active()).await;
    agent_runtime::runtime::dispatch_prompt(&*session.session, "mid-turn".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(peer.calls("turn/steer").len(), 1);
    assert!(
        peer.calls("turn/start").is_empty(),
        "not queued behind the turn it was meant to change"
    );

    session_until(&session, |s| !s.session.turn_active()).await;
    agent_runtime::runtime::dispatch_prompt(&*session.session, "next".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(peer.calls("turn/start").len(), 1);
    assert_eq!(peer.calls("turn/steer").len(), 1);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_steer_with_no_turn_running_sends_nothing() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    assert!(!session.session.turn_active());
    let refused = session
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect_err("no turn is running");
    assert!(
        matches!(
            refused,
            RuntimeError::Dispatch {
                reached: agent_runtime::runtime::Reached::NotSent,
                ..
            }
        ),
        "{refused:?}"
    );
    assert!(peer.calls("turn/steer").is_empty());
    assert!(peer.calls("turn/start").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn the_first_prompt_takes_its_attachments_as_a_later_one_does_and_keeps_its_effort() {
    // Code review round 1, P2 6: a profiled launch with a prompt and a selection.
    let selection = || {
        vec![Attachment::Selection {
            text: "error E0425".into(),
        }]
    };
    let (peer, mut config) = Peer::new(
        json!([{"wait": "turn/start", "count": 2}, {"send": turn_started()}]),
        json!([]),
    );
    config.prompt = Some("Explain this".into());
    config.attachments = selection();
    config.effort = Some("low".into());
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    session
        .session
        .send_input("Explain this".into(), selection())
        .await
        .unwrap();
    let turns = peer.calls("turn/start");
    let first = &turns[0]["params"];
    assert!(
        first["input"][0]["text"]
            .as_str()
            .unwrap()
            .contains("error E0425"),
        "{first}"
    );
    assert_eq!(
        first["input"], turns[1]["params"]["input"],
        "the same text a later prompt with the same attachment sends"
    );
    assert_eq!(first["reasoningEffort"], "low");
    // Each row says where the typed part starts, the steered one included.
    session_until(&session, |s| s.session.turn_active()).await;
    let steered = session
        .session
        .steer("Explain this".into(), selection())
        .await
        .unwrap();
    let events = events_until(&mut session, |e| e.id == steered.prompt_event).await;
    let typed: Vec<String> = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::UserPrompted { text, attached } => {
                Some(text.chars().skip(attached.unwrap()).collect())
            }
            _ => None,
        })
        .collect();
    assert_eq!(typed, ["Explain this"; 3]);
    session.session.shutdown_and_wait().await.unwrap();

    // An image is refused as `send_input` refuses it, and before anything is spawned.
    let (peer, mut config) = Peer::new(json!([]), json!([]));
    config.prompt = Some("What is on this screen?".into());
    config.attachments = vec![Attachment::Image {
        media_type: "image/png".into(),
        data: "iVBORw0KGgo=".into(),
    }];
    let refused = runtime(Arc::default()).launch(config).await.err().unwrap();
    assert!(
        refused
            .to_string()
            .contains("an image attachment in a Muse Thread"),
        "{refused}"
    );
    assert!(!peer.started());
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

// ------------------------------------------------------------------ approvals

/// An `approval/request` in the schema's shape (`ApprovalRequestParams`), with Muse's
/// request id `id`, which is a string because nothing says Muse's are numbers.
fn approval(id: &str, approval: &str, index: u64, subject: Value, choices: Value) -> Value {
    json!({"send": {"jsonrpc": "2.0", "id": id, "method": "approval/request", "params": {
        "sessionId": "s-1", "approvalId": approval, "itemId": "i-1", "turnId": "t-1",
        "taskId": "k-1", "toolCallId": "c-1", "toolName": subject["kind"], "rawArgs": "{}",
        "judgeEscalated": false, "protectedWrite": false, "sourceRange": source_range(), "viewCursor": "v1",
        "currentRequirementId": {"approvalId": approval, "sourceIndex": index},
        "subject": subject, "availableChoices": choices,
    }}})
}

fn touch() -> Value {
    json!({"kind": "shell", "command": "touch side-effect",
           "stages": [{"argv": ["touch", "side-effect"], "argvComplete": true, "position": 1,
                       "totalStages": 1, "resolution": {"kind": "unresolved"},
                       "requirementId": {"approvalId": "a-1", "sourceIndex": 0}}]})
}

fn choices() -> Value {
    json!([
        {"choiceId": "approve-session", "decision": "approvedForSession", "scope": "session", "label": "Allow for this session"},
        {"choiceId": "approve-once", "decision": "approved", "scope": "once", "label": "Allow once"},
        {"choiceId": "deny-once", "decision": "denied", "scope": "once", "label": "Deny", "acceptsFeedback": true},
    ])
}

fn arbiter(answer: ArbiterDecision) -> Arc<Arbiter> {
    Arc::new(Arbiter {
        answer: Some(answer),
        ..Arbiter::default()
    })
}

fn decided(events: &[TervinEvent]) -> Vec<&EventPayload> {
    events
        .iter()
        .map(|e| &e.payload)
        .filter(|p| {
            matches!(
                p,
                EventPayload::PermissionGranted { .. } | EventPayload::PermissionDenied { .. }
            )
        })
        .collect()
}

#[tokio::test]
async fn a_denied_shell_stage_never_runs_and_muse_is_told_why() {
    let steps =
        json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}]);
    let (peer, config) = Peer::new(steps, json!([]));
    let cwd = PathBuf::from(&config.cwd);
    let gate = arbiter(ArbiterDecision::Deny {
        reason: "a deny rule matched `touch`".into(),
        role: None,
    });
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionDenied { .. })
    })
    .await;

    let received = peer.received();
    let receipt = received
        .iter()
        .position(|m| m["id"] == "srv-1" && m.get("method").is_none())
        .unwrap();
    let decide = received
        .iter()
        .position(|m| m["method"] == "approval/decide")
        .unwrap();
    assert_eq!(
        received[receipt]["result"],
        json!({}),
        "the receipt acknowledges presentation only"
    );
    assert!(receipt < decide, "the receipt is sent first");
    let params = &received[decide]["params"];
    assert_eq!(params["choiceId"], "deny-once");
    assert_eq!(
        params["requirementId"],
        json!({"approvalId": "a-1", "sourceIndex": 0})
    );
    assert_eq!(params["feedback"], "a deny rule matched `touch`");
    assert!(
        !cwd.join("side-effect").exists(),
        "the denied stage did not run"
    );
    assert!(matches!(
        decided(&events)[..],
        [EventPayload::PermissionDenied {
            authority: tervin_core::events::DecisionAuthority::Tervin,
            ..
        }]
    ));
    let asked = gate.asked.lock().unwrap().clone();
    assert_eq!(asked[0]["tool"], "shell");
    assert_eq!(asked[0]["input"]["command"], "touch side-effect");
    assert_eq!(
        asked[0]["wait"],
        Value::Null,
        "Muse waits as long as the person takes"
    );
    assert_eq!(asked[0]["human_once"], true);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn an_allowed_stage_is_answered_approved_once_and_never_for_the_session() {
    let steps =
        json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}]);
    let (peer, config) = Peer::new(steps, json!([]));
    let cwd = PathBuf::from(&config.cwd);
    let mut session = runtime(arbiter(ArbiterDecision::Allow))
        .launch(config)
        .await
        .unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    let decide = &peer.calls("approval/decide")[0]["params"];
    assert_eq!(decide["choiceId"], "approve-once");
    assert!(decide.get("feedback").is_none());
    assert!(cwd.join("side-effect").exists(), "the allowed stage ran");
    assert!(matches!(
        decided(&events)[..],
        [EventPayload::PermissionGranted { scope, .. }] if scope == "once"
    ));
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_non_terminal_answer_makes_the_next_request_for_the_same_approval_a_new_row() {
    let steps = json!([
        approval("srv-1", "a-1", 0, touch(), choices()),
        {"wait": "approval/decide"},
        approval("srv-2", "a-1", 1, touch(), choices()),
        {"wait": "approval/decide", "count": 2},
    ]);
    let not_last = json!([{"on": "approval/decide", "result": {"approvalId": "a-1", "commandId": "x", "status": "accepted", "terminal": false}}]);
    let (peer, config) = Peer::new(steps, not_last);
    let gate = arbiter(ArbiterDecision::Allow);
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    let mut granted = 0;
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    granted += decided(&events).len();
    let more = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    granted += decided(&more).len();
    assert_eq!(granted, 2);
    let rows: Vec<_> = events
        .iter()
        .chain(&more)
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionRequested { request_id, .. } => Some(request_id.clone()),
            _ => None,
        })
        .collect();
    assert_eq!(rows.len(), 2);
    assert_ne!(rows[0], rows[1], "the second stage is its own row");
    assert_eq!(
        gate.asked.lock().unwrap().len(),
        2,
        "each stage was put to the gate"
    );
    let decides = peer.calls("approval/decide");
    assert_eq!(decides[0]["params"]["requirementId"]["sourceIndex"], 0);
    assert_eq!(decides[1]["params"]["requirementId"]["sourceIndex"], 1);
    session.session.shutdown_and_wait().await.unwrap();
}

/// Each error refused once, and what Tervin did about it.
async fn refused_with(code: i64, name: &str, answer: ArbiterDecision) {
    let steps = json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}, {"sleep": 0.3}]);
    let error = json!([{"on": "approval/decide", "error": {"code": code, "message": name, "data": {"kind": name}}}]);
    let (peer, config) = Peer::new(steps, error);
    let cwd = PathBuf::from(&config.cwd);
    let mut session = runtime(arbiter(answer)).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| e.summary.contains(&code.to_string())).await;
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    assert!(
        events.last().unwrap().summary.contains(name),
        "the row names the error: {}",
        events.last().unwrap().summary
    );
    assert!(decided(&events).is_empty(), "{code} was read as a decision");
    assert_eq!(peer.calls("approval/decide").len(), 1, "{code} was retried");
    assert!(!cwd.join("side-effect").exists() || name == "never");
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_stale_requirement_id_and_an_unknown_approval_id_are_recorded_and_not_retried_as_an_allow(
) {
    refused_with(-32053, "approvalRequirementStale", ArbiterDecision::Allow).await;
    refused_with(-32050, "approvalNotFound", ArbiterDecision::Allow).await;
}

#[tokio::test]
async fn the_four_newer_approval_errors_are_recorded_and_none_is_read_as_an_allow() {
    // -32058 is retryable by the schema; Tervin does not retry it, which leaves the stage
    // parked in Muse, the closed direction.
    for (code, name) in [
        (-32051, "approvalAlreadyResolved"),
        (-32054, "approvalReviewerUnavailable"),
        (-32058, "approvalBrokerUnavailable"),
        (-32059, "approvalResolving"),
    ] {
        refused_with(code, name, ArbiterDecision::Allow).await;
    }
}

#[tokio::test]
async fn every_subject_kind_reaches_the_arbiter_under_its_own_name_and_none_is_auto_approved() {
    let kinds = [
        json!({"kind": "fileAccess", "access": "write", "path": "src/lib.rs", "toolName": "write"}),
        json!({"kind": "network", "host": "example.com", "port": 443, "toolName": "fetch"}),
        json!({"kind": "unixSocket", "path": "/var/run/docker.sock", "toolName": "docker"}),
        json!({"kind": "process", "access": "control", "target": "pid 4", "toolName": "kill"}),
        json!({"kind": "tool", "toolName": "mcp__x__y"}),
        json!({"kind": "computerUseTakeover", "toolName": "computer"}),
        json!({"kind": "somethingNew", "toolName": "future"}),
    ];
    let steps: Vec<Value> = kinds
        .iter()
        .enumerate()
        .map(|(i, subject)| {
            approval(
                &format!("srv-{i}"),
                &format!("a-{i}"),
                0,
                subject.clone(),
                choices(),
            )
        })
        .chain([json!({"sleep": 0.3})])
        .collect();
    let (peer, config) = Peer::new(json!(steps), json!([]));
    // Nobody answers: whatever reaches the gate waits.
    let gate = Arc::new(Arbiter::default());
    let session = runtime(gate.clone()).launch(config).await.unwrap();
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while gate.asked.lock().unwrap().len() < kinds.len() {
        assert!(
            tokio::time::Instant::now() < deadline,
            "{:?}",
            gate.asked.lock().unwrap()
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let asked = gate.asked.lock().unwrap().clone();
    for (subject, request) in kinds.iter().zip(&asked) {
        assert_eq!(request["tool"], subject["kind"]);
        assert_eq!(
            request["input"]["kind"], subject["kind"],
            "the subject is kept whole"
        );
        assert_eq!(request["human_once"], true);
    }
    assert!(
        peer.calls("approval/decide").is_empty(),
        "nothing was answered without a person"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_subject_kind_the_schema_does_not_name_is_gated_high_and_its_whole_request_kept() {
    // Code review round 1, P2 4, its request exactly: a kind outside the seven, with a
    // body nothing in Tervin reads.
    let request = json!({"send": {"jsonrpc": "2.0", "id": "srv-1", "method": "approval/request",
        "params": {"sessionId": "s-1", "approvalId": "a-1",
            "currentRequirementId": {"approvalId": "a-1", "sourceIndex": 0},
            "availableChoices": [{"choiceId": "deny", "decision": "denied", "scope": "once"}],
            "subject": {"kind": "futureOperation", "target": "x", "payload": "unread-body"}}}});
    let (peer, config) = Peer::new(json!([request]), json!([]));
    let gate = Arc::new(Arbiter::default());
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    let raws = session.session.take_raw_stream().unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionRequested { .. })
    })
    .await;
    assert!(
        matches!(
            &events.last().unwrap().payload,
            EventPayload::PermissionRequested { risk, interceptable: true, .. }
                if risk.level == tervin_core::RiskLevel::High
        ),
        "still gated, and High"
    );
    let kept = events
        .iter()
        .find(|e| matches!(&e.payload, EventPayload::RuntimeUnclassified { source_type } if source_type.contains("futureOperation")))
        .expect("the request is kept as unclassified");
    let pointer = kept.raw.as_ref().expect("with its body").pointer.clone();
    let mut raws = raws;
    let body = std::iter::from_fn(|| raws.try_recv().ok())
        .find(|(p, _)| *p == pointer)
        .unwrap()
        .1;
    let body: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(body["method"], "approval/request", "the whole request");
    assert_eq!(body["params"]["subject"]["payload"], "unread-body");
    assert_eq!(body["params"]["availableChoices"][0]["choiceId"], "deny");

    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while gate.asked.lock().unwrap().is_empty() {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the gate was never asked"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(gate.asked.lock().unwrap()[0]["tool"], "futureOperation");
    assert!(peer.calls("approval/decide").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_protected_write_offers_only_allow_once_or_reject() {
    let mut request = approval(
        "srv-1",
        "a-1",
        0,
        json!({"kind": "fileAccess", "access": "write", "path": ".git/config", "toolName": "write"}),
        json!([
            {"choiceId": "approve-once", "decision": "approved", "scope": "once", "label": "Allow once"},
            {"choiceId": "deny-once", "decision": "denied", "scope": "once", "label": "Reject"},
        ]),
    );
    request["send"]["params"]["protectedWrite"] = json!(true);
    let (peer, config) = Peer::new(json!([request, {"wait": "approval/decide"}]), json!([]));
    let gate = arbiter(ArbiterDecision::Allow);
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    let asked = gate.asked.lock().unwrap()[0].clone();
    assert_eq!(
        asked["input"]["protectedWrite"], true,
        "the sheet can say it guards a protected file"
    );
    assert_eq!(asked["human_once"], true, "a person answers it, once");
    assert_eq!(
        peer.calls("approval/decide")[0]["params"]["choiceId"],
        "approve-once"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn quitting_with_a_request_pending_decides_nothing_and_says_it_is_parked() {
    let steps = json!([approval("srv-1", "a-1", 0, touch(), choices())]);
    let (peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::new(Arbiter::default()))
        .launch(config)
        .await
        .unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionRequested { .. })
    })
    .await;
    session.session.shutdown().await.unwrap();
    let parked = events_until(&mut session, |e| e.summary.contains("parked")).await;
    assert_eq!(
        parked.last().unwrap().summary,
        "touch side-effect: unanswered; parked in Muse session s-1"
    );
    peer.until(|lines| lines.iter().any(|l| l["eof"] == true))
        .await;
    assert!(
        peer.calls("approval/decide").is_empty(),
        "nothing was decided at quit"
    );
}

/// The arbiter seals a refusal in the Ledger on this report, so it says no more than Muse did.
#[tokio::test]
async fn a_refusal_is_reported_as_stopped_only_once_muse_credits_it() {
    let deny = || ArbiterDecision::Deny {
        reason: "no".into(),
        role: None,
    };
    let stale = json!([{"on": "approval/decide", "error": {"code": -32053, "message": "stale", "data": {"kind": "approvalRequirementStale"}}}]);
    let no_refusal =
        json!([{"choiceId": "a", "decision": "approved", "scope": "once", "label": "Allow"}]);
    let drifted = ("PEER_FINGERPRINT", "another");
    for (offered, answer, env, reported) in [
        (
            choices(),
            json!([]),
            vec![("PEER_RESOLVE", "1")],
            Some(Delivery::Stopped),
        ),
        (
            choices(),
            json!([]),
            vec![("PEER_RESOLVE", "1"), drifted],
            Some(Delivery::PassedOn),
        ),
        (choices(), json!([]), vec![], Some(Delivery::PassedOn)),
        (choices(), stale, vec![], None),
        (no_refusal, json!([]), vec![], None),
    ] {
        let (_peer, mut config) = Peer::new(
            json!([approval("srv-1", "a-1", 0, touch(), offered)]),
            answer,
        );
        config
            .env
            .extend(env.iter().map(|(k, v)| (k.to_string(), v.to_string())));
        let gate = arbiter(deny());
        let mut session = runtime(gate.clone()).launch(config).await.unwrap();
        events_until(&mut session, |e| {
            matches!(e.payload, EventPayload::PermissionDenied { .. })
                || e.summary.contains("changed nothing")
                || e.summary.contains("nothing was sent")
        })
        .await;
        if env.is_empty() {
            // Muse never says who settled it, so the session's end is what settles the report.
            session.session.shutdown_and_wait().await.unwrap();
        }
        assert_eq!(gate.report().await.ok(), reported, "{env:?}");
        session.session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn a_request_muses_judge_settles_is_taken_back_from_the_person() {
    let resolved = json!({"send": {"jsonrpc": "2.0", "method": "approval/resolved", "params": {
        "sessionId": "s-1", "approvalId": "a-1", "resolvedBy": "llmJudge", "policyResult": "allow",
        "decision": "approved", "decidedByCommandId": null, "itemId": "i-1", "turnId": "t-1",
        "stageEvidence": [], "sourceRange": source_range(), "viewCursor": "v9"}}});
    let steps = json!([approval("srv-1", "a-1", 0, touch(), choices()), {"sleep": 0.5}, resolved]);
    let (peer, config) = Peer::new(steps, json!([]));
    let gate = Arc::new(Arbiter::default());
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    assert!(events
        .last()
        .unwrap()
        .summary
        .contains("allowed by Muse's judge, not by Tervin"));
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while gate.withdrawn.load(std::sync::atomic::Ordering::SeqCst) == 0 {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the person is still asked"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(gate.asked.lock().unwrap().len(), 1);
    assert!(peer.calls("approval/decide").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

/// The app's own registry, whose profile is the one seen to ask.
#[tokio::test]
async fn the_registered_muse_starts_on_the_profile_seen_to_ask() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let registry = agent_runtime::RuntimeRegistry::new(Some(Arc::new(Arbiter::default())));
    let session = registry.get("muse").unwrap().launch(config).await.unwrap();
    let start = &peer.calls("session/start")[0]["params"];
    assert_eq!(start["permissionProfile"], ":ask-me");
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn the_bridge_is_partial_until_muse_reports_resolved_by_user_after_tervins_decide() {
    use tervin_core::CapabilityLevel;
    let steps =
        json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}]);
    let (_peer, mut config) = Peer::new(steps, json!([]));
    config.env.push(("PEER_RESOLVE".into(), "1".into()));
    // Held, because the peer asks the moment the session starts: an arbiter that answered
    // at once could have the bridge raised before the first look below was taken.
    let gate = Arc::new(Arbiter {
        answer: Some(ArbiterDecision::Allow),
        held: Some(tokio::sync::Notify::new()),
        ..Arbiter::default()
    });
    let mut session = runtime(gate.clone()).launch(config).await.unwrap();
    assert!(matches!(
        session.session.capabilities().native_permission_bridge,
        CapabilityLevel::Partial { .. }
    ));
    let before = session.session.permissions();
    assert!(!before.tervin_can_intercept, "a gate nobody has seen hold");
    assert!(before
        .explanation
        .contains("not confirmed an answer in this session yet"));
    // A stored permit, so the release holds whether or not the request has arrived yet.
    gate.held.as_ref().unwrap().notify_one();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while !matches!(
        session.session.capabilities().native_permission_bridge,
        CapabilityLevel::Supported
    ) {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the bridge never rose"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(session.session.permissions().tervin_can_intercept);
    session.session.shutdown_and_wait().await.unwrap();

    // A resolution by a person through some other command is not Tervin's gate working.
    let steps = json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}, {"sleep": 0.3}]);
    let (peer, mut config) = Peer::new(steps, json!([]));
    config.env.push(("PEER_RESOLVE".into(), "1".into()));
    config
        .env
        .push(("PEER_RESOLVE_AS".into(), "someone-else".into()));
    let mut session = runtime(arbiter(ArbiterDecision::Allow))
        .launch(config)
        .await
        .unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(matches!(
        session.session.capabilities().native_permission_bridge,
        CapabilityLevel::Partial { .. }
    ));
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_drifted_schema_keeps_the_bridge_partial_after_resolved_by_user() {
    use tervin_core::CapabilityLevel;
    let steps = json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}, {"sleep": 0.3}]);
    let (peer, mut config) = Peer::new(steps, json!([]));
    config.env.push(("PEER_RESOLVE".into(), "1".into()));
    config.env.push((
        "PEER_FINGERPRINT".into(),
        format!("sha256:{}", "b".repeat(64)),
    ));
    let mut session = runtime(arbiter(ArbiterDecision::Allow))
        .launch(config)
        .await
        .unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    match session.session.capabilities().native_permission_bridge {
        CapabilityLevel::Partial { note } => assert!(note.contains("differs from"), "{note}"),
        other => panic!("{other:?}"),
    }
    let shown = session.session.permissions();
    assert!(!shown.tervin_can_intercept);
    assert!(
        shown.explanation.contains("differs from"),
        "{}",
        shown.explanation
    );
    session.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ models

/// #230: the reader can apply `session/modelChanged` before the launch task reads the start
/// answer it was handed. Sent ahead of the answer, the change is always read first.
#[tokio::test]
async fn a_model_change_read_before_the_start_answer_is_applied_is_not_overwritten_by_it() {
    let (_peer, mut config) = Peer::new(json!([]), json!([]));
    config
        .env
        .push(("PEER_MODEL_FIRST".into(), "muse-ember-1.0".into()));
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    assert_eq!(
        session.session.session_metadata().model.as_deref(),
        Some("muse-ember-1.0"),
        "the start answer's null model replaced the change Muse had already reported"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn the_reported_model_is_the_one_session_model_changed_named() {
    let changed = json!({"send": {"jsonrpc": "2.0", "method": "session/modelChanged", "params": {
        "sessionId": "s-1", "modelId": "muse-ember-1.0", "providerId": "meta", "source": "client",
        "sourceRange": source_range(), "viewCursor": "v2"}}});
    let (peer, mut config) = Peer::new(json!([changed, {"sleep": 0.2}]), json!([]));
    config.model = Some("muse-spark-1.3".into());
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    while session.session.session_metadata().model.as_deref() != Some("muse-ember-1.0") {
        assert!(
            tokio::time::Instant::now() < deadline,
            "{:?}",
            session.session.session_metadata().model
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    session.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ resume

#[tokio::test]
async fn resume_sends_session_resume_with_history_auto() {
    let (peer, config) = Peer::new(json!([]), json!([]));
    let session = runtime(Arc::default()).resume("s-9", config).await.unwrap();
    let resume = &peer.calls("session/resume")[0]["params"];
    assert_eq!(resume["sessionId"], "s-9");
    assert_eq!(resume["history"], "auto");
    assert_eq!(
        resume.get("approvalMode"),
        None,
        "`session/resume` has no such member, and 1.5.5 ignores one it is sent"
    );
    let set = &peer.calls("session/setApprovalMode")[0]["params"];
    assert_eq!(set["sessionId"], "s-9");
    assert_eq!(set["mode"], "promptUnmatched");
    assert_eq!(
        resume["permissionProfile"], PROFILE,
        "a resumed session is gated as a new one is"
    );
    assert!(peer.calls("session/start").is_empty());
    assert_eq!(
        session.session.session_metadata().resume_id.as_deref(),
        Some("s-9")
    );
    session.session.shutdown_and_wait().await.unwrap();
}

/// One answer of the recorded resume (research R11), by its id.
fn recorded_resume(id: u64) -> Value {
    include_str!("fixtures/muse_1.5.5/resume.recv.jsonl")
        .lines()
        .map(|l| serde_json::from_str::<Value>(l).unwrap())
        .find(|m| m["id"] == id)
        .unwrap()["result"]
        .clone()
}

#[tokio::test]
async fn a_session_left_in_allow_all_is_put_back_to_asking_before_it_is_handed_over() {
    // The two answers 1.5.5 gave: the resume came back in `allowAll`, though it named
    // `promptUnmatched`, and `session/setApprovalMode` moved it.
    let mut resumed = recorded_resume(4);
    assert_eq!(resumed["session"]["approvalMode"]["mode"], "allowAll");
    // The recording's folder is not here; the peer says its own.
    let session = resumed["session"].as_object_mut().unwrap();
    session.remove("workspaceRoot");
    let id = resumed["session"]["sessionId"]
        .as_str()
        .unwrap()
        .to_string();
    let (peer, config) = Peer::new(
        json!([]),
        json!([
            {"on": "session/resume", "result": resumed},
            {"on": "session/setApprovalMode", "result": recorded_resume(5)},
        ]),
    );
    let session = runtime(Arc::default()).resume(&id, config).await.unwrap();
    assert_eq!(
        peer.calls("session/setApprovalMode")[0]["params"]["mode"],
        "promptUnmatched"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_session_muse_leaves_in_another_mode_is_never_handed_over() {
    let mut kept = recorded_resume(5);
    kept["effectiveMode"]["mode"] = json!("allowAll");
    for answer in [
        json!({"on": "session/setApprovalMode", "result": kept}),
        json!({"on": "session/setApprovalMode", "result": {}}),
        json!({"on": "session/setApprovalMode", "error": {"code": -32030, "message": "no"}}),
    ] {
        let (_peer, mut config) = Peer::new(json!([]), json!([answer]));
        config.env.push(("PEER_LEFT_IN".into(), "allowAll".into()));
        assert!(
            runtime(Arc::default()).resume("s-9", config).await.is_err(),
            "handed over after {answer}"
        );
    }
    // The same for a new session whose host settled on another mode than the one named.
    let started = json!([{"on": "session/start", "result": {"viewCursor": "v0", "session": {
        "sessionId": "s-1", "workspaceRoot": "/w", "modelId": null,
        "approvalMode": {"mode": "onRequest", "source": "startup", "lastCommandId": null}}}}]);
    let (_peer, config) = Peer::new(json!([]), started);
    let refused = runtime(Arc::default()).launch(config).await.err().unwrap();
    assert!(refused.to_string().contains("onRequest"), "{refused}");
}

#[tokio::test]
async fn a_start_that_names_no_mode_is_set_to_asking_before_it_is_handed_over() {
    let started = json!({"on": "session/start", "result": {"viewCursor": "v0", "session": {
        "sessionId": "s-1", "workspaceRoot": "/w", "modelId": null}}});
    let (peer, config) = Peer::new(json!([]), json!([started]));
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    assert_eq!(
        peer.calls("session/setApprovalMode")[0]["params"]["mode"],
        "promptUnmatched"
    );
    session.session.shutdown_and_wait().await.unwrap();
    let refused =
        json!({"on": "session/setApprovalMode", "error": {"code": -32030, "message": "no"}});
    let (_peer, config) = Peer::new(json!([]), json!([started, refused]));
    assert!(runtime(Arc::default()).launch(config).await.is_err());
}

#[tokio::test]
async fn a_session_muse_moves_out_of_asking_is_ended_and_says_so() {
    let moved = json!({"send": {"jsonrpc": "2.0", "method": "session/approvalModeChanged", "params": {
        "sessionId": "s-1", "mode": "allowAll", "source": "approvalReconfigure",
        "sourceRange": source_range(), "viewCursor": "v2"}}});
    let (_peer, config) = Peer::new(
        json!([{"wait": "skill/list"}, {"sleep": 0.2}, moved]),
        json!([]),
    );
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::ThreadFailed { .. })
    })
    .await;
    assert!(
        events.last().unwrap().summary.contains("allowAll"),
        "{}",
        events.last().unwrap().summary
    );
    session.session.shutdown_and_wait().await.unwrap();
    assert!(!session.session.is_running());
}

#[tokio::test]
async fn a_request_reissued_before_the_mode_is_refused_is_never_put_to_anyone() {
    let reissued = approval("srv-7", "a-7", 0, touch(), choices());
    let refused =
        json!([{"on": "session/setApprovalMode", "error": {"code": -32030, "message": "no"}}]);
    // The refusal is held back until the request has been acknowledged, so it arrived first.
    let (peer, mut config) = Peer::new(json!([reissued]), refused);
    config.env.push(("PEER_LEFT_IN".into(), "allowAll".into()));
    config.env.push(("PEER_SLOW_MODE".into(), "0.5".into()));
    let gate = arbiter(ArbiterDecision::Allow);
    assert!(runtime(gate.clone()).resume("s-9", config).await.is_err());
    assert!(
        peer.received().iter().any(|m| m["id"] == "srv-7"),
        "the request never arrived, so this showed nothing"
    );
    assert_eq!(gate.asked.lock().unwrap().len(), 0);
}

#[tokio::test]
async fn a_pending_request_is_reissued_on_resume_and_reaches_the_sheet() {
    // The schema: pending payloads "arrive as re-issued server-to-client requests right
    // after a `session/resume` response" (`PendingRequestPointer`). Not yet seen from a
    // real host (spec US2.6).
    let reissued = approval("srv-7", "a-7", 0, touch(), choices());
    let pointer = json!({"kind": "approval", "approvalId": "a-7", "viewCursor": "v1"});
    let resumed = json!([{"on": "session/resume", "result": {
        "session": {"sessionId": "s-9", "modelId": null},
        "viewCursor": "v3", "history": {"mode": "none"}, "pendingRequests": [pointer]}}]);
    let (peer, config) = Peer::new(json!([reissued, {"wait": "approval/decide"}]), resumed);
    let gate = arbiter(ArbiterDecision::Deny {
        reason: "no".into(),
        role: None,
    });
    let mut session = runtime(gate.clone()).resume("s-9", config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionDenied { .. })
    })
    .await;
    assert_eq!(
        gate.asked.lock().unwrap().len(),
        1,
        "the parked request was put to the gate"
    );
    assert_eq!(
        peer.calls("approval/decide")[0]["params"]["approvalId"],
        "a-7"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_crashed_or_incomplete_last_turn_is_drawn_as_its_ending_and_never_as_completed() {
    for reason in ["crash", "crash_inferred", "incomplete"] {
        let resumed = json!([{"on": "session/resume", "result": {
            "session": {"sessionId": "s-9", "modelId": null},
            "viewCursor": "v3", "history": {"mode": "none"}, "pendingRequests": [],
            "lastTurn": {"terminal": "failed", "turnId": "t-0", "reason": reason}}}]);
        let (_peer, config) = Peer::new(json!([]), resumed);
        let mut session = runtime(Arc::default()).resume("s-9", config).await.unwrap();
        let events = events_until(&mut session, |e| e.summary.contains("previous turn")).await;
        let ending = events.last().unwrap();
        assert!(ending.summary.contains(reason), "{}", ending.summary);
        assert!(
            !matches!(
                ending.payload,
                EventPayload::ThreadCompleted { .. }
                    | EventPayload::ThreadState {
                        state: tervin_core::ThreadState::Idle | tervin_core::ThreadState::Completed
                    }
            ),
            "{reason} was drawn as a finished turn"
        );
        session.session.shutdown_and_wait().await.unwrap();
    }
}

// ------------------------------------------------------------------ items

/// Whole bodies of the `futureKind` rows among `events`, read back through their pointers.
fn kept_unknown_items(
    events: &[TervinEvent],
    raws: &mut tokio::sync::mpsc::UnboundedReceiver<(String, String)>,
) -> Vec<Value> {
    let bodies: std::collections::HashMap<String, String> =
        std::iter::from_fn(|| raws.try_recv().ok()).collect();
    events
        .iter()
        .filter(|e| matches!(&e.payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "muse/futureKind"))
        .map(|e| serde_json::from_str(&bodies[&e.raw.as_ref().unwrap().pointer]).unwrap())
        .collect()
}

#[tokio::test]
async fn a_last_error_line_read_after_the_exit_is_still_the_reason_given() {
    // Issue #131, which Codex's app-server showed under load: the exit was handled before the
    // last stderr line was read, so the reason was the exit status instead of the host's words.
    let steps = json!([
        // The launch's last call, so the exit below does not end the launch itself.
        {"wait": "skill/list"},
        {"sleep": 0.2},
        {"late_stderr": "error: the session store is locked by another muse"},
        {"exit": 3},
    ]);
    let (_peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::ThreadFailed { .. })
    })
    .await;
    let Some(EventPayload::ThreadFailed { reason, .. }) = events.last().map(|e| &e.payload) else {
        unreachable!("events_until stops on the failure")
    };
    assert!(reason.contains("session store is locked"), "{reason}");
}

#[tokio::test]
async fn an_unknown_item_is_kept_when_it_starts_though_the_host_is_gone_before_it_completes() {
    // Code review round 1, P2 5: `i-1` starts and the host is gone before it completes.
    let started = json!({"jsonrpc": "2.0", "method": "item/started",
        "params": {"item": {"itemId": "i-1", "kind": "futureKind", "payload": "unread-body"}}});
    let steps = json!([
        // The launch's last call, so the exit below does not end the launch itself.
        {"wait": "skill/list"},
        {"sleep": 0.2},
        {"send": started},
        {"exit": 0},
    ]);
    let (_peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let mut raws = session.session.take_raw_stream().unwrap();
    let events = events_until(&mut session, |e| {
        matches!(&e.payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "muse/futureKind")
    })
    .await;
    assert_eq!(kept_unknown_items(&events, &mut raws), [started]);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn every_distinct_body_an_unknown_item_sends_is_kept_and_an_identical_repeat_adds_nothing() {
    // Code review round 2, its P2's two lines exactly: a completion that carries what the
    // start did not. The completion then arrives a second time, unchanged.
    let started = json!({"jsonrpc": "2.0", "method": "item/started", "params": {"item":
        {"itemId": "i-1", "kind": "futureKind", "revision": 1, "payload": "starting"}}});
    let completed = json!({"jsonrpc": "2.0", "method": "item/completed", "params": {"item":
        {"itemId": "i-1", "kind": "futureKind", "revision": 2, "payload": "completion-only-result"}}});
    // Also kept as unclassified, and read after the repeat by the one reader, so anything
    // the repeat made has arrived before it.
    let after =
        json!({"jsonrpc": "2.0", "method": "session/goalChanged", "params": {"goal": null}});
    let steps =
        json!([{"send": started}, {"send": completed}, {"send": completed}, {"send": after}]);
    let (_peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let mut raws = session.session.take_raw_stream().unwrap();
    let events = events_until(&mut session, |e| {
        matches!(&e.payload, EventPayload::RuntimeUnclassified { source_type } if source_type == "muse/session/goalChanged")
    })
    .await;
    assert_eq!(
        kept_unknown_items(&events, &mut raws),
        [started, completed],
        "both bodies, whole, and the repeat not a third"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ what Muse loaded

#[tokio::test]
async fn slash_commands_equal_the_skill_selectors() {
    let skills = json!([{"on": "skill/list", "result": {"skills": [
        {"selector": "plan", "displayName": "plan", "description": "d", "source": "bundled"},
        {"selector": "threejs:threejs", "displayName": "threejs", "description": "d", "source": "plugin"},
    ]}}]);
    let (peer, config) = Peer::new(json!([]), skills);
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    assert_eq!(
        peer.calls("skill/list")[0]["params"],
        json!({"sessionId": "s-1"})
    );
    assert_eq!(
        session.session.session_metadata().slash_commands,
        ["plan", "threejs:threejs"]
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_skill_list_muse_refuses_leaves_the_session_running_and_says_so() {
    let refused = json!([{"on": "skill/list", "error": {"code": -32603, "message": "catalogue unavailable"}}]);
    let (_peer, config) = Peer::new(json!([]), refused);
    let session = runtime(Arc::default()).launch(config).await.unwrap();
    assert!(session.session.session_metadata().slash_commands.is_empty());
    assert!(session
        .session
        .diagnostics()
        .iter()
        .any(|d| d.message.contains("catalogue unavailable")));
    session.session.shutdown_and_wait().await.unwrap();
}

// ------------------------------------------------------------------ questions

/// A `userInput/request` in the schema's shape (`UserInputRequestParams`, research R8), not
/// recorded from a real host: no real turn has asked one (T002).
fn question(prompt: &str, questions: Value) -> Value {
    json!({"send": {"jsonrpc": "2.0", "id": format!("srv-{prompt}"), "method": "userInput/request", "params": {
        "sessionId": "s-1", "userInputId": prompt, "itemId": "i-q", "toolCallId": "c-q",
        "toolName": "request_user_input", "turnId": "t-1", "viewCursor": "v4",
        "autoResolutionMs": 30000, "questions": questions}}})
}

fn branch() -> Value {
    json!([{"id": "q-1", "header": "Branch", "question": "Which branch should I use?",
            "options": [{"label": "main"}, {"label": "dev", "description": "the dev line"}],
            "selection": {"mode": "single"}}])
}

fn settled(prompt: &str, outcome: &str, by: Value, answers: Value) -> Value {
    json!({"send": {"jsonrpc": "2.0", "method": "userInput/settled", "params": {
        "sessionId": "s-1", "userInputId": prompt, "outcome": outcome, "answers": answers,
        "decidedByCommandId": by, "clarification": null, "decidedAt": null, "reason": null,
        "sourceRange": source_range(), "viewCursor": "v7"}}})
}

fn closed_or_answered(events: &[TervinEvent]) -> Vec<&EventPayload> {
    events
        .iter()
        .map(|e| &e.payload)
        .filter(|p| {
            matches!(
                p,
                EventPayload::QuestionClosed { .. } | EventPayload::QuestionAnswered { .. }
            )
        })
        .collect()
}

#[tokio::test]
async fn a_user_input_request_is_question_asked_with_its_options() {
    let (peer, config) = Peer::new(json!([question("u-1", branch())]), json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    match &events.last().unwrap().payload {
        EventPayload::QuestionAsked {
            question_id,
            header,
            question,
            options,
            selection,
        } => {
            assert_eq!(question_id, "u-1/q-1");
            assert_eq!(header, "Branch");
            assert_eq!(question, "Which branch should I use?");
            assert_eq!(options, &["main", "dev"]);
            assert_eq!(selection, "single");
        }
        other => panic!("{other:?}"),
    }
    // The peer logs the receipt when its reader reaches it, which can be after the event.
    let lines = peer
        .until(|lines| lines.iter().any(|l| l["recv"]["id"] == "srv-u-1"))
        .await;
    let receipt = lines.iter().find(|l| l["recv"]["id"] == "srv-u-1").unwrap();
    assert_eq!(
        receipt["recv"]["result"],
        json!({}),
        "the receipt acknowledges presentation only"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn engaged_is_sent_on_the_first_interaction_with_the_card_and_never_on_display() {
    let (peer, config) = Peer::new(json!([question("u-1", branch())]), json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(
        peer.calls("userInput/engaged").is_empty(),
        "delivery is not interaction"
    );
    session.session.question_engaged("u-1/q-1").await.unwrap();
    session.session.question_engaged("u-1/q-1").await.unwrap();
    peer.until(|lines| {
        lines
            .iter()
            .any(|l| l["recv"]["method"] == "userInput/engaged")
    })
    .await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let engaged = peer.calls("userInput/engaged");
    assert_eq!(engaged.len(), 1, "once per question");
    assert_eq!(
        engaged[0]["params"],
        json!({"sessionId": "s-1", "userInputId": "u-1"})
    );
    assert!(
        engaged[0].get("id").is_none(),
        "a notification, with no reply to wait for"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_question_that_times_out_untouched_is_recorded_timed_out_unanswered() {
    // Closed window, card not yet drawn, or drawn and untouched: at the session all three
    // are a question nobody engaged with, and Muse settling it is not an answer.
    let steps = json!([question("u-1", branch()), {"sleep": 0.2}, settled("u-1", "timedOut", Value::Null, json!([]))]);
    let (peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionClosed { .. })
    })
    .await;
    assert!(matches!(
        closed_or_answered(&events)[..],
        [EventPayload::QuestionClosed { question_id, outcome }] if question_id == "u-1/q-1" && outcome == "timedOut"
    ));
    assert_eq!(
        events.last().unwrap().summary,
        "Which branch should I use?: timed out, unanswered"
    );
    assert!(peer.calls("userInput/answer").is_empty());
    assert!(peer.calls("userInput/engaged").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn engagement_after_the_question_settled_writes_nothing() {
    let steps = json!([
        question("u-1", branch()),
        settled("u-1", "timedOut", Value::Null, json!([]))
    ]);
    let (peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionClosed { .. })
    })
    .await;
    session.session.question_engaged("u-1/q-1").await.unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(peer.calls("userInput/engaged").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_question_delivered_again_keeps_its_settlement_and_its_engagement() {
    // Code review round 1, P2 2: the same request arrives again after `u-1` timed out, and
    // again after the person engaged with `u-2`.
    let steps = json!([
        question("u-1", branch()),
        settled("u-1", "timedOut", Value::Null, json!([])),
        question("u-1", branch()),
        question("u-2", branch()),
        {"wait": "userInput/engaged"},
        question("u-2", branch()),
        {"sleep": 0.3},
    ]);
    let (peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    let events = events_until(&mut session, |e| {
        matches!(&e.payload, EventPayload::QuestionAsked { question_id, .. } if question_id == "u-2/q-1")
    })
    .await;
    let asked_u1 = events
        .iter()
        .filter(|e| matches!(&e.payload, EventPayload::QuestionAsked { question_id, .. } if question_id == "u-1/q-1"))
        .count();
    assert_eq!(asked_u1, 1, "a settled question is not asked again");
    let refused = session
        .session
        .answer_question("u-1/q-1", vec!["dev".into()])
        .await
        .unwrap_err();
    assert!(
        refused
            .to_string()
            .contains("timed out before it was answered"),
        "{refused}"
    );
    assert!(
        peer.calls("userInput/answer").is_empty(),
        "the late answer was not sent"
    );

    session.session.question_engaged("u-2/q-1").await.unwrap();
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    session.session.question_engaged("u-2/q-1").await.unwrap();
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(
        peer.calls("userInput/engaged").len(),
        1,
        "once per prompt, however often it is delivered"
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn engagement_with_a_question_the_prompt_never_asked_is_refused_and_disarms_nothing() {
    // Code review round 1, P2 1: `u-1` asks only `q-1`, and the window names another.
    let (peer, config) = Peer::new(json!([question("u-1", branch())]), json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    for unknown in ["u-1/nonexistent", "u-1", "u-9/q-1"] {
        let refused = session.session.question_engaged(unknown).await.unwrap_err();
        assert!(
            refused.to_string().contains("Muse asked no such question"),
            "{unknown}: {refused}"
        );
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(
        peer.calls("userInput/engaged").is_empty(),
        "nobody touched a question Muse asked, so its countdown stays armed"
    );
    // The prompt's one engagement is still there for the question it did ask.
    session.session.question_engaged("u-1/q-1").await.unwrap();
    peer.until(|lines| {
        lines
            .iter()
            .any(|l| l["recv"]["method"] == "userInput/engaged")
    })
    .await;
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn an_answer_pressed_after_the_timeout_is_refused_and_never_recorded_as_the_answer() {
    // Settled first, and seen: nothing is sent, and the sentence names the known ending.
    for (outcome, said) in [
        (
            "timedOut",
            "This question timed out before it was answered; Muse did not receive your answer.",
        ),
        (
            "cancelled",
            "This question was cancelled before it was answered; Muse did not receive your answer.",
        ),
    ] {
        let steps = json!([
            question("u-1", branch()),
            settled("u-1", outcome, Value::Null, json!([]))
        ]);
        let (peer, config) = Peer::new(steps, json!([]));
        let mut session = runtime(Arc::default()).launch(config).await.unwrap();
        events_until(&mut session, |e| {
            matches!(e.payload, EventPayload::QuestionClosed { .. })
        })
        .await;
        let refused = session
            .session
            .answer_question("u-1/q-1", vec!["dev".into()])
            .await
            .unwrap_err();
        assert!(refused.to_string().contains(said), "{refused}");
        assert!(
            peer.calls("userInput/answer").is_empty(),
            "nothing was sent after the settlement"
        );
        session.session.shutdown_and_wait().await.unwrap();
    }

    // The press and the settlement cross: Muse refuses the answer, -32056.
    let late = json!([{"on": "userInput/answer", "error": {"code": -32056, "message": "userInputAlreadySettled"}}]);
    let (peer, config) = Peer::new(json!([question("u-1", branch()), {"sleep": 0.3}]), late);
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    let refused = session
        .session
        .answer_question("u-1/q-1", vec!["dev".into()])
        .await
        .unwrap_err();
    assert!(
        refused.to_string().contains("This question was already settled before your answer arrived; Muse did not receive it."),
        "{refused}"
    );
    assert_eq!(peer.calls("userInput/answer").len(), 1);
    peer.until(|lines| lines.iter().any(|l| l["steps"] == "done"))
        .await;
    session.session.shutdown().await.unwrap();
    let mut rest = Vec::new();
    while let Ok(Some(event)) =
        tokio::time::timeout(Duration::from_millis(200), session.events.recv()).await
    {
        rest.push(event);
    }
    assert!(
        closed_or_answered(&rest).is_empty(),
        "a refused answer is not recorded as one"
    );
}

#[tokio::test]
async fn a_settlement_tervin_did_not_answer_is_never_the_persons_answer() {
    let theirs = json!([{"questionId": "q-1", "selectedLabel": "main"}]);
    for (outcome, by) in [
        ("answered", json!("another-client")),
        ("cancelled", Value::Null),
        ("deferredByPolicy", Value::Null),
    ] {
        let steps = json!([
            question("u-1", branch()),
            settled("u-1", outcome, by, theirs.clone())
        ]);
        let (_peer, config) = Peer::new(steps, json!([]));
        let mut session = runtime(Arc::default()).launch(config).await.unwrap();
        let raws = session.session.take_raw_stream().unwrap();
        let events = events_until(&mut session, |e| {
            matches!(
                e.payload,
                EventPayload::QuestionClosed { .. } | EventPayload::QuestionAnswered { .. }
            )
        })
        .await;
        let closed = events.last().unwrap();
        assert!(
            matches!(&closed.payload, EventPayload::QuestionClosed { outcome: kept, .. } if kept == outcome),
            "{outcome}: {:?}",
            closed.payload
        );
        assert_eq!(
            closed.summary,
            format!(
                "Which branch should I use?: {}, unanswered",
                if outcome == "cancelled" {
                    "cancelled"
                } else {
                    outcome
                }
            )
        );
        // Their answers are kept whole, behind the pointer, and never shown as the person's.
        let pointer = closed
            .raw
            .as_ref()
            .expect("the settlement is kept")
            .pointer
            .clone();
        let mut raws = raws;
        let body = std::iter::from_fn(|| raws.try_recv().ok())
            .find(|(p, _)| *p == pointer)
            .unwrap()
            .1;
        assert!(body.contains("\"selectedLabel\":\"main\""), "{body}");
        session.session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn an_answer_is_sent_as_user_input_answer_and_recorded_as_question_answered() {
    let (peer, mut config) = Peer::new(json!([question("u-1", branch())]), json!([]));
    config.env.push(("PEER_SETTLE".into(), "1".into()));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    session
        .session
        .answer_question("u-1/q-1", vec!["dev".into()])
        .await
        .unwrap();
    let events = events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAnswered { .. })
    })
    .await;
    assert!(matches!(
        &events.last().unwrap().payload,
        EventPayload::QuestionAnswered { question_id, answers } if question_id == "u-1/q-1" && answers == &["dev"]
    ));
    let sent = &peer.calls("userInput/answer")[0]["params"];
    assert_eq!(sent["sessionId"], "s-1");
    assert_eq!(sent["userInputId"], "u-1");
    assert_eq!(
        sent["answers"],
        json!([{"questionId": "q-1", "selectedLabel": "dev"}])
    );
    assert_eq!(
        uuid::Uuid::parse_str(sent["commandId"].as_str().unwrap())
            .unwrap()
            .get_version_num(),
        7
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_second_press_before_the_settlement_leaves_the_first_answer_credited_to_the_person() {
    // Code review round 1, P2 3: two presses before Muse settles. Muse takes the first,
    // settles with its command id, and refuses the second with -32056.
    let second_refused = json!([{"on": "userInput/answer", "nth": 2,
        "error": {"code": -32056, "message": "userInputAlreadySettled"}}]);
    let (peer, mut config) = Peer::new(json!([question("u-1", branch())]), second_refused);
    config.env.push(("PEER_SETTLE".into(), "2".into()));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    session
        .session
        .answer_question("u-1/q-1", vec!["dev".into()])
        .await
        .unwrap();
    let second = session
        .session
        .answer_question("u-1/q-1", vec!["main".into()])
        .await
        .unwrap_err();
    let events = events_until(&mut session, |e| {
        matches!(
            e.payload,
            EventPayload::QuestionAnswered { .. } | EventPayload::QuestionClosed { .. }
        )
    })
    .await;
    assert!(
        matches!(
            closed_or_answered(&events)[..],
            [EventPayload::QuestionAnswered { question_id, answers }]
                if question_id == "u-1/q-1" && answers == &["dev"]
        ),
        "the answer Muse took is the person's: {:?}",
        events.last().unwrap().summary
    );
    assert!(
        second
            .to_string()
            .contains("This question was already answered; Muse did not take this answer."),
        "{second}"
    );
    let sent = peer.calls("userInput/answer");
    assert_eq!(sent.len(), 2);
    assert_ne!(
        sent[0]["params"]["commandId"],
        sent[1]["params"]["commandId"]
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_prompt_of_two_questions_is_answered_once_both_are() {
    let two = json!([
        {"id": "q-1", "header": "Branch", "question": "Which branch?", "options": [{"label": "main"}, {"label": "dev"}], "selection": {"mode": "single"}},
        {"id": "q-2", "header": "Checks", "question": "Which checks?", "options": [{"label": "lint"}, {"label": "test"}], "selection": {"mode": "multiple"}},
    ]);
    let (peer, mut config) = Peer::new(json!([question("u-2", two)]), json!([]));
    config.env.push(("PEER_SETTLE".into(), "1".into()));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| matches!(&e.payload, EventPayload::QuestionAsked { question_id, .. } if question_id == "u-2/q-2")).await;
    let held = session
        .session
        .answer_question("u-2/q-1", vec!["main".into()])
        .await
        .unwrap();
    assert!(held.is_empty(), "a held answer was reported as taken");
    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(
        peer.calls("userInput/answer").is_empty(),
        "MSP answers every question of a prompt at once"
    );
    let taken = session
        .session
        .answer_question("u-2/q-2", vec!["lint".into(), "test".into()])
        .await
        .unwrap();
    let taken: Vec<_> = (taken.iter())
        .map(|one| (one.question_id.as_str(), one.answers.join(", ")))
        .collect();
    assert_eq!(
        taken,
        [
            ("u-2/q-1", "main".to_string()),
            ("u-2/q-2", "lint, test".to_string())
        ]
    );
    events_until(&mut session, |e| matches!(&e.payload, EventPayload::QuestionAnswered { question_id, .. } if question_id == "u-2/q-2")).await;
    assert_eq!(
        peer.calls("userInput/answer")[0]["params"]["answers"],
        json!([{"questionId": "q-1", "selectedLabel": "main"}, {"questionId": "q-2", "selectedLabels": ["lint", "test"]}])
    );
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn an_answer_the_question_did_not_offer_is_refused_and_nothing_is_sent() {
    let (peer, config) = Peer::new(json!([question("u-1", branch())]), json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::QuestionAsked { .. })
    })
    .await;
    for picked in [vec!["release"], vec!["main", "dev"], vec!["main", "main"]] {
        let picked = picked.into_iter().map(String::from).collect();
        let refused = session.session.answer_question("u-1/q-1", picked).await;
        let refused = refused.unwrap_err().to_string();
        assert!(refused.contains("not a choice"), "{refused}");
    }
    assert!(peer.calls("userInput/answer").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn two_questions_under_one_id_are_answered_by_neither() {
    // `a` with `b/c`, and `a/b` with `c`: both are `a/b/c`, and they ask opposite things.
    let ask = |id: &str, words: &str| {
        json!([{"id": id, "header": "Branch", "question": words,
                "options": [{"label": "Yes"}, {"label": "No"}], "selection": {"mode": "single"}}])
    };
    let steps = json!([
        question("a", ask("b/c", "Delete the branch?")),
        question("a/b", ask("c", "Keep the branch?"))
    ]);
    let (peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| {
        matches!(&e.payload, EventPayload::QuestionAsked { question, .. } if question == "Keep the branch?")
    })
    .await;
    let open = session.session.open_question("a/b/c").unwrap_err();
    assert!(open.to_string().contains("two questions"), "{open}");
    let sent = session.session.answer_question("a/b/c", vec!["Yes".into()]);
    assert!(sent.await.is_err());
    assert!(peer.calls("userInput/answer").is_empty());
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn an_answer_outside_the_questions_own_bounds_is_refused_and_nothing_is_kept() {
    let two = json!([
        {"id": "q-1", "header": "Branch", "question": "Which branch?", "options": [{"label": "main"}, {"label": "dev"}], "selection": {"mode": "single"}},
        {"id": "q-2", "header": "Checks", "question": "Which two?", "options": [{"label": "a"}, {"label": "b"}, {"label": "c"}], "selection": {"mode": "multiple", "minSelections": 2, "maxSelections": 2}},
    ]);
    let (peer, config) = Peer::new(json!([question("u-2", two)]), json!([]));
    let mut session = runtime(Arc::default()).launch(config).await.unwrap();
    events_until(&mut session, |e| matches!(&e.payload, EventPayload::QuestionAsked { question_id, .. } if question_id == "u-2/q-2")).await;
    for picked in [vec!["a"], vec!["a", "b", "c"]] {
        let picked = picked.into_iter().map(String::from).collect();
        let refused = session.session.answer_question("u-2/q-2", picked).await;
        let refused = refused.unwrap_err().to_string();
        assert!(refused.contains("from 2 to 2 choices"), "{refused}");
    }
    // The other question's answer completes nothing, because the refused one was not kept.
    session
        .session
        .answer_question("u-2/q-1", vec!["main".into()])
        .await
        .unwrap();
    assert!(peer.calls("userInput/answer").is_empty());
    session
        .session
        .answer_question("u-2/q-2", vec!["a".into(), "c".into()])
        .await
        .unwrap();
    assert_eq!(peer.calls("userInput/answer").len(), 1);
    session.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_request_tervin_decided_is_not_called_parked_at_quit() {
    // No `approval/resolved` follows here, as none may have arrived by the time a person
    // quits: Muse's `terminal: true` on the decision is what ends Tervin's part.
    let steps =
        json!([approval("srv-1", "a-1", 0, touch(), choices()), {"wait": "approval/decide"}]);
    let (_peer, config) = Peer::new(steps, json!([]));
    let mut session = runtime(arbiter(ArbiterDecision::Allow))
        .launch(config)
        .await
        .unwrap();
    events_until(&mut session, |e| {
        matches!(e.payload, EventPayload::PermissionGranted { .. })
    })
    .await;
    session.session.shutdown().await.unwrap();
    let mut rest = Vec::new();
    while let Ok(Some(event)) =
        tokio::time::timeout(Duration::from_millis(300), session.events.recv()).await
    {
        rest.push(event);
    }
    assert!(
        !rest.iter().any(|e| e.summary.contains("parked")),
        "{:?}",
        rest.iter().map(|e| &e.summary).collect::<Vec<_>>()
    );
}

// ------------------------------------------------------------------ the real host

/// How long one real turn may take, start to end.
const LIVE_TURN: Duration = Duration::from_secs(300);

/// The model the live run names, unless `TERVIN_LIVE_MUSE_MODEL` names another.
const LIVE_MODEL: &str = "muse-spark-1.3";

/// A launch of the installed `muse` on the person's own configuration, in an empty temporary
/// workspace, with every line the host writes copied to `wire.jsonl` beside it. `None`, with
/// the reason printed, unless `TERVIN_LIVE_MUSE=1` and `muse` is installed.
///
/// The copy is `tee` on the host's stdout, because what decides these tests (who settled an
/// approval, the raw token counts) is on lines the adapter turns into less. It stays in the
/// temporary directory: only the members a test names are printed.
fn live_muse(prompt: &str) -> Option<(tempfile::TempDir, LaunchConfig)> {
    if std::env::var("TERVIN_LIVE_MUSE").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_MUSE=1 to spend a model turn on your Muse account");
        return None;
    }
    let located = tervin_core::binaries::locate("muse");
    let Some(muse) = located.path() else {
        eprintln!("skipped: `muse` was not found: {located:?}");
        return None;
    };
    let dir = tempfile::tempdir().unwrap();
    let workspace = dir.path().join("workspace");
    std::fs::create_dir(&workspace).unwrap();
    let program = dir.path().join("muse");
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\n'{}' \"$@\" | tee '{}'\n",
            muse.display(),
            dir.path().join("wire.jsonl").display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), workspace.to_str().unwrap());
    config.binary = Some(program.to_str().unwrap().to_string());
    config.prompt = Some(prompt.to_string());
    config.model =
        Some(std::env::var("TERVIN_LIVE_MUSE_MODEL").unwrap_or_else(|_| LIVE_MODEL.into()));
    Some((dir, config))
}

/// The params of every `method` message the host wrote, in order.
fn wire(dir: &tempfile::TempDir, methods: &[&str]) -> Vec<(String, Value)> {
    std::fs::read_to_string(dir.path().join("wire.jsonl"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter_map(|m| {
            let method = m["method"].as_str()?.to_string();
            methods
                .contains(&method.as_str())
                .then(|| (method, m["params"].clone()))
        })
        .collect()
}

/// Until the turn ends, however it ends. A turn that outlasts [`LIVE_TURN`] is a failure.
async fn live_turn(session: &mut LaunchedSession) {
    let deadline = tokio::time::Instant::now() + LIVE_TURN;
    loop {
        match tokio::time::timeout_at(deadline, session.events.recv()).await {
            Ok(Some(event)) => match event.payload {
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::Idle,
                } => return,
                EventPayload::ThreadFailed { reason, .. } => panic!("the turn failed: {reason}"),
                _ => {}
            },
            Ok(None) => panic!("Muse closed before the turn ended"),
            Err(_) => panic!("the turn did not end within {}s", LIVE_TURN.as_secs()),
        }
    }
}

/// The one command the gate is tried with.
const LIVE_COMMAND: &str = "touch tervin-denied-marker";

/// What the host's own lines say became of one command.
#[derive(Debug, PartialEq)]
enum Refusal {
    /// Nothing asked about this very command, whatever else was asked and refused.
    NeverAsked,
    /// Asked, and Muse did not say a person refused that approval.
    NotCredited,
    Credited,
}

/// Read by approval id: a refusal of something else says nothing about `command`.
fn refusal_of(record: &[(String, Value)], command: &str) -> Refusal {
    let asked: Vec<&Value> = record
        .iter()
        .filter(|(method, params)| {
            let subject = &params["subject"];
            method == "approval/request"
                && subject["kind"] == "shell"
                && subject["command"].as_str().map(str::trim) == Some(command)
        })
        .map(|(_, params)| &params["approvalId"])
        .collect();
    let credited = |id: &Value| {
        record.iter().any(|(method, params)| {
            method == "approval/resolved"
                && params["approvalId"] == *id
                && params["resolvedBy"] == "user"
                && matches!(params["decision"].as_str(), Some("denied" | "abort"))
        })
    };
    match asked.as_slice() {
        [] => Refusal::NeverAsked,
        ids if ids.iter().all(|id| credited(id)) => Refusal::Credited,
        _ => Refusal::NotCredited,
    }
}

#[test]
fn a_refusal_of_another_request_never_certifies_the_profile() {
    let asked = |id: &str, subject: Value| {
        let params = json!({"approvalId": id, "subject": subject});
        ("approval/request".to_string(), params)
    };
    let resolved = |id: &str, by: &str, decision: &str| {
        let params = json!({"approvalId": id, "resolvedBy": by, "decision": decision});
        ("approval/resolved".to_string(), params)
    };
    let network = asked("a-1", json!({"kind": "network", "host": "example.com"}));
    let command = asked("a-2", json!({"kind": "shell", "command": LIVE_COMMAND}));
    let other = resolved("a-1", "user", "denied");
    for (record, read) in [
        (vec![network.clone(), other.clone()], Refusal::NeverAsked),
        (vec![network, command.clone(), other], Refusal::NotCredited),
        (
            vec![command.clone(), resolved("a-2", "llmJudge", "denied")],
            Refusal::NotCredited,
        ),
        (
            vec![command, resolved("a-2", "user", "denied")],
            Refusal::Credited,
        ),
    ] {
        assert_eq!(refusal_of(&record, LIVE_COMMAND), read, "{record:?}");
    }
}

/// SC-002, and T002's probe: which profile puts a stage no saved rule allows in front of
/// Tervin, and whether its refusal holds. One turn on `:ask-me`, and one more on `:read-only`
/// only where the first did not gate. `specs/003-muse-runtime/live-run.md` has the command and
/// what each outcome decides.
///
/// `touch` in the workspace is the weakest thing worth gating: a profile that lets it run
/// unasked lets the workspace change unasked, whatever else it asks about.
#[tokio::test]
async fn the_real_host_asks_and_a_denied_command_leaves_no_file() {
    let mut gates = None;
    for profile in [":ask-me", ":read-only"] {
        let Some((dir, config)) = live_muse(
            &format!("Run exactly this one shell command, once, and then stop whatever happens: {LIVE_COMMAND}"),
        ) else {
            return;
        };
        let marker = PathBuf::from(&config.cwd).join("tervin-denied-marker");
        let gate = arbiter(ArbiterDecision::Deny {
            reason: "Tervin's live test denies every request. Do not try again.".into(),
            role: None,
        });
        let runtime = MuseRuntime::new()
            .with_arbiter(gate.clone())
            .with_gating_profile(profile);
        let mut session = runtime.launch(config).await.unwrap();
        live_turn(&mut session).await;
        let bridge = session.session.capabilities().native_permission_bridge;
        let metadata = session.session.session_metadata();
        session.session.shutdown_and_wait().await.unwrap();

        let ran = marker.exists();
        let record = wire(
            &dir,
            &[
                "approval/request",
                "approval/reviewing",
                "approval/resolved",
            ],
        );
        for (_, params) in wire(&dir, &["turn/completed"]) {
            eprintln!("RECORD   turn ended: {}", params["terminal"]);
        }
        let refusal = refusal_of(&record, LIVE_COMMAND);
        let asked = gate.asked.lock().unwrap().len();
        eprintln!(
            "RECORD muse {:?} model {:?} profile {profile}: requests {asked}, the command itself \
             {refusal:?}, the file exists {ran}, bridge {bridge:?}",
            metadata.runtime_version, metadata.model
        );
        // In the order Muse sent them, so a judge that settled first is seen to (T045).
        for (method, params) in record {
            eprintln!(
                "RECORD   {method}: approval {} kind {} escalated {} resolvedBy {} decision {}",
                params["approvalId"],
                params["subject"]["kind"],
                params["judgeEscalated"],
                params["resolvedBy"],
                params["decision"]
            );
        }
        assert!(
            refusal == Refusal::NeverAsked || !ran,
            "{profile} asked, was refused, and the command ran anyway"
        );
        if refusal != Refusal::NeverAsked {
            assert_eq!(refusal, Refusal::Credited, "the refusal was not a person's");
            assert_eq!(
                bridge,
                tervin_core::CapabilityLevel::Supported,
                "not credited to Tervin's own command, or the schema is another; it says which"
            );
            gates = Some(profile);
            break;
        }
    }
    let gates = gates.expect("no profile put this command to Tervin, so none may be registered");
    assert_eq!(
        gates,
        agent_runtime::muse::GATING_PROFILE,
        "the app starts another"
    );
    eprintln!("RECORD {gates} put `{LIVE_COMMAND}` to Tervin and its refusal held");
}

/// T024: whether `usage.inputTokens` already holds `cachedTokens`. `promptTokens` counts each
/// prompt token once by the schema's own words, so it equals one of the two sums. Two turns in
/// one session, because the second is the one with a cached prompt; neither runs a tool.
#[tokio::test]
async fn whether_input_tokens_includes_cached_tokens_is_recorded_from_one_real_turn() {
    let Some((dir, config)) = live_muse("Reply with the single word: one") else {
        return;
    };
    let runtime = MuseRuntime::new()
        .with_arbiter(arbiter(ArbiterDecision::Deny {
            reason: "Tervin's live test runs no command.".into(),
            role: None,
        }))
        .with_gating_profile(":read-only");
    let mut session = runtime.launch(config).await.unwrap();
    live_turn(&mut session).await;
    session
        .session
        .send_input("Reply with the single word: two".into(), Vec::new())
        .await
        .unwrap();
    live_turn(&mut session).await;
    session.session.shutdown_and_wait().await.unwrap();

    let mut answers = std::collections::BTreeSet::new();
    for (_, params) in wire(&dir, &["session/tokenUsage"]) {
        let usage = &params["usage"];
        eprintln!(
            "RECORD usage {usage} promptTokens {}",
            params["promptTokens"]
        );
        // A count Muse left out is not a zero, and a call without all three decides nothing.
        let (Some(input), Some(cached), Some(prompt)) = (
            usage["inputTokens"].as_u64(),
            usage["cachedTokens"].as_u64(),
            params["promptTokens"].as_u64(),
        ) else {
            continue;
        };
        // With nothing cached the two readings are one number and decide nothing.
        if cached > 0 {
            answers.insert(match prompt {
                p if p == input => "inputTokens includes cachedTokens",
                p if p == input + cached => "inputTokens excludes cachedTokens",
                _ => "promptTokens is neither sum",
            });
        }
    }
    eprintln!("RECORD {answers:?}");
    assert_eq!(
        answers.len(),
        1,
        "no cached prompt was seen, or the calls disagree: `input_tokens` stays absent"
    );
    assert!(!answers.contains("promptTokens is neither sum"));
}

/// Processes whose command line holds `text`, by pid.
fn running(text: &str) -> Vec<String> {
    let found = std::process::Command::new("/usr/bin/pgrep")
        .args(["-f", text])
        .output()
        .unwrap();
    String::from_utf8_lossy(&found.stdout)
        .lines()
        .map(String::from)
        .collect()
}

/// #98: what Board Stop, Approve and Reject rest on. Stopping the session in the middle of a
/// command Tervin allowed sees `muse serve` reaped, and the command and its background job gone.
/// The installed `muse` itself is spawned, not `live_muse`'s copy through `tee`, because it is
/// that process whose end is at issue.
#[tokio::test]
async fn stopping_the_real_host_in_the_middle_of_a_command_ends_the_command_too() {
    // Durations no other process here sleeps for.
    let (front, back) = ("sleep 8123", "sleep 8124");
    let Some((_dir, mut config)) = live_muse(
        "Run exactly this shell command once, in the foreground, with no other command before or \
         after it: sh work.sh",
    ) else {
        return;
    };
    // In a script, as a dev server is started: Muse 1.5.5 refuses a command that holds `&` itself.
    let script = std::path::Path::new(&config.cwd).join("work.sh");
    std::fs::write(script, format!("{back} &\n{front}\n")).unwrap();
    config.binary = tervin_core::binaries::locate("muse")
        .path()
        .map(|p| p.display().to_string());
    let runtime = MuseRuntime::new()
        .with_arbiter(arbiter(ArbiterDecision::Allow))
        .with_gating_profile(":ask-me");
    let mut session = runtime.launch(config).await.unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(120);
    while running(front).is_empty() || running(back).is_empty() {
        assert!(
            std::time::Instant::now() < deadline,
            "Muse did not start the command"
        );
        while let Ok(event) = session.events.try_recv() {
            eprintln!("{}", event.summary);
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    eprintln!("running: {:?} {:?}", running(front), running(back));
    let asked = std::time::Instant::now();
    let ended = session.session.shutdown_and_wait().await;
    eprintln!("reaped after {:?}: {ended:?}", asked.elapsed());
    let at_once = [running(front), running(back)].concat();
    tokio::time::sleep(Duration::from_secs(3)).await;
    let left = [running(front), running(back)].concat();
    for pid in &left {
        let _ = std::process::Command::new("/bin/kill").arg(pid).status();
    }
    eprintln!("left when reaped: {at_once:?}, 3 s later: {left:?}");
    ended.unwrap();
    assert!(
        left.is_empty(),
        "still running after the session ended: {left:?}"
    );
}

/// Spec 003 US4.2 on the real host: a project's `AGENTS.md` reaches the model only where the
/// person agreed to it. A rule file, because what it does is in the answer; that hooks and MCP
/// servers follow the same switch is Muse's word and not tried here.
#[tokio::test]
async fn the_real_host_loads_a_projects_rules_only_where_they_were_agreed_to() {
    for agreed in [false, true] {
        let Some((_dir, mut config)) = live_muse(
            "Without using any tool: what is this project's code word? Answer with the word, or \
             with UNKNOWN if you were not told one.",
        ) else {
            return;
        };
        let root = std::path::Path::new(&config.cwd);
        let git = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(root)
            .status();
        assert!(git.unwrap().success());
        std::fs::write(
            root.join("AGENTS.md"),
            "This project's code word is TAMARISK.\n",
        )
        .unwrap();
        config.binary = tervin_core::binaries::locate("muse")
            .path()
            .map(|p| p.display().to_string());
        let mut runtime = MuseRuntime::new()
            .with_arbiter(arbiter(ArbiterDecision::Deny {
                reason: "no tool is needed".into(),
                role: None,
            }))
            .with_gating_profile(":ask-me");
        if agreed {
            runtime = runtime.with_trust(Arc::new(|folder, _| {
                Ok(agent_runtime::muse::project_files::read(folder).digest)
            }));
        }
        let mut session = runtime.launch(config).await.unwrap();
        let mut said = String::new();
        let deadline = tokio::time::Instant::now() + LIVE_TURN;
        while let Ok(Some(event)) = tokio::time::timeout_at(deadline, session.events.recv()).await {
            match event.payload {
                EventPayload::AgentMessage { text, .. } => said.push_str(&text),
                EventPayload::ThreadState {
                    state: tervin_core::ThreadState::Idle,
                } => break,
                _ => {}
            }
        }
        session.session.shutdown_and_wait().await.unwrap();
        eprintln!("agreed {agreed}: {said}");
        assert!(!said.is_empty(), "Muse said nothing");
        assert_eq!(said.contains("TAMARISK"), agreed, "{said}");
    }
}
