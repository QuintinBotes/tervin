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

    /// Ask, as Claude Code's hook does, to run `call` standing in `cwd`.
    fn ask(
        &self,
        thread: &ThreadId,
        call: &Call,
        cwd: &Path,
    ) -> tokio::task::JoinHandle<ArbiterDecision> {
        let arbiter = self.state.arbiter().expect("an arbiter");
        let thread = thread.clone();
        let Call(runtime, tool, input) = call.clone();
        let cwd = cwd.display().to_string();
        tokio::spawn(async move {
            arbiter
                .decide(ArbiterRequest {
                    thread_id: &thread,
                    runtime_id: runtime,
                    tool_name: tool,
                    input: &input,
                    files: &[],
                    cwd: &cwd,
                    wait: Some(Duration::from_secs(2)),
                    answering: Answering::Policy,
                    call_id: None,
                })
                .await
        })
    }

    /// Whether the call is held for a person, or answered without one.
    async fn held(&self, thread: &ThreadId, call: impl Into<Call>, cwd: &Path) -> bool {
        let asked = self.ask(thread, &call.into(), cwd);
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

    /// Run `call` from `cwd` and approve it for the workspace.
    async fn grant(&self, thread: &ThreadId, call: impl Into<Call>, cwd: &Path) {
        let asked = self.ask(thread, &call.into(), cwd);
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

/// A tool call: the runtime that asks, the tool and its input.
#[derive(Clone)]
struct Call(&'static str, &'static str, serde_json::Value);

/// A Claude Code `Read` of the file at this path.
impl From<&str> for Call {
    fn from(file: &str) -> Self {
        Call(
            agent_runtime::claude::RUNTIME_ID,
            "Read",
            serde_json::json!({ "file_path": file }),
        )
    }
}

impl From<&String> for Call {
    fn from(file: &String) -> Self {
        file.as_str().into()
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

/// A Grep or an ACP write renders without the directory it acts on, so its grant is keyed on
/// that path as a file tool's is (#606).
#[test]
fn a_workspace_grant_for_a_grep_or_an_acp_write_does_not_cover_another_directory() {
    case(|ws| async move {
        let grep = |dir: &str| {
            let path = ws.root.join(dir).join("report").display().to_string();
            Call(
                agent_runtime::claude::RUNTIME_ID,
                "Grep",
                serde_json::json!({ "pattern": ".env", "path": path }),
            )
        };
        let thread = ThreadId::new();
        ws.grant(&thread, grep("a"), &ws.root).await;
        assert!(
            ws.held(&thread, grep("b"), &ws.root).await,
            "a grant for a Grep in a/report answered for b/report"
        );
        assert!(!ws.held(&thread, grep("a"), &ws.root).await);
        // A Glob rated by its pattern keeps its directory's grant (#521, review round 1).
        let glob = |dir: &str| {
            let path = ws.root.join(dir).display().to_string();
            Call(
                agent_runtime::claude::RUNTIME_ID,
                "Glob",
                serde_json::json!({ "pattern": ".env", "path": path }),
            )
        };
        ws.grant(&thread, glob("a"), &ws.root).await;
        assert!(
            ws.held(&thread, glob("b"), &ws.root).await,
            "a grant for a Glob in a answered for b"
        );

        // Long enough that both renderings are cut before the file's name.
        let deep = ws.root.join(".env-fixtures").join("x".repeat(170));
        std::fs::create_dir_all(&deep).unwrap();
        let write = |name: &str| {
            Call(
                "gemini-acp",
                "fs/write_text_file",
                serde_json::json!({ "path": deep.join(name).display().to_string(), "bytes": 5 }),
            )
        };
        ws.grant(&thread, write("a.txt"), &ws.root).await;
        assert!(
            ws.held(&thread, write("b.txt"), &ws.root).await,
            "a grant for a write to a.txt answered for b.txt"
        );
        assert!(!ws.held(&thread, write("a.txt"), &ws.root).await);
    });
}

/// A grant is about one file, and a link that now points elsewhere is another (#607).
#[test]
fn a_workspace_grant_on_a_dangling_link_does_not_cover_it_once_it_is_repointed() {
    case(|ws| async move {
        let a = ws.root.join("a");
        let link = a.join(".env.local");
        std::os::unix::fs::symlink(a.join("not-yet"), &link).unwrap();
        let thread = ThreadId::new();
        ws.grant(&thread, &link.display().to_string(), &a).await;

        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(ws.root.join("b").join(".env"), &link).unwrap();
        assert!(
            ws.held(&thread, &link.display().to_string(), &a).await,
            "a grant on a dangling link answered for the file it now points at"
        );
    });
}

/// A `Read` that names its file under `path` is rated by that file, and one whose file cannot
/// be told is asked about and offered no grant (#608).
#[test]
fn a_read_naming_its_file_under_path_or_not_at_all_is_asked_about() {
    case(|ws| async move {
        let read = |input| Call(agent_runtime::claude::RUNTIME_ID, "Read", input);
        let key = ws.root.join(".ssh").join("id_rsa").display().to_string();
        let thread = ThreadId::new();
        assert!(
            ws.held(&thread, read(serde_json::json!({ "path": key })), &ws.root)
                .await,
            "a Read of a key under `path` passed unasked"
        );

        let notes = ws.root.join("a").join("notes.txt").display().to_string();
        for input in [
            serde_json::json!({}),
            serde_json::json!({ "file_path": "" }),
            serde_json::json!({ "file_path": notes, "path": key }),
        ] {
            let asked = ws.ask(&thread, &read(input.clone()), &ws.root);
            let mut offered = None;
            for _ in 0..80 {
                if let [request] = &ws.state.rules.pending_requests()[..] {
                    offered = Some(request.available_scopes.clone());
                    resolve_request(
                        &ws.state,
                        request.id.as_str(),
                        ApprovalOutcome::Deny { reason: None },
                        "user",
                    );
                    break;
                }
                if asked.is_finished() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
            let _ = asked.await;
            assert_eq!(
                offered,
                Some(vec![ApprovalScope::Once]),
                "{input}: not held, or offered a grant for a file it could not tell"
            );
        }
    });
}
