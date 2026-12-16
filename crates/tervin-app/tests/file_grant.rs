//! A standing grant for a file tool is about the file it was given for (#598).
//!
//! The real application state and its arbiter, asked as Claude Code's hook asks, in a real
//! project on disk. Nothing here launches an agent.

mod throwaway_home;

use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_runtime::runtime::{ArbiterDecision, ArbiterRequest};
use rules_engine::{ApprovalOutcome, ApprovalScope};
use tervin_app::commands::{open_project, resolve_request};
use tervin_app::state::AppState;
use tervin_core::{Answering, ThreadId};

struct Workspace {
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    root: std::path::PathBuf,
}

impl Workspace {
    fn open() -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("the application state");
        std::fs::create_dir_all(home.path().join("work")).unwrap();
        let root = home.path().join("work").canonicalize().unwrap();
        for dir in ["a", "b", "live"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
            std::fs::write(root.join(dir).join(".env"), "TOKEN=x\n").unwrap();
        }
        open_project(&state, &root);
        Self {
            _home: home,
            state,
            root,
        }
    }

    /// Ask, as Claude Code's hook does, to read `file` standing in `cwd`.
    fn ask(
        &self,
        thread: &ThreadId,
        file: &str,
        cwd: &Path,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        let arbiter = self.state.arbiter().expect("an arbiter");
        let thread = thread.clone();
        let input = serde_json::json!({ "file_path": file });
        let cwd = cwd.display().to_string();
        tokio::spawn(async move {
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &thread,
                    runtime_id: agent_runtime::claude::RUNTIME_ID,
                    tool_name: "Read",
                    input: &input,
                    files: &[],
                    cwd: &cwd,
                    wait: Some(Duration::from_secs(2)),
                    answering: Answering::Policy,
                })
                .await
        })
    }

    /// Whether the read is held for a person, or answered without one.
    async fn held(&self, thread: &ThreadId, file: &str, cwd: &Path) -> bool {
        let asked = self.ask(thread, file, cwd);
        for _ in 0..80 {
            if asked.is_finished() {
                let decision = asked.await.unwrap();
                assert!(matches!(decision, ArbiterDecision::Allow), "{decision:?}");
                return false;
            }
            if let [request] = &self.state.rules.pending_requests()[..] {
                let id = request.id.clone();
                resolve_request(
                    &self.state,
                    id.as_str(),
                    ApprovalOutcome::Deny { reason: None },
                    "user",
                );
                let _ = asked.await;
                return true;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("the read was neither answered nor held")
    }

    /// Read `file` from `cwd` and approve it for the workspace.
    async fn grant(&self, thread: &ThreadId, file: &str, cwd: &Path) {
        let asked = self.ask(thread, file, cwd);
        for _ in 0..80 {
            if let [request] = &self.state.rules.pending_requests()[..] {
                assert!(
                    request.available_scopes.contains(&ApprovalScope::Workspace),
                    "{request:?}"
                );
                let answer = resolve_request(
                    &self.state,
                    request.id.as_str(),
                    ApprovalOutcome::Approve {
                        scope: ApprovalScope::Workspace,
                    },
                    "user",
                );
                assert_eq!(answer["result"], "approved", "{answer}");
                assert!(matches!(asked.await.unwrap(), ArbiterDecision::Allow));
                return;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        panic!("the credential file's read was not held for a person")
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
fn a_workspace_grant_for_a_file_does_not_cover_a_same_named_file_in_another_directory() {
    case(|ws| async move {
        let (a, b, live) = (ws.root.join("a"), ws.root.join("b"), ws.root.join("live"));
        let first = ThreadId::new();
        ws.grant(&first, &a.join(".env").display().to_string(), &a)
            .await;

        // Both renderings are `Read .env`, and neither is the file that was approved.
        let second = ThreadId::new();
        assert!(
            ws.held(&second, &b.join(".env").display().to_string(), &b)
                .await,
            "a grant for a/.env answered for b/.env"
        );
        assert!(
            ws.held(&second, &format!("{}//.env", live.display()), &live)
                .await,
            "a grant for a/.env answered for live//.env"
        );
        // The file it was given for is still covered, for another Thread and spelled otherwise.
        assert!(
            !ws.held(&second, &format!("{}//.env", a.display()), &a)
                .await,
            "the grant no longer covers the file it was given for"
        );
    });
}
