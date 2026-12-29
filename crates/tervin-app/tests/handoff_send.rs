//! Sending a prepared packet: the exact bytes, a receipt only when they went, and the packet
//! back only when nothing did (spec 028 stage 2).
//!
//! Drives `commands::deliver_handoff`, the body `thread_handoff_send` runs once it has the
//! packet and a receiving session; the command adds target resolution, the launch and the emit,
//! which need a window. The byte and receipt claims run over a real ACP pipe to a Python agent
//! that writes every `session/prompt` it receives to a file. The two failure classifications are
//! driven through a session double that returns the runtime's own error: the double stands in
//! for a runtime, and the thing under test is what `deliver_handoff` does with each answer.

use agent_runtime::runtime::{
    AgentRuntime, AgentSession, Attachment, LaunchConfig, PermissionState, Result as RtResult,
    RuntimeDiagnostic, RuntimeError, Sent, SessionMetadata,
};
use block_engine::Store;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tervin_app::commands::{deliver_handoff, prepare_handoff};
use tervin_app::handoff_snapshots::HandoffSnapshots;
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{EventPayload, TervinEvent, ThreadId, Tier};

fn agent() -> AgentIdentity {
    AgentIdentity::new("fixture", "Fixture", Tier::Structured)
}

struct World {
    dir: tempfile::TempDir,
    store: Store,
    snapshots: HandoffSnapshots,
    from: ThreadId,
}

impl World {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("tervin.db")).unwrap();
        let thread = Thread::new(agent(), "/tmp", "fix the parser");
        store.upsert_thread(&thread).unwrap();
        let prompt = TervinEvent::new(
            agent(),
            "row",
            EventPayload::UserPrompted {
                text: "fix the parser".into(),
                attached: None,
            },
        )
        .with_thread(thread.id.clone());
        store.append_event(&prompt, None).unwrap();
        Self {
            dir,
            store,
            snapshots: HandoffSnapshots::default(),
            from: thread.id,
        }
    }

    /// A packet prepared from the source Thread: its id and its exact text.
    fn prepared(&self) -> (String, String) {
        let response = prepare_handoff(
            &self.store,
            &self.snapshots,
            &self.from,
            &Default::default(),
        )
        .unwrap();
        (response.snapshot_id, response.prompt)
    }

    fn runs(&self) -> Vec<block_engine::run::SealedRun> {
        self.store.recent_runs(100).unwrap()
    }

    fn receipts(&self, thread: &ThreadId) -> Vec<TervinEvent> {
        self.store
            .thread_events(thread, 1_000)
            .unwrap()
            .into_iter()
            .filter(|e| matches!(e.payload, EventPayload::HandoffReceived { .. }))
            .collect()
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

/// A real ACP agent over a real pipe, appending each `session/prompt`'s text to `received`
/// as one JSON line. With `hold`, it never answers a prompt, so its turn stays open.
async fn acp_agent(dir: &Path, hold: bool) -> Option<(Arc<dyn AgentSession>, PathBuf, ThreadId)> {
    acp_agent_with_events(dir, hold)
        .await
        .map(|(session, path, id, _)| (session, path, id))
}

/// [`acp_agent`], keeping the stream of events the adapter itself emits.
async fn acp_agent_with_events(
    dir: &Path,
    hold: bool,
) -> Option<(
    Arc<dyn AgentSession>,
    PathBuf,
    ThreadId,
    tokio::sync::mpsc::UnboundedReceiver<TervinEvent>,
)> {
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
        text = "".join(p.get("text", "") for p in r["params"]["prompt"])
        with open(sys.argv[1], "a") as f:
            f.write(json.dumps(text) + "\n")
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
    let id = ThreadId::new();
    let launched = runtime
        .launch(LaunchConfig::new(id.clone(), dir.display().to_string()))
        .await
        .unwrap();
    Some((launched.session.into(), received, id, launched.events))
}

fn received(path: &Path) -> Vec<String> {
    std::fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

async fn eventually(path: &Path, n: usize) -> Vec<String> {
    for _ in 0..200 {
        let got = received(path);
        if got.len() >= n {
            return got;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    received(path)
}

#[tokio::test]
async fn the_bytes_the_agent_received_are_the_bytes_the_modal_sent() {
    let world = World::new();
    let Some((session, path, to)) = acp_agent(world.dir.path(), false).await else {
        return;
    };
    let (id, prompt) = world.prepared();
    // Edited the way a composer would have changed: a leading space it would trim, an
    // `@path` it would expand, a trailing newline.
    let text = format!(" {prompt}\nSee @src/lib.rs first.\n");
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(&world.store, taken, &session, &to, agent(), text.clone())
        .await
        .unwrap();
    assert!(delivered.sent.handed_over);
    assert_eq!(eventually(&path, 1).await, vec![text]);
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_receipt_names_the_one_prompt_event_the_send_produced_and_says_unedited() {
    let world = World::new();
    let Some((session, path, to, mut events)) =
        acp_agent_with_events(world.dir.path(), false).await
    else {
        return;
    };
    // Prepared here rather than through `World::prepared`, to keep the mark the text was built
    // with: its time, to the nanosecond, is the one the receipt has to carry.
    let response = prepare_handoff(
        &world.store,
        &world.snapshots,
        &world.from,
        &Default::default(),
    )
    .unwrap();
    let built_at = response.bundle.packet.as_ref().unwrap().built_at;
    let (id, prompt) = (response.snapshot_id, response.prompt);
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt.clone())
        .await
        .unwrap();
    eventually(&path, 1).await;

    // The prompt event the adapter itself emitted, read from its own stream: the receipt has
    // to name that one, not merely agree with the response.
    let prompted: Vec<TervinEvent> = std::iter::from_fn(|| events.try_recv().ok())
        .filter(|e| matches!(e.payload, EventPayload::UserPrompted { .. }))
        .collect();
    assert_eq!(prompted.len(), 1, "one send, one prompt event");
    let EventPayload::UserPrompted { text, .. } = &prompted[0].payload else {
        unreachable!()
    };
    assert_eq!(text, &prompt);

    let receipts = world.receipts(&to);
    assert_eq!(receipts.len(), 1);
    let EventPayload::HandoffReceived {
        prompt_event_id,
        edited,
        snapshot_built_at,
        ..
    } = &receipts[0].payload
    else {
        unreachable!()
    };
    assert_eq!(prompt_event_id, &prompted[0].id);
    assert_eq!(
        *snapshot_built_at, built_at,
        "the receipt and the text were given two readings of the clock"
    );
    // The packet names its source and build time in its own last section, and the time is
    // the one the receipt records: two clocks read twice could straddle a second.
    assert!(
        prompt.ends_with(&format!(
            "## Packet\n\nFormat tervin.handoff/2. Built by Tervin from Thread {} at {}.\n",
            world.from,
            snapshot_built_at.to_rfc3339_opts(tervin_core::SecondsFormat::Secs, true)
        )),
        "{prompt}"
    );
    assert_eq!(prompt_event_id.to_string(), delivered.sent.prompt_event_id);
    assert!(!edited);
    assert!(!delivered.sent.edited);
    assert!(
        world.snapshots.take(&id).is_none(),
        "a sent packet stayed prepared"
    );
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_sent_packet_records_the_thread_it_came_from() {
    // Spec 010 T056: the receipt is the one record that names both ends of a handoff, so the
    // source is the host's own snapshot of where the packet was built, never the text.
    let world = World::new();
    let Some((session, path, to)) = acp_agent(world.dir.path(), false).await else {
        return;
    };
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt)
        .await
        .unwrap();
    eventually(&path, 1).await;
    assert!(delivered.sent.handed_over);
    let receipts = world.receipts(&to);
    assert_eq!(receipts.len(), 1);
    assert!(
        matches!(
            &receipts[0].payload,
            EventPayload::HandoffReceived { from_thread: Some(from), .. } if *from == world.from
        ),
        "{:?}",
        receipts[0].payload
    );
    // The receipt the command emits to the window is the one it stored.
    assert_eq!(
        delivered.receipt.as_ref().map(|e| &e.id),
        Some(&receipts[0].id)
    );
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn an_edited_send_is_recorded_as_edited() {
    let world = World::new();
    let Some((session, path, to)) = acp_agent(world.dir.path(), false).await else {
        return;
    };
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(
        &world.store,
        taken,
        &session,
        &to,
        agent(),
        format!("{prompt}\nAlso check the lexer."),
    )
    .await
    .unwrap();
    eventually(&path, 1).await;
    assert!(delivered.sent.edited);
    assert!(matches!(
        world.receipts(&to)[0].payload,
        EventPayload::HandoffReceived { edited: true, .. }
    ));
    let _ = session.shutdown_and_wait().await;
}

#[tokio::test]
async fn a_busy_acp_thread_refuses_without_sending_and_the_packet_is_still_prepared() {
    // The agent holds its first prompt, so its turn stays open; ACP refuses a second
    // before writing it, which is the one refusal that keeps the packet.
    let world = World::new();
    let Some((session, path, to)) = acp_agent(world.dir.path(), true).await else {
        return;
    };
    let busy = session.clone();
    tokio::spawn(async move { busy.send_input("first".into(), Vec::new()).await });
    eventually(&path, 1).await;

    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let error = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt)
        .await
        .err()
        .expect("the send should have failed");
    assert_eq!(error.code, "handoff_not_sent");
    assert!(
        error.message.contains("still prepared"),
        "{}",
        error.message
    );
    assert!(world.receipts(&to).is_empty());
    assert_eq!(received(&path).len(), 1, "the packet was written anyway");
    assert!(
        world.snapshots.take(&id).is_some(),
        "the packet was not put back"
    );
    let _ = session.shutdown_and_wait().await;
}

/// A runtime whose send answers with one error, standing in for the transport.
struct Answers(fn() -> RuntimeError);

#[async_trait::async_trait]
impl AgentSession for Answers {
    async fn send_input(&self, _: String, _: Vec<Attachment>) -> RtResult<Sent> {
        Err((self.0)())
    }
    async fn interrupt(&self) -> RtResult<()> {
        Ok(())
    }
    async fn set_permission_mode(&self, _: &str) -> RtResult<()> {
        Ok(())
    }
    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata::default()
    }
    fn permissions(&self) -> PermissionState {
        PermissionState {
            mode: "default".to_string(),
            tervin_can_intercept: false,
            explanation: "A stand-in for a runtime's transport.".to_string(),
            denials: Vec::new(),
        }
    }
    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        tervin_core::Capabilities::unknown(Tier::Structured)
    }
    fn is_running(&self) -> bool {
        true
    }
    async fn shutdown(&self) -> RtResult<()> {
        Ok(())
    }
    async fn shutdown_and_wait(&self) -> RtResult<()> {
        Ok(())
    }
}

#[tokio::test]
async fn a_send_that_may_have_gone_spends_the_packet_and_claims_nothing() {
    let world = World::new();
    let session: Arc<dyn AgentSession> = Arc::new(Answers(|| {
        RuntimeError::possibly_sent(RuntimeError::Io(std::io::Error::other("broken pipe")))
    }));
    let to = ThreadId::new();
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let error = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt)
        .await
        .err()
        .expect("the send should have failed");
    assert_eq!(error.code, "handoff_possibly_sent");
    assert!(
        error.message.contains("cannot say whether"),
        "{}",
        error.message
    );
    assert!(world.receipts(&to).is_empty());
    assert!(
        world.snapshots.take(&id).is_none(),
        "a packet that may have gone came back"
    );
}

#[tokio::test]
async fn a_packet_whose_thread_is_forgotten_during_the_send_is_not_put_back() {
    let world = World::new();
    let session: Arc<dyn AgentSession> = Arc::new(Answers(|| {
        RuntimeError::not_sent(RuntimeError::SessionEnded)
    }));
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    // Forgotten while the send holds it; a rename writing its old row back must not matter.
    let row = world.store.get_thread(&world.from).unwrap().unwrap();
    world
        .snapshots
        .forget_thread(&world.store, &world.from)
        .unwrap();
    // This Store refuses to write it back (#130); another Tervin on the file would not.
    let rewritten = world.store.upsert_thread(&row);
    assert!(matches!(
        rewritten,
        Err(block_engine::StoreError::Forgotten(_))
    ));

    let error = deliver_handoff(
        &world.store,
        taken,
        &session,
        &ThreadId::new(),
        agent(),
        prompt,
    )
    .await
    .err()
    .expect("the send should have failed");
    assert_eq!(error.code, "handoff_forgotten");
    assert!(error.message.contains("forgotten"), "{}", error.message);
    assert!(world.snapshots.take(&id).is_none());
}

#[tokio::test]
async fn a_put_back_packet_counts_as_the_newest() {
    let world = World::new();
    let session: Arc<dyn AgentSession> = Arc::new(Answers(|| {
        RuntimeError::not_sent(RuntimeError::SessionEnded)
    }));
    let (first, prompt) = world.prepared();
    let taken = world.snapshots.take(&first).unwrap();
    // Eight more prepared while it was out: it goes back as the newest, so it survives.
    let others: Vec<String> = (0..8).map(|_| world.prepared().0).collect();
    deliver_handoff(
        &world.store,
        taken,
        &session,
        &ThreadId::new(),
        agent(),
        prompt,
    )
    .await
    .err()
    .expect("the send should have failed");
    assert!(world.snapshots.take(&first).is_some());
    assert!(
        world.snapshots.take(&others[0]).is_none(),
        "the oldest was not evicted"
    );
}

#[tokio::test]
async fn a_packet_sent_once_cannot_be_sent_again() {
    let world = World::new();
    let (id, _) = world.prepared();
    let first = world.snapshots.take(&id);
    assert!(first.is_some());
    assert!(world.snapshots.take(&id).is_none());
    assert_eq!(world.snapshots.guard().in_flight(), 1);
    drop(first);
    assert_eq!(
        world.snapshots.guard().in_flight(),
        0,
        "a dropped packet stayed in flight"
    );
    assert!(
        world.snapshots.take(&id).is_none(),
        "dropping a taken packet put it back"
    );
}

/// A runtime that only queues its prompt, as the local adapter does: `handed_over` is false.
struct Queues;

#[async_trait::async_trait]
impl AgentSession for Queues {
    async fn send_input(&self, _: String, _: Vec<Attachment>) -> RtResult<Sent> {
        Ok(Sent {
            prompt_event: tervin_core::EventId::new(),
            handed_over: false,
        })
    }
    async fn interrupt(&self) -> RtResult<()> {
        Ok(())
    }
    async fn set_permission_mode(&self, _: &str) -> RtResult<()> {
        Ok(())
    }
    fn session_metadata(&self) -> SessionMetadata {
        SessionMetadata::default()
    }
    fn permissions(&self) -> PermissionState {
        Answers(|| RuntimeError::SessionEnded).permissions()
    }
    fn diagnostics(&self) -> Vec<RuntimeDiagnostic> {
        Vec::new()
    }
    fn capabilities(&self) -> tervin_core::Capabilities {
        tervin_core::Capabilities::unknown(Tier::Structured)
    }
    fn is_running(&self) -> bool {
        true
    }
    async fn shutdown(&self) -> RtResult<()> {
        Ok(())
    }
    async fn shutdown_and_wait(&self) -> RtResult<()> {
        Ok(())
    }
}

#[tokio::test]
async fn a_queued_send_writes_no_receipt_and_spends_the_packet() {
    let world = World::new();
    let session: Arc<dyn AgentSession> = Arc::new(Queues);
    let to = ThreadId::new();
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let Ok(delivered) = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt).await
    else {
        panic!("a queued send succeeds");
    };
    assert!(!delivered.sent.handed_over);
    assert!(delivered.receipt.is_none());
    assert!(world.receipts(&to).is_empty());
    assert!(world.snapshots.take(&id).is_none());
}

/// Spec 028 US3: a handoff that reached an agent is one Run, the receiver's, naming both Threads
/// and the digest of the bytes sent.
#[tokio::test]
async fn a_handoff_is_one_run_naming_both_threads_and_the_bytes_sent() {
    let world = World::new();
    let Some((session, _path, to)) = acp_agent(world.dir.path(), false).await else {
        return;
    };
    let (id, prompt) = world.prepared();
    let text = format!("{prompt}\nOne more line.");
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(&world.store, taken, &session, &to, agent(), text.clone())
        .await
        .unwrap();
    let runs = world.runs();
    assert_eq!(runs.len(), 1, "{runs:?}");
    let run = &runs[0].run;
    let intent: serde_json::Value = serde_json::from_str(&run.intent).unwrap();
    assert_eq!(intent["kind"], "handoff");
    assert_eq!(intent["from_thread"], world.from.as_str());
    assert_eq!(intent["to_thread"], to.as_str());
    assert_eq!(
        intent["bundle_sha256"],
        tervin_app::handoff_snapshots::sha256_hex(&text)
    );
    assert_eq!(intent["edited"], true);
    // The receipt this Run is about, so a trace of a Thread given several packets draws each
    // row from its own Run.
    assert_eq!(
        intent["prompt_event_id"],
        delivered.sent.prompt_event_id.as_str()
    );
    assert_eq!(intent["from_runtime"], "Fixture");
    assert_eq!(intent["to_runtime"], "Fixture");
    assert!(intent["from_role"].is_null() && intent["to_role"].is_null());
    assert_eq!(run.actor, block_engine::run::Actor::Human);
    assert_eq!(run.gate, block_engine::run::Gate::Ungated);
    assert_eq!(run.outcome, block_engine::run::Outcome::Ok);
    assert_eq!(run.thread_id.as_ref(), Some(&to));
    assert!(matches!(
        world.store.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { .. }
    ));
    let _ = session.shutdown_and_wait().await;
}

/// T030: the handoff Run's trace carries the receiver's receipt, which the trace row is drawn from.
#[tokio::test]
async fn a_handoff_runs_trace_carries_the_handoff_event() {
    let world = World::new();
    let Some((session, _path, to, mut events)) =
        acp_agent_with_events(world.dir.path(), false).await
    else {
        return;
    };
    let (id, prompt) = world.prepared();
    let taken = world.snapshots.take(&id).unwrap();
    let delivered = deliver_handoff(&world.store, taken, &session, &to, agent(), prompt)
        .await
        .unwrap();
    // The prompt event the adapter emitted, stored as the host's pump would store it.
    while let Ok(event) = events.try_recv() {
        world
            .store
            .append_event(&event.with_thread(to.clone()), None)
            .unwrap();
    }
    let run = world.runs().remove(0);
    let trace = tervin_app::work::read_run_trace(&world.store, &run.run.id).unwrap();
    let receipt = delivered.receipt.expect("a receipt");
    assert!(
        trace.events.iter().any(|e| e.id == receipt.id),
        "{:?}",
        trace
            .events
            .iter()
            .map(|e| e.payload.kind())
            .collect::<Vec<_>>()
    );
    let _ = session.shutdown_and_wait().await;
}

/// No Run for a send that did not reach an agent, nor for one only queued.
#[tokio::test]
async fn a_send_that_did_not_reach_an_agent_writes_no_run() {
    let world = World::new();
    for session in [
        Arc::new(Answers(|| {
            RuntimeError::not_sent(RuntimeError::SessionEnded)
        })) as Arc<dyn AgentSession>,
        Arc::new(Answers(|| {
            RuntimeError::possibly_sent(RuntimeError::Io(std::io::Error::other("broken pipe")))
        })),
        Arc::new(Queues),
    ] {
        let (id, prompt) = world.prepared();
        let taken = world.snapshots.take(&id).unwrap();
        let _ = deliver_handoff(
            &world.store,
            taken,
            &session,
            &ThreadId::new(),
            agent(),
            prompt,
        )
        .await;
    }
    assert!(world.runs().is_empty(), "{:?}", world.runs());
}
