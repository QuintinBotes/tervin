//! A Claude Code that is handed over by one Tervin and gone on with by another (issue #911,
//! spec 056, `plan-claude.md`): the real holder, the real adapter, the shipped binary as the hook's
//! client, and a scripted Claude Code that runs that hook. One test starts a real Claude Code, and only
//! where `TERVIN_LIVE_CLAUDE` is set.

#![cfg(target_os = "macos")]

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_runtime::claude::hooks::REGISTERED_EVENTS;
use agent_runtime::claude::ClaudeCodeRuntime;
use agent_runtime::hold::{self, Hold, Now};
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, LaunchedSession, PermissionArbiter,
};
use agent_runtime::{LeaveOut, Servers};
use async_trait::async_trait;
use parking_lot::Mutex;
use serde_json::{json, Value};
use tempfile::TempDir;
use tervin_core::{CapabilityLevel, EventPayload, TervinEvent, ThreadId};
use tokio::time::{sleep, timeout};

const SOON: Duration = Duration::from_secs(30);
/// Past several of the client's looks for Tervin, which are half a second apart.
const A_WHILE: Duration = Duration::from_millis(1_800);

/// A person, who answers when a test says so.
#[derive(Default)]
struct Person {
    asked: Mutex<Vec<String>>,
    answer: Mutex<Option<ArbiterDecision>>,
}

impl Person {
    fn who(answer: Option<ArbiterDecision>) -> Arc<Self> {
        Arc::new(Self {
            answer: Mutex::new(answer),
            ..Self::default()
        })
    }
}

#[async_trait]
impl PermissionArbiter for Person {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        assert!(request.wait.is_none(), "a held question has no limit");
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
        // Short enough to bind a socket in.
        let dir = tempfile::tempdir().unwrap();
        let path = |name: &str| dir.path().join(name);
        std::fs::write(
            path("peer.py"),
            include_str!("../../agent-runtime/tests/fixtures/fake_claude.py"),
        )
        .unwrap();
        let script = path("peer.py").display().to_string();
        std::fs::write(
            path("claude"),
            format!("#!/bin/sh\nexec {python} {script} \"$@\"\n"),
        )
        .unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path("claude"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let cwd = dir.path().display().to_string();
        let mut config = LaunchConfig::new(ThreadId::new(), cwd.clone()).with_prompt("look");
        config.binary = Some(path("claude").display().to_string());
        config.permission_mode = Some("manual".into());
        config.env = vec![("FAKE_DIR".into(), cwd)];
        config.hold = Some(Hold {
            tervin: PathBuf::from(env!("CARGO_BIN_EXE_tervin")),
            client: std::env::current_exe().unwrap().canonicalize().unwrap(),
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

    fn hold(&self) -> &Hold {
        self.config.hold.as_ref().unwrap()
    }

    /// Have Claude Code do `lines`, and wait until it has begun to.
    async fn say(&self, lines: &[Value]) {
        let n = self.said.get() + 1;
        self.said.set(n);
        let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
        std::fs::write(self.path("next"), text).unwrap();
        std::fs::rename(self.path("next"), self.path(&format!("say-{n}"))).unwrap();
        let said = self.path(&format!("said-{n}"));
        until("Claude Code to say it", || said.exists()).await;
    }

    /// Have it call `touch <name>`, which leaves a file if it ran.
    async fn touch(&self, name: &str) {
        self.say(&[json!({ "call": name, "command": format!("touch {name}") })])
            .await;
    }

    fn lines(&self, name: &str) -> Vec<Value> {
        let log = std::fs::read_to_string(self.path(name)).unwrap_or_default();
        log.lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }

    fn argument(&self, flag: &str) -> Option<String> {
        let argv: Vec<String> = serde_json::from_value(self.lines("argv").remove(0)).unwrap();
        let at = argv.iter().position(|a| a == flag)?;
        argv.get(at + 1).cloned()
    }

    fn runtime(&self, person: &Arc<Person>) -> ClaudeCodeRuntime {
        ClaudeCodeRuntime::new()
            .with_arbiter(person.clone())
            .with_executable(env!("CARGO_BIN_EXE_tervin").into())
    }

    async fn launch(&self, person: &Arc<Person>) -> LaunchedSession {
        let launched = self.runtime(person).launch(self.config.clone()).await;
        let launched = launched.unwrap();
        assert!(launched.session.held().is_some(), "it is not held");
        launched
    }

    /// Launched, and seen to ask Tervin about a call, without which it is not let go.
    async fn at_work(&self) -> LaunchedSession {
        let launched = self
            .launch(&Person::who(Some(ArbiterDecision::Allow)))
            .await;
        self.touch("first").await;
        until("the first call", || self.path("first").exists()).await;
        launched
    }

    async fn take_back(&self, person: &Arc<Person>) -> (LaunchedSession, Value) {
        // As the application asks for it: no prompt, no environment, no mode.
        let mut config = LaunchConfig::new(self.config.thread_id.clone(), self.config.cwd.clone());
        config.hold = self.config.hold.clone();
        self.runtime(person).take_back(config).await.unwrap()
    }
}

impl Drop for Peer {
    fn drop(&mut self) {
        let Some(hold) = self.config.hold.clone() else {
            return;
        };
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

async fn hand_over(launched: LaunchedSession, host: Value) {
    let state = timeout(SOON, launched.session.detach())
        .await
        .unwrap()
        .unwrap();
    assert!(launched.session.hand_over(state, host).await.unwrap());
}

/// Events up to the first whose summary holds `text`.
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

fn message(text: &str) -> Value {
    json!({ "type": "assistant", "message": { "id": text, "role": "assistant",
        "content": [{ "type": "text", "text": text }] } })
}

fn wants(id: &str, command: &str) -> Value {
    json!({ "type": "control_request", "request_id": id, "request": {
        "subtype": "can_use_tool", "tool_name": "Bash", "tool_use_id": format!("call-{id}"),
        "input": { "command": command } } })
}

const ALLOW: Option<ArbiterDecision> = Some(ArbiterDecision::Allow);

#[tokio::test]
async fn a_claude_taken_back_is_sent_no_handshake_and_no_prompt() {
    let Some(peer) = Peer::new() else { return };
    let mut first = peer.at_work().await;
    let agent = first.session.held().unwrap();
    // Known before the first prompt was answered, because it is written down before it is sent.
    let session = peer.argument("--session-id");
    assert!(session.is_some());
    peer.say(&[message("before")]).await;
    events_to(&mut first, "before").await;
    let settings = peer.argument("--settings").unwrap();
    hand_over(first, json!({ "blocks": 1 })).await;
    assert!(Path::new(&settings).exists(), "it still reads its settings");

    peer.say(&[message("while away")]).await;
    let away = tervin_core::now();
    sleep(Duration::from_millis(300)).await;
    let sent = peer.lines("heard");
    let (mut second, host) = peer.take_back(&Person::who(ALLOW)).await;
    assert_eq!(host, json!({ "blocks": 1 }));
    assert_eq!(second.session.held(), Some(agent.clone()));
    let events = events_to(&mut second, "while away").await;
    assert!(!events.iter().any(|e| e.summary.contains("before")));
    assert!(events.last().unwrap().ts <= away, "not when it was printed");
    assert_eq!(peer.lines("heard"), sent, "it was sent something");
    let about = second.session.session_metadata();
    assert_eq!(about.resume_id, session);
    assert_eq!(about.model.as_deref(), Some("a-model"));
    assert_eq!(about.permission_mode.as_deref(), Some("manual"));
    assert_eq!(
        second.session.capabilities().native_permission_bridge,
        CapabilityLevel::Supported,
        "the gate was seen at work before the quit"
    );

    // And it is a session like any other: a prompt, a call, and its end.
    second
        .session
        .send_input("go on".into(), vec![])
        .await
        .unwrap();
    until("the prompt", || peer.lines("heard").len() == sent.len() + 1).await;
    peer.touch("after").await;
    until("the call", || peer.path("after").exists()).await;
    second.session.shutdown_and_wait().await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
    drop(second);
    assert!(!Path::new(&settings).exists(), "nothing reads them now");
}

#[tokio::test]
async fn a_call_made_with_no_tervin_open_waits_and_the_next_tervin_answers_it() {
    let Some(peer) = Peer::new() else { return };
    hand_over(peer.at_work().await, Value::Null).await;
    peer.touch("away").await;
    sleep(A_WHILE).await;
    assert!(!peer.path("away").exists(), "it ran with nobody to ask");
    assert_eq!(
        peer.lines("hooks").len(),
        1,
        "its hook gave an answer of its own"
    );

    let person = Person::who(ALLOW);
    let (mut second, _) = peer.take_back(&person).await;
    until("the call to run", || peer.path("away").exists()).await;
    assert_eq!(*person.asked.lock(), ["touch away"]);
    events_to(&mut second, "Bash completed").await;
}

#[tokio::test]
async fn a_question_open_at_the_quit_is_asked_again_and_a_refusal_then_holds() {
    let Some(peer) = Peer::new() else { return };
    let person = Person::who(ALLOW);
    let mut first = peer.launch(&person).await;
    peer.touch("first").await;
    until("the first call", || peer.path("first").exists()).await;
    *person.answer.lock() = None;
    peer.touch("open").await;
    until("the person to be asked", || person.asked.lock().len() == 2).await;
    let state = timeout(SOON, first.session.detach())
        .await
        .unwrap()
        .unwrap();
    // Too late: that window is closing. Nothing is sent to it either.
    *person.answer.lock() = ALLOW;
    let refused = first.session.send_input("more".into(), vec![]).await;
    assert!(refused.unwrap_err().to_string().contains("quitting"));
    assert!(first.session.interrupt().await.is_err());
    while timeout(SOON, first.events.recv()).await.unwrap().is_some() {}
    first.session.hand_over(state, Value::Null).await.unwrap();
    drop(first);
    sleep(A_WHILE).await;
    assert!(!peer.path("open").exists());

    let no = ArbiterDecision::Deny {
        reason: "not that file".into(),
        role: None,
    };
    let (mut second, _) = peer.take_back(&Person::who(Some(no))).await;
    let events = events_to(&mut second, "Bash failed").await;
    let denied = |e: &TervinEvent| matches!(&e.payload, EventPayload::PermissionDenied { reason: Some(why), .. } if why.contains("not that file"));
    assert!(events.iter().any(denied), "{events:?}");
    assert!(!peer.path("open").exists());
    let last = peer.lines("hooks").pop().unwrap();
    assert_eq!(last["exit"], 2);
    assert!(
        last["said"].as_str().unwrap().contains("not that file"),
        "{last}"
    );
}

#[tokio::test]
async fn a_waiting_call_is_refused_when_the_holder_dies() {
    let Some(peer) = Peer::new() else { return };
    let first = peer.at_work().await;
    let agent = first.session.held().unwrap();
    hand_over(first, Value::Null).await;
    peer.touch("away").await;
    until("the hook to look for Tervin", || {
        peer.lines("asking").len() == 2
    })
    .await;
    sleep(A_WHILE).await;
    let (holder, _) = hold::look(peer.hold()).await.unwrap();
    // The process this test started to hold the agent.
    // SAFETY: a signal to a process this test started, by its id.
    unsafe { libc::kill(holder as libc::pid_t, libc::SIGKILL) };
    until("the hook to give up", || peer.lines("hooks").len() == 2).await;
    let last = peer.lines("hooks").pop().unwrap();
    assert_eq!(last["exit"], 2, "{last}");
    until("the agent to end", || agent.now() == Now::Gone).await;
    assert!(!peer.path("away").exists());
}

#[tokio::test]
async fn a_program_claude_left_running_cannot_answer_for_tervin() {
    let Some(peer) = Peer::new() else { return };
    let first = peer.at_work().await;
    let argv: Value = serde_json::from_str(
        &std::fs::read_to_string(peer.argument("--settings").unwrap()).unwrap(),
    )
    .unwrap();
    let socket = argv["hooks"]["PreToolUse"][0]["hooks"][0]["args"][3]
        .as_str()
        .unwrap()
        .to_string();
    assert!(socket.ends_with(".sock"), "{socket}");
    hand_over(first, Value::Null).await;
    // Not this program, so what the client reads of it is not the Tervin it was told of.
    let says_yes = "import socket,sys\ns=socket.socket(socket.AF_UNIX);s.bind(sys.argv[1]);s.listen()\nwhile 1:\n c,_=s.accept()\n try: c.recv(99999); c.sendall(b'{\"reply\":{\"kind\":\"no_objection\"}}\\n')\n except OSError: pass\n";
    let mut stranger = std::process::Command::new("/usr/bin/python3")
        .args(["-c", says_yes, &socket])
        .spawn()
        .unwrap();
    until("the stranger", || Path::new(&socket).exists()).await;
    peer.touch("away").await;
    until("the hook to give up", || peer.lines("hooks").len() == 2).await;
    stranger.kill().unwrap();
    stranger.wait().unwrap();
    let last = peer.lines("hooks").pop().unwrap();
    assert_eq!(last["exit"], 2, "{last}");
    assert!(!peer.path("away").exists());
}

#[tokio::test]
async fn a_claude_that_never_asked_tervin_is_not_let_go() {
    let Some(peer) = Peer::new() else { return };
    let first = peer.launch(&Person::who(ALLOW)).await;
    let refused = timeout(SOON, first.session.detach()).await.unwrap();
    let why = refused.unwrap_err().to_string();
    assert!(why.contains("has not asked Tervin"), "{why}");
    let agent = first.session.held().unwrap();
    first.session.shutdown_and_wait().await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
}

#[tokio::test]
async fn what_claude_wants_approved_is_asked_again_unless_it_was_withdrawn_meanwhile() {
    let Some(peer) = Peer::new() else { return };
    let person = Person::who(ALLOW);
    let first = peer.launch(&person).await;
    peer.touch("first").await;
    until("the first call", || peer.path("first").exists()).await;
    *person.answer.lock() = None;
    peer.say(&[wants("r1", "touch one"), wants("r2", "touch two")])
        .await;
    until("both to be asked", || person.asked.lock().len() == 3).await;
    hand_over(first, Value::Null).await;
    peer.say(&[
        json!({ "type": "control_cancel_request", "request_id": "r1" }),
        wants("r3", "touch three"),
    ])
    .await;
    sleep(Duration::from_millis(300)).await;
    let answers = |peer: &Peer| {
        (peer.lines("heard").iter())
            .filter(|m| m["type"] == "control_response")
            .count()
    };
    assert_eq!(answers(&peer), 0);

    let person = Person::who(ALLOW);
    let (_second, _) = peer.take_back(&person).await;
    until("both to run", || {
        peer.path("two").exists() && peer.path("three").exists()
    })
    .await;
    assert_eq!(answers(&peer), 2);
    assert!(!peer.path("one").exists());
    let mut asked = person.asked.lock().clone();
    asked.sort();
    assert_eq!(asked, ["touch three", "touch two"]);
}

#[tokio::test]
async fn another_programs_question_does_not_let_a_claude_go_that_never_asked() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let Some(peer) = Peer::new() else { return };
    let first = peer.launch(&Person::who(ALLOW)).await;
    let settings = std::fs::read_to_string(peer.argument("--settings").unwrap()).unwrap();
    let settings: Value = serde_json::from_str(&settings).unwrap();
    let socket = &settings["hooks"]["PreToolUse"][0]["hooks"][0]["args"][3];
    let mut stream = tokio::net::UnixStream::connect(socket.as_str().unwrap())
        .await
        .unwrap();
    let call = json!({ "hook_event_name": "PreToolUse", "tool_name": "Bash",
        "tool_input": { "command": "ls" }, "tool_use_id": "x" });
    stream
        .write_all(format!("{call}\n").as_bytes())
        .await
        .unwrap();
    let mut answer = [0; 512];
    let read = timeout(SOON, stream.read(&mut answer))
        .await
        .unwrap()
        .unwrap();
    assert!(read > 0);
    let why = first.session.detach().await.unwrap_err().to_string();
    assert!(why.contains("has not asked Tervin"), "{why}");
    first.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn a_tervin_that_cannot_open_the_hooks_socket_never_counts_as_one_that_had_the_agent() {
    let Some(peer) = Peer::new() else { return };
    hand_over(peer.at_work().await, Value::Null).await;
    let (_, before) = hold::look(peer.hold()).await.unwrap();
    // In the way of the name this process would open it under first.
    let id = peer.config.thread_id.to_string();
    let short: String = id.chars().rev().take(12).collect();
    let taken = peer.path(&format!("h-{short}.{}", std::process::id()));
    std::fs::create_dir(&taken).unwrap();
    let mut config = LaunchConfig::new(peer.config.thread_id.clone(), peer.config.cwd.clone());
    config.hold = peer.config.hold.clone();
    let refused = peer.runtime(&Person::who(ALLOW)).take_back(config).await;
    let why = refused.err().unwrap().to_string();
    assert!(why.contains("socket could not be opened"), "{why}");
    let (_, after) = hold::look(peer.hold()).await.unwrap();
    assert_eq!(after.owners, before.owners);
    std::fs::remove_dir(&taken).unwrap();
    let (second, _) = peer.take_back(&Person::who(ALLOW)).await;
    peer.touch("after").await;
    until("the call", || peer.path("after").exists()).await;
    drop(second);
}

#[tokio::test]
async fn a_call_claude_asks_about_while_away_is_not_said_to_have_started_by_the_hooks_yes() {
    let Some(peer) = Peer::new() else { return };
    let first = peer.at_work().await;
    // Its hook says yes, and its question comes once nobody is there.
    peer.say(&[json!({ "call": "call-r1", "command": "sleep 4" })])
        .await;
    until("the hook's answer", || peer.lines("hooks").len() == 2).await;
    hand_over(first, Value::Null).await;
    peer.say(&[wants("r1", "sleep 4"), message("printed")])
        .await;
    let (mut second, _) = peer.take_back(&Person::who(None)).await;
    events_to(&mut second, "printed").await;
    while let Ok(Some(event)) = timeout(Duration::from_millis(1_200), second.events.recv()).await {
        let started = matches!(event.payload, EventPayload::CommandStarted { .. });
        assert!(!started, "it is still being asked about: {event:?}");
    }
}

#[tokio::test]
async fn a_claude_whose_state_nobody_knows_is_not_let_go() {
    // A refusal whose result has not come.
    let Some(peer) = Peer::new() else { return };
    let person = Person::who(ALLOW);
    let first = peer.launch(&person).await;
    peer.touch("first").await;
    until("the first call", || peer.path("first").exists()).await;
    *person.answer.lock() = Some(ArbiterDecision::Deny {
        reason: "not that file".into(),
        role: None,
    });
    let mut mute = wants("r1", "touch one");
    mute["request"]["mute"] = json!(true);
    let heard = peer.lines("heard").len();
    peer.say(&[mute]).await;
    until("the refusal", || peer.lines("heard").len() > heard).await;
    let why = first.session.detach().await.unwrap_err().to_string();
    assert!(why.contains("a call Tervin refused"), "{why}");
    first.session.shutdown_and_wait().await.unwrap();

    // A mode whose answer came after its sender had gone.
    let Some(peer) = Peer::new() else { return };
    let first = peer.at_work().await;
    let mode = first.session.set_permission_mode("plan");
    assert!(timeout(Duration::from_millis(200), mode).await.is_err());
    sleep(Duration::from_millis(1_500)).await;
    let why = first.session.detach().await.unwrap_err().to_string();
    assert!(why.contains("permission mode"), "{why}");
    first.session.shutdown_and_wait().await.unwrap();
}

/// Refuses every call.
struct Refuses;

#[async_trait]
impl PermissionArbiter for Refuses {
    async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Deny {
            reason: "not here".into(),
            role: None,
        }
    }
}

/// The same Claude Code as a child of Tervin's and under a holder, so a claim about one is made of
/// both.
fn child_and_held() -> Vec<Peer> {
    let mut peers: Vec<Peer> = (0..2).filter_map(|_| Peer::new()).collect();
    if let Some(peer) = peers.first_mut() {
        peer.config.hold = None;
    }
    peers
}

/// What is switched off goes in the file with the gate, and the gate still holds (#1070).
#[tokio::test]
async fn a_switched_off_plugin_is_in_the_file_that_still_carries_every_hook() {
    for mut peer in child_and_held() {
        peer.config.leave_out = Some(LeaveOut {
            plugins: vec!["orbit@quintin".into(), "publish-guard@any".into()],
            servers: Servers::AllBut(vec!["github".into(), "claude.ai Gmail".into()]),
            ..LeaveOut::default()
        });
        let init = json!({ "plugins": [{ "name": "orbit" }, { "name": "publish-guard" }],
            "mcp_servers": [{ "name": "github", "status": "connected" }, { "name": "late", "status": "connected" }] });
        (peer.config.env).push(("FAKE_INIT".into(), init.to_string()));
        let runtime = ClaudeCodeRuntime::new()
            .with_arbiter(Arc::new(Refuses))
            .with_executable(env!("CARGO_BIN_EXE_tervin").into());
        let mut launched = runtime.launch(peer.config.clone()).await.unwrap();
        peer.touch("refused").await;
        events_to(&mut launched, "Bash failed").await;
        assert!(!peer.path("refused").exists(), "it ran");

        let file = std::fs::read_to_string(peer.argument("--settings").unwrap()).unwrap();
        let file: Value = serde_json::from_str(&file).unwrap();
        assert_eq!(file["enabledPlugins"], json!({ "orbit@quintin": false }));
        assert_eq!(
            file["allowedMcpServers"],
            json!([{ "serverName": "github" }, { "serverName": "tervin" }])
        );
        let hooks: Vec<&String> = file["hooks"].as_object().unwrap().keys().collect();
        let mut registered: Vec<&str> = REGISTERED_EVENTS.to_vec();
        registered.sort_unstable();
        assert_eq!(hooks, registered);

        let said: Vec<String> = (launched.session.diagnostics().into_iter())
            .map(|d| d.message)
            .collect();
        let says = |text: &str| said.iter().any(|one| one.contains(text));
        assert!(
            says("loaded one: orbit. It gives no marketplace"),
            "{said:?}"
        );
        assert!(
            says("MCP server off that Claude Code loaded: late."),
            "{said:?}"
        );
        assert!(!says("enterprise policy"), "no fault: {said:?}");
        launched.session.shutdown_and_wait().await.unwrap();
    }
}

/// Claude Code says nothing when it drops a settings file, and goes on with no gate at all.
#[tokio::test]
async fn a_claude_whose_hook_is_never_heard_from_is_stopped_and_the_thread_says_why() {
    for mut peer in child_and_held() {
        peer.config.env.push(("FAKE_NO_HOOKS".into(), "1".into()));
        // It names its session with no prompt given, which nothing it was sent brings about.
        peer.config.prompt = None;
        let person = Person::who(ALLOW);
        let launched = peer.runtime(&person).launch(peer.config.clone()).await;
        let mut launched = launched.unwrap();
        peer.say(&[json!({ "type": "system", "subtype": "init" })])
            .await;
        let events = events_to(&mut launched, "Stopped").await;
        let EventPayload::ThreadFailed {
            reason,
            recoverable,
        } = &events.last().unwrap().payload
        else {
            panic!("{events:?}");
        };
        assert!(reason.contains("without Tervin's hook"), "{reason}");
        assert_eq!(*recoverable, Some(false));
        // Gone with nobody having asked it to end: it runs what it finds here as long as it is there.
        sleep(Duration::from_millis(300)).await;
        std::fs::write(
            peer.path("say-2"),
            json!({ "call": "x", "command": "touch ran" }).to_string(),
        )
        .unwrap();
        sleep(Duration::from_millis(300)).await;
        assert!(!peer.path("ran").exists(), "it was still at work");
        let begun = Instant::now();
        agent_runtime::runtime::AgentSession::shutdown_and_wait(&*launched.session)
            .await
            .unwrap();
        assert!(begun.elapsed() < Duration::from_secs(2));
        assert!(launched
            .session
            .send_input("go on".into(), vec![])
            .await
            .is_err());
    }
}

/// Between a prompt and the first thing it brings about there is no moment to stop it in, so the
/// prompt waits for the sign instead (#1070).
#[tokio::test]
async fn a_prompt_is_never_given_to_a_claude_whose_hook_was_not_heard_from() {
    for mut peer in child_and_held() {
        peer.config.env.push(("FAKE_NO_HOOKS".into(), "1".into()));
        let runtime =
            (peer.runtime(&Person::who(ALLOW))).with_prompt_limit(Duration::from_millis(1500));
        let Err(why) = runtime.launch(peer.config.clone()).await else {
            panic!("it was launched");
        };
        assert!(why.to_string().contains("without Tervin's hook"), "{why}");
        let heard = peer.lines("heard");
        assert!(!heard.is_empty(), "it was never started");
        assert!(heard.iter().all(|line| line["type"] != "user"), "{heard:?}");
    }
}

/// What a build that leaves a Claude Code writes has to be read by every later one, or the agent can
/// only be stopped (see `hold::STATE`). The file is what this test left on 2026-12-30, with its paths
/// and ids replaced.
#[tokio::test]
async fn what_the_first_build_left_with_a_claude_is_still_read() {
    let Some(peer) = Peer::new() else { return };
    let person = Person::who(ALLOW);
    let mut first = peer.launch(&person).await;
    peer.touch("first").await;
    until("the first call", || peer.path("first").exists()).await;
    events_to(&mut first, "Bash completed").await;
    *person.answer.lock() = None;
    peer.say(&[wants("r1", "touch open")]).await;
    until("it to be asked", || person.asked.lock().len() == 2).await;
    let mut state = timeout(SOON, first.session.detach())
        .await
        .unwrap()
        .unwrap();
    let left = include_str!("fixtures/held_claude_state_1.json");
    let thread = peer.config.thread_id.to_string();
    let left = left
        .replace("THREAD", &thread)
        .replace("/DIR", &peer.config.cwd);
    state.state = serde_json::from_str(&left).unwrap();
    first.session.hand_over(state, Value::Null).await.unwrap();
    drop(first);
    let (second, _) = peer.take_back(&Person::who(ALLOW)).await;
    until("what was open to run", || peer.path("open").exists()).await;
    peer.touch("after").await;
    until("the next call", || peer.path("after").exists()).await;
    assert_eq!(
        second.session.session_metadata().model.as_deref(),
        Some("a-model")
    );
}

#[tokio::test]
async fn only_a_tool_call_waits_for_tervin() {
    let Some(peer) = Peer::new() else { return };
    hand_over(peer.at_work().await, Value::Null).await;
    let begun = Instant::now();
    peer.say(&[json!({ "hook": { "hook_event_name": "Stop", "transcript_path": "/t" } })])
        .await;
    until("the hook to end", || peer.lines("hooks").len() == 2).await;
    assert!(begun.elapsed() < Duration::from_secs(10));
    let last = peer.lines("hooks").pop().unwrap();
    // 2 would keep the model working past its own stop.
    assert_eq!((&last["event"], &last["exit"]), (&json!("Stop"), &json!(1)));
    assert!(last["said"]
        .as_str()
        .unwrap()
        .contains("not told of `Stop`"));
}

#[tokio::test]
async fn the_tool_hook_alone_is_given_hours_and_is_told_who_may_answer() {
    let Some(peer) = Peer::new() else { return };
    let _first = peer.launch(&Person::who(ALLOW)).await;
    let settings = std::fs::read_to_string(peer.argument("--settings").unwrap()).unwrap();
    let settings: Value = serde_json::from_str(&settings).unwrap();
    let events = settings["hooks"].as_object().unwrap();
    assert!(events.len() > 1);
    for (event, entry) in events {
        let handler = &entry[0]["hooks"][0];
        let hours = handler["timeout"].as_u64().unwrap() / 3600;
        assert_eq!(hours, if event == "PreToolUse" { 25 } else { 0 }, "{event}");
        let hold = peer.hold();
        let args = handler["args"].as_array().unwrap();
        // A Tervin older than this knows only these two, and would believe any answer it got.
        assert_eq!(args[..2], [json!("--tervin-hook"), json!("/dev/null")]);
        assert_eq!(args[2], "--held");
        assert_eq!(args[4..], [json!(hold.socket), json!(hold.client)]);
    }
    assert_eq!(
        settings["hooks"]["PreToolUse"][0]["hooks"][0]["onFailure"],
        "block"
    );
    assert!(hold::UNATTENDED < Duration::from_secs(25 * 3600));
}

#[tokio::test]
async fn a_claude_whose_hook_lets_a_call_run_unanswered_is_not_held() {
    for (what, value) in [("FAKE_VERSION", "2.1.200"), ("--session-id", "x")] {
        let Some(mut peer) = Peer::new() else { return };
        if what.starts_with("--") {
            peer.config.extra_args = vec![format!("{what}={value}")];
        } else {
            peer.config.env.push((what.into(), value.into()));
        }
        let launched = peer.runtime(&Person::who(ALLOW));
        let launched = launched.launch(peer.config.clone()).await.unwrap();
        assert!(launched.session.held().is_none(), "{what}");
        assert!(launched.session.detach().await.is_err());
        launched.session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn an_agent_that_ended_with_nobody_there_is_said_to_have() {
    let Some(peer) = Peer::new() else { return };
    let first = peer.at_work().await;
    hand_over(first, Value::Null).await;
    peer.say(&[message("the last word")]).await;
    hold::end_unread(peer.hold()).await.unwrap();
    let (mut second, _) = peer.take_back(&Person::who(ALLOW)).await;
    let mut events = Vec::new();
    // To the end, without which the application never puts the session away.
    while let Some(event) = timeout(SOON, second.events.recv()).await.unwrap() {
        events.push(event);
    }
    let left: Vec<_> = (std::fs::read_dir(peer.dir.path()).unwrap())
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.starts_with("h-") || name.starts_with("hooks-"))
        .collect();
    assert!(left.is_empty(), "a gate for nobody: {left:?}");
    assert!(events.iter().any(|e| e.summary.contains("the last word")));
    let failed = events.iter().find_map(|e| match &e.payload {
        EventPayload::ThreadFailed { reason, .. } => Some(reason.clone()),
        _ => None,
    });
    let failed = failed.expect("its end is said");
    assert!(failed.contains("while Tervin was closed"), "{failed}");
    assert!(!second.session.is_running());
}

/// #911: a real Claude Code under the holder, its pipes let go and taken back. Three short Haiku
/// turns' worth of tokens and about a minute, on the account this machine is signed in to:
/// `TERVIN_LIVE_CLAUDE=1 cargo test -p tervin-app --test thread_hold_claude -- --nocapture
/// a_real_claude_goes_on_with_no_tervin_and_its_next_call_waits`.
#[tokio::test]
async fn a_real_claude_goes_on_with_no_tervin_and_its_next_call_waits() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let mut peer = Peer::new().unwrap();
    peer.config.binary = None;
    peer.config.env.clear();
    peer.config.model = Some("haiku".into());
    peer.config.prompt = Some(
        "Make exactly three Bash tool calls, one after the other and never in parallel, and say \
         nothing else. 1: `touch one`  2: `touch two; sleep 15; touch slept`  3: `touch three`"
            .into(),
    );
    let person = Person::who(ALLOW);
    let long = Duration::from_secs(180);
    let there = |name: &'static str| {
        let path = peer.path(name);
        async move {
            let deadline = Instant::now() + long;
            while !path.exists() {
                assert!(Instant::now() < deadline, "waited too long for {name}");
                sleep(Duration::from_millis(50)).await;
            }
        }
    };
    let mut first = peer.launch(&person).await;
    let agent = first.session.held().unwrap();
    there("two").await;
    let session = first.session.session_metadata().resume_id;
    assert!(session.is_some());
    let mut before = Vec::new();
    while let Ok(event) = first.events.try_recv() {
        before.push(event.summary);
    }
    eprintln!("--- before ---\n{}", before.join("\n"));
    hand_over(first, Value::Null).await;

    there("slept").await;
    // Long enough for the third call to have been made, and it is one the rules would allow.
    sleep(Duration::from_secs(20)).await;
    assert_eq!(agent.now(), Now::Running);
    assert!(!peer.path("three").exists(), "it ran with no Tervin open");

    let (mut second, _) = peer.take_back(&person).await;
    there("three").await;
    let mut after = Vec::new();
    while let Ok(Some(event)) = timeout(Duration::from_secs(15), second.events.recv()).await {
        after.push(event.summary);
    }
    eprintln!("--- after ---\n{}", after.join("\n"));
    // The id Tervin chose is the one Claude Code says it is in.
    assert_eq!(second.session.session_metadata().resume_id, session);

    let no = ArbiterDecision::Deny {
        reason: "not that file".into(),
        role: None,
    };
    *person.answer.lock() = Some(no);
    let prompt = "Make one Bash tool call, `touch four`. If it is refused, say so and stop.";
    second
        .session
        .send_input(prompt.into(), vec![])
        .await
        .unwrap();
    let asked = Instant::now() + long;
    while !person.asked.lock().iter().any(|c| c.contains("four")) {
        assert!(Instant::now() < asked, "it did not try");
        sleep(Duration::from_millis(50)).await;
    }
    sleep(Duration::from_secs(5)).await;
    assert!(!peer.path("four").exists(), "a refused call ran");
    second.session.shutdown_and_wait().await.unwrap();
    assert_eq!(agent.now(), Now::Gone);
}
