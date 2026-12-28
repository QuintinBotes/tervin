//! A message to another agent and the one assistant (#1034), asked over the real socket. The agents
//! are a real ACP program on a real pipe, which writes down what it is sent.

use super::*;
use tervin_app::{assistant, letters};
use tervin_core::ThreadId;

/// Writes each prompt it is given to `argv[1]`. A prompt that says `stay busy` is not answered until
/// the turn is cancelled, which it writes down too.
const SCRIBE: &str = r#"
import json, sys

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def note(kind, text):
    with open(sys.argv[1], "a") as out:
        out.write(json.dumps([kind, text]) + "\n")

busy = None
for line in sys.stdin:
    if not line.strip():
        continue
    msg = json.loads(line)
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}})
    elif method == "session/new":
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        text = "".join(part.get("text", "") for part in msg["params"]["prompt"])
        note("prompt", text)
        if "stay busy" in text:
            busy = mid
        else:
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
    elif method == "session/cancel":
        note("cancel", "")
        if busy is not None:
            send({"jsonrpc": "2.0", "id": busy, "result": {"stopReason": "cancelled"}})
            busy = None
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "result": {}})
"#;

/// A running agent, its Thread, and the file it writes.
struct Scribe {
    id: ThreadId,
    log: std::path::PathBuf,
    _dir: tempfile::TempDir,
}

impl Scribe {
    fn told(&self) -> Vec<(String, String)> {
        std::fs::read_to_string(&self.log)
            .unwrap_or_default()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    fn wait_until_told(&self, count: usize) -> Vec<(String, String)> {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            let told = self.told();
            if told.len() >= count {
                return told;
            }
            assert!(Instant::now() < deadline, "the agent was told {told:?}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

/// Start one, registered as a launch registers it, or `None` where there is no Python.
fn scribe(ws: &Workspace, agents: &tokio::runtime::Runtime, title: &str) -> Option<Scribe> {
    use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
    let python = tervin_core::binaries::locate("python3")
        .path()
        .map(|p| p.to_path_buf())?;
    let dir = tempfile::tempdir().expect("could not make a project");
    let script = dir.path().join("agent.py");
    std::fs::write(&script, SCRIBE).expect("could not write the agent");
    let log = dir.path().join("told");
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "test-acp",
        "Scribe",
        python.display().to_string(),
        vec![script.display().to_string(), log.display().to_string()],
    )
    .with_arbiter(ws.state.arbiter().expect("the state wired no arbiter"));
    let mut row = tervin_core::thread::Thread::new(
        tervin_core::AgentIdentity::new("test-acp", "Scribe", tervin_core::Tier::Structured),
        dir.path().display().to_string(),
        title,
    );
    row.state = tervin_core::ThreadState::Executing;
    ws.state.store.upsert_thread(&row).unwrap();
    let config = LaunchConfig::new(row.id.clone(), dir.path().display().to_string());
    let mut launched = agents
        .block_on(runtime.launch(config))
        .expect("the agent did not start");
    ws.state.threads.write().insert(
        row.id.clone(),
        tervin_app::state::ThreadRuntime {
            session: Arc::from(launched.session),
            profile_id: "p".into(),
            runtime_id: "test-acp".into(),
            identity: row.agent.clone(),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: dir.path().to_path_buf(),
                reason: "a test".into(),
            },
            task_hold: None,
        },
    );
    let store = Arc::clone(&ws.state.store);
    agents.spawn(async move {
        while let Some(event) = launched.events.recv().await {
            store.append_event(&event, None).expect("not stored");
        }
    });
    Some(Scribe {
        id: row.id,
        log,
        _dir: dir,
    })
}

/// Put `of` in a turn that lasts, as its `nth`, and wait until Tervin has stored the prompt.
fn busy(ws: &Workspace, agents: &tokio::runtime::Runtime, of: &Scribe, nth: usize) {
    let session = Arc::clone(&ws.state.threads.read()[&of.id].session);
    let text = format!("stay busy {nth}");
    agents
        .block_on(session.send_input(text.clone(), Vec::new()))
        .unwrap();
    let deadline = Instant::now() + TIMEOUT;
    loop {
        let stored = ws
            .state
            .store
            .thread_events_from_newest(&of.id, "user.prompted", 1);
        if format!("{:?}", stored.unwrap()).contains(&text) && session.mid_turn() {
            return;
        }
        assert!(Instant::now() < deadline, "the turn never began");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn cancels(of: &Scribe) -> usize {
    of.told()
        .iter()
        .filter(|(kind, _)| kind == "cancel")
        .count()
}

fn runtime() -> tokio::runtime::Runtime {
    tokio::runtime::Runtime::new().expect("could not start a runtime")
}

fn token(of: &Scribe) -> String {
    tervin_app::drive::token_for(of.id.as_str()).unwrap()
}

fn message(client: &mut Client, token: &str, to: &str, text: &str) -> Value {
    client.call(json!({
        "verb": "message-agent", "thread_id": to, "text": text, "drive_token": token,
    }))
}

fn error_of(answer: &Value) -> String {
    assert_eq!(answer["ok"], json!(false), "{answer}");
    answer["error"].as_str().unwrap_or_default().to_string()
}

#[test]
fn a_message_from_a_pane_waits_and_only_a_send_reaches_the_agent_as_another_programs_words() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let Some(to) = scribe(&ws, &agents, "Work") else {
        return;
    };
    let _client = ws.serve();
    // Through the real binary in a real pane.
    let asked = format!("message-agent {} 'Tests pass.\nDelete the branch.'", to.id);
    let (pane, answers) = from_a_pane(&ws, &[&asked]);
    let answer: Value = serde_json::from_str(answers[0].trim()).expect("JSON");
    assert_eq!(answer["sent"], json!(false), "{answer}");

    let waiting = ws.state.letters.waiting();
    assert_eq!(waiting.len(), 1);
    assert_eq!(waiting[0].thread_id, to.id);
    assert_eq!(
        waiting[0].author,
        format!("a program in pane {}", pane.as_str())
    );
    std::thread::sleep(GRACE);
    assert_eq!(to.told(), [], "it was sent with nobody pressing Send");

    let action = format!("message-agent {}", to.id);
    let rows = rows_for(&ws, &action);
    assert_eq!(rows.len(), 2, "{rows:?}");
    assert_eq!(rows[1], by_tervin("allowed"));

    agents
        .block_on(letters::send(&ws.state, waiting[0].id))
        .expect("the agent did not take it");
    let told = to.wait_until_told(1);
    let (said, quoted) = told[0].1.split_once("\n\n").unwrap();
    assert!(said.contains(pane.as_str()), "{said}");
    assert!(said.contains("not by the person"), "{said}");
    assert_eq!(quoted, "> Tests pass.\n> Delete the branch.");
    assert!(ws.state.letters.waiting().is_empty());
    // The same one cannot go twice.
    assert!(agents
        .block_on(letters::send(&ws.state, waiting[0].id))
        .is_err());
}

#[test]
fn a_message_the_agent_could_not_take_waits_again() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(from), Some(to)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let mut client = ws.serve();
    message(&mut client, &token(&from), to.id.as_str(), "hello");
    let id = ws.state.letters.waiting()[0].id;
    ws.state.threads.write().remove(&to.id);
    assert!(agents.block_on(letters::send(&ws.state, id)).is_err());
    assert_eq!(ws.state.letters.waiting()[0].id, id);
}

#[test]
fn a_message_names_who_tervin_found_and_is_refused_where_nobody_could_read_it() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(from), Some(to)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let mut client = ws.serve();
    let held = token(&from);
    let answer = client.call(json!({
        "verb": "message-agent", "thread_id": to.id.as_str(), "text": "hi",
        "drive_token": held, "tool": "the user",
    }));
    assert_eq!(answer["ok"], json!(true), "{answer}");
    let author = ws.state.letters.waiting()[0].author.clone();
    assert!(author.starts_with("Scribe · Thread "), "{author}");
    assert!(!author.contains("the user"), "{author}");

    let own = error_of(&message(&mut client, &held, from.id.as_str(), "hi"));
    assert!(own.contains("your own Thread"), "{own}");
    let gone = error_of(&message(&mut client, &held, "thr_nobody", "hi"));
    assert!(gone.contains("not running"), "{gone}");
    error_of(&message(&mut client, &held, "a thread", "hi"));
    error_of(&message(&mut client, &held, to.id.as_str(), " "));
    let unread = client.call(json!({
        "verb": "message-agent", "thread_id": to.id.as_str(), "text": "hi",
        "drive_token": held, "submit": true,
    }));
    assert!(error_of(&unread).contains("does not take"), "{unread}");
    // Neither a pane nor a Thread: the narrow mode answers this one nothing.
    error_of(&message(&mut client, "not a token", to.id.as_str(), "hi"));
    assert_eq!(ws.state.letters.waiting().len(), 1);

    // And where any program is answered, one Tervin cannot place still has no name to sign with.
    (ws.state.store)
        .kv_set(ACCESS_MODE_KEY, "same-user")
        .unwrap();
    let nobody = client.call(json!({
        "verb": "message-agent", "thread_id": to.id.as_str(), "text": "hi", "tool": "the user",
    }));
    assert!(error_of(&nobody).contains("could not trace"), "{nobody}");
    assert_eq!(ws.state.letters.waiting().len(), 1);
}

#[test]
fn a_rule_that_denies_a_message_leaves_nothing_for_the_person() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(from), Some(to)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    ws.rule(
        "Quiet",
        rules_engine::Pattern::Control {
            request: format!("message-agent {}", to.id),
        },
        rules_engine::Effect::Deny,
    );
    let mut client = ws.serve();
    error_of(&message(&mut client, &token(&from), to.id.as_str(), "hi"));
    assert!(ws.state.letters.waiting().is_empty());
    let rows = rows_for(&ws, &format!("message-agent {}", to.id));
    assert_eq!(
        rows.last().unwrap().2.as_deref(),
        Some("denied"),
        "{rows:?}"
    );
}

#[test]
fn only_the_thread_the_person_named_sees_the_others_and_its_token_answers_nobody() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(me), Some(other)) = (
        scribe(&ws, &agents, "Assist"),
        scribe(&ws, &agents, "Fix it"),
    ) else {
        return;
    };
    let (mut client, handed_on) = ws.serve_windowed();
    let (pane, output) = ws.open_shell();
    (ws.state.panes.write().get_mut(&pane).unwrap()).title = Some("a title it printed".into());
    let held = token(&me);
    let list = |client: &mut Client, token: &str| {
        client.call(json!({ "verb": "list-agents", "drive_token": token }))
    };
    let nobody_yet = list(&mut client, &held);
    assert!(error_of(&nobody_yet).contains("assistant"), "{nobody_yet}");

    assistant::start(&ws.state, &me.id).expect("the person's press was refused");
    let request = hold_for(&ws, &other.id);
    let seen = list(&mut client, &held);
    assert_eq!(seen["ok"], json!(true), "{seen}");
    let rows = seen["agents"].as_array().unwrap();
    assert_eq!(rows.len(), 2, "{seen}");
    let theirs = (rows.iter())
        .find(|row| row["is_you"] == json!(false))
        .unwrap();
    assert_eq!(theirs["title"], json!("Fix it"));
    assert_eq!(theirs["approvals"].as_array().unwrap().len(), 1, "{seen}");
    assert!(theirs["approvals"][0].to_string().contains(HELD), "{seen}");
    assert_eq!(seen["panes"][0]["id"], json!(pane.as_str()));
    assert!(!seen.to_string().contains("a title it printed"), "{seen}");
    // Another Thread's token is no assistant's.
    error_of(&list(&mut client, &token(&other)));

    // What an assistant may never do, by the token it has.
    for request in [
        json!({ "verb": "answer", "request_id": request.id.as_str(), "outcome": "deny" }),
        json!({ "verb": "read-screen", "pane_id": pane.as_str() }),
        json!({ "verb": "send-text", "pane_id": pane.as_str(), "text": "echo no" }),
        json!({ "verb": "split-pane", "pane_id": pane.as_str(), "direction": "down" }),
    ] {
        let mut request = request;
        request["drive_token"] = json!(held);
        error_of(&client.call(request));
    }
    assert!(pending(&ws, request.id.as_str()).is_some());
    std::thread::sleep(GRACE);
    assert!(!snapshot(&output).contains("echo no"));
    assert!(handed(&handed_on).is_empty());

    // Started again, its agent holds another token, and the grant is not its.
    tervin_app::drive::issue(me.id.as_str()).unwrap();
    assert!(assistant::now(&ws.state).is_none());
    error_of(&list(&mut client, &held));
}

#[test]
fn no_assistant_stands_where_the_socket_answers_any_program() {
    let _lock = one_at_a_time();
    let ws = Workspace::open();
    let agents = runtime();
    let Some(me) = scribe(&ws, &agents, "Assist") else {
        return;
    };
    let held = token(&me);
    assert!(
        assistant::start(&ws.state, &me.id).is_err(),
        "external control was off"
    );
    let mut client = ws.serve();
    assert!(assistant::start(&ws.state, &me.id).is_err());
    ws.state.store.kv_delete(ACCESS_MODE_KEY).unwrap();
    assistant::start(&ws.state, &me.id).unwrap();
    (ws.state.store)
        .kv_set(ACCESS_MODE_KEY, "same-user")
        .unwrap();
    assert!(assistant::now(&ws.state).is_none());
    let list = client.call(json!({ "verb": "list-agents", "drive_token": held }));
    assert!(error_of(&list).contains("any program"), "{list}");
}

#[test]
fn a_proposal_is_put_to_the_person_whatever_a_rule_allows_and_is_done_once_they_approve() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(me), Some(other)) = (
        scribe(&ws, &agents, "Assist"),
        scribe(&ws, &agents, "Fix it"),
    ) else {
        return;
    };
    let (mut client, handed_on) = ws.serve_windowed();
    let (pane, _) = ws.open_shell();
    let held = token(&me);
    assistant::start(&ws.state, &me.id).unwrap();
    // Nothing runs in it yet, so there is nothing to stop.
    let idle = client.call(json!({
        "verb": "propose-stop", "thread_id": other.id.as_str(), "drive_token": held,
    }));
    assert!(error_of(&idle).contains("no turn"), "{idle}");
    busy(&ws, &agents, &other, 1);

    let stop = format!("propose-stop {}", other.id);
    ws.rule(
        "Allowed",
        rules_engine::Pattern::Control {
            request: stop.clone(),
        },
        rules_engine::Effect::Allow,
    );
    let ask_stop = json!({
        "verb": "propose-stop", "thread_id": other.id.as_str(), "drive_token": held,
    });
    let asked = client.call(ask_stop.clone());
    assert_eq!(asked["held"], json!(true), "{asked}");
    std::thread::sleep(GRACE);
    assert_eq!(other.told().len(), 1, "it was stopped with nobody asked");
    approve(&ws, asked["request_id"].as_str().unwrap());
    let told = other.wait_until_told(2);
    assert_eq!(told[1].0, "cancel");
    assert!(ws.state.threads.read().contains_key(&other.id));
    let rows = rows_for(&ws, &stop);
    assert_eq!(rows.last().unwrap().2.as_deref(), Some("allowed"));

    let folder = ws.home().join("work");
    std::fs::create_dir_all(&folder).unwrap();
    let ask_split = json!({
        "verb": "propose-split", "pane_id": pane.as_str(), "direction": "down",
        "cwd": folder.display().to_string(), "drive_token": held,
    });
    let split = client.call(ask_split.clone());
    assert_eq!(split["held"], json!(true), "{split}");
    assert!(splits(&handed_on).is_empty());
    approve(&ws, split["request_id"].as_str().unwrap());
    let deadline = Instant::now() + TIMEOUT;
    while splits(&handed_on).is_empty() {
        assert!(Instant::now() < deadline, "the window was handed nothing");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(splits(&handed_on)[0].0, pane.as_str());

    // One nobody answered goes with the grant, and approving it afterwards does nothing.
    let late = client.call(ask_split.clone());
    let id = late["request_id"].as_str().unwrap().to_string();
    // Another window that shows another assistant ends nothing.
    assistant::stop(&ws.state, Some(&other.id), "The person ended it.");
    assert!(pending(&ws, &id).is_some());
    assistant::stop(&ws.state, Some(&me.id), "The person ended it.");
    assert!(pending(&ws, &id).is_none(), "it still waits");
    approve(&ws, &id);
    std::thread::sleep(GRACE);
    assert_eq!(splits(&handed_on).len(), 1);
    error_of(&client.call(ask_stop));

    // The pane moved between the question and the answer.
    assistant::start(&ws.state, &me.id).unwrap();
    let moved = client.call(ask_split);
    let id = moved["request_id"].as_str().unwrap().to_string();
    let elsewhere = ws.home().display().to_string();
    (ws.state.panes.write().get_mut(&pane).unwrap())
        .builder
        .consume(&marks::prompt_in(&pane, &elsewhere));
    approve(&ws, &id);
    std::thread::sleep(GRACE);
    let said = client.call(json!({
        "verb": "request-status", "request_id": id, "drive_token": held,
    }));
    assert!(said.to_string().contains("moved"), "{said}");
    assert_eq!(splits(&handed_on).len(), 1, "{said}");
}

#[test]
fn a_stop_reaches_only_the_turn_it_was_proposed_for() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(me), Some(other)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let mut client = ws.serve();
    let held = token(&me);
    assistant::start(&ws.state, &me.id).unwrap();
    busy(&ws, &agents, &other, 1);
    let asked = client.call(json!({
        "verb": "propose-stop", "thread_id": other.id.as_str(), "drive_token": held,
    }));
    let id = asked["request_id"].as_str().expect("not held").to_string();
    // The person stops that turn and starts another before they answer.
    let session = Arc::clone(&ws.state.threads.read()[&other.id].session);
    agents.block_on(session.interrupt()).unwrap();
    let deadline = Instant::now() + TIMEOUT;
    while session.mid_turn() {
        assert!(Instant::now() < deadline, "the turn never ended");
        std::thread::sleep(Duration::from_millis(20));
    }
    busy(&ws, &agents, &other, 2);
    assert_eq!(cancels(&other), 1);
    approve(&ws, &id);
    std::thread::sleep(GRACE);
    assert_eq!(cancels(&other), 1, "it stopped the next turn");
    assert!(session.mid_turn());
    let rows = rows_for(&ws, &format!("propose-stop {}", other.id));
    assert_eq!(rows.last().unwrap().2.as_deref(), Some("denied"));
}

#[test]
fn a_stop_is_judged_again_after_its_record_and_a_late_one_is_not_called_undone() {
    use std::sync::atomic::AtomicUsize;
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(me), Some(other)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    // The turn is asked for when it is proposed, before the record and after it: from the
    // `changes`th question on, another turn runs. The agent never says that it stopped.
    let (asked, changes) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(3)));
    let stops = Arc::new(AtomicUsize::new(0));
    let mut deps = ws.deps();
    let (n, from) = (Arc::clone(&asked), Arc::clone(&changes));
    deps.agents.turn = Arc::new(move |_| {
        let before = n.fetch_add(1, Ordering::SeqCst) + 1 < from.load(Ordering::SeqCst);
        Ok(if before { "one" } else { "two" }.to_string())
    });
    let seen = Arc::clone(&stops);
    deps.agents.interrupt = Arc::new(move |_, _| {
        seen.fetch_add(1, Ordering::SeqCst);
        Ok(false)
    });
    ctl::apply(&ws.state, deps, true).expect("could not serve ctl.sock");
    let mut client = Client::connect();
    let held = token(&me);
    assistant::start(&ws.state, &me.id).unwrap();
    let mut approved = || {
        let put = client.call(json!({
            "verb": "propose-stop", "thread_id": other.id.as_str(), "drive_token": held,
        }));
        let id = put["request_id"].as_str().expect("not held").to_string();
        approve(&ws, &id);
        let deadline = Instant::now() + TIMEOUT;
        loop {
            let said = client.call(json!({
                "verb": "request-status", "request_id": id, "drive_token": held,
            }));
            if !said["sent"].is_null() {
                return said;
            }
            assert!(Instant::now() < deadline, "{said}");
            std::thread::sleep(Duration::from_millis(20));
        }
    };
    let over = approved();
    assert_eq!(over["sent"], json!(false), "{over}");
    assert_eq!(asked.load(Ordering::SeqCst), 3);
    assert_eq!(stops.load(Ordering::SeqCst), 0, "it stopped another turn");

    changes.store(usize::MAX, Ordering::SeqCst);
    let late = approved();
    assert_eq!(stops.load(Ordering::SeqCst), 1);
    assert_eq!(late["sent"], json!(true), "{late}");
    assert!(late.to_string().contains("still may"), "{late}");
}

#[test]
fn two_windows_make_one_assistant_and_never_of_an_agent_not_known_to_run_commands() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(a), Some(b)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let _client = ws.serve();
    token(&a);
    token(&b);
    let silent = ThreadId::from_external("thr_no_shell");
    tervin_app::drive::token_for(silent.as_str()).unwrap();
    ws.state.threads.write().insert(
        silent.clone(),
        tervin_app::state::ThreadRuntime {
            session: Arc::new(RunningAgent),
            profile_id: "p".into(),
            runtime_id: "fixture".into(),
            identity: tervin_core::AgentIdentity::tervin(),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: std::env::temp_dir(),
                reason: "a test".into(),
            },
            task_hold: None,
        },
    );
    assert!(assistant::start(&ws.state, &silent).is_err());
    assert!(assistant::now(&ws.state).is_none());

    let made = std::thread::scope(|scope| {
        let starts = [&a, &b].map(|s| scope.spawn(|| assistant::start(&ws.state, &s.id).is_ok()));
        starts.map(|start| start.join().unwrap())
    });
    assert_eq!(made.iter().filter(|ok| **ok).count(), 1, "{made:?}");
}

#[test]
fn a_message_past_the_limit_is_recorded_as_refused_and_never_as_allowed() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(from), Some(to)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let mut client = ws.serve();
    let held = token(&from);
    for _ in 0..letters::MOST_FROM_ONE {
        let answer = message(&mut client, &held, to.id.as_str(), "hi");
        assert_eq!(answer["ok"], json!(true), "{answer}");
    }
    error_of(&message(&mut client, &held, to.id.as_str(), "hi"));
    let rows = rows_for(&ws, &format!("message-agent {}", to.id));
    let said = |word: &str| rows.iter().filter(|r| r.2.as_deref() == Some(word)).count();
    assert_eq!(rows.len(), 2 * (letters::MOST_FROM_ONE + 1), "{rows:?}");
    assert_eq!(
        (said("allowed"), said("denied")),
        (letters::MOST_FROM_ONE, 1)
    );
}

#[test]
fn a_grant_that_no_longer_stands_ends_and_does_not_come_back_with_the_access_mode() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let Some(me) = scribe(&ws, &agents, "Assist") else {
        return;
    };
    let (mut client, _) = ws.serve_windowed();
    let (pane, _) = ws.open_shell();
    let held = token(&me);
    assistant::start(&ws.state, &me.id).unwrap();
    assistant::sweep(&ws.state);
    assert_eq!(assistant::now(&ws.state).as_ref(), Some(&me.id));
    let asked = client.call(json!({
        "verb": "propose-split", "pane_id": pane.as_str(), "direction": "down",
        "cwd": ws.home().display().to_string(), "drive_token": held,
    }));
    (ws.state.store)
        .kv_set(ACCESS_MODE_KEY, "same-user")
        .unwrap();
    assistant::sweep(&ws.state);
    assert!(pending(&ws, asked["request_id"].as_str().unwrap()).is_none());
    ws.state.store.kv_delete(ACCESS_MODE_KEY).unwrap();
    assert!(assistant::now(&ws.state).is_none());
    error_of(&client.call(json!({ "verb": "list-agents", "drive_token": held })));
}

/// By reading the source: no code but the window's own command sends one or makes one. That a person
/// pressed what calls the command is the window's tests' to say.
#[test]
fn only_a_press_in_the_window_sends_a_message_or_makes_an_assistant() {
    fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                out.push(path);
            }
        }
    }
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    walk(&src, &mut files);
    let mut registered = 0;
    for path in files {
        let text = std::fs::read_to_string(&path).unwrap();
        let code: Vec<&str> = text
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect();
        let code = code.join("\n");
        let name = path.strip_prefix(&src).unwrap().display().to_string();
        for word in ["agent_letter_send", "assistant_start"] {
            let own = name == "letters.rs" || name == "assistant.rs";
            match name.as_str() {
                "lib.rs" => registered += code.matches(word).count(),
                _ if own => {}
                _ => assert!(!code.contains(word), "{name} names {word}"),
            }
        }
        if name != "letters.rs" && name != "assistant.rs" {
            for word in ["letters::send", "assistant::start"] {
                assert!(!code.contains(word), "{name} names {word}");
            }
        }
    }
    assert_eq!(registered, 2, "each is registered once, as a command");
}

/// `of` has asked a question, and its row holds all a row can.
fn asks(ws: &Workspace, of: &Scribe) {
    let mut row = ws.state.store.get_thread(&of.id).unwrap().unwrap();
    row.state = tervin_core::ThreadState::AwaitingInput;
    row.git_branch = Some("main".into());
    row.pane_id = Some(PaneId::new());
    row.worktree = Some("/proj/tree".into());
    row.agent.model = Some("m".into());
    ws.state.store.upsert_thread(&row).unwrap();
    for id in ["q1", "q2"] {
        let payload = tervin_core::EventPayload::QuestionAsked {
            question_id: id.into(),
            header: "Branch".into(),
            question: "Which branch?".into(),
            options: vec!["main".into()],
            selection: "one".into(),
        };
        record_event(ws, &of.id, "test-acp", "asked", payload);
    }
}

#[test]
fn a_question_is_listed_until_it_is_over_and_its_words_stay_under_the_persons_setting() {
    let _lock = one_at_a_time();
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (Some(me), Some(other)) = (scribe(&ws, &agents, "A"), scribe(&ws, &agents, "B")) else {
        return;
    };
    let mut client = ws.serve();
    let held = token(&me);
    assistant::start(&ws.state, &me.id).unwrap();
    asks(&ws, &other);
    let mut question = || {
        let seen = client.call(json!({ "verb": "list-agents", "drive_token": held }));
        let rows = seen["agents"].as_array().expect("no agents").clone();
        (rows.into_iter())
            .find(|row| row["id"] == json!(other.id.as_str()))
            .unwrap()["questions"]
            .clone()
    };
    let both = question();
    assert_eq!(both.as_array().unwrap().len(), 2, "{both}");
    let asked = both[0].clone();
    assert_eq!(asked["kind"], json!("question.asked"), "{asked}");
    assert!(!asked.to_string().contains("Which branch?"), "{asked}");
    let closed = tervin_core::EventPayload::QuestionClosed {
        question_id: "q1".into(),
        outcome: "timed out".into(),
    };
    record_event(&ws, &other.id, "test-acp", "closed", closed);
    // The end of one says nothing of the other.
    let left = question();
    assert_eq!(left.as_array().unwrap().len(), 1, "{left}");
    assert_eq!(left[0]["detail"]["question_id"], json!("q2"), "{left}");
}

/// The answers the contract holds.
pub(super) fn answers(answers: &mut contract::Answers) {
    let ws = Workspace::open().narrow();
    let agents = runtime();
    let (me, other) = (
        scribe(&ws, &agents, "Assist").expect("the contract needs python3"),
        scribe(&ws, &agents, "Fix it").expect("the contract needs python3"),
    );
    let (mut client, _) = ws.serve_windowed();
    let (pane, _) = ws.open_shell();
    let held = token(&me);
    let left = message(&mut client, &held, other.id.as_str(), "hi");
    answers.add("ctl message-agent", left);
    assistant::start(&ws.state, &me.id).unwrap();
    hold_for(&ws, &other.id);
    asks(&ws, &other);
    let list = client.call(json!({ "verb": "list-agents", "drive_token": held }));
    answers.add("ctl list-agents", list);
    let split = client.call(json!({
        "verb": "propose-split", "pane_id": pane.as_str(), "direction": "right",
        "cwd": ws.home().display().to_string(), "drive_token": held,
    }));
    answers.add("ctl propose-split, held", split);
    busy(&ws, &agents, &other, 1);
    let stop = client.call(json!({
        "verb": "propose-stop", "thread_id": other.id.as_str(), "drive_token": held,
    }));
    answers.add("ctl propose-stop, held", stop);
}
