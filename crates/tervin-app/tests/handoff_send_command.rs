//! `thread_handoff_send` as the command runs it: the busy check before the packet is taken, the
//! launch arm, the put-back when a launched Thread is gone before the send, and what each failure
//! says about the Thread it started (spec 028 stage 2).
//!
//! Drives `commands::send_handoff`, the command's whole body, with a real `AppState` built in a
//! temporary home. The two things a window supplies are passed in: the launcher here starts a real
//! agent (a Python ACP agent over a real pipe, or the local-model adapter against a hand-written
//! HTTP server) and registers it in `state.threads` the way `register_launched_thread` does, and
//! the emitter records what would have reached the timeline. What is not driven is
//! `launch_thread` itself, which is `thread_start`'s own body and needs an `AppHandle`.

use agent_runtime::runtime::{AgentRuntime, AgentSession, LaunchConfig};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tervin_app::commands::{prepare_handoff, send_handoff, CommandError, HandoffTarget};
use tervin_app::state::{AppState, ThreadRuntime};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{EventPayload, TervinEvent, ThreadId, Tier};

/// `AppState::new` reads `HOME`, which is one value per process: tests take turns.
static HOME: Mutex<()> = Mutex::new(());

fn agent() -> AgentIdentity {
    AgentIdentity::new("fixture", "Fixture", Tier::Structured)
}

struct World {
    _home: tempfile::TempDir,
    state: Arc<AppState>,
    from: ThreadId,
    emitted: Arc<Mutex<Vec<TervinEvent>>>,
}

impl World {
    fn new() -> Self {
        let home = tempfile::tempdir().unwrap();
        let state = {
            let _turn = HOME.lock().unwrap_or_else(|p| p.into_inner());
            std::env::set_var("HOME", home.path());
            AppState::new().expect("could not build application state")
        };
        let thread = Thread::new(agent(), "/tmp", "fix the parser");
        state.store.upsert_thread(&thread).unwrap();
        let prompt = TervinEvent::new(
            agent(),
            "row",
            EventPayload::UserPrompted {
                text: "fix the parser".into(),
            },
        )
        .with_thread(thread.id.clone());
        state.store.append_event(&prompt, None).unwrap();
        Self {
            _home: home,
            state,
            from: thread.id,
            emitted: Arc::new(Mutex::new(Vec::new())),
        }
    }

    fn prepared(&self) -> (String, String) {
        let r =
            prepare_handoff(&self.state.store, &self.state.handoff_snapshots, &self.from).unwrap();
        (r.snapshot_id, r.prompt)
    }

    fn register(&self, id: &ThreadId, session: Arc<dyn AgentSession>) {
        self.state.threads.write().insert(
            id.clone(),
            ThreadRuntime {
                session,
                profile_id: "fixture".into(),
                runtime_id: "fixture".into(),
                identity: agent(),
                cwd: PathBuf::from("/tmp"),
            },
        );
    }

    fn still_prepared(&self, id: &str) -> bool {
        self.state.handoff_snapshots.take(id).is_some()
    }

    async fn send(
        &self,
        id: &str,
        text: &str,
        target: HandoffTarget,
        launch: impl FnOnce() -> Result<String, CommandError>,
    ) -> Result<tervin_app::commands::HandoffSent, CommandError> {
        let emitted = self.emitted.clone();
        send_handoff(
            &self.state,
            id.to_string(),
            text.to_string(),
            target,
            |_, _| async move { launch() },
            move |event| emitted.lock().unwrap().push(event.clone()),
        )
        .await
    }
}

fn launch_target() -> HandoffTarget {
    HandoffTarget::Launch {
        profile_id: None,
        cwd: None,
        model: None,
        effort: None,
        permission_mode: None,
        share_worktree: false,
    }
}

fn python() -> Option<PathBuf> {
    let located = tervin_core::binaries::locate("python3")
        .path()?
        .to_path_buf();
    let out = std::process::Command::new(located)
        .args(["-c", "import sys; print(sys.executable)"])
        .output()
        .ok()?;
    Some(PathBuf::from(String::from_utf8(out.stdout).ok()?.trim()))
}

/// A real ACP agent writing each `session/prompt`'s whole `prompt` array to `received`, one
/// JSON line each. With `hold`, it answers no prompt, so its turn stays open.
async fn acp_agent(dir: &Path, hold: bool) -> Option<(Arc<dyn AgentSession>, PathBuf)> {
    let python = python()?;
    let script = dir.join("agent.py");
    let received = dir.join("received.jsonl");
    std::fs::write(
        &script,
        r#"import sys, json
hold = sys.argv[2] == "hold"
for line in sys.stdin:
    r = json.loads(line)
    method = r.get("method")
    if method == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {}}
    elif method == "session/new":
        result = {"sessionId": "fixture"}
    elif method == "session/prompt":
        with open(sys.argv[1], "a") as f:
            f.write(json.dumps(r["params"]["prompt"]) + "\n")
        if hold:
            continue
        result = {"stopReason": "end_turn"}
    else:
        result = {}
    if "id" in r:
        print(json.dumps({"jsonrpc": "2.0", "id": r["id"], "result": result}), flush=True)
"#,
    )
    .unwrap();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![
            script.display().to_string(),
            received.display().to_string(),
            if hold { "hold" } else { "answer" }.to_string(),
        ],
    );
    let launched = runtime
        .launch(LaunchConfig::new(
            ThreadId::new(),
            dir.display().to_string(),
        ))
        .await
        .unwrap();
    Some((launched.session.into(), received))
}

async fn prompts_received(path: &Path, n: usize) -> Vec<serde_json::Value> {
    for _ in 0..200 {
        let got: Vec<serde_json::Value> = std::fs::read_to_string(path)
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        if got.len() >= n {
            return got;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    Vec::new()
}

#[tokio::test]
async fn a_busy_thread_is_refused_before_the_packet_is_taken() {
    let world = World::new();
    let dir = tempfile::tempdir().unwrap();
    let Some((session, received)) = acp_agent(dir.path(), true).await else {
        return;
    };
    let busy = session.clone();
    tokio::spawn(async move { busy.send_input("first".into(), Vec::new()).await });
    prompts_received(&received, 1).await;
    let to = ThreadId::new();
    world.register(&to, session.clone());

    let (id, prompt) = world.prepared();
    let Err(error) = world
        .send(
            &id,
            &prompt,
            HandoffTarget::Thread {
                thread_id: to.to_string(),
            },
            || unreachable!("a running target launches nothing"),
        )
        .await
    else {
        panic!("a busy Thread must refuse");
    };
    assert_eq!(error.code, "handoff_busy");
    assert_eq!(world.state.handoff_snapshots.guard().in_flight(), 0);
    assert!(world.still_prepared(&id), "the refusal took the packet");
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_launched_thread_receives_the_exact_bytes_as_one_text_block_and_a_receipt() {
    let world = World::new();
    let dir = tempfile::tempdir().unwrap();
    let Some((session, received)) = acp_agent(dir.path(), false).await else {
        return;
    };
    let to = ThreadId::new();
    let (id, prompt) = world.prepared();
    let text = format!(" {prompt}\nSee @src/lib.rs first.\n");
    let (w, s, t) = (&world, session.clone(), to.clone());
    let sent = world
        .send(&id, &text, launch_target(), move || {
            w.register(&t, s);
            Ok(t.to_string())
        })
        .await
        .unwrap();

    assert!(sent.handed_over);
    let blocks = prompts_received(&received, 1).await;
    // One text block and nothing beside it: no attachment and no resource rode along.
    assert_eq!(
        blocks,
        vec![serde_json::json!([{ "type": "text", "text": text }])]
    );
    let emitted = world.emitted.lock().unwrap().clone();
    assert_eq!(emitted.len(), 1);
    assert!(matches!(
        &emitted[0].payload,
        EventPayload::HandoffReceived { prompt_event_id, .. }
            if prompt_event_id.to_string() == sent.prompt_event_id
    ));
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_launch_that_fails_puts_the_packet_back_and_says_so() {
    let world = World::new();
    let (id, prompt) = world.prepared();
    let error = world
        .send(&id, &prompt, launch_target(), || {
            Err(CommandError {
                code: "launch".into(),
                message: "the agent could not start".into(),
            })
        })
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, "handoff_not_sent");
    assert!(
        error.message.contains("still prepared"),
        "{}",
        error.message
    );
    assert!(world.still_prepared(&id));
}

#[tokio::test]
async fn a_thread_stopped_before_the_send_puts_the_packet_back() {
    // The launcher reports a Thread that is no longer registered, as a Stop landing between
    // the launch and the send leaves it.
    let world = World::new();
    let (id, prompt) = world.prepared();
    let error = world
        .send(&id, &prompt, launch_target(), || {
            Ok(ThreadId::new().to_string())
        })
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, "handoff_not_sent");
    assert!(
        error.message.contains("stopped before"),
        "{}",
        error.message
    );
    assert!(world.still_prepared(&id));
}

/// A transport whose write broke partway, standing in for the runtime: what is under test is
/// the command's sentence about the Thread it started, not how a runtime detects the break.
struct BrokeMidWrite;

#[async_trait::async_trait]
impl AgentSession for BrokeMidWrite {
    async fn send_input(
        &self,
        _: String,
        _: Vec<agent_runtime::runtime::Attachment>,
    ) -> agent_runtime::runtime::Result<agent_runtime::runtime::Sent> {
        Err(agent_runtime::runtime::RuntimeError::possibly_sent(
            agent_runtime::runtime::RuntimeError::Io(std::io::Error::other("broken pipe")),
        ))
    }
    async fn interrupt(&self) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
    async fn set_permission_mode(&self, _: &str) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
    fn session_metadata(&self) -> agent_runtime::runtime::SessionMetadata {
        agent_runtime::runtime::SessionMetadata::default()
    }
    fn permissions(&self) -> agent_runtime::runtime::PermissionState {
        agent_runtime::runtime::PermissionState {
            mode: "default".into(),
            tervin_can_intercept: false,
            explanation: "A stand-in for a broken transport.".into(),
            denials: Vec::new(),
        }
    }
    fn diagnostics(&self) -> Vec<agent_runtime::runtime::RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        tervin_core::Capabilities::unknown(Tier::Structured)
    }
    fn is_running(&self) -> bool {
        true
    }
    async fn shutdown(&self) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
    async fn shutdown_and_wait(&self) -> agent_runtime::runtime::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn a_send_that_may_have_gone_to_a_new_thread_never_says_nothing_was_sent() {
    let world = World::new();
    let to = ThreadId::new();
    let (id, prompt) = world.prepared();
    let (w, t) = (&world, to.clone());
    let error = world
        .send(&id, &prompt, launch_target(), move || {
            w.register(&t, Arc::new(BrokeMidWrite));
            Ok(t.to_string())
        })
        .await
        .err()
        .unwrap();
    assert_eq!(error.code, "handoff_possibly_sent");
    // No form of "nothing was sent": the packet may be on the new Thread.
    assert!(
        !error.message.to_lowercase().contains("nothing"),
        "{}",
        error.message
    );
    assert!(
        error.message.contains("A new Thread was started"),
        "{}",
        error.message
    );
    assert!(
        !world.still_prepared(&id),
        "a packet that may have gone came back"
    );
}

/// A model server that lists one model and accepts a chat request without ever answering it:
/// the local adapter's prompt is queued on the connection, not known to have been read.
async fn silent_model_server() -> String {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buf = [0u8; 8192];
                let Ok(n) = socket.read(&mut buf).await else {
                    return;
                };
                if buf[..n].starts_with(b"GET") {
                    let body = r#"{"object":"list","data":[{"id":"m","object":"model"}]}"#;
                    let _ = socket
                        .write_all(
                            format!(
                                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\
                                 content-length: {}\r\n\r\n{body}",
                                body.len()
                            )
                            .as_bytes(),
                        )
                        .await;
                } else {
                    // Hold the request open and never answer it.
                    tokio::time::sleep(std::time::Duration::from_secs(600)).await;
                }
            });
        }
    });
    url
}

#[tokio::test]
async fn a_send_the_local_adapter_only_queued_writes_no_receipt() {
    let world = World::new();
    let url = silent_model_server().await;
    let runtime = agent_runtime::local::LocalModelRuntime::custom("test-local", "Test model", &url);
    let mut config = LaunchConfig::new(ThreadId::new(), "/tmp".to_string());
    config.model = Some("m".into());
    let launched = runtime.launch(config).await.unwrap();
    let session: Arc<dyn AgentSession> = launched.session.into();
    let to = ThreadId::new();
    world.register(&to, session.clone());

    let (id, prompt) = world.prepared();
    let sent = world
        .send(
            &id,
            &prompt,
            HandoffTarget::Thread {
                thread_id: to.to_string(),
            },
            || unreachable!(),
        )
        .await
        .unwrap();
    assert!(
        !sent.handed_over,
        "a queued prompt was claimed as handed over"
    );
    assert!(world.emitted.lock().unwrap().is_empty());
    assert!(!world.still_prepared(&id), "a queued packet came back");
    let _ = session.shutdown_and_wait().await;
}
