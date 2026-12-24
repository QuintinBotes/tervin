//! A Task's token limit, from what a runtime reports to the action it holds (#111).
//!
//! The real application state and the arbiter it was wired with, over a stand-in for the
//! agent's session, which is the one part that would cost tokens.

mod throwaway_home;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::runtime::{
    ArbiterDecision, ArbiterRequest, PermissionState, RuntimeDiagnostic, Sent,
};
use agent_runtime::{AgentSession, Attachment, RuntimeError, SessionMetadata};
use rules_engine::ApprovalRequest;
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_app::work::{create_task, set_token_limit};
use tervin_core::{Answering, Capabilities, PermissionLevel, TaskId, ThreadId, Tier};

/// An agent that reports the tokens it is told to.
#[derive(Default)]
struct Session {
    /// Zero is nothing reported.
    tokens: AtomicU64,
    in_a_turn: AtomicBool,
    interrupted: AtomicBool,
}

#[async_trait::async_trait]
impl AgentSession for Session {
    async fn send_input(&self, _: String, _: Vec<Attachment>) -> Result<Sent, RuntimeError> {
        Err(RuntimeError::not_sent(RuntimeError::SessionEnded))
    }
    async fn interrupt(&self) -> Result<(), RuntimeError> {
        self.interrupted.store(true, Ordering::SeqCst);
        Ok(())
    }
    async fn set_permission_mode(&self, _: &str) -> Result<(), RuntimeError> {
        Err(RuntimeError::SessionEnded)
    }
    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata::default()
    }
    fn permissions(&self) -> PermissionState {
        PermissionState {
            mode: "ask".into(),
            tervin_can_intercept: true,
            explanation: String::new(),
            denials: Vec::new(),
        }
    }
    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> Capabilities {
        Capabilities::unknown(Tier::Structured)
    }
    fn tokens_used(&self) -> Option<u64> {
        Some(self.tokens.load(Ordering::SeqCst)).filter(|n| *n > 0)
    }
    fn is_running(&self) -> bool {
        true
    }
    fn turn_active(&self) -> bool {
        self.in_a_turn.load(Ordering::SeqCst)
    }
    async fn shutdown(&self) -> Result<(), RuntimeError> {
        Ok(())
    }
}

struct Workspace {
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    task: TaskId,
}

impl Workspace {
    fn open() -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("the application state");
        let root = state.project_root().canonicalize().expect("a project");
        let draft = serde_json::from_value(serde_json::json!({ "title": "Add dark mode" }))
            .expect("a draft");
        let card = create_task(&state.work, &root.display().to_string(), &draft).expect("a Task");
        assert_eq!(card.tokens.limit, None, "a limit nobody set");
        Self {
            _home: home,
            state,
            task: card.task.id,
        }
    }

    /// An agent launched for this Task.
    fn agent(&self) -> (ThreadId, Arc<Session>) {
        let (thread, session) = (ThreadId::new(), Arc::new(Session::default()));
        self.state
            .hold_to(&thread, PermissionLevel::AsRules, self.task.clone(), None)
            .expect("its Task's limit");
        self.state.threads.write().insert(
            thread.clone(),
            ThreadRuntime {
                session: session.clone(),
                profile_id: "fixture".into(),
                runtime_id: "fixture".into(),
                identity: tervin_core::AgentIdentity::new("fixture", "Fixture", Tier::Structured),
                placement: tervin_app::commands::ThreadPlacement::Shared {
                    path: std::env::temp_dir(),
                    reason: "fixture".into(),
                },
                task_hold: None,
            },
        );
        (thread, session)
    }

    fn limit(&self, limit: Option<u64>) {
        set_token_limit(&self.state, &self.task, limit).expect("the limit was refused");
    }

    /// Ask to run `line`, as an adapter asks.
    fn ask(
        &self,
        thread: &ThreadId,
        line: &str,
        wait: Option<Duration>,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        let arbiter = self.state.arbiter().expect("an arbiter");
        let (thread, input) = (thread.clone(), serde_json::json!({ "command": line }));
        tokio::spawn(async move {
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &thread,
                    runtime_id: "gemini-acp",
                    tool_name: "execute",
                    input: &input,
                    files: &[],
                    cwd: "/tmp",
                    wait,
                    answering: Answering::Policy,
                    call_id: None,
                })
                .await
        })
    }

    /// The one request waiting on a person, once there is one that is not `seen`.
    async fn waiting(&self, seen: Option<&ApprovalRequest>) -> ApprovalRequest {
        for _ in 0..400 {
            if let [request] = &self.state.rules.pending_requests()[..] {
                if seen.is_none_or(|s| s.id != request.id) {
                    return request.clone();
                }
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("nothing was held for a person")
    }
}

/// Each case on its own, because `HOME` is the process's.
fn case<F: std::future::Future<Output = ()>>(body: impl FnOnce(Workspace) -> F) {
    static LOCK: Mutex<()> = Mutex::new(());
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    tokio::runtime::Runtime::new()
        .expect("a runtime")
        .block_on(async { body(Workspace::open()).await });
}

#[test]
fn at_the_limit_the_next_action_waits_with_what_was_used_and_raising_it_lets_the_agent_go_on() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.tokens.store(60, Ordering::SeqCst);
        let before = ws.ask(&thread, "ls", None).await.unwrap();
        assert!(matches!(before, ArbiterDecision::Allow), "under the limit");

        session.tokens.store(120, Ordering::SeqCst);
        let held = ws.ask(&thread, "ls", None);
        let request = ws.waiting(None).await;
        assert!(request.reason.contains("120"), "{}", request.reason);
        assert!(request.reason.contains("100"), "{}", request.reason);
        assert_eq!(
            request
                .limit
                .as_ref()
                .map(|l| (l.task_id.as_str(), l.used, l.limit)),
            Some((ws.task.as_str(), 120, 100))
        );
        assert!(!held.is_finished(), "nothing was waited for");

        ws.limit(Some(200));
        assert!(matches!(held.await.unwrap(), ArbiterDecision::Allow));
        assert_eq!(ws.state.rules.pending_count(), 0);
    });
}

#[test]
fn raising_the_limit_answers_nothing_the_rules_would_ask_a_person_about() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.tokens.store(120, Ordering::SeqCst);
        let held = ws.ask(&thread, "rm -rf build", None);
        let first = ws.waiting(None).await;
        assert!(first.limit.is_some());

        ws.limit(Some(200));
        let second = ws.waiting(Some(&first)).await;
        assert_eq!(second.limit, None, "still held for the limit");
        assert!(!held.is_finished(), "a raise approved it");
    });
}

#[test]
fn every_agent_on_a_task_counts_toward_its_one_limit() {
    case(|ws| async move {
        let ((first, one), (second, two)) = (ws.agent(), ws.agent());
        ws.limit(Some(100));
        one.tokens.store(60, Ordering::SeqCst);
        two.tokens.store(60, Ordering::SeqCst);
        // Counted twice, so a total read twice would show.
        assert_eq!(ws.state.at_token_limit(&first), None);
        assert_eq!(ws.state.at_token_limit(&first), None);
        let held = ws.ask(&second, "ls", None);
        assert_eq!(ws.waiting(None).await.limit.map(|l| l.used), Some(120));
        ws.limit(None);
        assert!(matches!(held.await.unwrap(), ArbiterDecision::Allow));
        // And kept, for a launch after a restart.
        for _ in 0..400 {
            let kept = ws.state.work.token_use(&ws.task).unwrap().unwrap();
            if kept.used == Some(120) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("the count was not kept");
    });
}

#[test]
fn nothing_is_held_with_no_limit_or_for_an_agent_that_reports_no_tokens() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        session.tokens.store(1_000_000, Ordering::SeqCst);
        let off = ws.ask(&thread, "ls", None).await.unwrap();
        assert!(matches!(off, ArbiterDecision::Allow));

        let silent = Workspace::open();
        let (thread, _) = silent.agent();
        silent.limit(Some(1));
        let decided = silent.ask(&thread, "ls", None).await.unwrap();
        assert!(matches!(decided, ArbiterDecision::Allow));
        let tokens = silent.state.work.token_use(&silent.task).unwrap().unwrap();
        assert_eq!(tokens.used, None, "nothing reported read as a count");
    });
}

#[test]
fn an_agent_nobody_answers_at_its_limit_is_stopped_rather_than_let_try_something_else() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.tokens.store(120, Ordering::SeqCst);
        let gave_up = ws.ask(&thread, "ls", Some(Duration::from_millis(50)));
        assert!(matches!(
            gave_up.await.unwrap(),
            ArbiterDecision::Unanswered { .. }
        ));
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(session.interrupted.load(Ordering::SeqCst));
        assert_eq!(ws.state.rules.pending_count(), 1, "it still asks");
    });
}

#[test]
fn an_agent_that_works_without_asking_has_its_turn_stopped_past_the_limit() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.in_a_turn.store(true, Ordering::SeqCst);
        session.tokens.store(60, Ordering::SeqCst);
        assert_eq!(ws.state.stop_past_limit(&thread), None);

        session.tokens.store(120, Ordering::SeqCst);
        let said = ws.state.stop_past_limit(&thread).expect("a reason");
        assert!(said.contains("120"), "{said}");
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(session.interrupted.load(Ordering::SeqCst));
    });
}

#[test]
fn a_question_the_agent_stopped_waiting_on_does_not_let_its_next_turn_run_on() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.in_a_turn.store(true, Ordering::SeqCst);
        session.tokens.store(120, Ordering::SeqCst);
        let held = ws.ask(&thread, "ls", None);
        ws.waiting(None).await;
        assert_eq!(ws.state.stop_past_limit(&thread), None, "it is waiting");
        // Its turn was stopped: the request is still listed, and nothing waits on it.
        held.abort();
        let _ = held.await;
        assert!(ws.state.stop_past_limit(&thread).is_some());
    });
}

#[test]
fn a_count_the_board_would_not_take_is_kept_once_it_will() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        session.tokens.store(60, Ordering::SeqCst);
        let board = rusqlite::Connection::open(tervin_core::paths::board_db()).unwrap();
        let version = |by: i64| {
            let now: i64 = board
                .query_row("PRAGMA user_version", [], |row| row.get(0))
                .unwrap();
            board.pragma_update(None, "user_version", now + by).unwrap();
        };
        // Another build's board, which this one does not write to.
        version(1);
        ws.state.at_token_limit(&thread);
        tokio::time::sleep(Duration::from_millis(300)).await;
        version(-1);
        for _ in 0..400 {
            ws.state.at_token_limit(&thread);
            let kept = ws.state.work.token_use(&ws.task).unwrap().unwrap();
            if kept.used.is_some() {
                assert_eq!(kept.used, Some(60));
                return;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("the count was lost");
    });
}

#[test]
fn a_limit_of_nothing_and_a_task_on_another_board_are_refused() {
    case(|ws| async move {
        assert_eq!(
            set_token_limit(&ws.state, &ws.task, Some(0))
                .unwrap_err()
                .code,
            "token_limit"
        );
        let gone = TaskId::from_external("task_elsewhere");
        assert!(set_token_limit(&ws.state, &gone, Some(1)).is_err());
    });
}

#[test]
fn a_decision_does_not_wait_for_the_board_to_take_the_count() {
    case(|ws| async move {
        let (thread, session) = ws.agent();
        ws.limit(Some(100));
        session.tokens.store(60, Ordering::SeqCst);
        // The write lock, as another process takes it.
        let other = rusqlite::Connection::open(tervin_core::paths::board_db()).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        let decided = tokio::time::timeout(Duration::from_secs(2), ws.ask(&thread, "ls", None));
        assert!(matches!(
            decided.await.expect("it waited").unwrap(),
            ArbiterDecision::Allow
        ));
    });
}
