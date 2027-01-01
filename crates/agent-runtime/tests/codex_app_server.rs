//! The Codex app-server contract Tervin is built against, held against the installed CLI.
//!
//! Spec 027 moves Codex Threads from `codex exec --json`, which cannot be gated, onto
//! `codex app-server`, which asks its client before acting outside the sandbox. Every
//! method and value below is one the adapter sends or matches on. The CLI publishes its
//! own schema, so a rename upstream is caught here, by the schema, rather than by a
//! Thread that silently stops being asked about anything.

use agent_runtime::codex::CodexRuntime;
use agent_runtime::runtime::{AgentRuntime, Attachment, LaunchConfig, LaunchedSession};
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
    "thread/read",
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
    "hook/started",
    "hook/completed",
    "item/autoApprovalReview/completed",
    "model/rerouted",
    "skills/list",
    "skills/changed",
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
    "waitingOnUserInput",
    "activeFlags",
    "eventName",
    "statusMessage",
    "sourcePath",
    "sandboxPolicy",
    "readOnly",
    "workspaceWrite",
    "collabAgentToolCall",
    "\"approved\"",
    "\"denied\"",
    "rationale",
    "fromModel",
    "toModel",
    "includeTurns",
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
const FAKE_PEER: &str = include_str!("fixtures/fake_app_server.py");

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

/// What Tervin sent, in order, but for `skills/list`: that is asked beside the turn, so where
/// it lands among these is not fixed.
fn methods(got: &[serde_json::Value]) -> Vec<&str> {
    got.iter()
        .filter_map(|m| m["method"].as_str())
        .filter(|m| *m != "skills/list")
        .collect()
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
    let methods = methods(&got);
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
async fn an_effort_outside_the_token_syntax_never_reaches_thread_start() {
    for effort in ["\"high\"", "true", "-x", "HIGH"] {
        let Some(peer) = Peer::new() else { return };
        let mut config = peer.config("basic");
        config.effort = Some(effort.into());
        let refused = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out");
        let Err(error) = refused else {
            panic!("an effort of {effort:?} launched");
        };
        // The rule names `true` itself; the quoted value is the one that must not be echoed.
        assert!(
            !error.to_string().contains("\"high\""),
            "the refusal quoted the value: {error}"
        );
        let got = peer.received();
        assert!(
            !got.iter().any(|m| m["method"] == "thread/start"),
            "an effort of {effort:?} reached thread/start: {got:?}"
        );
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
async fn a_thread_codex_puts_in_a_wider_sandbox_than_asked_is_ended_and_sent_nothing() {
    let Some(peer) = Peer::new() else { return };
    let error = match launch(&peer, "wider").await {
        Ok(_) => panic!("a wider sandbox was accepted"),
        Err(e) => e.to_string(),
    };
    assert!(error.contains("dangerFullAccess"), "{error}");
    assert!(!peer.received().iter().any(|m| m["method"] == "turn/start"));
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

/// `exec` asks Tervin nothing, so a Codex that will not start with what it was told to leave out is
/// no Thread at all (#1070). One with nothing left out falls back as before.
#[tokio::test]
async fn a_codex_that_will_not_start_with_what_is_switched_off_is_not_run_ungated() {
    let Some(peer) = Peer::new() else { return };
    let home = peer.dir.path().join("codex-home");
    std::fs::create_dir(&home).unwrap();
    for (plugins, starts) in [(vec!["pdf@openai".to_string()], false), (vec![], true)] {
        let mut config = peer.config("mute");
        let home = home.display().to_string();
        config.env.push(("CODEX_HOME".into(), home));
        config.leave_out = Some(agent_runtime::LeaveOut {
            plugins,
            ..Default::default()
        });
        let runtime = CodexRuntime::new();
        let launched = tokio::time::timeout(TIMEOUT, runtime.launch(config)).await;
        let launched = launched.unwrap();
        let ran = || peer.log_lines().iter().any(|l| l.contains("EXEC"));
        match launched {
            Ok(mut launched) => {
                assert!(starts, "it ran with what could not be left out");
                drain(&mut launched).await;
                assert!(ran());
                let _ = launched.session.shutdown_and_wait().await;
            }
            Err(e) => {
                assert!(!starts, "{e}");
                let said = format!("{e}");
                assert!(
                    said.contains("did not start with what this project"),
                    "{said}"
                );
                assert!(!ran(), "it reached exec");
            }
        }
    }
}

#[tokio::test]
async fn a_thread_takes_its_second_prompt_in_the_same_child() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    drain(&mut launched).await;
    // Between turns, which only a session held open can say.
    assert!(launched.session.is_running());
    assert!(!launched.session.turn_active());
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

fn commit() -> Attachment {
    Attachment::Text {
        label: "commit 1".into(),
        text: "A commit:\n```text\n+b\n```".into(),
    }
}

fn image() -> Attachment {
    Attachment::Image {
        media_type: "image/png".into(),
        data: "iVBORw0KGgo=".into(),
    }
}

#[tokio::test]
async fn an_attachment_goes_ahead_of_the_prompt_as_its_exact_text_on_every_turn() {
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.attachments = vec![commit()];
    let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    drain(&mut launched).await;
    launched
        .session
        .send_input("and the tests".into(), vec![commit()])
        .await
        .expect("second prompt");
    drain(&mut launched).await;
    let turns = || -> Vec<String> {
        peer.received()
            .iter()
            .filter(|m| m["method"] == "turn/start")
            .map(|m| m["params"]["input"][0]["text"].as_str().unwrap().into())
            .collect()
    };
    assert_eq!(
        turns(),
        [
            "A commit:\n```text\n+b\n```\n\nlook at the parser",
            "A commit:\n```text\n+b\n```\n\nand the tests",
        ]
    );

    let refused = launched
        .session
        .send_input("look".into(), vec![image()])
        .await
        .unwrap_err();
    assert!(refused.to_string().contains("text only"), "{refused}");
    assert_eq!(turns().len(), 2, "a refused image sends no turn without it");
    let _ = launched.session.shutdown_and_wait().await;

    // At a launch, before anything is spawned.
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.attachments = vec![image()];
    let refused = CodexRuntime::new().launch(config).await.err().unwrap();
    assert!(refused.to_string().contains("text only"), "{refused}");
    assert!(peer.log_lines().is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_prompts_at_once_start_one_turn_and_the_other_is_not_sent() {
    // The composer and a handoff send can reach one session together. The turn is checked
    // and claimed under one lock, so exactly one starts and the other is refused before any
    // byte is written, which is the only refusal that lets a handoff keep its packet.
    let Some(peer) = Peer::new() else { return };
    for round in 0..30 {
        // "slow-turn": `turn/start` is answered late and the turn then stays open, so the
        // second prompt meets a turn that is claimed and has no id yet. It can neither start
        // one nor be steered into one, and is refused before anything is written.
        let _ = std::fs::remove_file(&peer.log);
        let mut config = peer.config("slow-turn");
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

/// Why the Thread failed, for a peer that dies in `scenario`.
async fn failed_because(scenario: &str) -> Option<String> {
    let peer = Peer::new()?;
    let mut launched = launch(&peer, scenario).await.expect("launch failed");
    let events = drain(&mut launched).await;
    let reason = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::ThreadFailed { reason, .. } => Some(reason.clone()),
            _ => None,
        })
        .expect("a dead child must fail the Thread");
    Some(reason)
}

#[tokio::test]
async fn a_child_that_dies_mid_turn_fails_the_thread_with_its_last_error_line() {
    let Some(reason) = failed_because("die").await else {
        return;
    };
    assert!(reason.contains("usage limit"), "{reason}");
}

#[tokio::test]
async fn a_last_error_line_read_after_the_exit_is_still_the_reason_given() {
    // Issue #131: under load the exit was handled before the last stderr line was read, and
    // the Thread said "exited (exit status: 3)" instead of why.
    let Some(reason) = failed_because("die-late").await else {
        return;
    };
    assert!(reason.contains("usage limit"), "{reason}");
}

#[tokio::test]
async fn a_commands_start_names_the_directory_it_runs_in_and_not_the_one_before() {
    // Issue #243: a Block takes its directory from its command's start event, which named
    // the previous command's directory.
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "cwd").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let started: Vec<Option<&str>> = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::CommandStarted { .. }))
        .map(|e| e.cwd.as_deref())
        .collect();
    assert_eq!(
        started,
        [Some("/elsewhere/one"), Some("/elsewhere/two")],
        "a command's start named another directory than the one Codex said it runs in"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

/// The cheapest model Codex offers, because a live run is on the owner's allowance.
const LIVE_MODEL: &str = "gpt-6-luna";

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
    assert!(!thread.is_empty());
    let _ = launched.session.shutdown_and_wait().await;
    // Not resumed here: on codex-cli 0.169.0 a thread that never had a turn has no rollout,
    // and `thread/read`, `thread/resume` and `thread/fork` all refuse it. The next test
    // spends one turn to have something to resume.
}

/// One one-word turn, then the thread resumed where it ran and forked into another
/// directory. Costs that one turn, so it runs only under `TERVIN_LIVE_CODEX`.
#[tokio::test]
async fn a_real_thread_resumes_where_it_ran_and_forks_anywhere_else() {
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    /// A one-word answer, many times over, and still finite.
    const TURN: Duration = Duration::from_secs(120);
    let project = tempfile::tempdir().unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string())
        .with_prompt("Reply with the single word: one");
    config.binary = Some(codex.clone());
    config.permission_mode = Some("read-only".into());
    config.model = Some(LIVE_MODEL.into());
    let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("the real app-server refused Tervin's thread/start");
    let ended = tokio::time::timeout(TURN, async {
        while let Some(event) = launched.events.recv().await {
            if let EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. } =
                event.payload
            {
                return Some(event.payload);
            }
        }
        None
    })
    .await
    .expect("the turn did not end");
    assert!(
        matches!(ended, Some(EventPayload::ThreadCompleted { .. })),
        "{ended:?}"
    );
    let thread = launched
        .session
        .session_metadata()
        .resume_id
        .expect("the real app-server named no thread");
    let _ = launched.session.shutdown_and_wait().await;

    // The same directory: the real server must take Tervin's `thread/resume` and its
    // policy as it took `thread/start`.
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string());
    config.binary = Some(codex.clone());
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
        Some(thread.as_str()),
        "the thread's own directory, read back with thread/read, must resume and not fork"
    );
    let _ = resumed.session.shutdown_and_wait().await;

    // And into another directory, a Task's fresh worktree: forked, under a new id.
    let elsewhere = tempfile::tempdir().unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), elsewhere.path().display().to_string());
    config.binary = Some(codex);
    let forked = tokio::time::timeout(TIMEOUT, CodexRuntime::new().resume(&thread, config))
        .await
        .expect("fork timed out")
        .expect("the real app-server refused Tervin's thread/fork");
    let fork_id = forked.session.session_metadata().resume_id;
    assert!(
        fork_id.is_some() && fork_id.as_deref() != Some(thread.as_str()),
        "a resume into another directory must fork: {fork_id:?}"
    );
    let _ = forked.session.shutdown_and_wait().await;
}

/// #1017. Costs one one-word turn and one summary: `TERVIN_LIVE_CODEX=1 cargo test -p agent-runtime
/// --test codex_app_server -- --nocapture a_real_codex_shortens`.
#[tokio::test]
async fn a_real_codex_shortens_its_conversation_and_says_so() {
    if std::env::var("TERVIN_LIVE_CODEX").as_deref() != Ok("1") {
        return;
    }
    let project = tempfile::tempdir().unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), project.path().display().to_string())
        .with_prompt("Reply with the single word: one");
    config.permission_mode = Some("read-only".into());
    config.model = Some(LIVE_MODEL.into());
    let mut launched = CodexRuntime::new().launch(config).await.unwrap();
    // A turn and a summary, and still finite.
    for shortened in [false, true] {
        if shortened {
            launched.session.compact().await.unwrap();
        }
        let mut seen = false;
        tokio::time::timeout(Duration::from_secs(240), async {
            while let Some(event) = launched.events.recv().await {
                seen |= event.kind() == "context.compacted";
                if matches!(event.kind(), "thread.completed" | "thread.failed") {
                    eprintln!("RECORD {} compacted={seen}", event.kind());
                    break;
                }
            }
        })
        .await
        .expect("the turn did not end");
        assert_eq!(seen, shortened);
    }
    let _ = launched.session.shutdown_and_wait().await;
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
    /// The runtime id and the whole input of each request, for the tests that read them.
    seen: Mutex<Vec<(String, serde_json::Value)>>,
    /// Set once a question nobody answered is no longer being asked.
    let_go: Arc<std::sync::atomic::AtomicBool>,
}

/// Says its question was let go of when it is dropped.
struct Asking(Arc<std::sync::atomic::AtomicBool>);
impl Drop for Asking {
    fn drop(&mut self) {
        self.0.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

impl TestArbiter {
    fn answering(answer: Option<ArbiterDecision>) -> Arc<Self> {
        Arc::new(Self {
            answer,
            asked: Mutex::new(Vec::new()),
            seen: Mutex::new(Vec::new()),
            let_go: Arc::default(),
        })
    }
    fn asked(&self) -> Vec<(String, tervin_core::Answering, String)> {
        self.asked.lock().unwrap().clone()
    }
}

#[async_trait::async_trait]
impl PermissionArbiter for TestArbiter {
    async fn decide(&self, request: ArbiterRequest<'_>) -> ArbiterDecision {
        self.seen
            .lock()
            .unwrap()
            .push((request.runtime_id.to_string(), request.input.clone()));
        self.asked.lock().unwrap().push((
            request.tool_name.to_string(),
            request.answering,
            request.input["command"].as_str().unwrap_or("").to_string(),
        ));
        match &self.answer {
            Some(answer) => answer.clone(),
            // A person who has not answered yet.
            None => {
                let _asking = Asking(self.let_go.clone());
                std::future::pending().await
            }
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

/// Spec 021 T034: Unknot's confinement is Claude Code hooks, which Codex runs none of, so what
/// answers here is Tervin Rules and the events say so.
#[tokio::test]
async fn an_unknot_command_codex_asks_about_is_answered_by_tervin_rules_and_never_by_unknot() {
    let refused = ArbiterDecision::Deny {
        reason: "not here".into(),
        role: None,
    };
    for (answer, decision) in [(ArbiterDecision::Allow, "accept"), (refused, "decline")] {
        let Some(peer) = Peer::new() else { return };
        let arbiter = TestArbiter::answering(Some(answer));
        let mut launched = gated(&peer, "gate-unknot", arbiter.clone())
            .await
            .expect("launch");
        let events = drain(&mut launched).await;
        assert_eq!(replies_to(&peer, 600)[0]["result"]["decision"], decision);
        assert_eq!(arbiter.asked()[0].2, "unknot graph hubs");
        let decided: Vec<_> = events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::PermissionGranted { authority, .. }
                | EventPayload::PermissionDenied { authority, .. } => {
                    Some((*authority, &e.summary))
                }
                _ => None,
            })
            .collect();
        assert_eq!(decided.len(), 1, "{decided:?}");
        assert_eq!(decided[0].0, tervin_core::events::DecisionAuthority::Tervin);
        let said = format!(
            "{} {}",
            decided[0].1,
            launched.session.permissions().explanation
        );
        assert!(said.contains("Tervin"), "{said}");
        assert!(!said.contains("Unknot"), "{said}");
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_command_a_person_denies_is_declined() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Deny {
        reason: "not today".into(),
        role: None,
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
    // Held, so the first reading is taken before anything was asked.
    let held = gated(&peer, "hold", arbiter.clone()).await.expect("launch");
    let before = held.session.permissions();
    assert!(
        !before.tervin_can_intercept,
        "an arbiter that was installed and never consulted is not a gate observed working"
    );
    assert!(
        before.explanation.contains("not confirmed"),
        "{}",
        before.explanation
    );
    let _ = held.session.shutdown_and_wait().await;

    let Some(peer) = Peer::new() else { return };
    let mut launched = gated(&peer, "gate", arbiter).await.expect("launch");
    drain(&mut launched).await;
    // The peer sent `serverRequest/resolved` for the request Tervin answered.
    assert!(launched.session.permissions().tervin_can_intercept);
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
    // And it is not still waiting on a person, who could be there for the next turn.
    for _ in 0..100 {
        if arbiter.let_go.load(std::sync::atomic::Ordering::SeqCst) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(arbiter.let_go.load(std::sync::atomic::Ordering::SeqCst));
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
        role: None,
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
        role: None,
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
    config.model = Some(LIVE_MODEL.into());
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
    let methods = methods(&got);
    // The thread's recorded directory is read first. The peer spells it as the OS does
    // (`/private/var/…` for `/var/…` on macOS), so this also holds that one directory
    // under two spellings is still the same directory and is not forked.
    assert_eq!(
        methods,
        [
            "initialize",
            "initialized",
            "thread/read",
            "thread/resume",
            "turn/start"
        ]
    );
    assert_eq!(got[2]["params"]["threadId"], "thr_old");
    let resume = &got[3]["params"];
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

#[tokio::test]
async fn resume_into_a_new_worktree_forks_and_rebinds_the_resume_id() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = tokio::time::timeout(
        TIMEOUT,
        CodexRuntime::new().resume("thr_old", peer.config("fork-elsewhere")),
    )
    .await
    .expect("resume timed out")
    .expect("resume failed");
    drain(&mut launched).await;
    let got = peer.received();
    let methods = methods(&got);
    assert_eq!(
        methods,
        [
            "initialize",
            "initialized",
            "thread/read",
            "thread/fork",
            "turn/start"
        ],
        "a thread recorded in another directory is forked, never resumed into this one"
    );
    let fork = &got[3]["params"];
    assert_eq!(fork["threadId"], "thr_old");
    assert_eq!(fork["cwd"], peer.dir.path().display().to_string());
    assert_eq!(fork["approvalPolicy"], "on-request");
    assert_eq!(fork["approvalsReviewer"], "user");
    assert_eq!(fork["sandbox"], "workspace-write");
    assert!(fork.get("serviceName").is_none(), "{fork}");
    // From here the Thread is the fork, and its first prompt goes there.
    assert_eq!(got[4]["params"]["threadId"], "thr_fork");
    assert_eq!(
        launched.session.session_metadata().resume_id.as_deref(),
        Some("thr_fork")
    );
    assert!(launched
        .session
        .diagnostics()
        .iter()
        .any(|d| d.message.contains("thr_old") && d.message.contains("thr_fork")));
    let _ = launched.session.shutdown_and_wait().await;
}

/// A person's Fork (#915) is a copy wherever it runs, where a resume in the same directory goes on
/// with the original. With no prompt, no turn starts.
#[tokio::test]
async fn a_fork_never_resumes_the_original_and_starts_no_turn() {
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.prompt = None;
    let launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().fork("thr_old", config))
        .await
        .expect("fork timed out")
        .expect("fork failed");
    let got = peer.received();
    let sent = methods(&got);
    assert!(sent.contains(&"thread/fork"), "{sent:?}");
    assert!(!sent.contains(&"thread/resume"), "{sent:?}");
    assert!(!sent.contains(&"turn/start"), "{sent:?}");
    assert_eq!(
        launched.session.session_metadata().resume_id.as_deref(),
        Some("thr_fork")
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_thread_codex_cannot_read_is_neither_resumed_nor_forked_on_a_guess() {
    let Some(peer) = Peer::new() else { return };
    let error = match tokio::time::timeout(
        TIMEOUT,
        CodexRuntime::new().resume("thr_old", peer.config("unreadable")),
    )
    .await
    .expect("resume timed out")
    {
        Ok(_) => panic!("a thread Codex could not read was resumed anyway"),
        Err(e) => e.to_string(),
    };
    assert!(error.contains("thread not loaded"), "{error}");
    let methods: Vec<String> = peer
        .received()
        .iter()
        .filter_map(|m| m["method"].as_str().map(String::from))
        .collect();
    assert!(
        !methods
            .iter()
            .any(|m| m == "thread/resume" || m == "thread/fork"),
        "{methods:?}"
    );
    assert!(
        !peer.log_lines().iter().any(|l| l.starts_with("EXEC")),
        "nor handed to the ungated path"
    );
}

/// Set in the copy of this binary that runs the relative-directory test.
const RELATIVE_CWD_CHILD: &str = "TERVIN_TEST_RELATIVE_CWD_CHILD";

/// Code review round 1's input: Tervin runs in `/w`, the launch directory is `repo`, the
/// thread was recorded in `/w/repo`, and `/w/repo/repo` exists. Codex reads a relative
/// `cwd` against its own directory, so `repo` sent to a child already in `/w/repo` names
/// `/w/repo/repo`: the old thread continued, unforked, somewhere else.
#[tokio::test]
async fn a_relative_launch_directory_reaches_codex_as_one_absolute_directory() {
    const NAME: &str = "a_relative_launch_directory_reaches_codex_as_one_absolute_directory";
    // Tervin's directory is the process's, shared by every test in this binary, so the
    // claim is run in a copy of the binary that runs this test and nothing else.
    if std::env::var_os(RELATIVE_CWD_CHILD).is_none() {
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", NAME, "--nocapture", "--test-threads=1"])
            .env(RELATIVE_CWD_CHILD, "1")
            .output()
            .expect("run this test in a copy of the binary");
        let said = String::from_utf8_lossy(&out.stdout).to_string()
            + &String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "{said}");
        assert!(said.contains("1 passed"), "the copy ran nothing: {said}");
        return;
    }
    let Some(peer) = Peer::new() else { return };
    let w = peer.dir.path();
    std::fs::create_dir_all(w.join("repo").join("repo")).unwrap();
    std::env::set_current_dir(w).unwrap();
    let relative = |scenario| {
        let mut config = peer.config(scenario);
        config.cwd = "repo".into();
        config
    };
    let runtime = CodexRuntime::new();
    // The peer answers `thread/read` with its own directory, so the resume, rather than a
    // fork, also says the child ran in the directory the requests name.
    for (resume, scenario) in [
        (None, "basic"),
        (Some("thr_old"), "basic"),
        (Some("thr_old"), "fork-elsewhere"),
    ] {
        let config = relative(scenario);
        let launched = match resume {
            Some(id) => runtime.resume(id, config).await,
            None => runtime.launch(config).await,
        };
        let mut launched = launched.expect("launch failed");
        drain(&mut launched).await;
        let _ = launched.session.shutdown_and_wait().await;
    }

    let got = peer.received();
    let methods = methods(&got);
    for method in ["thread/start", "thread/resume", "thread/fork"] {
        assert!(
            methods.contains(&method),
            "{method} was not sent: {methods:?}"
        );
    }
    let repo = std::fs::canonicalize(w.join("repo")).unwrap();
    for message in &got {
        let Some(cwd) = message["params"]["cwd"].as_str() else {
            continue;
        };
        assert!(Path::new(cwd).is_absolute(), "a relative cwd: {message}");
        assert_eq!(std::fs::canonicalize(cwd).unwrap(), repo, "{message}");
    }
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

// ------------------------------------------- spec 027, the tasks after the first gate

/// Events until one satisfies `done`, or the bound runs out.
async fn drain_until(
    launched: &mut LaunchedSession,
    done: impl Fn(&TervinEvent) -> bool,
) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    let _ = tokio::time::timeout(TIMEOUT, async {
        while let Some(event) = launched.events.recv().await {
            let stop = done(&event);
            events.push(event);
            if stop {
                break;
            }
        }
    })
    .await;
    events
}

/// Whether an unclassified event points at a kept body containing `needle`: the row
/// shows an excerpt, and the pointer has to lead to everything Codex sent.
fn kept_whole(
    events: &[TervinEvent],
    raws: &mut tokio::sync::mpsc::UnboundedReceiver<(String, String)>,
    needle: &str,
) -> bool {
    let mut bodies = std::collections::HashMap::new();
    while let Ok((pointer, body)) = raws.try_recv() {
        bodies.insert(pointer, body);
    }
    events.iter().any(|e| {
        matches!(e.payload, EventPayload::RuntimeUnclassified { .. })
            && e.raw
                .as_ref()
                .and_then(|r| bodies.get(&r.pointer))
                .is_some_and(|body| body.contains(needle))
    })
}

#[tokio::test]
async fn an_unknown_notification_is_kept_as_unclassified_with_its_payload() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    let mut raws = launched
        .session
        .take_raw_stream()
        .expect("the app-server session keeps what it could not classify");
    let events = drain(&mut launched).await;
    // `account/somethingNew {"x": 1}`: a method this build has never heard of.
    assert!(
        kept_whole(&events, &mut raws, r#"{"x":1}"#),
        "{:?}",
        kinds(&events)
    );
    assert!(launched
        .session
        .diagnostics()
        .iter()
        .any(|d| d.message.contains("not recognised")));
    let _ = launched.session.shutdown_and_wait().await;
}

fn states(events: &[TervinEvent]) -> Vec<tervin_core::ThreadState> {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::ThreadState { state } => Some(*state),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn a_declined_command_does_not_run_and_codex_is_told() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Deny {
        reason: "not in this repository".into(),
        role: None,
    }));
    let mut launched = gated(&peer, "gate-run", arbiter.clone())
        .await
        .expect("launch");
    let events = drain(&mut launched).await;

    let replies = replies_to(&peer, 600);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "decision": "decline" })
    );
    assert!(
        !peer.dir.path().join("side-effect").exists(),
        "the command ran after Tervin refused it"
    );

    let seen = arbiter.seen.lock().unwrap().clone();
    assert_eq!(seen.len(), 1, "{seen:?}");
    assert_eq!(seen[0].0, "codex");
    // One string, whole: it is what a person reads on the sheet and what is judged.
    assert_eq!(seen[0].1["command"], "touch side-effect");
    assert_eq!(seen[0].1["reason"], "needs to write here");
    assert_eq!(arbiter.asked()[0].0, "shell");

    let requested = events.iter().position(|e| {
        matches!(
            e.payload,
            EventPayload::PermissionRequested {
                interceptable: true,
                ..
            }
        )
    });
    let denied = events.iter().position(|e| {
        matches!(
            e.payload,
            EventPayload::PermissionDenied {
                authority: tervin_core::events::DecisionAuthority::Tervin,
                ..
            }
        )
    });
    assert!(
        requested.is_some() && requested < denied,
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_allowed_command_is_accepted_once_and_never_for_the_session() {
    // The request offers the wider answers; Tervin's is `accept` and nothing beside it.
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "gate-run", arbiter).await.expect("launch");
    let events = drain(&mut launched).await;

    let replies = replies_to(&peer, 600);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "decision": "accept" })
    );
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::PermissionGranted { authority: tervin_core::events::DecisionAuthority::Tervin, scope, .. }
            if scope == "once"
    )));
    // The peer runs the command only on `accept`, so the refusal test's absent file
    // is an absence of something that does happen.
    assert!(peer.dir.path().join("side-effect").exists());
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn stop_during_a_request_answers_cancel_and_interrupts_the_turn() {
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
    let got = peer.received();
    let cancelled = got
        .iter()
        .position(|m| m["id"] == 600 && m["result"]["decision"] == "cancel");
    let interrupted = got.iter().position(|m| m["method"] == "turn/interrupt");
    assert!(
        cancelled.is_some() && cancelled < interrupted,
        "the open question is closed before the turn is stopped: {got:?}"
    );
    assert_eq!(got[interrupted.unwrap()]["params"]["turnId"], "turn_1");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_decline_codex_made_alone_is_credited_to_codex() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "native-decline", arbiter.clone())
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
        vec![tervin_core::events::DecisionAuthority::ProviderNative],
        "Tervin was never asked, so the refusal is not Tervin's"
    );
    assert!(arbiter.asked().is_empty());
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_blocking_user_hook_is_a_denial_credited_to_the_hook() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "hook-block").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let reason = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionDenied {
                authority: tervin_core::events::DecisionAuthority::ProviderNative,
                reason,
                ..
            } => reason.clone(),
            _ => None,
        })
        .expect("a blocked hook is a refusal by Codex's side");
    assert!(reason.contains("PreToolUse"), "{reason}");
    assert!(reason.contains("/home/u/.codex/hooks.json"), "{reason}");

    let runs = launched.session.session_metadata().hook_runs;
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].outcome, "blocked");
    assert!(!runs[0].is_tervin);
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_hook_holding_a_turn_is_named_as_codexs_hook() {
    let Some(peer) = Peer::new() else { return };
    let launched = launch(&peer, "hook-hold").await.expect("launch failed");
    let mut runs = Vec::new();
    for _ in 0..100 {
        runs = launched.session.session_metadata().hook_runs;
        if !runs.is_empty() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].event, "PermissionRequest");
    assert_eq!(runs[0].outcome, "running");
    assert!(
        !runs[0].is_tervin,
        "a turn held by the user's Codex hook is not held by Tervin"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn auto_review_is_drawn_as_codexs_decision_not_tervins() {
    use tervin_core::events::DecisionAuthority;
    let Some(peer) = Peer::new() else { return };
    // Installed and willing to allow, so anything credited to Tervin here would be a lie
    // the arbiter could have told and did not.
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "auto-review", arbiter.clone())
        .await
        .expect("launch");
    let mut raws = launched.session.take_raw_stream().expect("raw stream");
    let events = drain(&mut launched).await;

    let decided: Vec<_> = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::PermissionGranted {
                action, authority, ..
            } => Some((true, action.as_str(), *authority, None, e.summary.as_str())),
            EventPayload::PermissionDenied {
                action,
                authority,
                reason,
                ..
            } => Some((
                false,
                action.as_str(),
                *authority,
                reason.as_deref(),
                e.summary.as_str(),
            )),
            _ => None,
        })
        .collect();
    assert_eq!(decided.len(), 2, "{decided:?}");
    assert_eq!((decided[0].0, decided[0].1), (true, "cargo build"));
    // The program, then its argv as the one line a shell would read, quoting kept.
    assert_eq!(
        (decided[1].0, decided[1].1),
        (false, "/bin/rm with argv rm -rf '/w/out dir'")
    );
    let reason = decided[1].3.expect("a denial says why");
    assert!(reason.contains("deletes outside the task"), "{reason}");
    for (_, action, authority, _, summary) in &decided {
        assert_eq!(*authority, DecisionAuthority::ProviderNative, "{action}");
        assert!(summary.contains("Codex's auto-review"), "{summary}");
    }
    assert!(
        arbiter.asked().is_empty(),
        "Codex decided these itself; Tervin was asked nothing"
    );
    // A review that timed out says nothing about what Codex did next: kept, not guessed at.
    assert!(
        kept_whole(&events, &mut raws, "timedOut"),
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn only_a_fresh_thread_with_an_explicit_launch_model_attributes_its_total() {
    let Some(peer) = Peer::new() else { return };
    let runtime = CodexRuntime::new();
    for (model, resume, expected) in [
        (Some("gpt-5.4"), false, Some("gpt-5.4")),
        (None, false, None),
        (Some("gpt-5.4"), true, None),
    ] {
        let mut config = peer.config("cost-total");
        config.model = model.map(str::to_owned);
        let mut launched = if resume {
            runtime.resume("thr_1", config).await.unwrap()
        } else {
            runtime.launch(config).await.unwrap()
        };
        let events = drain(&mut launched).await;
        let snapshot = events
            .iter()
            .find_map(|event| match &event.payload {
                EventPayload::CostUpdated { snapshot } => Some(snapshot),
                _ => None,
            })
            .expect("the peer reported a running total");
        assert_eq!(snapshot.model.as_deref(), expected);
        assert_eq!(
            snapshot.token_scope,
            Some(tervin_core::events::TokenScope::RunningTotal)
        );
        assert_eq!(snapshot.input_tokens, Some(20));
        assert_eq!(snapshot.cache_read_tokens, Some(100));
        assert_eq!(snapshot.output_tokens, Some(30));
        launched.session.shutdown_and_wait().await.unwrap();
    }
}

#[tokio::test]
async fn a_reroute_names_the_model_codex_moved_the_thread_to_and_why() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "reroute").await.expect("launch failed");
    let events = drain(&mut launched).await;
    assert_eq!(
        launched.session.session_metadata().model.as_deref(),
        Some("gpt-small"),
        "the model a Thread reports is the one Codex said it switched to"
    );
    let said = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::DiagnosticDetected { message, .. } if message.contains("gpt-small") => {
                Some(message.clone())
            }
            _ => None,
        })
        .unwrap_or_else(|| panic!("the reroute is not on the timeline: {:?}", kinds(&events)));
    assert!(said.contains("gpt-big"), "{said}");
    assert!(said.contains("highRiskCyberActivity"), "{said}");
    assert!(
        !events.iter().any(|e| matches!(
            &e.payload,
            EventPayload::RuntimeUnclassified { source_type } if source_type.contains("model/rerouted")
        )),
        "a notice this build reads is not also kept as unrecognised"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

/// The reroute diagnostics on a timeline: what each one says.
fn reroutes(events: &[TervinEvent]) -> Vec<&str> {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::DiagnosticDetected { message, .. }
                if message.starts_with("Codex switched") =>
            {
                Some(message.as_str())
            }
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn a_reroute_to_a_blank_model_keeps_the_model_before_it_and_the_body_unclassified() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "reroute-blank").await.expect("launch failed");
    let mut raws = launched.session.take_raw_stream().expect("raw stream");
    let events = drain(&mut launched).await;
    assert_eq!(
        launched.session.session_metadata().model.as_deref(),
        Some("gpt-small"),
        "a blank model name is not a model the thread moved to"
    );
    assert_eq!(
        reroutes(&events),
        ["Codex switched this turn from gpt-big to gpt-small (highRiskCyberActivity)."],
        "only the reroute that named both models is drawn"
    );
    assert!(
        kept_whole(&events, &mut raws, r#""toModel":"""#),
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_reroute_that_does_not_name_the_model_it_left_changes_nothing_and_is_kept() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "reroute-no-from")
        .await
        .expect("launch failed");
    let mut raws = launched.session.take_raw_stream().expect("raw stream");
    let events = drain(&mut launched).await;
    assert_eq!(
        launched.session.session_metadata().model,
        None,
        "a notice the timeline cannot read does not change the session's model either"
    );
    assert!(reroutes(&events).is_empty(), "{:?}", reroutes(&events));
    assert!(
        kept_whole(&events, &mut raws, r#""toModel":"gpt-small""#),
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_execve_review_names_the_program_it_runs_and_keeps_its_argv_apart() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "auto-review-execve")
        .await
        .expect("launch failed");
    let events = drain(&mut launched).await;
    let (action, summary) = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::PermissionGranted { action, .. } => {
                Some((action.as_str(), e.summary.as_str()))
            }
            _ => None,
        })
        .unwrap_or_else(|| panic!("the review is not on the timeline: {:?}", kinds(&events)));
    // `argv[0]` is what the program is told it is called, not the program: an execve of
    // /bin/rm whose argv says `echo` deletes.
    assert_eq!(action, "/bin/rm with argv echo -rf /w/out");
    assert_eq!(
        summary,
        "Allowed by Codex's auto-review: /bin/rm with argv echo -rf /w/out"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn waiting_on_approval_lasts_until_codex_says_the_request_resolved() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "status-wait").await.expect("launch failed");
    let events = drain(&mut launched).await;
    let states = states(&events);
    let waiting = states
        .iter()
        .position(|s| *s == tervin_core::ThreadState::WaitingForPermission);
    let working = states
        .iter()
        .rposition(|s| *s == tervin_core::ThreadState::Executing);
    assert!(
        waiting.is_some() && waiting < working,
        "waiting, then working again once Codex resolved the request: {states:?}"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_permissions_request_grants_nothing_until_someone_answers() {
    let Some(peer) = Peer::new() else { return };
    let arbiter = TestArbiter::answering(Some(ArbiterDecision::Allow));
    let mut launched = gated(&peer, "ask-permissions", arbiter.clone())
        .await
        .expect("launch");
    let events = drain(&mut launched).await;
    let replies = replies_to(&peer, 700);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "permissions": {}, "scope": "turn" })
    );
    assert!(arbiter.asked().is_empty());
    // Said on the timeline: a refusal nobody can see is a turn that stalled for no reason.
    assert!(
        events.iter().any(|e| matches!(
            &e.payload,
            EventPayload::PermissionDenied { authority: tervin_core::events::DecisionAuthority::Tervin, reason: Some(r), .. }
                if r.contains("no form")
        )),
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_elicitation_tervin_cannot_draw_is_declined() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "ask-elicitation")
        .await
        .expect("launch failed");
    let mut raws = launched.session.take_raw_stream().expect("raw stream");
    let events = drain(&mut launched).await;
    let replies = replies_to(&peer, 701);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "action": "decline" })
    );
    // The question is kept whole, since Tervin has no row of its own for it yet.
    assert!(kept_whole(&events, &mut raws, "Which branch?"));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_user_input_request_is_refused_with_a_reason_rather_than_left_hanging() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "ask-input").await.expect("launch failed");
    let mut raws = launched.session.take_raw_stream().expect("raw stream");
    let events = drain(&mut launched).await;
    let replies = replies_to(&peer, 702);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(replies[0]["error"]["code"], -32601);
    assert!(replies[0]["error"]["message"]
        .as_str()
        .unwrap()
        .contains("no form for this question"));
    assert!(kept_whole(&events, &mut raws, "Which?"));
    // Refused, so the turn went on to its end rather than waiting on an answer.
    assert!(kinds(&events).contains(&"thread.completed"));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_collaborating_agent_call_is_what_moves_subagents_off_unknown() {
    let Some(peer) = Peer::new() else { return };
    let quiet = launch(&peer, "hold").await.expect("launch failed");
    assert!(matches!(
        quiet.session.capabilities().subagents,
        tervin_core::CapabilityLevel::Unknown
    ));
    let _ = quiet.session.shutdown_and_wait().await;

    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "collab").await.expect("launch failed");
    let events = drain(&mut launched).await;
    match launched.session.capabilities().subagents {
        tervin_core::CapabilityLevel::Partial { note } => {
            assert!(note.contains("collabAgentToolCall"), "{note}")
        }
        other => panic!("one was observed in this session: {other:?}"),
    }
    // Observed and not modelled: the item itself stays on the timeline, whole.
    assert!(kinds(&events).contains(&"runtime.unclassified"));
    assert!(matches!(
        launched.session.capabilities().remote_execution,
        tervin_core::CapabilityLevel::Unknown
    ));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_prompt_during_a_turn_is_steered_with_the_active_turn_id() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "hold").await.expect("launch failed");
    let sent = launched
        .session
        .send_input("and the tests too".into(), vec![commit()])
        .await
        .expect("a prompt during a turn is steered into it");
    let got = peer.received();
    let steer = got
        .iter()
        .find(|m| m["method"] == "turn/steer")
        .expect("no turn/steer was sent");
    assert_eq!(steer["params"]["threadId"], "thr_1");
    assert_eq!(steer["params"]["expectedTurnId"], "turn_1");
    assert_eq!(
        steer["params"]["input"][0]["text"],
        "A commit:\n```text\n+b\n```\n\nand the tests too"
    );
    assert_eq!(
        got.iter().filter(|m| m["method"] == "turn/start").count(),
        1,
        "a steer is not a second turn"
    );
    let events = drain_until(&mut launched, |e| e.id == sent.prompt_event).await;
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::UserPrompted { text, attached: Some(26) } if text == "A commit:\n```text\n+b\n```\n\nand the tests too"
    )));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_turn_codex_cannot_steer_says_so_on_the_composer_rather_than_queueing() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "steer-refused").await.expect("launch failed");
    let refused = launched
        .session
        .send_input("and the tests too".into(), Vec::new())
        .await
        .expect_err("Codex refused the steer");
    assert!(
        refused
            .to_string()
            .contains("cannot steer a review turn (activeTurnNotSteerable)"),
        "{refused}"
    );
    launched
        .session
        .shutdown_and_wait()
        .await
        .expect("shutdown");
    // Nothing was put on the timeline as a prompt Codex took, and nothing was held to
    // send later: the one `user.prompted` is the launch's.
    let mut prompts = 0;
    while let Ok(event) = launched.events.try_recv() {
        if matches!(event.payload, EventPayload::UserPrompted { .. }) {
            prompts += 1;
        }
    }
    assert_eq!(prompts, 1);
    assert_eq!(
        peer.received()
            .iter()
            .filter(|m| m["method"] == "turn/start")
            .count(),
        1
    );
}

// Spec 030 US1: `steer` is the method the composer's steer reaches, and its capability
// rises for the session only once Codex accepted one.

#[tokio::test]
async fn a_steer_lands_in_the_running_turn_and_the_capability_rises_only_after_codex_accepted_it() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "hold").await.expect("launch failed");
    assert!(
        matches!(
            launched.session.capabilities().steer,
            tervin_core::CapabilityLevel::Partial { .. }
        ),
        "unproven before Codex has accepted a steer in this session"
    );
    let sent = launched
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect("Codex accepted the steer");
    let got = peer.received();
    let steer = got
        .iter()
        .find(|m| m["method"] == "turn/steer")
        .expect("no turn/steer was sent");
    assert_eq!(steer["params"]["expectedTurnId"], "turn_1");
    assert_eq!(steer["params"]["input"][0]["text"], "and the tests too");
    assert_eq!(
        got.iter().filter(|m| m["method"] == "turn/start").count(),
        1,
        "a steer is not a second turn"
    );
    assert_eq!(
        launched.session.capabilities().steer,
        tervin_core::CapabilityLevel::Supported
    );
    let events = drain_until(&mut launched, |e| e.id == sent.prompt_event).await;
    assert!(events.iter().any(|e| matches!(
        &e.payload,
        EventPayload::UserPrompted { text, .. } if text == "and the tests too"
    )));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_steer_codex_refuses_is_refused_in_its_words_and_the_capability_stays_unproven() {
    let Some(peer) = Peer::new() else { return };
    let launched = launch(&peer, "steer-refused").await.expect("launch failed");
    let refused = launched
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect_err("Codex refused the steer");
    assert!(
        refused
            .to_string()
            .contains("cannot steer a review turn (activeTurnNotSteerable)"),
        "{refused}"
    );
    assert!(matches!(
        launched.session.capabilities().steer,
        tervin_core::CapabilityLevel::Partial { .. }
    ));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_steer_with_no_turn_running_sends_nothing_and_starts_no_turn() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "collab").await.expect("launch failed");
    drain(&mut launched).await;
    let refused = launched
        .session
        .steer("and the tests too".into(), Vec::new())
        .await
        .expect_err("there is no turn to steer");
    assert!(
        matches!(
            refused,
            agent_runtime::runtime::RuntimeError::Dispatch {
                reached: agent_runtime::runtime::Reached::NotSent,
                ..
            }
        ),
        "{refused:?}"
    );
    let got = peer.received();
    assert_eq!(
        got.iter().filter(|m| m["method"] == "turn/steer").count(),
        0
    );
    assert_eq!(
        got.iter().filter(|m| m["method"] == "turn/start").count(),
        1
    );
    let _ = launched.session.shutdown_and_wait().await;
}

/// #1017: Codex's own request, one row for it though Codex reports it twice, and no token count,
/// since Codex gives none.
#[tokio::test]
async fn shortening_asks_codex_and_the_timeline_says_so_once_without_a_made_up_number() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "collab").await.expect("launch failed");
    drain(&mut launched).await;
    launched.session.compact().await.expect("Codex took it");
    let mut events = drain(&mut launched).await;
    let asked: Vec<_> = (peer.received().into_iter())
        .filter(|m| m["method"] == "thread/compact/start")
        .collect();
    assert_eq!(asked.len(), 1);
    assert_eq!(
        asked[0]["params"],
        serde_json::json!({ "threadId": "thr_1" })
    );
    events.retain(|e| e.kind() == "context.compacted");
    assert_eq!(events.len(), 1, "{:?}", kinds(&events));
    assert!(matches!(
        events[0].payload,
        EventPayload::ContextCompacted {
            automatic: None,
            tokens_before: None,
            tokens_after: None
        }
    ));
    // The claim was let go of: the next prompt is a turn of its own.
    launched
        .session
        .send_input("go on".into(), Vec::new())
        .await
        .expect("a prompt after a shortening");
    let received = peer.received();
    let turns = methods(&received)
        .iter()
        .filter(|m| **m == "turn/start")
        .count();
    assert_eq!(turns, 2, "it was steered into the summary");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn no_prompt_starts_a_turn_between_codex_taking_a_shortening_and_beginning_it() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "compact-waits").await.expect("launch failed");
    drain(&mut launched).await;
    launched.session.compact().await.expect("Codex took it");
    assert!(launched.session.turn_active());
    let refused = launched
        .session
        .send_input("go on".into(), Vec::new())
        .await;
    let refused = refused
        .expect_err("it went beside the shortening")
        .to_string();
    assert!(refused.contains("is shortening"), "{refused}");
    assert!(launched.session.compact().await.is_err());
    let received = peer.received();
    let count = |name| methods(&received).iter().filter(|m| **m == name).count();
    assert_eq!((count("turn/start"), count("thread/compact/start")), (1, 1));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_conversation_is_not_shortened_in_a_turn() {
    let Some(peer) = Peer::new() else { return };
    let launched = launch(&peer, "hold").await.expect("launch failed");
    let refused = launched.session.compact().await.expect_err("a turn runs");
    assert!(
        refused.to_string().contains("a turn is running"),
        "{refused}"
    );
    assert!(!methods(&peer.received()).contains(&"thread/compact/start"));
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn interrupt_asks_codex_first_and_kills_only_a_turn_that_keeps_running() {
    // Longer than the adapter's grace, so a session still running after it was spared.
    const PAST_THE_GRACE: Duration = Duration::from_secs(7);

    // Codex stops the turn when asked: the process is left alone.
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "hold").await.expect("launch failed");
    launched.session.interrupt().await.expect("interrupt");
    let events = drain(&mut launched).await;
    assert!(peer
        .received()
        .iter()
        .any(|m| m["method"] == "turn/interrupt" && m["params"]["turnId"] == "turn_1"));
    assert!(kinds(&events).contains(&"thread.completed"), "{events:?}");
    tokio::time::sleep(PAST_THE_GRACE).await;
    assert!(
        launched.session.is_running(),
        "a turn that stopped when asked must not cost the Thread its process"
    );
    let _ = launched.session.shutdown_and_wait().await;

    // Codex acknowledges and keeps going: the process is ended, and the Thread says why.
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "deaf-interrupt")
        .await
        .expect("launch failed");
    launched.session.interrupt().await.expect("interrupt");
    let events = drain(&mut launched).await;
    let reason = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::ThreadFailed { reason, .. } => Some(reason.clone()),
            _ => None,
        })
        .expect("a turn that would not stop ends the session");
    assert!(reason.contains("did not stop"), "{reason}");
    for _ in 0..200 {
        if !launched.session.is_running() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(!launched.session.is_running());
}

#[tokio::test]
async fn permission_mode_exec_runs_the_one_shot_and_never_starts_an_app_server() {
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.permission_mode = Some("exec".into());
    let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    drain(&mut launched).await;
    let lines = peer.log_lines();
    assert!(lines.iter().any(|l| l.starts_with("EXEC")), "{lines:?}");
    assert!(
        !lines.iter().any(|l| l.contains("initialize")),
        "an app-server was started for a Thread that asked for exec: {lines:?}"
    );
    assert!(!launched.session.permissions().tervin_can_intercept);
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn danger_full_access_is_refused_by_name_before_anything_starts() {
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.permission_mode = Some("danger-full-access".into());
    let error = match CodexRuntime::new().launch(config).await {
        Ok(_) => panic!("a Thread started with Codex's sandbox off"),
        Err(e) => e.to_string(),
    };
    assert!(error.contains("danger-full-access"), "{error}");
    assert!(
        peer.log_lines().is_empty(),
        "the process was started before the mode was refused"
    );
}

#[tokio::test]
async fn a_bypass_named_mode_is_refused() {
    let Some(peer) = Peer::new() else { return };
    for mode in ["bypassPermissions", "bypass-all"] {
        assert!(agent_runtime::runtime::SessionMode::names_a_bypass(mode));
        let mut config = peer.config("basic");
        config.permission_mode = Some(mode.into());
        let error = match CodexRuntime::new().launch(config).await {
            Ok(_) => panic!("{mode} started a Thread"),
            Err(e) => e.to_string(),
        };
        assert!(error.contains(mode), "{error}");
    }
    assert!(peer.log_lines().is_empty());
}

#[tokio::test]
async fn read_only_is_sent_as_the_sandbox() {
    let Some(peer) = Peer::new() else { return };
    let mut config = peer.config("basic");
    config.permission_mode = Some("read-only".into());
    let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    drain(&mut launched).await;
    let got = peer.received();
    let start = got.iter().find(|m| m["method"] == "thread/start").unwrap();
    assert_eq!(start["params"]["sandbox"], "read-only");
    assert_eq!(
        launched
            .session
            .session_metadata()
            .permission_mode
            .as_deref(),
        Some("read-only")
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_role_that_asks_or_only_plans_keeps_codex_in_its_read_only_sandbox() {
    use tervin_core::PermissionLevel::{Ask, Plan};
    for level in [Ask, Plan] {
        let Some(peer) = Peer::new() else { return };
        let mut config = peer.config("basic");
        config.permission_mode = Some("workspace-write".into());
        config.permission_level = level;
        let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out")
            .expect("launch failed");
        drain(&mut launched).await;
        let got = peer.received();
        let start = got.iter().find(|m| m["method"] == "thread/start").unwrap();
        assert_eq!(start["params"]["sandbox"], "read-only");
        assert!(launched
            .session
            .set_permission_mode("workspace-write")
            .await
            .is_err());
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_role_without_edit_or_shell_keeps_codex_in_its_read_only_sandbox() {
    // Spec 012 T023: inside `workspace-write` Codex edits and runs commands without asking,
    // so a Role that holds neither is launched where both have to be asked for, and stays.
    use tervin_core::ToolKind::{Edit, Read, Shell, Web};
    for (tools, sandbox) in [
        (vec![Read, Web], "read-only"),
        (vec![Read, Shell], "workspace-write"),
        (vec![Read, Edit], "workspace-write"),
    ] {
        let Some(peer) = Peer::new() else { return };
        let mut config = peer.config("basic");
        config.permission_mode = Some("workspace-write".into());
        config.role_tools = Some(tools.iter().copied().collect());
        let mut launched = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out")
            .expect("launch failed");
        drain(&mut launched).await;
        let got = peer.received();
        let start = got.iter().find(|m| m["method"] == "thread/start").unwrap();
        assert_eq!(start["params"]["sandbox"], sandbox, "{tools:?}");
        assert_eq!(
            launched
                .session
                .set_permission_mode("workspace-write")
                .await
                .is_err(),
            sandbox == "read-only",
            "{tools:?}"
        );
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_role_narrower_than_all_six_never_runs_on_exec() {
    // `codex exec` asks nothing, chosen or fallen back to, so there is nothing to hold such a
    // Role there (replan-us3.md, the review's fallback finding).
    use tervin_core::ToolKind::{Read, Shell};
    let Some(peer) = Peer::new() else { return };
    for (scenario, mode, tools) in [
        ("basic", Some("exec"), vec![Read]),
        ("mute", None, vec![Read]),
        ("mute", None, vec![Read, Shell]),
    ] {
        let mut config = peer.config(scenario);
        config.permission_mode = mode.map(String::from);
        config.role_tools = Some(tools.into_iter().collect());
        let refused = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out");
        assert!(refused.is_err(), "{scenario} ran a read-only Role unheld");
    }
    assert!(!peer.log_lines().iter().any(|l| l.starts_with("EXEC")));
}

#[tokio::test]
async fn a_role_that_asks_or_only_plans_never_runs_on_exec() {
    let Some(peer) = Peer::new() else { return };
    for (scenario, mode) in [("basic", Some("exec")), ("mute", None)] {
        let mut config = peer.config(scenario);
        config.permission_mode = mode.map(String::from);
        config.permission_level = tervin_core::PermissionLevel::Plan;
        let refused = tokio::time::timeout(TIMEOUT, CodexRuntime::new().launch(config))
            .await
            .expect("launch timed out");
        assert!(refused.is_err(), "{scenario} ran with nothing to ask");
    }
    assert!(!peer.log_lines().iter().any(|l| l.starts_with("EXEC")));
}

#[tokio::test]
async fn a_mode_change_mid_session_takes_effect_on_the_next_turn_and_is_reported_after_it_starts() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "basic").await.expect("launch failed");
    drain(&mut launched).await;
    let mode = |l: &LaunchedSession| l.session.session_metadata().permission_mode;

    for refused in ["danger-full-access", "bypassPermissions", ""] {
        assert!(
            launched.session.set_permission_mode(refused).await.is_err(),
            "{refused:?}"
        );
    }
    launched
        .session
        .set_permission_mode("read-only")
        .await
        .expect("read-only is one of the two");
    assert_eq!(
        mode(&launched).as_deref(),
        Some("workspace-write"),
        "asked for is not in force: no turn has carried it yet"
    );

    launched
        .session
        .send_input("second".into(), Vec::new())
        .await
        .expect("second prompt");
    drain(&mut launched).await;
    assert_eq!(mode(&launched).as_deref(), Some("read-only"));
    assert_eq!(launched.session.permissions().mode, "read-only");

    launched
        .session
        .send_input("third".into(), Vec::new())
        .await
        .expect("third prompt");
    drain(&mut launched).await;
    let got = peer.received();
    let turns: Vec<_> = got.iter().filter(|m| m["method"] == "turn/start").collect();
    assert_eq!(turns.len(), 3);
    assert!(turns[0]["params"].get("sandboxPolicy").is_none());
    assert_eq!(
        turns[1]["params"]["sandboxPolicy"],
        serde_json::json!({ "type": "readOnly" })
    );
    assert!(
        turns[2]["params"].get("sandboxPolicy").is_none(),
        "sent once, on the turn that changes it"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

// Spec 041 T017: an MCP server's question, relayed by Codex, drawn with Tervin's form sheet.

/// Answers every form it is asked with `reply`, and keeps what it was asked.
struct TestForms {
    reply: agent_runtime::runtime::FormReply,
    asked: std::sync::Mutex<Vec<agent_runtime::runtime::FormRequest>>,
}

#[async_trait::async_trait]
impl agent_runtime::runtime::FormAsker for TestForms {
    async fn ask(
        &self,
        request: agent_runtime::runtime::FormRequest,
    ) -> agent_runtime::runtime::FormReply {
        self.asked.lock().unwrap().push(request);
        self.reply.clone()
    }
}

async fn with_forms(
    peer: &Peer,
    scenario: &str,
    reply: agent_runtime::runtime::FormReply,
) -> (LaunchedSession, Arc<TestForms>) {
    let forms = Arc::new(TestForms {
        reply,
        asked: std::sync::Mutex::new(Vec::new()),
    });
    let runtime =
        CodexRuntime::new().with_forms(forms.clone() as Arc<dyn agent_runtime::runtime::FormAsker>);
    let launched = tokio::time::timeout(TIMEOUT, runtime.launch(peer.config(scenario)))
        .await
        .expect("launch timed out")
        .expect("launch failed");
    (launched, forms)
}

#[tokio::test]
async fn a_relayed_elicitation_becomes_a_form_request_titled_with_the_servers_name_as_reported() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, forms) = with_forms(
        &peer,
        "ask-elicitation-flat",
        agent_runtime::runtime::FormReply::Cancelled,
    )
    .await;
    let events = drain(&mut launched).await;
    let asked = forms.asked.lock().unwrap().clone();
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(asked[0].server, "docs");
    assert_eq!(asked[0].message, "Which branch?");
    let mut names: Vec<&str> = asked[0].fields.iter().map(|f| f.name.as_str()).collect();
    names.sort_unstable();
    assert_eq!(names, ["branch", "depth", "fresh", "mode"]);
    assert!(
        kinds(&events).contains(&"form.requested"),
        "{:?}",
        kinds(&events)
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_answered_form_is_replied_on_the_app_server_channel_with_the_values_typed() {
    let Some(peer) = Peer::new() else { return };
    let mut values = serde_json::Map::new();
    values.insert("branch".into(), serde_json::json!("main"));
    values.insert("depth".into(), serde_json::json!(3));
    let (mut launched, _forms) = with_forms(
        &peer,
        "ask-elicitation-flat",
        agent_runtime::runtime::FormReply::Answered(values),
    )
    .await;
    drain(&mut launched).await;
    let replies = replies_to(&peer, 703);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "action": "accept", "content": { "branch": "main", "depth": 3 } })
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_declined_or_closed_form_replies_decline_or_cancel() {
    for (reply, action) in [
        (agent_runtime::runtime::FormReply::Declined, "decline"),
        (agent_runtime::runtime::FormReply::Cancelled, "cancel"),
    ] {
        let Some(peer) = Peer::new() else { return };
        let (mut launched, _forms) = with_forms(&peer, "ask-elicitation-flat", reply).await;
        drain(&mut launched).await;
        let replies = replies_to(&peer, 703);
        assert_eq!(replies.len(), 1, "{replies:?}");
        assert_eq!(
            replies[0]["result"],
            serde_json::json!({ "action": action })
        );
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn an_elicitation_with_a_nested_field_is_declined_and_the_thread_says_why() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, forms) = with_forms(
        &peer,
        "ask-elicitation-nested",
        agent_runtime::runtime::FormReply::Cancelled,
    )
    .await;
    let events = drain(&mut launched).await;
    assert!(forms.asked.lock().unwrap().is_empty(), "nobody is asked");
    let replies = replies_to(&peer, 704);
    assert_eq!(replies.len(), 1, "{replies:?}");
    assert_eq!(
        replies[0]["result"],
        serde_json::json!({ "action": "decline" })
    );
    let said = serde_json::to_string(&events).expect("events serialise");
    assert!(
        said.contains("“place”") && said.contains("flat"),
        "the thread names the field and why: {said}"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_relayed_form_is_bounded_like_a_sidecars_and_keeps_its_required_fields() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, forms) = with_forms(
        &peer,
        "ask-elicitation-many",
        agent_runtime::runtime::FormReply::Cancelled,
    )
    .await;
    drain(&mut launched).await;
    assert!(
        forms.asked.lock().unwrap().is_empty(),
        "40 fields were drawn"
    );
    assert_eq!(
        replies_to(&peer, 705)[0]["result"],
        serde_json::json!({ "action": "decline" })
    );
    let _ = launched.session.shutdown_and_wait().await;

    let Some(peer) = Peer::new() else { return };
    let (mut launched, forms) = with_forms(
        &peer,
        "ask-elicitation-flat",
        agent_runtime::runtime::FormReply::Cancelled,
    )
    .await;
    drain(&mut launched).await;
    let asked = forms.asked.lock().unwrap().clone();
    let branch = asked[0].fields.iter().find(|f| f.name == "branch").unwrap();
    assert!(branch.required, "the schema's required list is kept");
    let _ = launched.session.shutdown_and_wait().await;
}

/// Wait for the session to report exactly these skills: they are read beside the turn.
async fn reports_skills(launched: &LaunchedSession, want: &[&str]) {
    let end = tokio::time::Instant::now() + TIMEOUT;
    while launched.session.session_metadata().skills != want {
        assert!(
            tokio::time::Instant::now() < end,
            "never {want:?}: {:?}",
            launched.session.session_metadata().skills
        );
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
}

#[tokio::test]
async fn the_skills_codex_lists_for_the_threads_directory_are_the_ones_the_host_reported() {
    let Some(peer) = Peer::new() else { return };
    let launched = launch(&peer, "skills").await.expect("launch failed");
    // One turned off in Codex is not one it will use, and two folders of one name read alike.
    reports_skills(&launched, &["pdf", "docs:sheets"]).await;
    let got = peer.received();
    let asked = got
        .iter()
        .find(|m| m["method"] == "skills/list")
        .expect("asked");
    assert_eq!(
        asked["params"]["cwds"],
        serde_json::json!([peer.dir.path().display().to_string()])
    );
}

#[tokio::test]
async fn a_change_codex_announces_replaces_the_skills_and_adds_no_row() {
    let Some(peer) = Peer::new() else { return };
    let mut launched = launch(&peer, "skills-changed")
        .await
        .expect("launch failed");
    reports_skills(&launched, &["notes"]).await;
    let _ = launched.session.shutdown().await;
    let events = drain(&mut launched).await;
    assert!(
        !format!("{events:?}").contains("skills/changed"),
        "{events:?}"
    );
}

#[tokio::test]
async fn skills_codex_can_no_longer_list_are_not_kept_as_reported() {
    let Some(peer) = Peer::new() else { return };
    let launched = launch(&peer, "skills-lost").await.expect("launch failed");
    let end = tokio::time::Instant::now() + TIMEOUT;
    // Asked twice, so the empty answer is the failed one and not the wait for the first.
    while peer
        .received()
        .iter()
        .filter(|m| m["method"] == "skills/list")
        .count()
        < 2
    {
        assert!(tokio::time::Instant::now() < end, "never asked again");
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    reports_skills(&launched, &[]).await;
}

// ------------------------------------------- #948: an announced command is not a started one

use serde_json::json;

/// Answers when the test says, with what it says.
struct WhenTold(tokio::sync::Mutex<tokio::sync::mpsc::UnboundedReceiver<ArbiterDecision>>);

#[async_trait::async_trait]
impl PermissionArbiter for WhenTold {
    async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
        self.0.lock().await.recv().await.expect("an answer")
    }
}

/// A scripted Codex, and how to answer what it asks.
async fn scripted(
    peer: &Peer,
) -> (
    LaunchedSession,
    tokio::sync::mpsc::UnboundedSender<ArbiterDecision>,
) {
    let (answer, answers) = tokio::sync::mpsc::unbounded_channel();
    let arbiter = Arc::new(WhenTold(tokio::sync::Mutex::new(answers)));
    let runtime = CodexRuntime::new().with_arbiter(arbiter);
    let launched = tokio::time::timeout(TIMEOUT, runtime.launch(peer.config("script")))
        .await
        .expect("launch timed out")
        .expect("launch");
    (launched, answer)
}

/// Have the scripted Codex print `lines` as its `n`th words.
fn say(peer: &Peer, n: u32, lines: &[serde_json::Value]) {
    let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
    let next = peer.dir.path().join("next");
    std::fs::write(&next, text).unwrap();
    std::fs::rename(next, peer.dir.path().join(format!("say-{n}"))).unwrap();
}

/// An item notice for the command `c1`, with `more` in the item.
fn shell(method: &str, status: &str, more: serde_json::Value) -> serde_json::Value {
    let mut item = json!({ "id": "c1", "type": "commandExecution", "command": "rm -rf build",
        "cwd": "/", "source": "agent", "processId": null, "status": status });
    item.as_object_mut()
        .unwrap()
        .extend(more.as_object().unwrap().clone());
    json!({ "method": method, "params": { "threadId": "thr_1", "turnId": "turn_1", "item": item } })
}

/// The request about `c1`, as Codex 0.163 sends it: right after the item's own start.
fn announced_and_asked() -> [serde_json::Value; 2] {
    [
        shell("item/started", "inProgress", json!({})),
        json!({ "id": 600, "method": "item/commandExecution/requestApproval", "params": {
            "threadId": "thr_1", "turnId": "turn_1", "itemId": "c1", "startedAtMs": 0,
            "command": "rm -rf build", "kind": "command" } }),
    ]
}

fn turn_over() -> serde_json::Value {
    json!({ "method": "turn/completed", "params": { "threadId": "thr_1",
        "turn": { "id": "turn_1", "status": "completed", "items": [] } } })
}

fn waits(event: &TervinEvent) -> bool {
    matches!(
        event.payload,
        EventPayload::ThreadState {
            state: tervin_core::ThreadState::WaitingForPermission
        }
    )
}

/// Only what is said of a command itself.
fn of_commands(events: &[TervinEvent]) -> Vec<&'static str> {
    let mut kinds = kinds(events);
    kinds.retain(|k| k.starts_with("command."));
    kinds
}

#[tokio::test]
async fn a_command_has_not_started_while_codex_waits_for_the_answer_about_it() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, answer) = scripted(&peer).await;
    say(&peer, 1, &announced_and_asked());
    let held = drain_until(&mut launched, waits).await;
    assert!(held.iter().any(waits), "{held:?}");
    assert!(of_commands(&held).is_empty(), "{held:?}");

    tokio::time::sleep(Duration::from_millis(300)).await;
    let answered = tervin_core::now();
    answer.send(ArbiterDecision::Allow).unwrap();
    let granted = |e: &TervinEvent| matches!(e.payload, EventPayload::PermissionGranted { .. });
    let granted = drain_until(&mut launched, granted).await;
    // A yes is Tervin's word and not Codex's that the command runs.
    assert!(of_commands(&granted).is_empty(), "{granted:?}");
    let told = tervin_core::now();
    tokio::time::sleep(Duration::from_millis(300)).await;

    let done = json!({ "exitCode": 0, "durationMs": 5, "aggregatedOutput": "gone" });
    say(
        &peer,
        2,
        &[shell("item/completed", "completed", done), turn_over()],
    );
    let ran = drain(&mut launched).await;
    assert_eq!(
        of_commands(&ran),
        ["command.started", "command.output", "command.completed"]
    );
    let start = ran.iter().find(|e| e.payload.kind() == "command.started");
    let began = start.unwrap().ts;
    assert!(
        answered <= began && began <= told,
        "it began at {began:?}, answered between {answered:?} and {told:?}"
    );
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_command_that_was_refused_is_never_said_to_have_started() {
    // The end 0.180 gives a refused command has an exit code and a text; a request that broke
    // ends the command as `failed` and has neither.
    let refused = json!({ "exitCode": -1, "aggregatedOutput": "exec command rejected by user" });
    for (status, more) in [
        ("declined", json!({})),
        ("declined", refused),
        ("failed", json!({})),
    ] {
        let Some(peer) = Peer::new() else { return };
        let (mut launched, answer) = scripted(&peer).await;
        say(&peer, 1, &announced_and_asked());
        let (reason, role) = ("no".to_string(), None);
        answer.send(ArbiterDecision::Deny { reason, role }).unwrap();
        let denied = |e: &TervinEvent| matches!(e.payload, EventPayload::PermissionDenied { .. });
        let mut events = drain_until(&mut launched, denied).await;
        assert!(events.iter().any(denied), "{events:?}");
        let end = shell("item/completed", status, more);
        say(&peer, 2, &[end, turn_over()]);
        events.extend(drain(&mut launched).await);
        assert!(of_commands(&events).is_empty(), "{status}: {events:?}");
        // Neither a refusal nor a run by its own words, so it is kept and not guessed at.
        let kept = kinds(&events).contains(&"runtime.unclassified");
        assert_eq!(kept, status == "failed", "{events:?}");
        let packet = agent_runtime::handoff::ContextBundle::from_events(&events);
        assert!(packet.commands.is_empty(), "{:?}", packet.commands);
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_command_nobody_is_asked_about_starts_when_codex_shows_it_running() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, _answer) = scripted(&peer).await;
    // Codex names the process, so there is one.
    let process = json!({ "processId": "4242" });
    say(&peer, 1, &[shell("item/started", "inProgress", process)]);
    let start = |e: &TervinEvent| e.payload.kind() == "command.started";
    let events = drain_until(&mut launched, start).await;
    assert_eq!(of_commands(&events), ["command.started"]);

    // It names none: the first output says that the command runs, and since when.
    let mut other = shell("item/started", "inProgress", json!({ "id": "c2" }));
    other["params"]["item"]["command"] = json!("make");
    let message = json!({ "method": "item/completed", "params": { "threadId": "thr_1",
        "turnId": "turn_1", "item": { "id": "m", "type": "agentMessage", "text": "on" } } });
    say(&peer, 2, &[other, message]);
    let spoke = |e: &TervinEvent| matches!(e.payload, EventPayload::AgentMessage { .. });
    let events = drain_until(&mut launched, spoke).await;
    assert!(of_commands(&events).is_empty(), "{events:?}");
    let announced = events.last().unwrap().ts;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let delta = |text: &str| {
        json!({ "method": "item/commandExecution/outputDelta", "params": {
        "threadId": "thr_1", "turnId": "turn_1", "itemId": "c2", "delta": text } })
    };
    say(&peer, 3, &[delta("a"), delta("b"), turn_over()]);
    let events = drain(&mut launched).await;
    assert_eq!(
        of_commands(&events),
        ["command.started", "command.output", "command.output"]
    );
    let start = events.into_iter().find(start).unwrap();
    assert!(start.ts <= announced, "{start:?}");
    let _ = launched.session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_command_that_failed_with_a_process_or_a_status_did_run() {
    for more in [json!({ "processId": "4242" }), json!({ "exit_code": 7 })] {
        let Some(peer) = Peer::new() else { return };
        let (mut launched, _answer) = scripted(&peer).await;
        let start = shell("item/started", "inProgress", json!({}));
        let end = shell("item/completed", "failed", more);
        say(&peer, 1, &[start, end, turn_over()]);
        let events = drain(&mut launched).await;
        let ran = ["command.started", "command.completed"];
        assert_eq!(of_commands(&events), ran, "{events:?}");
        let _ = launched.session.shutdown_and_wait().await;
    }
}

#[tokio::test]
async fn a_yes_to_something_a_running_command_does_is_not_when_the_command_began() {
    let Some(peer) = Peer::new() else { return };
    let (mut launched, answer) = scripted(&peer).await;
    let [start, mut asks] = announced_and_asked();
    asks["params"]["approvalId"] = json!("inner");
    say(&peer, 1, &[start, asks]);
    let events = drain_until(&mut launched, waits).await;
    let announced = events.last().unwrap().ts;
    tokio::time::sleep(Duration::from_millis(300)).await;
    answer.send(ArbiterDecision::Allow).unwrap();
    let granted = |e: &TervinEvent| matches!(e.payload, EventPayload::PermissionGranted { .. });
    drain_until(&mut launched, granted).await;
    let done = shell("item/completed", "completed", json!({ "exitCode": 0 }));
    say(&peer, 2, &[done, turn_over()]);
    let events = drain(&mut launched).await;
    let start = events
        .iter()
        .find(|e| e.payload.kind() == "command.started");
    assert!(start.unwrap().ts <= announced, "{start:?}");
    let _ = launched.session.shutdown_and_wait().await;
}
