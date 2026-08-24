//! Three Threads, three runtimes, one moment.
//!
//! The claim this file exists to settle is that nothing in the runtime layer is
//! one-at-a-time. It is easy to believe otherwise from reading the adapters: each
//! one refuses a second turn in a live session, and that refusal is a turn limit
//! being mistaken for a Thread limit. They are different things, and the difference
//! is the whole of parallel agents.
//!
//! So both are driven here, against real processes:
//!
//! - [`three_threads_on_three_runtimes_run_at_the_same_time_without_crossing_streams`]
//!   holds three Threads — two ACP agents on two runtime ids, and a model endpoint —
//!   *simultaneously* mid-turn, and proves each stream carries only its own Thread's
//!   id, its own runtime, and no trace of the others.
//! - [`a_second_turn_in_a_busy_session_is_refused_exactly_as_the_capability_says`]
//!   sends a second prompt into each of those busy sessions at the moment the limit
//!   applies, so the `concurrent_turns` capability is something observed rather than
//!   something written down.
//! - [`a_busy_session_reports_the_turn_and_still_owns_the_next_prompt`] reads the two
//!   answers the composer keys on — `turn_active` and `accepts_input` — at the barrier
//!   and again once the turns end, because conflating them is how a Thread gets forked
//!   or a composer stays dead.
//!
//! Simultaneity is not inferred from timing. Every Thread stops at a barrier in the
//! middle of its turn and waits there; the turns overlap because none of them can
//! finish until all three have arrived.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::local::LocalModelRuntime;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, LaunchedSession};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// Long enough for two Python interpreters and a socket to come up on a loaded
/// machine, which is the same bound `acp_session.rs` uses for one.
const TIMEOUT: Duration = Duration::from_secs(30);

/// How often anything waiting on the barrier looks at it. Short enough that the
/// three are released promptly once the last arrives, long enough that a blocked
/// Python interpreter is not spinning a core while it waits.
const POLL: Duration = Duration::from_millis(20);

/// Markers, one per Thread. Deliberately unrelated to the runtime ids and display
/// names, so finding one on the wrong stream can only mean the streams crossed.
const MARK_A: &str = "MARK-ALPHA";
const MARK_B: &str = "MARK-BRAVO";
const MARK_C: &str = "MARK-CHARLIE";

// --------------------------------------------------------------- the fake agent

/// A minimal ACP agent that stamps everything it says with its own marker and
/// stops in the middle of its turn until the barrier lets it go.
const FAKE_AGENT: &str = r#"
import json, os, sys, time

MARK = sys.argv[1]
BARRIER = sys.argv[2]
SESSION = "session-" + MARK

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def read():
    line = sys.stdin.readline()
    if not line:
        return None
    line = line.strip()
    if not line:
        return read()
    return json.loads(line)

def update(body):
    send({"jsonrpc": "2.0", "method": "session/update",
          "params": {"sessionId": SESSION, "update": body}})

def say(text):
    update({"sessionUpdate": "agent_message_chunk",
            "content": {"type": "text", "text": text}})

def hold():
    """Announce arrival, then refuse to finish the turn until everyone is here."""
    open(os.path.join(BARRIER, MARK), "w").close()
    while not os.path.exists(os.path.join(BARRIER, "release")):
        time.sleep(0.02)

def prompt():
    say("%s is working" % MARK)
    update({"sessionUpdate": "tool_call", "toolCallId": "t1",
            "title": "Read %s.txt" % MARK, "kind": "read", "status": "pending",
            "rawInput": {"path": "%s.txt" % MARK}})
    hold()
    update({"sessionUpdate": "tool_call_update", "toolCallId": "t1",
            "status": "completed",
            "content": {"type": "text", "text": "contents of %s" % MARK}})
    say("%s is done" % MARK)

def main():
    while True:
        msg = read()
        if msg is None:
            return
        method = msg.get("method")
        mid = msg.get("id")

        if method == "initialize":
            send({"jsonrpc": "2.0", "id": mid, "result": {
                "protocolVersion": 1,
                "agentCapabilities": {"loadSession": False, "promptCapabilities": {}},
                "authMethods": [],
            }})
        elif method == "session/new":
            send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": SESSION}})
        elif method == "session/prompt":
            prompt()
            send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
        elif method == "session/cancel":
            pass
        elif mid is not None:
            send({"jsonrpc": "2.0", "id": mid,
                  "error": {"code": -32601, "message": "no such method"}})

main()
"#;

fn python() -> Option<&'static str> {
    for candidate in ["/usr/bin/python3", "python3"] {
        if Path::new(candidate).is_file() {
            return Some(candidate);
        }
        if std::env::var_os("PATH")
            .map(|path| std::env::split_paths(&path).any(|dir| dir.join(candidate).is_file()))
            .unwrap_or(false)
        {
            return Some(candidate);
        }
    }
    None
}

// -------------------------------------------------------------------- barrier

/// A rendezvous on the filesystem.
///
/// Files rather than a channel because one of the three participants is a Python
/// process, and the only thing all three can touch is the disk. It also means the
/// barrier is not part of anything under test.
#[derive(Clone)]
struct Barrier {
    dir: PathBuf,
}

impl Barrier {
    const RELEASE: &'static str = "release";

    fn new(dir: PathBuf) -> Self {
        std::fs::create_dir_all(&dir).expect("could not make the barrier directory");
        Self { dir }
    }

    fn arrive(&self, mark: &str) {
        std::fs::write(self.dir.join(mark), b"").expect("could not record an arrival");
    }

    /// How many Threads are sitting in the middle of a turn right now.
    fn arrivals(&self) -> usize {
        std::fs::read_dir(&self.dir)
            .expect("the barrier directory vanished")
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name() != Self::RELEASE)
            .count()
    }

    fn release(&self) {
        std::fs::write(self.dir.join(Self::RELEASE), b"").expect("could not release the barrier");
    }

    async fn wait_for_release(&self) {
        while !self.dir.join(Self::RELEASE).exists() {
            tokio::time::sleep(POLL).await;
        }
    }

    async fn wait_for(&self, arrivals: usize) -> bool {
        tokio::time::timeout(TIMEOUT, async {
            while self.arrivals() < arrivals {
                tokio::time::sleep(POLL).await;
            }
        })
        .await
        .is_ok()
    }
}

// ------------------------------------------------------------- model endpoint

/// A real OpenAI-compatible endpoint on a real socket.
///
/// Written by hand for the same reason `local_model.rs` writes one — the point is
/// to control when the bytes arrive — and here the reply is withheld until every
/// other Thread has reached the barrier too.
async fn endpoint(model: &str, mark: &str, barrier: &Barrier) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
    let port = listener.local_addr().unwrap().port();
    let models = serde_json::json!({
        "object": "list",
        "data": [{ "id": model, "object": "model" }],
    })
    .to_string();

    let barrier = barrier.clone();
    let mark = mark.to_string();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let models = models.clone();
            let barrier = barrier.clone();
            let mark = mark.clone();

            tokio::spawn(async move {
                // Read the head, then the announced body, so the client is never
                // answered before it has finished writing its request.
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                let mut body_starts = None;
                loop {
                    let Ok(n) = socket.read(&mut buf).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    raw.extend_from_slice(&buf[..n]);
                    if body_starts.is_none() {
                        if let Some(at) = find(&raw, b"\r\n\r\n") {
                            body_starts = Some(at + 4);
                        }
                    }
                    if let Some(start) = body_starts {
                        let head = String::from_utf8_lossy(&raw[..start]).to_lowercase();
                        let want = head
                            .split("content-length:")
                            .nth(1)
                            .and_then(|rest| rest.split("\r\n").next())
                            .and_then(|v| v.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        if raw.len() >= start + want {
                            break;
                        }
                    }
                }

                let start = body_starts.unwrap_or(raw.len());
                let head = String::from_utf8_lossy(&raw[..start]).to_string();

                if head.starts_with("GET /v1/models") {
                    let response = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                         Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                        models.len(),
                        models
                    );
                    let _ = socket.write_all(response.as_bytes()).await;
                    return;
                }

                // The turn is now genuinely in flight: the request arrived and no
                // answer has been sent. Hold it there with the others.
                barrier.arrive(&mark);
                barrier.wait_for_release().await;

                let _ = socket
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\
                          Transfer-Encoding: chunked\r\n\
                          Connection: close\r\n\r\n",
                    )
                    .await;
                for chunk in [
                    delta(&format!("{mark} answered")),
                    "data: [DONE]\n\n".into(),
                ] {
                    let framed = format!("{:x}\r\n{}\r\n", chunk.len(), chunk);
                    if socket.write_all(framed.as_bytes()).await.is_err() {
                        return;
                    }
                    let _ = socket.flush().await;
                }
                let _ = socket.write_all(b"0\r\n\r\n").await;
            });
        }
    });

    format!("http://127.0.0.1:{port}/v1")
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn delta(text: &str) -> String {
    format!(
        "data: {}\n\n",
        serde_json::json!({
            "choices": [{ "delta": { "content": text }, "index": 0 }]
        })
    )
}

// -------------------------------------------------------------------- harness

/// Three Threads on three runtimes, every one of them stopped mid-turn.
struct Trio {
    /// Kept alive: dropping it removes the agent script and the barrier.
    _dir: tempfile::TempDir,
    barrier: Barrier,
    threads: [ThreadId; 3],
    sessions: [LaunchedSession; 3],
}

/// Launch all three at once and return once every one of them is mid-turn.
///
/// Returns `None` when there is no `python3`, so a contributor without one sees a
/// skipped test rather than a red suite.
async fn three_threads_held_mid_turn() -> Option<Trio> {
    let python = python()?;

    let dir = tempfile::tempdir().expect("no temp dir");
    let script = dir.path().join("parallel_acp_agent.py");
    std::fs::write(&script, FAKE_AGENT).expect("could not write the agent");
    let root = std::fs::canonicalize(dir.path()).expect("could not canonicalise the root");
    let barrier = Barrier::new(root.join("barrier"));

    // Two ACP agents registered under two different runtime ids, so the Threads
    // differ in runtime and not only in configuration.
    let alpha = AcpRuntime::custom(
        "parallel-acp-a",
        "Parallel agent A",
        python,
        vec![
            script.display().to_string(),
            MARK_A.to_string(),
            barrier.dir.display().to_string(),
        ],
    );
    let bravo = AcpRuntime::custom(
        "parallel-acp-b",
        "Parallel agent B",
        python,
        vec![
            script.display().to_string(),
            MARK_B.to_string(),
            barrier.dir.display().to_string(),
        ],
    );
    let base_url = endpoint("parallel-model", MARK_C, &barrier).await;
    let charlie = LocalModelRuntime::custom("parallel-local", "Parallel model", &base_url);

    let threads = [ThreadId::new(), ThreadId::new(), ThreadId::new()];
    let config = |thread: &ThreadId, prompt: &str| {
        LaunchConfig::new(thread.clone(), root.display().to_string()).with_prompt(prompt)
    };

    // Started together rather than one after another: a launch that only works
    // because the previous Thread had finished would pass a sequential test.
    let (a, b, c) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(
            alpha.launch(config(&threads[0], "work on alpha")),
            bravo.launch(config(&threads[1], "work on bravo")),
            charlie.launch(config(&threads[2], "work on charlie")),
        )
    })
    .await
    .expect("launching three Threads timed out");

    let sessions = [
        a.expect("agent A failed to launch"),
        b.expect("agent B failed to launch"),
        c.expect("the model endpoint failed to launch"),
    ];

    assert!(
        barrier.wait_for(3).await,
        "only {} of 3 Threads reached the barrier — they are not running at the same time",
        barrier.arrivals()
    );

    Some(Trio {
        _dir: dir,
        barrier,
        threads,
        sessions,
    })
}

/// Collect events until this Thread's turn has settled.
///
/// The two runtimes end a turn differently — an ACP Thread completes, a
/// conversational one goes back to awaiting input — so both are terminal here.
async fn drain_until_settled(launched: &mut LaunchedSession) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    while let Some(event) = launched.events.recv().await {
        let done = match &event.payload {
            EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. } => true,
            EventPayload::ThreadState { state } => {
                *state == tervin_core::ThreadState::AwaitingInput
                    && events
                        .iter()
                        .any(|e: &TervinEvent| e.kind() == "user.prompted")
            }
            _ => false,
        };
        events.push(event);
        if done {
            break;
        }
    }
    events
}

/// Every event on one Thread's stream belongs to that Thread and to nobody else.
///
/// The check is on the serialised event rather than on a few fields, because a
/// leak has no reason to arrive in the field anyone thought to inspect: an id in a
/// summary, a marker in a tool title or a raw pointer would all be cross-talk.
fn assert_stream_is_only_this_thread(
    events: &[TervinEvent],
    thread: &ThreadId,
    runtime_id: &str,
    mine: &str,
    strangers: [(&ThreadId, &str); 2],
) {
    assert!(!events.is_empty(), "{runtime_id} produced no events at all");

    for event in events {
        assert_eq!(
            event.thread_id.as_ref(),
            Some(thread),
            "an event on {runtime_id}'s stream carries another Thread's id: {}",
            event.summary
        );
        assert_eq!(
            event.agent.runtime_id, runtime_id,
            "an event on {runtime_id}'s stream is attributed to {}: {}",
            event.agent.runtime_id, event.summary
        );

        let wire = serde_json::to_string(event).expect("an event that does not serialise");
        for (other_thread, other_mark) in strangers {
            assert!(
                !wire.contains(&other_thread.0),
                "{runtime_id} leaked another Thread's id: {wire}"
            );
            assert!(
                !wire.contains(other_mark),
                "{runtime_id} leaked another Thread's work: {wire}"
            );
        }
    }

    // And the Thread really did its own work, so the absence above is not the
    // absence of everything.
    let whole = serde_json::to_string(events).expect("events that do not serialise");
    assert!(
        whole.contains(mine),
        "{runtime_id} never reported its own work: {whole}"
    );
}

// ---------------------------------------------------------------------- tests

#[tokio::test]
async fn three_threads_on_three_runtimes_run_at_the_same_time_without_crossing_streams() {
    let Some(mut trio) = three_threads_held_mid_turn().await else {
        return; // No Python; nothing to prove here.
    };

    // All three are stopped in the middle of a turn at this instant — the barrier
    // holds every one of them and none can finish — and all three report a live
    // session while that is true.
    assert_eq!(trio.barrier.arrivals(), 3);
    for (index, session) in trio.sessions.iter().enumerate() {
        assert!(
            session.session.is_running(),
            "Thread {index} is mid-turn but does not report a live session"
        );
    }

    trio.barrier.release();

    let [ref mut a, ref mut b, ref mut c] = trio.sessions;
    let (alpha, bravo, charlie) = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(
            drain_until_settled(a),
            drain_until_settled(b),
            drain_until_settled(c),
        )
    })
    .await
    .expect("a turn never ended");

    let [ref ta, ref tb, ref tc] = trio.threads;
    assert_stream_is_only_this_thread(
        &alpha,
        ta,
        "parallel-acp-a",
        MARK_A,
        [(tb, MARK_B), (tc, MARK_C)],
    );
    assert_stream_is_only_this_thread(
        &bravo,
        tb,
        "parallel-acp-b",
        MARK_B,
        [(ta, MARK_A), (tc, MARK_C)],
    );
    assert_stream_is_only_this_thread(
        &charlie,
        tc,
        "parallel-local",
        MARK_C,
        [(ta, MARK_A), (tb, MARK_B)],
    );

    // Each of them finished its own turn rather than one finishing three times.
    for events in [&alpha, &bravo] {
        assert!(
            events.iter().any(|e| e.kind() == "thread.completed"),
            "an ACP Thread never completed: {:?}",
            events.iter().map(|e| e.kind()).collect::<Vec<_>>()
        );
    }

    for session in &trio.sessions {
        let _ = session.session.shutdown().await;
    }
}

#[tokio::test]
async fn a_second_turn_in_a_busy_session_is_refused_exactly_as_the_capability_says() {
    // The limit that is real is the one inside a session, and it is the one a user
    // meets by accident. Asserted here, while all three sessions are genuinely
    // busy, so `concurrent_turns` is an observation rather than a description.
    let Some(mut trio) = three_threads_held_mid_turn().await else {
        return;
    };

    for (index, launched) in trio.sessions.iter().enumerate() {
        let capability = launched.session.capabilities().concurrent_turns;
        assert!(
            !capability.is_usable(),
            "Thread {index} claims it can take a second turn at once: {capability:?}"
        );
        let reason = capability
            .note()
            .expect("an absent capability must carry a reason")
            .to_string();

        let refusal = launched
            .session
            .send_input("and another thing".to_string(), Vec::new())
            .await
            .expect_err("a second turn in a busy session must be refused")
            .to_string();

        // Both halves have to name the same way out, or the capability is
        // describing a different runtime than the one that just refused.
        assert!(
            refusal.contains("nterrupt"),
            "Thread {index} refused without saying what to do: {refusal}"
        );
        assert!(
            reason.contains("nterrupt"),
            "Thread {index}'s capability and its refusal disagree: {reason:?} against {refusal:?}"
        );
        assert!(
            reason.contains("Thread"),
            "the way to work in parallel is a second Thread, and the reason should say so: {reason}"
        );
    }

    // Let them finish rather than killing three processes mid-turn.
    trio.barrier.release();
    let [ref mut a, ref mut b, ref mut c] = trio.sessions;
    let _ = tokio::time::timeout(TIMEOUT, async {
        tokio::join!(
            drain_until_settled(a),
            drain_until_settled(b),
            drain_until_settled(c),
        )
    })
    .await;

    for session in &trio.sessions {
        let _ = session.session.shutdown().await;
    }
}

#[tokio::test]
async fn a_busy_session_reports_the_turn_and_still_owns_the_next_prompt() {
    // `turn_active` and `accepts_input` are what the composer reads, and they answer
    // two different questions that are easy to conflate. A busy agent is not a finished
    // one: the next prompt still belongs to this Thread, it just has to wait for the
    // turn. Observed here against real processes at the moment both answers matter,
    // because a composer that read them the other way round either forks a Thread or
    // types into a protocol error.
    let Some(mut trio) = three_threads_held_mid_turn().await else {
        return;
    };

    for (index, launched) in trio.sessions.iter().enumerate() {
        assert!(
            launched.session.turn_active(),
            "Thread {index} is stopped in the middle of its turn and says no turn is running"
        );
        assert!(
            launched.session.accepts_input(),
            "Thread {index} is busy, not gone — the next prompt continues it"
        );
    }

    trio.barrier.release();
    let [ref mut a, ref mut b, ref mut c] = trio.sessions;
    tokio::time::timeout(TIMEOUT, async {
        tokio::join!(
            drain_until_settled(a),
            drain_until_settled(b),
            drain_until_settled(c),
        )
    })
    .await
    .expect("a turn never ended");

    for (index, launched) in trio.sessions.iter().enumerate() {
        // The flag clears when the turn does, or the composer stays disabled for the
        // rest of the session and the Thread is unusable from the moment it first works.
        assert!(
            !launched.session.turn_active(),
            "Thread {index}'s turn ended and it still refuses the next prompt"
        );
        assert!(
            launched.session.accepts_input(),
            "Thread {index} finished a turn and should take another"
        );
        // And the refusal is gone with it: what was rejected a moment ago is accepted
        // now, on the same session, which is the whole point of continuing a Thread.
        launched
            .session
            .send_input("and another thing".to_string(), Vec::new())
            .await
            .unwrap_or_else(|e| panic!("Thread {index} refused a prompt between turns: {e}"));
    }

    for session in &trio.sessions {
        let _ = session.session.shutdown().await;
    }
}
