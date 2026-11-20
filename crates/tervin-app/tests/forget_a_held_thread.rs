//! Forgetting a Thread whose agent Tervin still holds (#130).
//!
//! A held Thread's event pump goes on appending to the store for as long as its agent
//! runs, so a forget that went through came back in part: events with no row, under the
//! Thread the person asked to delete. Against a real `AppState` on a real SQLite file under
//! a redirected `HOME`, a real ACP agent over real pipes held the way `launch_thread`
//! registers one, and Stop's own body, `stop_before_retirement`. The registration itself
//! needs an `AppHandle` and is written here as `launch_thread` writes it; the pump is not
//! driven, for the same reason.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use tervin_app::commands::{forget_all_threads, forget_thread, launched_thread};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{stop_before_retirement, VerdictHost};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadId, Tier};

/// `AppState::new` reads `HOME`, which is one value per process.
static HOME: Mutex<()> = Mutex::new(());

const PYTHON: &str = "/usr/bin/python3";

/// The thirty seconds the other real Python fixtures allow for interpreter startup on a
/// loaded machine, not a product timeout.
const LAUNCH: Duration = Duration::from_secs(30);

/// Answers the handshake and then waits, as an agent between prompts does.
const AGENT: &str = r#"
import json, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {}, 'authMethods': []}
    elif method == 'session/new':
        result = {'sessionId': 'held-fixture'}
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

fn identity() -> AgentIdentity {
    AgentIdentity::new("held-fixture", "Held fixture", Tier::Structured)
}

#[tokio::test]
async fn forgetting_a_thread_whose_agent_is_still_held_is_refused_and_keeps_its_record() {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the ACP fixture needs {PYTHON}");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let state = {
        let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        std::env::set_var("HOME", home.path());
        AppState::new().expect("could not build application state")
    };
    let cwd = home.path().join("project");
    std::fs::create_dir_all(&cwd).unwrap();
    let script = cwd.join("agent.py");
    std::fs::write(&script, AGENT).unwrap();

    let id = ThreadId::new();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "held-fixture",
        "Held fixture",
        PYTHON.to_string(),
        vec![script.display().to_string()],
    );
    let launched = tokio::time::timeout(
        LAUNCH,
        runtime.launch(LaunchConfig::new(id.clone(), cwd.display().to_string())),
    )
    .await
    .expect("the launch timed out")
    .expect("the launch failed");
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = launched.session.into();
    assert!(session.is_running(), "the fixture agent is not running");

    // The record `launch_thread` writes, one event the pump appended, and the registration.
    let cwd_text = cwd.display().to_string();
    state
        .store
        .upsert_thread(&launched_thread(
            identity(),
            id.clone(),
            cwd_text,
            "held".into(),
            None,
        ))
        .unwrap();
    let said = TervinEvent::new(
        identity(),
        "Prompt",
        EventPayload::UserPrompted {
            text: "keep going".into(),
        },
    )
    .with_thread(id.clone());
    state.store.append_event(&said, None).unwrap();
    state.threads.write().insert(
        id.clone(),
        ThreadRuntime {
            session: session.clone(),
            profile_id: "held-fixture".into(),
            runtime_id: "held-fixture".into(),
            identity: identity(),
            cwd: PathBuf::from(&cwd),
        },
    );

    let refused = forget_thread(&state, &id).expect_err("a held Thread was forgotten");
    assert_eq!(refused.code, "thread_running");
    assert!(
        refused.message.contains("Stop the Thread"),
        "the refusal does not say what to do: {}",
        refused.message
    );
    let refused_all =
        forget_all_threads(&state).expect_err("every Thread was forgotten with one held");
    assert_eq!(refused_all.code, "thread_running");
    assert!(
        state.store.get_thread(&id).unwrap().is_some(),
        "a refused forget deleted the Thread's row"
    );
    assert_eq!(
        state.store.thread_events(&id, 10).unwrap().len(),
        1,
        "a refused forget deleted the Thread's events"
    );

    // Stop, through the body `thread_stop` runs, and the forget then goes through.
    stop_before_retirement(
        VerdictHost {
            board: state.work.clone(),
            git: state.git.clone(),
            root: state.project_root(),
            threads: &state.threads,
            worktrees: &state.worktrees,
            serial: &state.verdicts,
            containers: &state.containers,
        },
        &id,
    )
    .await
    .expect("the Thread did not stop");
    assert!(!state.threads.read().contains_key(&id));
    assert_eq!(forget_thread(&state, &id).unwrap(), 1);
    assert!(state.store.get_thread(&id).unwrap().is_none());
}

/// Answers the handshake and then exits, as an agent that crashed between prompts does.
const EXITS: &str = r#"
import json, sys
for line in sys.stdin:
    request = json.loads(line)
    method = request.get('method')
    if method == 'initialize':
        result = {'protocolVersion': 1, 'agentCapabilities': {}, 'authMethods': []}
    elif method == 'session/new':
        print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': {'sessionId': 'gone'}}), flush=True)
        sys.exit(0)
    else:
        continue
    print(json.dumps({'jsonrpc': '2.0', 'id': request['id'], 'result': result}), flush=True)
"#;

/// Review round 1's P2: a session the window still holds after its agent exited records
/// nothing, and the window offers no End Thread for it, so a refusal there left a record the
/// person could neither stop nor delete.
#[tokio::test]
async fn a_held_thread_whose_agent_has_exited_can_still_be_forgotten() {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the ACP fixture needs {PYTHON}");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let state = {
        let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
        std::env::set_var("HOME", home.path());
        AppState::new().expect("could not build application state")
    };
    let cwd = home.path().join("project");
    std::fs::create_dir_all(&cwd).unwrap();
    let script = cwd.join("agent.py");
    std::fs::write(&script, EXITS).unwrap();

    let id = ThreadId::new();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "held-fixture",
        "Held fixture",
        PYTHON.to_string(),
        vec![script.display().to_string()],
    );
    let launched = tokio::time::timeout(
        LAUNCH,
        runtime.launch(LaunchConfig::new(id.clone(), cwd.display().to_string())),
    )
    .await
    .expect("the launch timed out")
    .expect("the launch failed");
    let session: Arc<dyn agent_runtime::runtime::AgentSession> = launched.session.into();
    let deadline = tokio::time::Instant::now() + LAUNCH;
    while session.is_running() || session.accepts_input() {
        assert!(
            tokio::time::Instant::now() < deadline,
            "the fixture agent never exited"
        );
        tokio::time::sleep(Duration::from_millis(20)).await;
    }

    state
        .store
        .upsert_thread(&launched_thread(
            identity(),
            id.clone(),
            cwd.display().to_string(),
            "gone".into(),
            None,
        ))
        .unwrap();
    state.threads.write().insert(
        id.clone(),
        ThreadRuntime {
            session,
            profile_id: "held-fixture".into(),
            runtime_id: "held-fixture".into(),
            identity: identity(),
            cwd: PathBuf::from(&cwd),
        },
    );

    forget_thread(&state, &id).expect("a Thread whose agent had exited could not be forgotten");
    assert!(state.store.get_thread(&id).unwrap().is_none());
    forget_all_threads(&state).expect("Clear history was refused for an agent that had exited");
}
