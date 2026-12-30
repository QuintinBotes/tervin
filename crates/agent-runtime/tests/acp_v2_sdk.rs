//! ACP 2 against an agent on the official SDK, over a real pipe (spec 033 US2).
//!
//! The other side is `fixtures/acp_v2_agent.mjs`, which speaks version 2 through
//! `@agentclientprotocol/sdk`, pinned in `package.json`. What Tervin sends is therefore checked by
//! the SDK's own schemas, and what Tervin reads was written by them. It is a test agent all the
//! same: no vendor's agent was seen speaking version 2 here.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, Delivery, LaunchConfig, LaunchedSession,
    PermissionArbiter, Unconfirmed,
};
use async_trait::async_trait;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::events::DecisionAuthority;
use tervin_core::{
    Answering, CapabilityLevel, EventPayload, RiskAssessment, TervinEvent, ThreadId,
};

/// Long enough for node and the SDK to load on a busy machine.
const TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, PartialEq)]
enum Says {
    Yes,
    No,
    Nobody,
    /// Holds the question until the agent takes it back.
    Waits,
}

/// The person: one answer to everything, and a record of what they were asked.
struct Person {
    says: Says,
    asked: Mutex<Vec<Asked>>,
    delivered: Arc<Mutex<Vec<Delivery>>>,
}

#[derive(Debug, Clone)]
struct Asked {
    tool: String,
    words: String,
    notes: Vec<String>,
    answering: Answering,
}

#[async_trait]
impl PermissionArbiter for Person {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        panic!("a version 2 request is never put as one Tervin can confirm");
    }

    async fn decide_unconfirmed(
        &self,
        request: ArbiterRequest<'_>,
        asked: &Unconfirmed<'_>,
        delivered: tokio::sync::oneshot::Receiver<Delivery>,
    ) -> ArbiterDecision {
        let mut risk = RiskAssessment::benign();
        risk.enforceable = false;
        (asked.rated)(&risk);
        self.asked.lock().unwrap().push(Asked {
            tool: request.tool_name.to_string(),
            words: asked.words.to_string(),
            notes: asked.notes.to_vec(),
            answering: request.answering,
        });
        let kept = self.delivered.clone();
        tokio::spawn(async move {
            let what = delivered.await.unwrap_or(Delivery::Unheard);
            kept.lock().unwrap().push(what);
        });
        match self.says {
            Says::Yes => ArbiterDecision::Allow,
            Says::No => ArbiterDecision::Deny {
                reason: "Not now".into(),
                role: None,
            },
            Says::Nobody => ArbiterDecision::Unanswered {
                reason: "nobody answered".into(),
            },
            Says::Waits => std::future::pending().await,
        }
    }
}

fn script() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/acp_v2_agent.mjs")
}

/// Whether this machine can run the agent. Says what is missing, so a skip is not read as a pass.
fn able() -> bool {
    let sdk = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../node_modules/@agentclientprotocol/sdk/package.json");
    let node = std::env::var_os("PATH")
        .is_some_and(|path| std::env::split_paths(&path).any(|dir| dir.join("node").is_file()));
    if !node {
        eprintln!("skipped: no `node` on PATH, so no ACP 2 agent to speak to");
    } else if !sdk.is_file() {
        eprintln!("skipped: @agentclientprotocol/sdk is not installed (`pnpm install`)");
    }
    node && sdk.is_file()
}

struct Run {
    dir: tempfile::TempDir,
    person: Arc<Person>,
    launched: LaunchedSession,
}

fn runtime(speaks: &str, person: &Arc<Person>) -> AcpRuntime {
    AcpRuntime::custom(
        "sdk",
        "SDK agent",
        "node",
        vec![script().display().to_string(), speaks.to_string()],
    )
    .with_arbiter(person.clone())
}

fn person(says: Says) -> Arc<Person> {
    Arc::new(Person {
        says,
        asked: Mutex::default(),
        delivered: Arc::default(),
    })
}

/// A launch whose prompt is made from the folder it runs in.
async fn run(says: Says, prompt: impl Fn(&Path) -> String) -> Option<Run> {
    if !able() {
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let person = person(says);
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string())
        .with_prompt(prompt(dir.path()));
    config.acp_protocol = Some(2);
    let runtime = runtime("v2", &person);
    let launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("the launch timed out")
        .expect("the launch failed");
    Some(Run {
        dir,
        person,
        launched,
    })
}

impl Run {
    async fn until(&mut self, done: impl Fn(&EventPayload) -> bool) -> Vec<TervinEvent> {
        let mut seen = Vec::new();
        let wait = async {
            while let Some(event) = self.launched.events.recv().await {
                let last = done(&event.payload);
                seen.push(event);
                if last {
                    return;
                }
            }
            panic!("the stream closed first");
        };
        if tokio::time::timeout(TIMEOUT, wait).await.is_err() {
            panic!("it never came; seen: {:#?}", kinds(&seen));
        }
        seen
    }

    async fn turn(&mut self) -> Vec<TervinEvent> {
        self.until(|p| {
            matches!(
                p,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            )
        })
        .await
    }

    fn asked(&self) -> Vec<Asked> {
        self.person.asked.lock().unwrap().clone()
    }

    async fn end(self) {
        let _ = self.launched.session.shutdown().await;
    }
}

fn kinds(events: &[TervinEvent]) -> Vec<&'static str> {
    events.iter().map(TervinEvent::kind).collect()
}

fn said(events: &[TervinEvent]) -> String {
    let text = |event: &TervinEvent| match &event.payload {
        EventPayload::AgentMessage { text, .. } => Some(text.clone()),
        _ => None,
    };
    events.iter().filter_map(text).collect()
}

fn denials(events: &[TervinEvent]) -> Vec<(DecisionAuthority, String)> {
    let denied = |event: &TervinEvent| match &event.payload {
        EventPayload::PermissionDenied {
            authority, reason, ..
        } => Some((authority.clone(), reason.clone().unwrap_or_default())),
        _ => None,
    };
    events.iter().filter_map(denied).collect()
}

#[tokio::test]
async fn a_version_2_session_opens_and_a_turn_ends_when_the_agent_says_so() {
    let Some(mut run) = run(Says::Yes, |_| "hello there".into()).await else {
        return;
    };
    let events = run.turn().await;
    assert_eq!(said(&events), "hello there");
    assert_eq!(kinds(&events).last(), Some(&"thread.completed"));

    let session = &run.launched.session;
    let seen = session.session_metadata().protocol.expect("a record");
    assert_eq!(seen.negotiated.as_deref(), Some("2"));
    assert!(seen.first_answer_at.is_none(), "nothing was asked");

    // A working session is not a gate seen working.
    let bridge = session.capabilities().native_permission_bridge;
    assert!(
        matches!(bridge, CapabilityLevel::Partial { .. }),
        "{bridge:?}"
    );
    assert!(!session.permissions().tervin_can_intercept);
    run.end().await;
}

#[tokio::test]
async fn an_allowed_command_runs_once_and_never_as_a_standing_grant() {
    let made = |dir: &Path| format!("run touch {}", dir.join("made").display());
    let Some(mut run) = run(Says::Yes, made).await else {
        return;
    };
    let events = run.turn().await;
    assert!(run.dir.path().join("made").is_file(), "the agent ran it");
    assert!(
        said(&events).contains(r#""optionId":"yes""#),
        "{}",
        said(&events)
    );

    let asked = run.asked();
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].tool, "execute");
    // No rule of Tervin's may answer yes on a person's behalf.
    assert_eq!(asked[0].answering, Answering::HumanOnce);
    // The agent's own words for it stand beside the command, and never in its place.
    assert!(asked[0].words.starts_with("touch "), "{:?}", asked[0]);
    assert!(
        asked[0].notes[0].contains("calls it: Please"),
        "{:?}",
        asked[0]
    );

    // Asked, answered and only then reported as done.
    let kinds = kinds(&events);
    let at = |kind| kinds.iter().position(|k| *k == kind).expect(kind);
    assert!(at("permission.requested") < at("permission.granted"));
    assert!(at("permission.granted") < at("command.completed"));

    // One right answer is no proof that the next refusal would hold.
    let bridge = run.launched.session.capabilities().native_permission_bridge;
    assert!(
        matches!(bridge, CapabilityLevel::Partial { .. }),
        "{bridge:?}"
    );
    let seen = run.launched.session.session_metadata().protocol.unwrap();
    assert!(seen.first_answer_at.is_some());
    run.end().await;
}

#[tokio::test]
async fn a_refused_command_leaves_no_file_and_is_not_said_to_have_been_stopped() {
    let made = |dir: &Path| format!("run touch {}", dir.join("made").display());
    let Some(mut run) = run(Says::No, made).await else {
        return;
    };
    let events = run.turn().await;
    assert!(!run.dir.path().join("made").exists(), "the command ran");
    assert!(
        said(&events).contains(r#"{"outcome":"cancelled"}"#),
        "{}",
        said(&events)
    );
    let denied = denials(&events);
    assert_eq!(denied.len(), 1);
    assert_eq!(denied[0].0, DecisionAuthority::TervinUnconfirmed);
    assert!(
        denied[0].1.contains("nothing confirms"),
        "a refusal has to say what it is worth: {}",
        denied[0].1
    );
    // Handed to the agent, which is less than having held it.
    assert_eq!(*run.person.delivered.lock().unwrap(), [Delivery::PassedOn]);
    assert!(!kinds(&events).contains(&"command.completed"));
    run.end().await;
}

#[tokio::test]
async fn a_request_nobody_answered_is_cancelled_and_is_nobodys_refusal() {
    let made = |dir: &Path| format!("run touch {}", dir.join("made").display());
    let Some(mut run) = run(Says::Nobody, made).await else {
        return;
    };
    let events = run.turn().await;
    assert!(!run.dir.path().join("made").exists(), "the command ran");
    assert!(said(&events).contains(r#"{"outcome":"cancelled"}"#));
    assert!(denials(&events).is_empty(), "nobody refused it");
    assert!(!kinds(&events).contains(&"permission.granted"));
    let notes = run.launched.session.diagnostics();
    assert!(
        notes.iter().any(|n| n.message.contains("nothing confirms")),
        "{notes:?}"
    );
    let seen = run.launched.session.session_metadata().protocol.unwrap();
    assert!(seen.first_answer_at.is_none(), "nobody has answered yet");
    run.end().await;
}

#[tokio::test]
async fn an_agent_that_goes_on_after_a_refusal_loses_the_gate_it_claimed() {
    let made = |dir: &Path| format!("defy touch {}", dir.join("made").display());
    let Some(mut run) = run(Says::No, made).await else {
        return;
    };
    let events = run.turn().await;
    // The premise: a version 2 agent can do this, and nothing of Tervin's prevents it.
    assert!(run.dir.path().join("made").is_file());
    let warned = events.iter().any(|event| {
        matches!(&event.payload, EventPayload::DiagnosticDetected { message, .. }
            if message.contains("after Tervin passed on a refusal"))
    });
    assert!(warned, "{:?}", kinds(&events));
    let bridge = run.launched.session.capabilities().native_permission_bridge;
    assert!(
        matches!(bridge, CapabilityLevel::Unsupported { .. }),
        "{bridge:?}"
    );
    run.end().await;
}

#[tokio::test]
async fn a_command_the_agent_never_asked_about_is_observed_and_not_approved() {
    let Some(mut run) = run(Says::Yes, |_| "quiet echo hi".into()).await else {
        return;
    };
    let events = run.turn().await;
    assert!(run.asked().is_empty());
    let authority = events.iter().find_map(|event| match &event.payload {
        EventPayload::PermissionGranted { authority, .. } => Some(authority.clone()),
        _ => None,
    });
    assert_eq!(authority, Some(DecisionAuthority::ProviderNative));
    run.end().await;
}

#[tokio::test]
async fn a_read_is_drawn_when_it_happened_and_not_when_it_was_asked_for() {
    for (says, read) in [(Says::Yes, true), (Says::No, false)] {
        let prompt = |dir: &Path| {
            std::fs::write(dir.join("notes"), "the notes").unwrap();
            format!("read {}", dir.join("notes").display())
        };
        let Some(mut run) = run(says, prompt).await else {
            return;
        };
        let events = run.turn().await;
        assert_eq!(run.asked()[0].tool, "read");
        assert!(run.asked()[0].words.ends_with("/notes"));
        assert_eq!(said(&events).contains("the notes"), read);
        let kinds = kinds(&events);
        let drawn = kinds.iter().position(|k| *k == "file.read");
        assert_eq!(drawn.is_some(), read, "{kinds:?}");
        if let Some(drawn) = drawn {
            let granted = kinds.iter().position(|k| *k == "permission.granted");
            assert!(granted.unwrap() < drawn, "{kinds:?}");
        }
        run.end().await;
    }
}

#[tokio::test]
async fn a_refused_write_leaves_no_file() {
    let written = |dir: &Path| format!("write {}", dir.join("new").display());
    let Some(mut run) = run(Says::No, written).await else {
        return;
    };
    let events = run.turn().await;
    assert_eq!(run.asked()[0].tool, "edit");
    assert!(!run.dir.path().join("new").exists());
    assert!(!kinds(&events).contains(&"patch.applied"));
    run.end().await;
}

#[tokio::test]
async fn a_prompt_sent_while_the_agent_works_reaches_the_same_turn() {
    let Some(mut run) = run(Says::Yes, |_| "wait".into()).await else {
        return;
    };
    run.until(|p| matches!(p, EventPayload::UserPrompted { .. }))
        .await;
    // The agent answers both prompts at once, and neither answer ends the turn.
    run.launched
        .session
        .send_input("one more thing".into(), Vec::new())
        .await
        .expect("a prompt during a turn is taken");
    let events = run.turn().await;
    assert!(
        said(&events).contains("then heard: one more thing"),
        "{}",
        said(&events)
    );
    assert_eq!(kinds(&events).last(), Some(&"thread.completed"));
    run.end().await;
}

#[tokio::test]
async fn cancelling_a_turn_withdraws_its_question_and_runs_nothing() {
    let made = |dir: &Path| format!("run touch {}", dir.join("made").display());
    let Some(mut run) = run(Says::Waits, made).await else {
        return;
    };
    run.until(|p| matches!(p, EventPayload::PermissionRequested { .. }))
        .await;
    run.launched.session.interrupt().await.expect("a cancel");
    // The SDK takes its question back with `$/cancel_request`, and waits for the answer to it.
    let events = run.turn().await;
    let Some(EventPayload::ThreadFailed { reason, .. }) = events.last().map(|e| &e.payload) else {
        panic!("{:?}", kinds(&events));
    };
    assert!(reason.to_lowercase().contains("cancel"), "{reason}");
    assert!(!run.dir.path().join("made").exists());
    assert!(denials(&events).is_empty(), "nobody refused it");
    run.end().await;
}

#[tokio::test]
async fn a_mode_is_set_through_the_option_that_holds_it() {
    let Some(mut run) = run(Says::Yes, |_| "hello".into()).await else {
        return;
    };
    run.turn().await;
    let session = &run.launched.session;
    assert_eq!(session.permissions().mode, "careful");
    session.set_permission_mode("quick").await.expect("a mode");
    assert_eq!(session.permissions().mode, "quick");
    run.end().await;
}

#[tokio::test]
async fn a_session_is_taken_up_again_by_its_id() {
    if !able() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let person = person(Says::Yes);
    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.acp_protocol = Some(2);
    let runtime = runtime("v2", &person);
    let launched = tokio::time::timeout(TIMEOUT, runtime.resume("sdk-session", config))
        .await
        .expect("timed out")
        .expect("the resume failed");
    let mut run = Run {
        dir,
        person,
        launched,
    };
    let events = run.turn().await;
    assert_eq!(said(&events), "resumed sdk-session");
    run.end().await;
}

/// Neither way is a session opened at a version nobody confirmed, or tried again at another.
#[tokio::test]
async fn an_agent_of_the_other_version_is_refused_by_name_both_ways() {
    if !able() {
        return;
    }
    for (speaks, asked, expected) in [
        ("v1", 2, "chose ACP protocol 1 while Tervin asked for 2"),
        (
            "v2",
            1,
            "speaks only ACP 2, and this profile asks for ACP 1",
        ),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string())
            .with_prompt("run touch made");
        config.acp_protocol = Some(asked);
        let runtime = runtime(speaks, &person(Says::Yes));
        let error = match tokio::time::timeout(TIMEOUT, runtime.launch(config)).await {
            Ok(Err(error)) => error.to_string(),
            Ok(Ok(_)) => panic!("{speaks} opened a session at {asked}"),
            Err(_) => panic!("timed out"),
        };
        assert!(error.contains(expected), "{error}");
        assert!(error.contains("Settings, Agents"), "{error}");
        assert!(!dir.path().join("made").exists());
    }
}

/// The default is version 1, for an agent that would speak either.
#[tokio::test]
async fn a_profile_that_confirmed_nothing_is_asked_for_version_1() {
    if !able() {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    let runtime = runtime("both", &person(Says::Yes));
    // The version 1 half of the test agent answers `initialize` and has no sessions, so what
    // refuses here is what it was asked at version 1.
    let error = match tokio::time::timeout(TIMEOUT, runtime.launch(config)).await {
        Ok(Err(error)) => error.to_string(),
        Ok(Ok(_)) => panic!("it has no version 1 sessions"),
        Err(_) => panic!("timed out"),
    };
    assert!(error.contains("session/new"), "{error}");
}
