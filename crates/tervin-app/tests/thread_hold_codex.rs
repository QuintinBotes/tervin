//! A Codex app-server that is handed over by one Tervin and gone on with by another (issue
//! #911, spec 056 T004): the real holder, the real adapter, and the scripted app-server that
//! `agent-runtime`'s own tests drive. No real Codex is started.

#![cfg(target_os = "macos")]

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_runtime::codex::CodexRuntime;
use agent_runtime::hold::{self, Hold, Now};
use agent_runtime::runtime::{
    AgentRuntime, AgentSession, ArbiterDecision, ArbiterRequest, FormAsker, FormReply, FormRequest,
    LaunchConfig, LaunchedSession, PermissionArbiter,
};
use async_trait::async_trait;
use parking_lot::Mutex;
use serde_json::{json, Value};
use tempfile::TempDir;
use tervin_core::{CapabilityLevel, EventPayload, TervinEvent, ThreadId, ThreadState};
use tokio::time::{sleep, timeout};

const SOON: Duration = Duration::from_secs(30);

/// A person, who answers when a test says so.
#[derive(Default)]
struct Person {
    asked: Mutex<Vec<String>>,
    answer: Mutex<Option<ArbiterDecision>>,
}

#[async_trait]
impl PermissionArbiter for Person {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        let command = request.input["command"].as_str().unwrap_or("");
        self.asked.lock().push(command.into());
        loop {
            if let Some(answer) = self.answer.lock().clone() {
                return answer;
            }
            sleep(Duration::from_millis(10)).await;
        }
    }
}

#[async_trait]
impl FormAsker for Person {
    async fn ask(&self, request: FormRequest) -> FormReply {
        self.asked.lock().push(request.message);
        std::future::pending().await
    }
}

struct Peer {
    dir: TempDir,
    config: LaunchConfig,
    said: std::cell::Cell<u32>,
}

impl Peer {
    fn new() -> Option<Self> {
        let python = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
            .into_iter()
            .find(|p| Path::new(p).is_file())?;
        let dir = tempfile::tempdir().unwrap();
        let path = |name: &str| dir.path().join(name);
        std::fs::write(
            path("peer.py"),
            include_str!("../../agent-runtime/tests/fixtures/fake_app_server.py"),
        )
        .unwrap();
        std::fs::write(
            path("codex"),
            format!(
                "#!/bin/sh\nexec {python} {} \"$@\"\n",
                path("peer.py").display()
            ),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path("codex"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string())
            .with_prompt("look at the parser");
        config.binary = Some(path("codex").display().to_string());
        config.env = vec![
            ("PEER_SCENARIO".into(), "script".into()),
            ("PEER_LOG".into(), path("log").display().to_string()),
        ];
        config.hold = Some(Hold {
            tervin: PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
            client: std::env::current_exe().unwrap(),
            build: "this build".into(),
            socket: path("a.sock"),
            unattended: hold::UNATTENDED,
            reads: None,
            recorded: None,
        });
        Some(Self {
            dir,
            config,
            said: 0.into(),
        })
    }

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// Have Codex print `lines`, and wait until it has.
    async fn say(&self, lines: &[Value]) {
        let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
        self.say_text(&text).await;
    }

    async fn say_text(&self, text: &str) {
        let n = self.said.get() + 1;
        self.said.set(n);
        std::fs::write(self.path("next"), text).unwrap();
        std::fs::rename(self.path("next"), self.path(&format!("say-{n}"))).unwrap();
        let said = self.path(&format!("said-{n}"));
        until("Codex to say it", || said.exists()).await;
    }

    /// What Codex was sent.
    fn received(&self) -> Vec<Value> {
        let log = std::fs::read_to_string(self.path("log")).unwrap_or_default();
        let lines = log.lines().map(serde_json::from_str);
        // The skills are read beside everything, so where that lands is not fixed. Everything
        // else Codex was sent is here.
        lines
            .filter_map(Result::ok)
            .filter(|m: &Value| m["method"] != "skills/list")
            .collect()
    }

    fn runtime(&self, person: &Arc<Person>) -> CodexRuntime {
        CodexRuntime::new()
            .with_arbiter(person.clone())
            .with_forms(person.clone())
    }

    async fn launch(&self, person: &Arc<Person>) -> LaunchedSession {
        let launched = self.runtime(person).launch(self.config.clone()).await;
        let launched = launched.unwrap();
        assert!(launched.session.held().is_some());
        launched
    }

    async fn take_back(&self, person: &Arc<Person>) -> (LaunchedSession, Value) {
        let mut config = self.config.clone();
        config.prompt = None;
        let taken = self.runtime(person).take_back(config).await;
        taken.unwrap()
    }
}

impl Drop for Peer {
    fn drop(&mut self) {
        let hold = self.config.hold.clone().unwrap();
        let _ = std::thread::spawn(move || {
            let runtime = tokio::runtime::Runtime::new().unwrap();
            let _ = runtime.block_on(hold::stop_unowned(&hold));
        })
        .join();
    }
}

async fn until(what: &str, mut holds: impl FnMut() -> bool) {
    let deadline = Instant::now() + SOON;
    while !holds() {
        assert!(Instant::now() < deadline, "waited too long for {what}");
        sleep(Duration::from_millis(20)).await;
    }
}

fn message(text: &str) -> Value {
    json!({ "method": "item/completed", "params": { "threadId": "thr_1", "turnId": "turn_1",
        "item": { "id": text, "type": "agentMessage", "text": text } } })
}

fn asks(id: u64, command: &str) -> Value {
    json!({ "id": id, "method": "item/commandExecution/requestApproval", "params": {
        "threadId": "thr_1", "turnId": "turn_1", "itemId": format!("c{id}"), "startedAtMs": 0,
        "command": command, "kind": "command" } })
}

fn resolved(id: u64) -> Value {
    json!({ "method": "serverRequest/resolved", "params": { "threadId": "thr_1", "requestId": id } })
}

fn requested(event: &TervinEvent) -> bool {
    matches!(event.payload, EventPayload::PermissionRequested { .. })
}

/// Events up to the message `text`.
async fn events_to(launched: &mut LaunchedSession, text: &str) -> Vec<TervinEvent> {
    let mut events: Vec<TervinEvent> = Vec::new();
    loop {
        let event = timeout(SOON, launched.events.recv()).await;
        events.push(event.expect("it went quiet").expect("it ended"));
        if events.last().unwrap().summary.contains(text) {
            return events;
        }
    }
}

async fn hand_over(session: &dyn AgentSession, host: Value) {
    let state = timeout(SOON, session.detach()).await.unwrap().unwrap();
    session.hand_over(state, host).await.unwrap();
}

#[tokio::test]
async fn a_codex_taken_back_is_sent_no_handshake_and_no_prompt() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    let agent = first.session.held().unwrap();
    peer.say(&[message("before")]).await;
    events_to(&mut first, "before").await;
    hand_over(&*first.session, json!({ "blocks": 1 })).await;
    // Its reader is told the events are over, and of no ending.
    assert!(timeout(SOON, first.events.recv()).await.unwrap().is_none());
    drop(first);

    peer.say(&[message("while away")]).await;
    let sent = peer.received();
    let (mut second, host) = peer.take_back(&person).await;
    assert_eq!(host, json!({ "blocks": 1 }));
    assert_eq!(second.session.held(), Some(agent.clone()));
    assert_eq!(agent.now(), Now::Running);
    let events = events_to(&mut second, "while away").await;
    assert!(!events.iter().any(|e| e.summary.contains("before")));
    assert_eq!(peer.received(), sent, "it was sent something");
    let about = second.session.session_metadata();
    assert_eq!(about.resume_id.as_deref(), Some("thr_1"));
    assert!(second.session.turn_active());

    // And it is a session like any other: its end is the turn's and the process's.
    peer.say(&[
        json!({ "method": "turn/completed", "params": { "threadId": "thr_1",
        "turn": { "id": "turn_1", "status": "completed", "items": [] } } }),
    ])
    .await;
    until("the turn to end", || !second.session.turn_active()).await;
    second.session.shutdown_and_wait().await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
}

#[tokio::test]
async fn a_detached_codex_is_answered_nothing() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    peer.say(&[asks(600, "touch side-effect"), message("asked")])
        .await;
    events_to(&mut first, "asked").await;
    until("the person to be asked", || !person.asked.lock().is_empty()).await;
    let sent = peer.received();
    let state = timeout(SOON, first.session.detach()).await.unwrap();
    // Nothing is sent once it is going: a prompt, a stop, or an answer that came late.
    let refused = first.session.send_input("more".into(), vec![]).await;
    assert!(refused.unwrap_err().to_string().contains("quitting"));
    assert!(first.session.interrupt().await.is_err());
    *person.answer.lock() = Some(ArbiterDecision::Allow);
    first
        .session
        .hand_over(state.unwrap(), Value::Null)
        .await
        .unwrap();
    drop(first);
    peer.say(&[asks(601, "touch another")]).await;
    sleep(Duration::from_millis(500)).await;
    assert_eq!(peer.received(), sent);
    assert!(!peer.path("side-effect").exists());
}

#[tokio::test]
async fn an_open_request_is_asked_again_with_no_second_timeline_row() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    peer.say(&[asks(600, "touch side-effect"), message("asked")])
        .await;
    let mut events = events_to(&mut first, "asked").await;
    until("the person to be asked", || person.asked.lock().len() == 1).await;
    let state = first.session.detach().await.unwrap();
    while let Some(event) = first.events.recv().await {
        events.push(event);
    }
    assert_eq!(events.iter().filter(|e| requested(e)).count(), 1);
    first.session.hand_over(state, Value::Null).await.unwrap();
    drop(first);

    // Another one, asked with nobody there: that one is new.
    peer.say(&[asks(601, "touch another"), message("away")])
        .await;
    let (mut second, _) = peer.take_back(&person).await;
    until("both to be asked", || person.asked.lock().len() == 3).await;
    let asked = person.asked.lock()[1..].to_vec();
    assert_eq!(asked, ["touch side-effect", "touch another"]);
    *person.answer.lock() = Some(ArbiterDecision::Allow);
    until("the command to run", || peer.path("side-effect").exists()).await;
    peer.say(&[resolved(600), resolved(601), message("after")])
        .await;
    let events = events_to(&mut second, "after").await;
    let rows: Vec<_> = events.iter().filter(|e| requested(e)).collect();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert!(rows[0].summary.contains("touch another"));
    // Codex confirmed what was decided here, so the gate is claimed as it is without a quit.
    assert_eq!(
        second.session.capabilities().native_permission_bridge,
        CapabilityLevel::Supported
    );
    let answers = peer.received();
    let answers = answers.iter().filter(|m| m["id"] == 600);
    assert_eq!(answers.count(), 1);
}

#[tokio::test]
async fn a_request_codex_withdrew_while_away_is_never_asked() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    peer.say(&[asks(600, "touch one"), message("asked")]).await;
    events_to(&mut first, "asked").await;
    until("the person to be asked", || person.asked.lock().len() == 1).await;
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    peer.say(&[asks(601, "touch two"), resolved(600), resolved(601)])
        .await;
    peer.say(&[asks(602, "touch three"), message("away")]).await;
    let (mut second, _) = peer.take_back(&person).await;
    let events = events_to(&mut second, "Asks to run: touch three").await;
    // One request was withdrawn and another is open: working is said once at the most.
    let states: Vec<_> = events
        .iter()
        .filter(|e| matches!(&e.payload, EventPayload::ThreadState { state } if *state == ThreadState::Executing))
        .collect();
    assert!(states.len() <= 1, "{states:?}");
    until("the person to be asked", || person.asked.lock().len() == 2).await;
    sleep(Duration::from_millis(300)).await;
    assert_eq!(*person.asked.lock(), ["touch one", "touch three"]);
}

#[tokio::test]
async fn a_request_codex_withdrew_before_the_quit_is_not_asked_after_it() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    // Withdrawn in the same breath, and after it was put to somebody.
    peer.say(&[asks(600, "touch one"), resolved(600)]).await;
    peer.say(&[asks(601, "touch two"), message("asked")]).await;
    events_to(&mut first, "asked").await;
    until("the person to be asked", || {
        person.asked.lock().contains(&"touch two".into())
    })
    .await;
    peer.say(&[resolved(601), message("withdrawn")]).await;
    events_to(&mut first, "withdrawn").await;
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    let person = Arc::new(Person::default());
    let _second = peer.take_back(&person).await;
    sleep(Duration::from_millis(300)).await;
    assert!(person.asked.lock().is_empty());
}

#[tokio::test]
async fn a_codex_is_taken_back_as_it_is_and_not_as_it_was_left() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let first = peer.launch(&person).await;
    until("the turn", || first.session.turn_active()).await;
    peer.say(&[
        json!({ "method": "turn/completed", "params": { "threadId": "thr_1",
        "turn": { "id": "turn_1", "status": "completed", "items": [] } } }),
    ])
    .await;
    until("the turn to end", || !first.session.turn_active()).await;
    // A turn that carries a new sandbox, handed over before Codex says it started.
    first
        .session
        .set_permission_mode("read-only")
        .await
        .unwrap();
    let mut first = first;
    first
        .session
        .send_input("wait for step".into(), vec![])
        .await
        .unwrap();
    hand_over(&*first.session, Value::Null).await;
    while first.events.recv().await.is_some() {}
    drop(first);
    let turn = |method: &str| {
        json!({ "method": method, "params": { "threadId": "thr_1",
            "turn": { "id": "turn_2", "status": "completed", "items": [] } } })
    };
    peer.say(&[turn("turn/started"), turn("turn/completed")])
        .await;
    let (second, _) = peer.take_back(&person).await;
    assert!(!second.session.turn_active());
    let mode = second.session.session_metadata().permission_mode;
    assert_eq!(mode.as_deref(), Some("read-only"));
}

#[tokio::test]
async fn a_take_back_that_is_given_up_on_ends_the_agent() {
    let Some(mut peer) = Peer::new() else { return };
    // This test is the holder, one that gives the agent and never says it is caught up.
    let hold = peer.config.hold.as_mut().unwrap();
    hold.tervin = hold.client.clone();
    let listener = tokio::net::UnixListener::bind(&hold.socket).unwrap();
    let me = hold::Process::read(std::process::id()).unwrap();
    let left: Value = serde_json::from_str(include_str!("fixtures/held_state_1.json")).unwrap();
    let (asked_tx, mut asked) = tokio::sync::mpsc::unbounded_channel();
    tokio::spawn(async move {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let (mut stream, _) = listener.accept().await.unwrap();
        drop(listener);
        let mut len = [0; 4];
        while stream.read_exact(&mut len).await.is_ok() {
            let mut frame = vec![0; u32::from_be_bytes(len) as usize];
            stream.read_exact(&mut frame).await.unwrap();
            let said: Value = serde_json::from_slice(&frame[1..]).unwrap();
            let answer = match said.as_str() {
                Some("hello") => json!({ "welcome": { "protocol": hold::PROTOCOL, "build": "x",
                    "agent": me, "owners": 1, "owned_by": null, "ended": null,
                    "format": hold::STATE } }),
                Some("left") => json!({ "left": { "state": left } }),
                _ if said["take"].is_object() => json!({ "taken": { "through": 0 } }),
                _ => {
                    asked_tx.send(said).unwrap();
                    continue;
                }
            };
            let text = answer.to_string();
            let len = (text.len() as u32 + 1).to_be_bytes();
            let frame = [&len[..], &[0], text.as_bytes()].concat();
            stream.write_all(&frame).await.unwrap();
        }
    });
    let person = Arc::new(Person::default());
    let taking = peer.take_back(&person);
    assert!(timeout(Duration::from_secs(1), taking).await.is_err());
    let said = timeout(SOON, asked.recv()).await.unwrap().unwrap();
    assert_eq!(said, json!("stop"));
}

#[tokio::test]
async fn what_happened_while_away_keeps_the_time_it_happened() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    peer.say(&[message("before")]).await;
    events_to(&mut first, "before").await;
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    peer.say(&[message("away"), asks(600, "touch it")]).await;
    let happened = tervin_core::now();
    sleep(Duration::from_secs(2)).await;
    let back = tervin_core::now();
    let (mut second, _) = peer.take_back(&person).await;
    let events = events_to(&mut second, "Asks to run").await;
    for event in &events {
        assert!(event.ts <= happened, "{event:?}");
    }
    peer.say(&[message("now")]).await;
    let events = events_to(&mut second, "now").await;
    assert!(events.last().unwrap().ts >= back);
}

#[tokio::test]
async fn a_line_past_the_limit_is_discarded_and_said_and_the_next_one_is_read() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    // Longer than one line may be, and longer than its holder keeps, with its end not said yet.
    peer.say_text(&"x".repeat(70 * 1024 * 1024)).await;
    events_to(&mut first, "longer than").await;
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    peer.say_text("the rest of it\n").await;
    peer.say(&[message("the next one")]).await;
    let (mut second, _) = peer.take_back(&person).await;
    let events = events_to(&mut second, "the next one").await;
    assert_eq!(events.len(), 1, "{events:?}");
}

#[tokio::test]
async fn a_steer_not_yet_acknowledged_stops_the_detach() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    until("the turn", || first.session.turn_active()).await;
    let session: Arc<dyn AgentSession> = first.session.into();
    let steering = session.clone();
    let steer = tokio::spawn(async move { steering.steer("go left".into(), vec![]).await });
    let sent = || {
        let sent = peer.received();
        let steer = sent.into_iter().find(|m| m["method"] == "turn/steer");
        steer.map(|m| m["id"].clone())
    };
    until("the steer to be sent", || sent().is_some()).await;
    let detaching = session.clone();
    let detach = tokio::spawn(async move { detaching.detach().await.map(drop) });
    sleep(Duration::from_millis(500)).await;
    assert!(!detach.is_finished(), "the steer's event would be lost");
    peer.say(&[json!({ "id": sent().unwrap(), "result": { "turnId": "turn_1" } })])
        .await;
    steer.await.unwrap().unwrap();
    timeout(SOON, detach).await.unwrap().unwrap().unwrap();
    let mut events = Vec::new();
    while let Some(event) = first.events.recv().await {
        events.push(event.summary);
    }
    assert!(events.contains(&"go left".to_string()), "{events:?}");
}

#[tokio::test]
async fn a_steer_whose_sender_is_gone_and_a_stop_not_yet_obeyed_stop_the_detach() {
    for stop in [false, true] {
        let Some(peer) = Peer::new() else { return };
        let person = Arc::new(Person::default());
        let first = peer.launch(&person).await;
        // Named, and not only claimed.
        peer.say(&[message("going")]).await;
        let session = &first.session;
        if stop {
            session.interrupt().await.unwrap();
        } else {
            let steer = session.steer("go left".into(), vec![]);
            assert!(timeout(Duration::from_millis(500), steer).await.is_err());
        }
        let refused = timeout(SOON, session.detach()).await.unwrap();
        let why = refused.unwrap_err().to_string();
        let expected = if stop { "told to stop" } else { "not answered" };
        assert!(why.contains(expected), "{why}");
        session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn an_open_form_stops_the_detach() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let first = peer.launch(&person).await;
    peer.say(&[json!({ "id": 700, "method": "mcpServer/elicitation/request", "params": {
        "threadId": "thr_1", "serverName": "docs", "mode": "form", "message": "Which branch?",
        "requestedSchema": { "type": "object", "properties": { "branch": { "type": "string" } } } } })])
        .await;
    until("the form", || !person.asked.lock().is_empty()).await;
    let refused = timeout(SOON, first.session.detach()).await.unwrap();
    assert!(refused.unwrap_err().to_string().contains("question"));
    // Then it ends as one that was never held does.
    let agent = first.session.held().unwrap();
    first.session.shutdown_and_wait().await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
}

#[tokio::test]
async fn a_codex_that_lost_its_holder_is_not_said_to_have_ended() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    let hold = peer.config.hold.clone().unwrap();
    let (holder, welcome) = hold::look(&hold).await.unwrap();
    assert_eq!(Some(welcome.agent), first.session.held());
    // SAFETY: the holder this test started, by the id the socket gave.
    unsafe { libc::kill(holder as i32, libc::SIGKILL) };
    let last = events_to(&mut first, "lost").await.pop().unwrap();
    let state = &last.payload;
    assert!(
        matches!(state, EventPayload::ThreadState { state } if *state == ThreadState::Disconnected),
        "{state:?}"
    );
}

#[tokio::test]
async fn an_answer_that_met_a_lost_holder_does_not_make_it_an_ending() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    peer.say(&[asks(600, "touch side-effect"), message("asked")])
        .await;
    events_to(&mut first, "asked").await;
    until("the person to be asked", || !person.asked.lock().is_empty()).await;
    let hold = peer.config.hold.clone().unwrap();
    let (holder, _) = hold::look(&hold).await.unwrap();
    // SAFETY: the holder this test started, stopped so the answer meets nobody, then killed.
    unsafe { libc::kill(holder as i32, libc::SIGSTOP) };
    *person.answer.lock() = Some(ArbiterDecision::Allow);
    let mut events = events_to(&mut first, "could not reach Codex").await;
    unsafe { libc::kill(holder as i32, libc::SIGKILL) };
    events.extend(events_to(&mut first, "did not see the agent end").await);
    sleep(Duration::from_millis(300)).await;
    while let Ok(event) = first.events.try_recv() {
        events.push(event);
    }
    let ending = |e: &&TervinEvent| matches!(e.payload, EventPayload::ThreadFailed { .. });
    assert_eq!(events.iter().find(ending).map(|e| &e.summary), None);
}

#[tokio::test]
async fn a_holder_that_does_not_answer_a_stop_leaves_the_agent_lost_and_stop_returns() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let first = peer.launch(&person).await;
    let hold = peer.config.hold.clone().unwrap();
    let (holder, _) = hold::look(&hold).await.unwrap();
    // SAFETY: the holder this test started, stopped and then let go on to end its agent.
    unsafe { libc::kill(holder as i32, libc::SIGSTOP) };
    let stopped = timeout(hold::ENDS + SOON, first.session.shutdown_and_wait()).await;
    unsafe { libc::kill(holder as i32, libc::SIGCONT) };
    let why = stopped.unwrap().unwrap_err().to_string();
    assert!(why.contains("did not see the agent end"), "{why}");
}

#[tokio::test]
async fn a_codex_that_ended_while_away_is_reported_with_when_and_that_nobody_was_there() {
    let Some(peer) = Peer::new() else { return };
    let person = Arc::new(Person::default());
    let first = peer.launch(&person).await;
    let agent = first.session.held().unwrap();
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    // SAFETY: the scripted agent this test started.
    unsafe { libc::kill(agent.pid as i32, libc::SIGKILL) };
    until("it to end", || agent.now() == Now::Gone).await;
    sleep(Duration::from_secs(1)).await;
    // Not the moment this test saw it gone: its holder can notice a little after that.
    let back = tervin_core::now();
    let (mut second, _) = peer.take_back(&person).await;
    let last = events_to(&mut second, "while Tervin was closed").await;
    let last = last.last().unwrap();
    assert!(last.summary.contains("signal: 9"), "{}", last.summary);
    assert!(last.ts < back);
    assert!(!second.session.is_running());
}

/// Spec 056 T016, against the real Codex: a turn goes on with no Tervin there, its question waits,
/// and the next Tervin answers it.
///
/// One turn on the cheapest model, with one minute in which nobody is there:
/// `TERVIN_LIVE_CODEX=1 cargo test -p tervin-app --test thread_hold_codex -- --nocapture
/// a_real_codex_turn_goes_on`.
#[tokio::test]
async fn a_real_codex_turn_goes_on_and_waits_with_no_tervin_running() {
    if std::env::var("TERVIN_LIVE_CODEX").as_deref() != Ok("1") {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let Some(mut peer) = Peer::new() else { return };
    let project = tempfile::tempdir().unwrap();
    peer.config.binary = Some(codex);
    peer.config.env = Vec::new();
    peer.config.cwd = project.path().display().to_string();
    peer.config.model = Some("gpt-6-luna".into());
    peer.config.permission_mode = Some("read-only".into());
    peer.config.prompt = Some(
        "First run the shell command `sleep 20` and wait for it. Then create a file named \
         kept.txt in the current directory with the shell command `touch kept.txt`. The sandbox \
         is read-only and will block it: request approval to run that command with escalated \
         permissions. Then reply with the single word: finished."
            .into(),
    );
    let made = project.path().join("kept.txt");
    let person = Arc::new(Person::default());
    let mut first = peer.launch(&person).await;
    let agent = first.session.held().unwrap();
    timeout(Duration::from_secs(120), async {
        while let Some(event) = first.events.recv().await {
            if event.kind() == "command.started" {
                break;
            }
        }
    })
    .await
    .expect("Codex never ran the first command");
    let asked_before = person.asked.lock().len();
    hand_over(&*first.session, Value::Null).await;
    drop(first);
    sleep(Duration::from_secs(60)).await;
    let alone = (agent.now(), made.exists());

    let (mut second, _) = peer.take_back(&person).await;
    let kept = second.session.held() == Some(agent.clone());
    let answered = timeout(Duration::from_secs(60), async {
        while person.asked.lock().len() == asked_before {
            sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .is_ok();
    let before_the_answer = made.exists();
    *person.answer.lock() = Some(ArbiterDecision::Allow);
    let mut seen = Vec::new();
    let ended = timeout(Duration::from_secs(120), async {
        while let Some(event) = second.events.recv().await {
            seen.push(format!("{} {}", event.kind(), event.summary));
            if event.kind() == "thread.completed" {
                return true;
            }
        }
        false
    })
    .await
    .unwrap_or(false);
    let _ = second.session.shutdown_and_wait().await;
    eprintln!(
        "RECORD asked_before={asked_before} alone={alone:?} the_same_agent={kept} \
         asked_after={answered} file_before_the_answer={before_the_answer} \
         file_after={} ended={ended}\n{seen:#?}",
        made.exists()
    );
    assert_eq!(alone, (Now::Running, false));
    assert!(kept && answered && !before_the_answer);
    assert!(ended && made.exists());
}
