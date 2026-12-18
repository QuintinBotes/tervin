//! An approval the waiting agent can no longer hear is recorded and answered as such
//! (#498, #500, #501).
//!
//! The real application state and its arbiter, asked as an ACP adapter asks. Nothing here
//! launches an agent.

mod throwaway_home;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use rules_engine::{ApprovalOutcome, ApprovalRequest, ApprovalScope};
use tervin_app::commands::resolve_request;
use tervin_app::state::AppState;
use tervin_core::{Answering, ThreadId};

/// Recursive deletion: held for a person.
const LINE: &str = "rm -rf build/";

struct Workspace {
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
}

impl Workspace {
    fn open() -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("the application state");
        Self { _home: home, state }
    }

    fn ask(&self, wait: Option<Duration>) -> tokio::task::JoinHandle<ArbiterDecision> {
        self.ask_in(ThreadId::new(), wait)
    }

    fn ask_in(
        &self,
        thread: ThreadId,
        wait: Option<Duration>,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        self.ask_call(thread, wait, None)
    }

    fn ask_call(
        &self,
        thread: ThreadId,
        wait: Option<Duration>,
        call: Option<&'static str>,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        let arbiter = self.state.arbiter().expect("an arbiter");
        let input = serde_json::json!({ "command": LINE });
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
                    call_id: call,
                })
                .await
        })
    }

    async fn waiting(&self) -> ApprovalRequest {
        for _ in 0..200 {
            if let [request] = &self.state.rules.pending_requests()[..] {
                return request.clone();
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("nothing was held for a person")
    }

    fn approve(&self, request: &ApprovalRequest) -> serde_json::Value {
        self.approve_for(request, ApprovalScope::Once)
    }

    fn approve_for(&self, request: &ApprovalRequest, scope: ApprovalScope) -> serde_json::Value {
        resolve_request(
            &self.state,
            request.id.as_str(),
            ApprovalOutcome::Approve { scope },
            "user",
        )
    }

    /// The newest decision recorded about the line.
    fn last_decision(&self) -> String {
        assert!(self.state.recorder.settle(Duration::from_secs(10)));
        self.state
            .store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .find(|row| row.phase == "decided" && row.action == LINE)
            .and_then(|row| row.decision)
            .expect("a decision was recorded")
    }
}

fn task(thread: &ThreadId) -> ApprovalScope {
    ApprovalScope::Task {
        thread_id: thread.clone(),
    }
}

fn case<F: std::future::Future<Output = ()>>(body: impl FnOnce(Workspace) -> F) {
    static LOCK: Mutex<()> = Mutex::new(());
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    tokio::runtime::Runtime::new()
        .expect("a runtime")
        .block_on(async { body(Workspace::open()).await });
}

#[test]
fn a_persons_answer_is_recorded_against_the_call_it_answered() {
    // #303: the Block a call becomes reads its gate by the host's call id, and a held call is
    // decided by the person's answer, which `resolve_request` writes.
    case(|ws| async move {
        let thread = ThreadId::new();
        let asked = ws.ask_call(thread.clone(), None, Some("toolu_held"));
        let request = ws.waiting().await;
        assert_eq!(ws.approve(&request)["result"], "approved");
        assert!(matches!(asked.await.unwrap(), ArbiterDecision::Allow));
        assert!(ws.state.recorder.settle(Duration::from_secs(10)));
        let gate = ws.state.store.gate_of_call(&thread, "toolu_held").unwrap();
        assert_eq!(gate, Some(block_engine::run::Gate::EnforcedAllow));
        assert_eq!(
            ws.state.store.gate_of_call(&thread, "toolu_other").unwrap(),
            None
        );
    });
}

#[test]
fn an_approval_after_the_hold_ended_says_the_agent_did_not_hear_it() {
    case(|ws| async move {
        let asked = ws.ask(Some(Duration::from_millis(300)));
        let request = ws.waiting().await;
        assert!(matches!(
            asked.await.unwrap(),
            ArbiterDecision::Unanswered { .. }
        ));

        let answer = ws.approve(&request);
        assert_eq!(answer["result"], "undelivered", "{answer}");
        assert!(answer["command"].is_null(), "{answer}");
        assert_eq!(ws.last_decision(), "undelivered");
    });
}

#[test]
fn an_approval_after_the_agent_went_away_says_it_did_not_hear_it() {
    case(|ws| async move {
        let asked = ws.ask(None);
        let request = ws.waiting().await;
        // A hook whose socket closed, or an ACP Thread that ended: the wait is dropped.
        asked.abort();
        let _ = asked.await;
        // What the end of a hold records is still recorded when the wait is dropped (#610).
        assert_eq!(ws.last_decision(), "unanswered");

        let answer = ws.approve(&request);
        assert_eq!(answer["result"], "undelivered", "{answer}");
        assert_eq!(ws.last_decision(), "undelivered");
    });
}

#[test]
fn a_wider_approval_the_agent_did_not_hear_leaves_nothing_standing() {
    // #621: the next identical request is asked again rather than let through on it.
    case(|ws| async move {
        let thread = ThreadId::new();
        let asked = ws.ask_in(thread.clone(), Some(Duration::from_millis(300)));
        let request = ws.waiting().await;
        assert!(matches!(
            asked.await.unwrap(),
            ArbiterDecision::Unanswered { .. }
        ));
        let answer = ws.approve_for(&request, task(&thread));
        assert_eq!(answer["result"], "undelivered", "{answer}");

        let again = ws.ask_in(thread, Some(Duration::from_millis(300)));
        assert!(
            matches!(again.await.unwrap(), ArbiterDecision::Unanswered { .. }),
            "an undelivered approval let the same request through"
        );
    });
}

#[test]
fn a_wider_approval_in_time_stands_for_the_next_request() {
    case(|ws| async move {
        let thread = ThreadId::new();
        let asked = ws.ask_in(thread.clone(), Some(Duration::from_secs(5)));
        let request = ws.waiting().await;
        let answer = ws.approve_for(&request, task(&thread));
        assert_eq!(answer["result"], "approved", "{answer}");
        assert!(matches!(asked.await.unwrap(), ArbiterDecision::Allow));
        let again = ws.ask_in(thread, Some(Duration::from_millis(300)));
        assert!(matches!(again.await.unwrap(), ArbiterDecision::Allow));
    });
}

#[test]
fn an_approval_in_time_still_reaches_the_agent() {
    case(|ws| async move {
        let asked = ws.ask(Some(Duration::from_secs(5)));
        let request = ws.waiting().await;
        let answer = ws.approve(&request);
        assert_eq!(answer["result"], "approved", "{answer}");
        assert!(matches!(asked.await.unwrap(), ArbiterDecision::Allow));
        assert_eq!(ws.last_decision(), "approved");
    });
}

#[test]
fn a_hold_that_begins_late_still_ends_when_its_budget_from_the_asking_does() {
    // #499, part 2: whatever delays the arbiter before it holds comes out of the hold, which
    // the hook's own clock started counting when it asked.
    case(|ws| async move {
        let state = Arc::clone(&ws.state);
        let (taken, take) = std::sync::mpsc::channel();
        let busy = std::thread::spawn(move || {
            let _threads = state.threads.write();
            taken.send(()).unwrap();
            std::thread::sleep(Duration::from_secs(2));
        });
        take.recv().unwrap();
        let asked_at = std::time::Instant::now();
        let asked = ws.ask(Some(Duration::from_secs(3)));
        assert!(matches!(
            asked.await.unwrap(),
            ArbiterDecision::Unanswered { .. }
        ));
        busy.join().unwrap();
        assert!(
            asked_at.elapsed() < Duration::from_millis(4000),
            "held until {:?} after it was asked, on a budget of 3 s",
            asked_at.elapsed()
        );
    });
}
