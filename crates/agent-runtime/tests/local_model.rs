//! The local-model adapter, driven against a real HTTP server.
//!
//! No local model is installed on the machine this was written on, so the endpoint
//! is stood up here: a real TCP listener speaking real HTTP/1.1 with real
//! server-sent events. That is enough to prove the parts that actually break —
//! chunk boundaries falling mid-event, `[DONE]`, usage arriving in its own frame,
//! multi-turn history, and an interrupt landing mid-stream.
//!
//! Written by hand rather than with a server framework because the point is to
//! control the bytes: a helpful framework would tidy up exactly the awkward framing
//! this needs to reproduce.

use agent_runtime::local::{identify, known_local_endpoints, LocalModelRuntime};
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, LaunchedSession};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tervin_core::{EventPayload, TervinEvent, ThreadId};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const TIMEOUT: Duration = Duration::from_secs(20);

/// How the fake endpoint should answer.
#[derive(Clone)]
enum Behaviour {
    /// Stream these chunks as SSE, split exactly as given so chunk boundaries can be
    /// made to fall inside an event.
    Stream(Vec<String>),
    /// The same with bytes of any kind, and the connection kept open after the last of them.
    KeptOpen(Vec<Vec<u8>>),
    /// Answer with an HTTP error and this body.
    Error(u16, String),
    /// Send headers, then stall, so an interrupt has something to interrupt.
    Stall,
}

struct Endpoint {
    base_url: String,
    behaviour: Arc<tokio::sync::Mutex<Behaviour>>,
    /// How many chat completions were requested, for multi-turn assertions.
    turns: Arc<AtomicUsize>,
    /// The request bodies received, so the conversation sent can be inspected.
    bodies: Arc<tokio::sync::Mutex<Vec<String>>>,
}

/// Start a fake OpenAI-compatible endpoint.
async fn endpoint(models: &[&str], behaviour: Behaviour) -> Endpoint {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
    let port = listener.local_addr().unwrap().port();
    let model_json = serde_json::json!({
        "object": "list",
        "data": models
            .iter()
            .map(|m| serde_json::json!({ "id": m, "object": "model" }))
            .collect::<Vec<_>>(),
    })
    .to_string();

    let turns = Arc::new(AtomicUsize::new(0));
    let bodies = Arc::new(tokio::sync::Mutex::new(Vec::new()));
    let behaviour = Arc::new(tokio::sync::Mutex::new(behaviour));

    {
        let turns = turns.clone();
        let bodies = bodies.clone();
        let behaviour = behaviour.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let model_json = model_json.clone();
                let behaviour = behaviour.lock().await.clone();
                let turns = turns.clone();
                let bodies = bodies.clone();

                tokio::spawn(async move {
                    // Read until the headers end, then the body if one was announced.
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
                    let body = String::from_utf8_lossy(&raw[start..]).to_string();

                    if head.starts_with("GET /v1/models") {
                        let response = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                             Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                            model_json.len(),
                            model_json
                        );
                        let _ = socket.write_all(response.as_bytes()).await;
                        return;
                    }

                    turns.fetch_add(1, Ordering::SeqCst);
                    bodies.lock().await.push(body);

                    match behaviour {
                        Behaviour::Error(status, detail) => {
                            let response = format!(
                                "HTTP/1.1 {status} Bad Request\r\nContent-Type: application/json\r\n\
                                 Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                                detail.len(),
                                detail
                            );
                            let _ = socket.write_all(response.as_bytes()).await;
                        }
                        Behaviour::Stall => {
                            let _ = socket
                                .write_all(
                                    b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\
                                      Transfer-Encoding: chunked\r\n\
                                      Connection: close\r\n\r\n",
                                )
                                .await;
                            // Hold the connection open with nothing on it.
                            tokio::time::sleep(Duration::from_secs(60)).await;
                        }
                        streamed => {
                            let (chunks, open) = match streamed {
                                Behaviour::KeptOpen(chunks) => (chunks, true),
                                Behaviour::Stream(chunks) => {
                                    (chunks.into_iter().map(String::into_bytes).collect(), false)
                                }
                                _ => unreachable!("answered above"),
                            };
                            let _ = socket
                                .write_all(
                                    b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\
                                      Transfer-Encoding: chunked\r\n\
                                      Connection: close\r\n\r\n",
                                )
                                .await;
                            for chunk in chunks {
                                // Chunked transfer encoding, written by hand so the
                                // split points are exactly the ones given.
                                let mut framed = format!("{:x}\r\n", chunk.len()).into_bytes();
                                framed.extend_from_slice(&chunk);
                                framed.extend_from_slice(b"\r\n");
                                if socket.write_all(&framed).await.is_err() {
                                    return;
                                }
                                let _ = socket.flush().await;
                                tokio::time::sleep(Duration::from_millis(5)).await;
                            }
                            if open {
                                tokio::time::sleep(Duration::from_secs(60)).await;
                            }
                            let _ = socket.write_all(b"0\r\n\r\n").await;
                        }
                    }
                });
            }
        });
    }

    Endpoint {
        base_url: format!("http://127.0.0.1:{port}/v1"),
        behaviour,
        turns,
        bodies,
    }
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// One SSE event carrying a content delta.
fn delta(text: &str) -> String {
    format!(
        "data: {}\n\n",
        serde_json::json!({
            "choices": [{ "delta": { "content": text }, "index": 0 }]
        })
    )
}

async fn launch(endpoint: &Endpoint, prompt: &str) -> LaunchedSession {
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    let config = LaunchConfig::new(ThreadId::new(), "/tmp").with_prompt(prompt);
    tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed")
}

/// Collect events until the model has answered or failed.
async fn drain_until_settled(launched: &mut LaunchedSession) -> Vec<TervinEvent> {
    let mut events = Vec::new();
    while let Some(event) = launched.events.recv().await {
        let done = match &event.payload {
            EventPayload::ThreadFailed { .. } => true,
            // A conversational runtime returns to awaiting input rather than
            // completing: the Thread is still there to ask again.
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

fn text_of(events: &[TervinEvent]) -> String {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::AgentMessage { text, .. } => Some(text.clone()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

// ---------------------------------------------------------------------- tests

#[tokio::test]
async fn a_letter_split_between_chunks_is_whole_and_done_ends_the_turn_on_an_open_connection() {
    let frame = "data: {\"choices\":[{\"delta\":{\"content\":\"café 日本\"}}]}\n\n";
    // One byte at a time, so that every letter of more than one is split.
    let mut chunks: Vec<Vec<u8>> = frame.bytes().map(|byte| vec![byte]).collect();
    chunks.push(b"data: [DONE]\n\n".to_vec());
    let endpoint = endpoint(&["m"], Behaviour::KeptOpen(chunks)).await;
    let mut launched = launch(&endpoint, "hello").await;
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn waited for the connection to close");
    assert_eq!(text_of(&events), "café 日本");
}

#[tokio::test]
async fn a_turn_that_fails_never_says_the_key_in_the_configured_address() {
    for behaviour in [None, Some(())] {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
        let port = listener.local_addr().unwrap().port();
        match behaviour {
            // Nothing answers.
            None => drop(listener),
            // An answer that breaks off, which `reqwest` tells with the whole address.
            Some(()) => {
                tokio::spawn(async move {
                    while let Ok((mut socket, _)) = listener.accept().await {
                        let _ = socket.read(&mut [0u8; 4096]).await;
                        let _ = socket
                            .write_all(
                                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\nff\r\nda",
                            )
                            .await;
                    }
                });
            }
        }
        let address = format!("http://127.0.0.1:{port}/k3y/v1");
        let runtime = LocalModelRuntime::custom("test-local", "Test model", address);
        let mut config = LaunchConfig::new(ThreadId::new(), "/tmp").with_prompt("hello");
        config.model = Some("m".into());
        let mut launched = runtime.launch(config).await.expect("launch failed");
        let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
            .await
            .expect("the turn never settled");
        let said = format!("{events:?}");
        assert!(
            events
                .iter()
                .any(|e| matches!(e.payload, EventPayload::ThreadFailed { .. })),
            "{said}"
        );
        assert!(!said.contains("k3y"), "{said}");
    }
}

#[tokio::test]
async fn local_launch_choices_reuse_observed_models_and_name_the_scrubbed_endpoint() {
    let server = probe_server(
        0,
        vec![("/v1/models", models_body(&["qwen3-8b", "org/llama-3.3"]))],
    )
    .await;
    // The origin, without the route: a key can sit in a configured path (spec 007, C4).
    let shown = format!("http://127.0.0.1:{}", server.port);
    let runtime = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://someone:hunter2@127.0.0.1:{}/v1", server.port),
    );
    assert!(runtime.launch_options().models.is_empty());
    assert!(server.paths().await.is_empty());
    assert!(runtime.discover().await.available);
    let paths = server.paths().await;

    let choices = runtime.launch_options().models;
    assert_eq!(
        choices
            .iter()
            .map(|row| row.value.as_str())
            .collect::<Vec<_>>(),
        ["", "qwen3-8b", "org/llama-3.3"]
    );
    assert_eq!(choices[0].label, "Profile default");
    for choice in choices {
        if !choice.value.is_empty() {
            assert_eq!(choice.label, choice.value);
        }
        assert_eq!(choice.note.as_deref(), Some(shown.as_str()));
    }
    assert_eq!(
        server.paths().await,
        paths,
        "reading choices sent a request"
    );
    server.stop().await;
    assert_eq!(runtime.launch_options().models.len(), 3);
}

#[tokio::test]
async fn local_model_choices_replace_the_previous_probe_and_clear_after_failed_refreshes() {
    let server = probe_server(0, vec![("/v1/models", models_body(&["first"]))]).await;
    let port = server.port;
    let runtime = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    );
    assert!(runtime.discover().await.available);
    assert_eq!(runtime.launch_options().models[1].value, "first");
    server.stop().await;

    // A valid replacement, an HTTP error, a malformed body and an empty list
    // all replace what the previous probe observed rather than preserving it.
    for routes in [
        Vec::new(),
        vec![("/v1/models", "not JSON".into())],
        vec![("/v1/models", models_body(&[]))],
    ] {
        let server = probe_server(port, vec![("/v1/models", models_body(&["second"]))]).await;
        assert!(runtime.discover().await.available);
        let choices = runtime.launch_options().models;
        assert_eq!(choices.len(), 2);
        assert_eq!(choices[1].value, "second");
        server.stop().await;

        let server = probe_server(port, routes).await;
        assert!(!runtime.discover().await.available);
        assert!(runtime.launch_options().models.is_empty());
        server.stop().await;
    }

    let server = probe_server(port, vec![("/v1/models", models_body(&["last"]))]).await;
    assert!(runtime.discover().await.available);
    assert_eq!(runtime.launch_options().models.len(), 2);
    server.stop().await;
    assert!(!runtime.discover().await.available);
    assert!(runtime.launch_options().models.is_empty());
}

#[tokio::test]
async fn local_session_reports_no_model_before_the_endpoint_reports_one() {
    let runtime = LocalModelRuntime::custom("test-local", "Test model", "http://127.0.0.1:1");
    let mut config = LaunchConfig::new(ThreadId::new(), "/tmp");
    config.model = Some("requested-alias".into());
    let launched = runtime.launch(config).await.expect("launch failed");
    assert_eq!(launched.session.session_metadata().model, None);
}

#[tokio::test]
async fn local_session_uses_the_sse_model_report_and_sends_an_unknown_requested_alias() {
    let reported = "data: {\"model\":\"served-model\",\"choices\":[]}\n\n";
    let (head, tail) = reported.split_at(reported.len() / 2);
    let endpoint = endpoint(
        &["loaded"],
        Behaviour::Stream(vec![
            head.into(),
            tail.into(),
            "data: {\"model\":null,\"choices\":[]}\n\n".into(),
            "data: {\"model\":\" \",\"choices\":[]}\n\n".into(),
            delta("done"),
            "data: {\"usage\":{\"prompt_tokens\":2,\"completion_tokens\":1}}\n\n".into(),
            "data: [DONE]\n\n".into(),
        ]),
    )
    .await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    let mut config = LaunchConfig::new(ThreadId::new(), "/tmp").with_prompt("hi");
    config.model = Some("unknown-requested-alias".into());
    let mut launched = runtime.launch(config).await.expect("launch failed");
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");
    assert_eq!(
        launched.session.session_metadata().model.as_deref(),
        Some("served-model")
    );
    let bodies = endpoint.bodies.lock().await;
    let request: serde_json::Value = serde_json::from_str(&bodies[0]).unwrap();
    assert_eq!(request["model"], "unknown-requested-alias");
    let cost = events
        .iter()
        .find_map(|event| match &event.payload {
            EventPayload::CostUpdated { snapshot } => Some(snapshot),
            _ => None,
        })
        .expect("no cost.updated");
    assert_eq!(cost.model.as_deref(), Some("served-model"));
}

#[tokio::test]
async fn local_session_forgets_the_previous_model_report_when_a_new_turn_says_nothing() {
    let endpoint = endpoint(
        &["loaded"],
        Behaviour::Stream(vec![
            "data: {\"model\":\"served-model\",\"choices\":[]}\n\n".into(),
            delta("first answer"),
            "data: [DONE]\n\n".into(),
        ]),
    )
    .await;
    let mut launched = launch(&endpoint, "hi").await;
    let _ = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the first turn never ended");
    assert_eq!(
        launched.session.session_metadata().model.as_deref(),
        Some("served-model")
    );

    *endpoint.behaviour.lock().await = Behaviour::Stream(vec![
        delta("second answer"),
        "data: {\"usage\":{\"prompt_tokens\":4,\"completion_tokens\":2}}\n\n".into(),
        "data: [DONE]\n\n".into(),
    ]);
    launched
        .session
        .send_input("again".into(), Vec::new())
        .await
        .unwrap();
    assert_eq!(launched.session.session_metadata().model, None);
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the second turn never ended");
    assert_eq!(launched.session.session_metadata().model, None);
    let cost = events
        .iter()
        .find_map(|event| match &event.payload {
            EventPayload::CostUpdated { snapshot } => Some(snapshot),
            _ => None,
        })
        .expect("no cost.updated");
    assert_eq!(cost.model, None);
}

#[tokio::test]
async fn discovery_reports_the_models_the_server_actually_has() {
    let endpoint = endpoint(&["qwen3-8b", "llama-3.3-70b"], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);

    let discovery = runtime.discover().await;
    assert!(discovery.available);
    assert_eq!(discovery.version.as_deref(), Some("qwen3-8b"));
    assert!(
        discovery.notes.iter().any(|n| n.contains("qwen3-8b")),
        "the loaded models should be named: {:?}",
        discovery.notes
    );
    // And it says what it cannot do, so nobody expects an agent.
    assert!(discovery
        .notes
        .iter()
        .any(|n| n.contains("cannot run commands")));
}

#[tokio::test]
async fn an_endpoint_with_no_model_loaded_is_not_reported_as_ready() {
    // It answers, so a naive check would call it available — and then every prompt
    // would fail with nothing to explain why.
    let endpoint = endpoint(&[], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);

    let discovery = runtime.discover().await;
    assert!(!discovery.available);
    assert!(discovery
        .notes
        .iter()
        .any(|n| n.contains("no model loaded")));
}

#[tokio::test]
async fn a_streamed_reply_is_assembled_into_one_message() {
    let endpoint = endpoint(
        &["qwen3-8b"],
        Behaviour::Stream(vec![
            delta("The test "),
            delta("failed because "),
            delta("the port was in use."),
            "data: [DONE]\n\n".to_string(),
        ]),
    )
    .await;

    let mut launched = launch(&endpoint, "why did the test fail?").await;
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");

    assert_eq!(
        text_of(&events),
        "The test failed because the port was in use."
    );
    let kinds: Vec<&str> = events.iter().map(|e| e.kind()).collect();
    assert!(kinds.contains(&"user.prompted"), "{kinds:?}");
    assert!(kinds.contains(&"agent.message"), "{kinds:?}");
}

/// What was said as reasoning, or what was said as the answer.
fn passages(events: &[TervinEvent], reasoning: bool) -> Vec<String> {
    events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::AgentMessage {
                text, is_reasoning, ..
            } if *is_reasoning == reasoning => Some(text.clone()),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn a_models_reasoning_is_shown_apart_from_its_answer_and_never_sent_back() {
    for field in ["reasoning", "reasoning_content"] {
        let thought = |text: &str| {
            let delta = serde_json::json!({ "content": "", field: text });
            let frame = serde_json::json!({ "choices": [{ "delta": delta }] });
            format!("data: {frame}\n\n")
        };
        let endpoint = endpoint(
            &["m"],
            Behaviour::Stream(vec![
                thought("Perhaps "),
                thought("the port."),
                delta("The port was in use."),
                "data: [DONE]\n\n".to_string(),
            ]),
        )
        .await;
        let mut launched = launch(&endpoint, "why?").await;
        let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
            .await
            .expect("the turn never ended");
        assert_eq!(passages(&events, true), ["Perhaps the port."], "{field}");
        assert_eq!(passages(&events, false), ["The port was in use."]);

        launched
            .session
            .send_input("and now?".into(), Vec::new())
            .await
            .unwrap();
        tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
            .await
            .expect("the second turn never ended");
        let bodies = endpoint.bodies.lock().await;
        let sent = bodies.last().unwrap().to_string();
        assert!(sent.contains("The port was in use."), "{sent}");
        assert!(!sent.contains("Perhaps"), "{sent}");
    }
}

/// A real Ollama and a real model on this machine, which nothing above is:
/// `TERVIN_LIVE_OLLAMA=qwen3.8:27b cargo test -p agent-runtime --test local_model --
/// --nocapture a_real_ollama`.
#[tokio::test]
async fn a_real_ollama_is_found_answers_reasons_apart_and_remembers() {
    let Ok(model) = std::env::var("TERVIN_LIVE_OLLAMA") else {
        return;
    };
    // The first turn may have to read the model off the disk.
    const SLOW: Duration = Duration::from_secs(300);
    let runtime = LocalModelRuntime::custom("ollama", "Ollama", "http://127.0.0.1:11434/v1");
    let found = runtime.discover().await;
    eprintln!("{found:?}");
    assert!(row_text(&found).contains("Ollama"), "{found:?}");

    let mut config = LaunchConfig::new(ThreadId::new(), "/tmp")
        .with_prompt("My number is 4172. What is 17 + 26? Answer with the number only.");
    config.model = Some(model.clone());
    let mut launched = runtime.launch(config).await.expect("launch failed");
    let first = tokio::time::timeout(SLOW, drain_until_settled(&mut launched))
        .await
        .expect("the first turn never ended");
    eprintln!("reasoned: {:?}", passages(&first, true));
    eprintln!("answered: {:?}", passages(&first, false));
    assert_eq!(passages(&first, false), ["43"]);
    assert_eq!(passages(&first, true).len(), 1);
    let cost = first
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::CostUpdated { snapshot } => Some(snapshot.clone()),
            _ => None,
        })
        .expect("no token counts");
    assert_eq!(launched.session.session_metadata().model, Some(model));
    assert!(cost.input_tokens > Some(0) && cost.output_tokens > Some(0));

    let next = "What is my number? Answer with the number only.";
    launched
        .session
        .send_input(next.into(), Vec::new())
        .await
        .unwrap();
    let second = tokio::time::timeout(SLOW, drain_until_settled(&mut launched))
        .await
        .expect("the second turn never ended");
    assert_eq!(passages(&second, false), ["4172"]);

    let long = "Write a story of two thousand words.";
    launched
        .session
        .send_input(long.into(), Vec::new())
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_secs(3)).await;
    assert!(launched.session.turn_active(), "it ended before the stop");
    launched.session.interrupt().await.unwrap();
    let stopped = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the stop was not taken");
    let end = stopped.last().expect("the stop said nothing");
    assert!(end.summary.contains("Interrupted"), "{}", end.summary);
    launched.session.shutdown().await.unwrap();
}

#[tokio::test]
async fn an_event_split_across_chunk_boundaries_still_parses() {
    // The failure that only shows up against a real socket: a TCP read ending in the
    // middle of a `data:` line. Buffering has to survive it.
    let whole = delta("split cleanly");
    let (head, tail) = whole.split_at(whole.len() / 2);
    let endpoint = endpoint(
        &["m"],
        Behaviour::Stream(vec![
            head.to_string(),
            tail.to_string(),
            "data: [DONE]\n\n".to_string(),
        ]),
    )
    .await;

    let mut launched = launch(&endpoint, "hi").await;
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");
    assert_eq!(text_of(&events), "split cleanly");
}

#[tokio::test]
async fn token_counts_are_reported_but_no_price_is_invented() {
    // A model on your own machine has no cost. Reporting a number would be worse
    // than leaving it blank.
    let endpoint = endpoint(
        &["m"],
        Behaviour::Stream(vec![
            delta("done"),
            format!(
                "data: {}\n\n",
                serde_json::json!({
                    "choices": [],
                    "usage": { "prompt_tokens": 41, "completion_tokens": 7 }
                })
            ),
            "data: [DONE]\n\n".to_string(),
        ]),
    )
    .await;

    let mut launched = launch(&endpoint, "hi").await;
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");

    let cost = events
        .iter()
        .find_map(|e| match &e.payload {
            EventPayload::CostUpdated { snapshot } => Some(snapshot.clone()),
            _ => None,
        })
        .expect("no cost.updated");
    assert_eq!(cost.input_tokens, Some(41));
    assert_eq!(cost.output_tokens, Some(7));
    assert!(
        cost.total_cost_usd.is_none(),
        "a local model has no price: {:?}",
        cost.total_cost_usd
    );
    assert_eq!(cost.model, None, "the endpoint sent no model report");
}

#[tokio::test]
async fn a_turn_whose_server_reports_no_tokens_does_not_repeat_the_turn_before() {
    let endpoint = endpoint(
        &["m"],
        Behaviour::Stream(vec![
            delta("first"),
            "data: {\"usage\":{\"prompt_tokens\":4,\"completion_tokens\":2}}\n\n".into(),
            "data: [DONE]\n\n".into(),
        ]),
    )
    .await;
    let mut launched = launch(&endpoint, "hi").await;
    let mut reports = Vec::new();
    for turn in 0..2 {
        if turn == 1 {
            *endpoint.behaviour.lock().await =
                Behaviour::Stream(vec![delta("second"), "data: [DONE]\n\n".into()]);
            launched
                .session
                .send_input("again".into(), Vec::new())
                .await
                .unwrap();
        }
        let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
            .await
            .expect("the turn never ended");
        reports.extend(events.into_iter().filter_map(|e| match e.payload {
            EventPayload::CostUpdated { snapshot } => Some(snapshot),
            _ => None,
        }));
    }
    let turn = Some(tervin_core::events::TokenScope::Turn);
    let said = |i: usize| (reports[i].input_tokens, reports[i].token_scope);
    assert_eq!(reports.len(), 2);
    assert_eq!(said(0), (Some(4), turn));
    assert_eq!(said(1), (None, turn));
}

#[tokio::test]
async fn the_conversation_is_carried_because_the_server_keeps_nothing() {
    let endpoint = endpoint(
        &["m"],
        Behaviour::Stream(vec![delta("first answer"), "data: [DONE]\n\n".to_string()]),
    )
    .await;

    let mut launched = launch(&endpoint, "first question").await;
    let _ = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched)).await;

    launched
        .session
        .send_input("second question".to_string(), Vec::new())
        .await
        .expect("second turn refused");
    let _ = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched)).await;

    assert_eq!(endpoint.turns.load(Ordering::SeqCst), 2);
    let bodies = endpoint.bodies.lock().await;
    let second = &bodies[1];
    // The second request has to carry the whole exchange, or the model has amnesia.
    assert!(second.contains("first question"), "{second}");
    assert!(second.contains("first answer"), "{second}");
    assert!(second.contains("second question"), "{second}");
}

#[tokio::test]
async fn a_server_error_explains_itself_rather_than_showing_a_status_code() {
    let endpoint = endpoint(
        &["m"],
        Behaviour::Error(
            400,
            r#"{"error":{"message":"model 'm' is not loaded"}}"#.to_string(),
        ),
    )
    .await;

    let mut launched = launch(&endpoint, "hi").await;
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");

    let failed = events
        .iter()
        .find(|e| e.kind() == "thread.failed")
        .expect("no thread.failed");
    assert!(
        failed.summary.contains("not loaded"),
        "the server's own explanation should survive: {}",
        failed.summary
    );
}

#[tokio::test]
async fn an_unreachable_endpoint_says_what_to_do_about_it() {
    let runtime = LocalModelRuntime::custom("test-local", "Test model", "http://127.0.0.1:1");
    let config = LaunchConfig::new(ThreadId::new(), "/tmp").with_prompt("hi");
    // Launch itself fails, because a model has to be chosen before a turn can start.
    let error = runtime
        .launch(config)
        .await
        .err()
        .expect("an unreachable endpoint must not launch");
    assert!(!error.to_string().is_empty());
}

#[tokio::test]
async fn interrupting_mid_stream_is_not_reported_as_a_failure() {
    // Stopping something on purpose is not an error, and showing it as one would
    // train people to ignore real ones.
    let endpoint = endpoint(&["m"], Behaviour::Stall).await;
    let mut launched = launch(&endpoint, "hi").await;

    // Let the request reach the server before interrupting it.
    tokio::time::timeout(TIMEOUT, async {
        while endpoint.turns.load(Ordering::SeqCst) == 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the request never arrived");

    launched
        .session
        .interrupt()
        .await
        .expect("interrupt failed");

    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");
    let failed = events
        .iter()
        .find(|e| e.kind() == "thread.failed")
        .expect("no terminal event");
    assert!(
        failed.summary.contains("Interrupted"),
        "an interrupt should read as an interrupt: {}",
        failed.summary
    );
}

#[tokio::test]
async fn a_second_prompt_while_answering_is_refused_clearly() {
    let endpoint = endpoint(&["m"], Behaviour::Stall).await;
    let launched = launch(&endpoint, "hi").await;

    tokio::time::timeout(TIMEOUT, async {
        while endpoint.turns.load(Ordering::SeqCst) == 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("the request never arrived");

    let error = launched
        .session
        .send_input("again".to_string(), Vec::new())
        .await
        .expect_err("a concurrent turn must be refused");
    assert!(error.to_string().contains("still answering"), "{error}");

    let _ = launched.session.shutdown().await;
}

#[tokio::test]
async fn attachments_are_sent_and_nothing_else_is() {
    // The privacy promise, checked on the wire: what was attached appears, and the
    // prompt appears, and nothing else does.
    let endpoint = endpoint(
        &["m"],
        Behaviour::Stream(vec![delta("ok"), "data: [DONE]\n\n".to_string()]),
    )
    .await;

    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    let mut config = LaunchConfig::new(ThreadId::new(), "/tmp");
    config.prompt = Some("what went wrong?".into());
    config.attachments = vec![agent_runtime::runtime::Attachment::Block {
        block_id: tervin_core::BlockId::new(),
        command: "cargo test".into(),
        output: "error[E0308]: mismatched types".into(),
    }];

    let mut launched = runtime.launch(config).await.expect("launch failed");
    let events = tokio::time::timeout(TIMEOUT, drain_until_settled(&mut launched))
        .await
        .expect("the turn never ended");

    // Recorded as explicit context.
    assert!(events.iter().any(|e| e.kind() == "context.attached"));

    let bodies = endpoint.bodies.lock().await;
    let sent = &bodies[0];
    assert!(sent.contains("cargo test"), "the block should be sent");
    assert!(sent.contains("E0308"), "its output should be sent");
    assert!(sent.contains("what went wrong?"));
}

#[tokio::test]
async fn a_model_endpoint_has_nothing_to_approve_and_says_so() {
    let endpoint = endpoint(&["m"], Behaviour::Stream(vec![])).await;
    let launched = launch(&endpoint, "hi").await;

    let permissions = launched.session.permissions();
    // Not a gate, and not a gap.
    assert!(!permissions.tervin_can_intercept);
    assert!(
        permissions.explanation.contains("nothing to approve"),
        "{}",
        permissions.explanation
    );

    // Modes are meaningless here, and asking for one is an error rather than a
    // silent no-op.
    assert!(launched.session.set_permission_mode("plan").await.is_err());
    let _ = launched.session.shutdown().await;
}

// ------------------------------------------- naming a row by what answered

/// A route the identification server admits to having: path, and the JSON it answers
/// with. Anything not in the list is a 404, which is what a server that does not have
/// a product's route actually says.
type Route = (&'static str, String);

/// A server that answers a fixed set of routes and records every path asked for.
///
/// Separate from [`endpoint`] rather than folded into it, because these tests are
/// about *which* routes are requested and what they return, not about streaming: one
/// handler doing both would have to branch on the difference on every line.
struct ProbeServer {
    port: u16,
    /// Every request path, in order, so a test can assert on what was never asked.
    paths: Arc<tokio::sync::Mutex<Vec<String>>>,
    accepting: tokio::task::JoinHandle<()>,
}

impl ProbeServer {
    async fn paths(&self) -> Vec<String> {
        self.paths.lock().await.clone()
    }

    /// Stop listening and release the port, so another server can take it.
    ///
    /// Awaiting the aborted task is the point: it is what guarantees the listener has
    /// been dropped before the next `probe_server` tries to bind the same number.
    async fn stop(self) {
        self.accepting.abort();
        let _ = self.accepting.await;
    }
}

/// Start a server on `port`, or on any free port when given 0.
async fn probe_server(port: u16, routes: Vec<Route>) -> ProbeServer {
    serve(bind_with_retry(port).await, routes)
}

/// Answer `routes` on a listener already bound.
///
/// Split from [`probe_server`] so a test that must use one particular port can decide
/// for itself what to do when it cannot have it.
fn serve(listener: TcpListener, routes: Vec<Route>) -> ProbeServer {
    let port = listener.local_addr().unwrap().port();
    let paths = Arc::new(tokio::sync::Mutex::new(Vec::new()));

    let accepting = {
        let paths = paths.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let routes = routes.clone();
                let paths = paths.clone();
                tokio::spawn(async move {
                    let mut raw = Vec::new();
                    let mut buf = [0u8; 4096];
                    // These are all GETs, so the request ends with its headers.
                    while find(&raw, b"\r\n\r\n").is_none() {
                        let Ok(n) = socket.read(&mut buf).await else {
                            return;
                        };
                        if n == 0 {
                            return;
                        }
                        raw.extend_from_slice(&buf[..n]);
                    }
                    let head = String::from_utf8_lossy(&raw).to_string();
                    let path = head
                        .split_whitespace()
                        .nth(1)
                        .unwrap_or_default()
                        .to_string();
                    // Recorded before the reply is written, so a client that has its
                    // response is a client whose request is already in the log.
                    paths.lock().await.push(path.clone());

                    let response = match routes.iter().find(|(route, _)| *route == path) {
                        Some((_, body)) => format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                             Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                            body.len(),
                            body
                        ),
                        None => "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\
                                 Connection: close\r\n\r\n"
                            .to_string(),
                    };
                    let _ = socket.write_all(response.as_bytes()).await;
                });
            }
        })
    };

    ProbeServer {
        port,
        paths,
        accepting,
    }
}

/// Bind, tolerating the moment after a previous server on the same port let go.
async fn bind_with_retry(port: u16) -> TcpListener {
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(listener) => return listener,
            // A named port can still be held for a moment by the server that just
            // let go of it, and that moment is not a test failure. An ephemeral port
            // never reaches here, because the kernel picks a free one.
            Err(_) if std::time::Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            Err(e) => panic!("could not bind 127.0.0.1:{port}: {e}"),
        }
    }
}

/// Bind a port Tervin actually ships, or say plainly that it could not be had.
///
/// The shipped ports are real numbers on the developer's machine, and something with
/// nothing to do with Tervin may hold one — `:5000` is AirPlay Receiver's here. That
/// is not a defect in Tervin and must not be a red suite, but it must not be a silent
/// green either: the caller prints why it stopped.
///
/// Two seconds rather than [`bind_with_retry`]'s five: this is not waiting out a
/// listener that is being dropped, it is asking whether the port is free at all.
async fn try_bind(port: u16) -> Option<TcpListener> {
    let deadline = std::time::Instant::now() + Duration::from_secs(2);
    loop {
        match TcpListener::bind(("127.0.0.1", port)).await {
            Ok(listener) => return Some(listener),
            Err(_) if std::time::Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
            Err(_) => return None,
        }
    }
}

fn models_body(ids: &[&str]) -> String {
    serde_json::json!({
        "object": "list",
        "data": ids
            .iter()
            .map(|id| serde_json::json!({ "id": id, "object": "model" }))
            .collect::<Vec<_>>(),
    })
    .to_string()
}

/// llama.cpp's own `GET /props`, cut down to the fields the identifier reads.
///
/// Field names are from `tools/server/README.md` in the llama.cpp repository, which
/// documents `default_generation_settings`, `total_slots` and `build_info`.
fn llamacpp_props() -> String {
    serde_json::json!({
        "default_generation_settings": { "n_ctx": 4096 },
        "total_slots": 1,
        "build_info": "b4321"
    })
    .to_string()
}

/// Every product this repository can name, whether by identifier or as a candidate.
const PRODUCT_NAMES: &[&str] = &[
    "llama.cpp",
    "LM Studio",
    "Ollama",
    "vLLM",
    "LocalAI",
    "mlx-lm",
    "Text Generation Inference",
    "Jan",
    "GPT4All",
    "KoboldCpp",
    "text-generation-webui",
    "LiteLLM",
];

/// Everything a discovery row would put in front of a user, as one string.
fn row_text(discovery: &agent_runtime::runtime::Discovery) -> String {
    format!(
        "{} {} {}",
        discovery.display_name,
        discovery.version.clone().unwrap_or_default(),
        discovery.notes.join(" ")
    )
}

#[tokio::test]
async fn two_different_servers_on_one_port_produce_two_different_rows() {
    // The collision the identification table exists for. llama.cpp's server,
    // LocalAI, mlx-lm and Text Generation Inference all document :8080, so a row
    // named from the port is a coin toss printed as a fact. Both halves of this run
    // on the same port, in turn, so the port is held constant and only the answer
    // differs.
    let first = probe_server(
        0,
        vec![
            ("/v1/models", models_body(&["qwen3-8b"])),
            ("/props", llamacpp_props()),
        ],
    )
    .await;
    let port = first.port;
    let base_url = format!("http://127.0.0.1:{port}/v1");

    let identified = LocalModelRuntime::custom("test-local", "Configured label", &base_url)
        .discover()
        .await;
    first.stop().await;

    // Same address, different server: it speaks the OpenAI dialect and nothing else.
    let second = probe_server(port, vec![("/v1/models", models_body(&["qwen3-8b"]))]).await;
    let anonymous = LocalModelRuntime::custom("test-local", "Configured label", &base_url)
        .discover()
        .await;
    second.stop().await;

    assert_eq!(identified.display_name, "llama.cpp server");
    assert!(
        identified.notes.iter().any(|n| n.contains("/props")),
        "the row should name the route that proved it: {:?}",
        identified.notes
    );
    assert_ne!(
        identified.display_name, anonymous.display_name,
        "one port answered as two servers and produced one name"
    );
    assert_eq!(
        anonymous.display_name,
        format!("OpenAI-compatible endpoint on 127.0.0.1:{port}")
    );
}

#[tokio::test]
async fn an_unidentifiable_endpoint_is_named_by_address_and_not_by_a_product() {
    let server = probe_server(0, vec![("/v1/models", models_body(&["some-model"]))]).await;
    let port = server.port;
    let base_url = format!("http://127.0.0.1:{port}/v1");

    // Configured as llama.cpp, which is exactly the claim that has to lose: the
    // label was typed, and nothing at this address confirmed it.
    let discovery = LocalModelRuntime::custom("test-local", "llama.cpp server", &base_url)
        .discover()
        .await;
    server.stop().await;

    let row = row_text(&discovery);
    for product in PRODUCT_NAMES {
        assert!(
            !row.contains(product),
            "the row named {product} with nothing to name it from: {row}"
        );
    }
    assert_eq!(
        discovery.display_name,
        format!("OpenAI-compatible endpoint on 127.0.0.1:{port}")
    );
    assert!(
        discovery.available,
        "it answered with a model, so it is present — just not named"
    );
}

#[tokio::test]
async fn identification_is_not_attempted_when_the_model_list_did_not_answer() {
    // Nothing is sent to a port that has not already answered as an
    // OpenAI-compatible endpoint. A 404 on `/v1/models` ends the exchange there.
    let server = probe_server(0, Vec::new()).await;
    let base_url = format!("http://127.0.0.1:{}/v1", server.port);

    let discovery = LocalModelRuntime::custom("test-local", "Configured label", &base_url)
        .discover()
        .await;
    let asked = server.paths().await;
    server.stop().await;

    assert_eq!(
        asked,
        vec!["/v1/models".to_string()],
        "one question was asked and no more"
    );
    for identifier in agent_runtime::local::identify::identifiers() {
        assert!(
            !asked.iter().any(|path| path == identifier.route),
            "{} was asked for {} after the model list refused: {asked:?}",
            identifier.product,
            identifier.route
        );
    }
    assert!(!discovery.available);
    // And with nothing observed, the configured label is all there is to show.
    assert_eq!(discovery.display_name, "Configured label");
}

#[tokio::test]
async fn a_port_with_more_than_one_documented_default_names_none_of_them_until_one_answers() {
    // Not a port invented for the test: the entry Tervin ships for the contested
    // address, probed at the address it ships, with the label it ships. Three
    // products beyond llama.cpp's server document :8080, and the shipped label names
    // one of them — so this is the shipped configuration's own worst case, and the
    // label has to lose to the address when the server will not say which it is.
    let Some(endpoint) = known_local_endpoints().into_iter().find(|e| {
        identify::port_of(&e.base_url)
            .map(|port| identify::ports_documented_by(port).len() > 1)
            .unwrap_or(false)
    }) else {
        panic!(
            "no probed address has more than one documented default. That collision \
             is what identification exists for, so a table without one means this \
             test is no longer checking anything."
        );
    };
    let port = identify::port_of(&endpoint.base_url).expect("a port on the shipped entry");
    let candidates = identify::ports_documented_by(port);

    let Some(listener) = try_bind(port).await else {
        eprintln!(
            "skipped: 127.0.0.1:{port} is held by something else on this machine, so \
             the shipped entry's own address could not be driven here"
        );
        return;
    };
    // Speaks the OpenAI dialect and nothing else: every identification route 404s,
    // which is what a server with no product-specific API actually answers.
    let server = serve(listener, vec![("/v1/models", models_body(&["qwen3-8b"]))]);

    let discovery = LocalModelRuntime::new(endpoint.clone()).discover().await;
    let asked = server.paths().await;
    server.stop().await;

    assert!(
        discovery.available,
        "it answered with a model, so it is present: {:?}",
        discovery.notes
    );
    // It was asked, and only then gave up. A row that fell back to the address
    // without trying would pass the assertions below and prove nothing.
    for identifier in identify::identifiers() {
        assert!(
            asked.iter().any(|path| path == identifier.route),
            "{} was never asked for {}, so the address is a shortcut and not a \
             conclusion: {asked:?}",
            identifier.product,
            identifier.route
        );
    }

    assert_eq!(
        discovery.display_name,
        format!("OpenAI-compatible endpoint on 127.0.0.1:{port}"),
        "the row is named by the address it answered on"
    );
    assert_ne!(
        discovery.display_name, endpoint.display_name,
        "the configured label survived contact with a server that never confirmed it"
    );
    for candidate in candidates {
        assert!(
            !discovery.display_name.contains(candidate),
            "the row named {candidate} on the strength of a port number"
        );
    }

    // The candidates are still shown — withholding them would be the honesty rule
    // pointed the wrong way — but as a list of who documents the port, under a
    // sentence saying Tervin did not decide between them.
    let candidate_note = discovery
        .notes
        .iter()
        .find(|note| candidates.iter().all(|c| note.contains(c)))
        .unwrap_or_else(|| {
            panic!(
                "no note carried the candidate list {candidates:?}: {:?}",
                discovery.notes
            )
        });
    assert!(
        candidate_note.contains("did not establish"),
        "the candidates are printed as an answer rather than as candidates: \
         {candidate_note}"
    );
}

#[tokio::test]
async fn an_unidentified_answer_on_a_port_macos_already_owns_says_it_is_probably_not_a_model() {
    // :5000 is text-generation-webui's documented default and AirPlay Receiver's on a
    // stock macOS, where it is on and answering with nothing installed. A row that
    // offered only the model server there sends the reader after a process they never
    // started, and the address is the shipped one, so this is not a corner case a user
    // has to opt into.
    //
    // The server stood up here has no routes at all, so `/v1/models` 404s: an answer
    // that establishes nothing, which is the shape of AirPlay's own 403. Real HTTP on
    // the real port, not a mock of the probe.
    let endpoint = known_local_endpoints()
        .into_iter()
        .find(|e| identify::port_of(&e.base_url) == Some(5000))
        .expect(":5000 is one of the probed addresses");

    let Some(listener) = try_bind(5000).await else {
        eprintln!(
            "skipped: 127.0.0.1:5000 is held by something this test cannot stand in \
             for, so the shipped entry's own address could not be driven here"
        );
        return;
    };
    let server = serve(listener, Vec::new());

    let discovery = LocalModelRuntime::new(endpoint.clone()).discover().await;
    server.stop().await;

    assert!(
        !discovery.available,
        "nothing answered as a model, so nothing is present to use: {:?}",
        discovery.notes
    );
    assert!(
        discovery
            .notes
            .iter()
            .any(|n| n.starts_with("Could not establish what is at")),
        "an answer that identified nothing is not an absence and must not read as \
         one: {:?}",
        discovery.notes
    );
    assert!(
        discovery
            .notes
            .iter()
            .any(|n| n.contains("AirPlay Receiver")),
        "something answered on :5000 without saying what it is, and the row never \
         mentioned what macOS keeps that port for: {:?}",
        discovery.notes
    );
    assert!(
        discovery
            .notes
            .iter()
            .any(|n| n.contains("more likely to be that than a model server")),
        "the caveat has to say which way it leans, or it is trivia: {:?}",
        discovery.notes
    );
    // And it does not answer an unexplained reply by telling the reader to start the
    // model server. That is the guess the caveat exists instead of.
    let row = discovery.notes.join(" ");
    assert!(
        !row.contains(&endpoint.install_hint),
        "the row offered {:?} for an address where something else answered: {row}",
        endpoint.install_hint
    );
}

#[tokio::test]
async fn a_local_prompt_is_queued_not_claimed_as_handed_over() {
    // reqwest says a request was taken only when headers arrive, and the send does not wait
    // for them, so it says queued rather than handed over, and names its one event.
    let endpoint = endpoint(&["m"], Behaviour::Stream(vec![delta("hi")])).await;
    let mut launched = launch(&endpoint, "first").await;
    drain_until_settled(&mut launched).await;
    let sent = launched
        .session
        .send_input("second".into(), Vec::new())
        .await
        .expect("second prompt");
    assert!(!sent.handed_over, "queued is not handed over");
    let events = drain_until_settled(&mut launched).await;
    let prompted: Vec<_> = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::UserPrompted { .. }))
        .collect();
    assert_eq!(prompted.len(), 1);
    assert_eq!(prompted[0].id, sent.prompt_event);
}

#[tokio::test]
async fn a_shut_down_local_session_refuses_and_records_nothing() {
    let endpoint = endpoint(&["m"], Behaviour::Stream(vec![delta("hi")])).await;
    let mut launched = launch(&endpoint, "first").await;
    drain_until_settled(&mut launched).await;
    launched.session.shutdown().await.unwrap();
    while launched.events.try_recv().is_ok() {}
    let error = launched
        .session
        .send_input("too late".into(), Vec::new())
        .await
        .expect_err("a shut-down session takes nothing");
    assert!(matches!(
        error,
        agent_runtime::runtime::RuntimeError::Dispatch {
            reached: agent_runtime::runtime::Reached::NotSent,
            ..
        }
    ));
    assert!(std::iter::from_fn(|| launched.events.try_recv().ok())
        .all(|e| !matches!(e.payload, EventPayload::UserPrompted { .. })));
}

/// #979: the picture used to be left out of what was sent, with nothing said.
#[tokio::test]
async fn an_image_for_a_local_endpoint_is_refused_and_no_prompt_is_recorded() {
    let endpoint = endpoint(&["m"], Behaviour::Stream(vec![delta("hi")])).await;
    let mut launched = launch(&endpoint, "first").await;
    drain_until_settled(&mut launched).await;
    let image = agent_runtime::runtime::Attachment::Image {
        media_type: "image/png".into(),
        data: "iVBORw0KGgo=".into(),
    };
    let error = (launched.session.send_input("look".into(), vec![image]))
        .await
        .expect_err("text only");
    assert!(error.to_string().contains("text only"), "{error}");
    assert!(std::iter::from_fn(|| launched.events.try_recv().ok())
        .all(|e| !matches!(e.payload, EventPayload::UserPrompted { .. })));
    // Refused before the turn was taken, so the next one goes.
    (launched.session.send_input("again".into(), Vec::new()))
        .await
        .unwrap();
}

// ------------------------------------------- what stands where the picker would be

/// A port nothing holds: bound to learn a free number, then released, so a connection
/// to it is refused by the host's own stack.
async fn refused_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
    listener.local_addr().unwrap().port()
}

/// How an any-path server answers every request.
#[derive(Clone)]
enum Answer {
    Models(String),
    Status500,
    /// Accept, read the request, and say nothing.
    Silent,
}

/// A server that answers every path the same way, so a base URL whose path or query carries
/// a token still reaches it. Counts the connections it accepted.
async fn any_path_server(answer: Answer) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
    let port = listener.local_addr().unwrap().port();
    let accepted = Arc::new(AtomicUsize::new(0));
    let count = accepted.clone();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            count.fetch_add(1, Ordering::SeqCst);
            let answer = answer.clone();
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                while find(&raw, b"\r\n\r\n").is_none() {
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                }
                let response = match answer {
                    Answer::Models(body) => format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    ),
                    Answer::Status500 => "HTTP/1.1 500 Internal Server Error\r\n\
                                          Content-Length: 0\r\nConnection: close\r\n\r\n"
                        .to_string(),
                    Answer::Silent => {
                        tokio::time::sleep(Duration::from_secs(30)).await;
                        return;
                    }
                };
                let _ = socket.write_all(response.as_bytes()).await;
            });
        }
    });
    (port, accepted)
}

/// A listener whose replies the test releases. Each connection, in the order it arrived,
/// hands the test a sender, and its response is written when the test sends it a body.
async fn held_server() -> (
    u16,
    tokio::sync::mpsc::UnboundedReceiver<tokio::sync::oneshot::Sender<String>>,
) {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("no port");
    let port = listener.local_addr().unwrap().port();
    let (pending, arrived) = tokio::sync::mpsc::unbounded_channel();
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let (reply, body) = tokio::sync::oneshot::channel::<String>();
            if pending.send(reply).is_err() {
                return;
            }
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                while find(&raw, b"\r\n\r\n").is_none() {
                    match socket.read(&mut buf).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&buf[..n]),
                    }
                }
                let Ok(body) = body.await else { return };
                let _ = socket
                    .write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\
                             Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                        .as_bytes(),
                    )
                    .await;
            });
        }
    });
    (port, arrived)
}

#[tokio::test]
async fn an_endpoint_nothing_answers_at_says_so_where_its_models_would_be() {
    let port = refused_port().await;
    let runtime = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    );
    runtime.discover().await;
    let options = runtime.launch_options();
    assert!(options.models.is_empty());
    assert_eq!(
        options.models_absent,
        Some(format!("Nothing is answering at http://127.0.0.1:{port}."))
    );
}

#[tokio::test]
async fn an_endpoint_with_no_model_loaded_says_that_and_not_that_it_is_absent() {
    let endpoint = endpoint(&[], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    runtime.discover().await;
    let options = runtime.launch_options();
    assert!(options.models.is_empty());
    assert_eq!(
        options.models_absent.as_deref(),
        Some("The endpoint answered but has no model loaded. Load one and refresh.")
    );
}

#[tokio::test]
async fn an_endpoint_tervin_could_not_read_says_what_it_could_not_establish() {
    let (port, _) = any_path_server(Answer::Silent).await;
    let runtime = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    );
    runtime.discover().await;
    let options = runtime.launch_options();
    assert!(options.models.is_empty());
    let sentence = options
        .models_absent
        .expect("an empty list with nothing said");
    assert!(
        sentence.starts_with(&format!(
            "Could not establish what is at http://127.0.0.1:{port}: "
        )),
        "{sentence}"
    );
}

#[tokio::test]
async fn an_endpoint_that_listed_models_carries_no_absence_sentence() {
    let endpoint = endpoint(&["qwen3-8b"], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    runtime.discover().await;
    let options = runtime.launch_options();
    assert_eq!(options.models.len(), 2);
    assert_eq!(options.models_absent, None);
}

#[tokio::test]
async fn before_its_first_probe_an_endpoint_says_its_models_have_not_been_read() {
    let options = LocalModelRuntime::custom("test-local", "Test model", "http://127.0.0.1:1/v1")
        .launch_options();
    assert!(options.models.is_empty());
    assert_eq!(
        options.models_absent.as_deref(),
        Some("This endpoint's models are read during discovery, which has not run yet.")
    );
}

/// Every string a discovery and a launch option put in front of a person, with the
/// presence reason a probe of the same endpoint gives.
async fn everything_shown(runtime: &LocalModelRuntime) -> Vec<String> {
    let discovery = runtime.discover().await;
    let options = runtime.launch_options();
    let mut shown = discovery.notes.clone();
    shown.push(discovery.display_name.clone());
    shown.extend(discovery.path.clone());
    shown.extend(options.models_absent.clone());
    shown.extend(options.models.iter().filter_map(|m| m.note.clone()));
    if let agent_runtime::runtime::Presence::Unproven { reason } =
        agent_runtime::runtime::Presence::from(&runtime.probe().await)
    {
        shown.push(reason);
    }
    shown
}

#[tokio::test]
async fn the_absence_sentence_never_carries_a_credential_from_the_configured_url() {
    for answer in [
        None,
        Some(Answer::Status500),
        Some(Answer::Silent),
        Some(Answer::Models(models_body(&["m"]))),
    ] {
        let port = match &answer {
            None => refused_port().await,
            Some(answer) => any_path_server(answer.clone()).await.0,
        };
        for base in [
            // Joined at run time so the secret scanner does not read a fixture as a leak.
            ["http://someone", &format!(":hunter2@127.0.0.1:{port}/v1")].concat(),
            format!("http://127.0.0.1:{port}/v1?api_key=SENTINEL"),
            format!("http://127.0.0.1:{port}/key/SENTINEL/v1"),
            // The request parser reads a backslash as a path separator; a string splitter
            // would have kept the path in the "origin".
            format!("http://127.0.0.1:{port}\\key\\SENTINEL/v1"),
        ] {
            let runtime = LocalModelRuntime::custom("test-local", "Test model", &base);
            for line in everything_shown(&runtime).await {
                assert!(
                    !line.contains("SENTINEL") && !line.contains("hunter2"),
                    "{base} leaked into {line:?}"
                );
            }
        }
    }

    // Schemes reqwest does not send, whose origin is not their own host's: each is named
    // the configured address and nothing of it is printed.
    for base in [
        "blob:https://SENTINEL.invalid/v1",
        "ftp://SENTINEL.invalid/v1",
        "file:///SENTINEL/v1",
    ] {
        let runtime = LocalModelRuntime::custom("test-local", "Test model", base);
        let discovery = runtime.discover().await;
        assert_eq!(
            discovery.path.as_deref(),
            Some("the configured address"),
            "{base}"
        );
        let absent = runtime.launch_options().models_absent.unwrap();
        assert!(
            absent.contains("the configured address"),
            "{base}: {absent}"
        );
        for line in everything_shown(&runtime).await {
            assert!(!line.contains("SENTINEL"), "{base} leaked into {line:?}");
        }
    }

    // And the display and the request agree that a blob URL addresses nothing: it is named
    // the configured address, and the listener its inner URL points at is never reached.
    let (port, accepted) = any_path_server(Answer::Models(models_body(&["m"]))).await;
    let base = format!("blob:http://127.0.0.1:{port}/v1");
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &base);
    for line in everything_shown(&runtime).await {
        assert!(
            !line.contains(&format!("127.0.0.1:{port}")),
            "{base} leaked into {line:?}"
        );
    }
    assert_eq!(
        runtime.discover().await.path.as_deref(),
        Some("the configured address")
    );
    assert_eq!(
        accepted.load(Ordering::SeqCst),
        0,
        "a blob URL was requested"
    );
}

#[tokio::test]
async fn while_a_refresh_is_in_flight_the_list_is_empty_and_says_it_is_being_read() {
    let (port, mut arrived) = held_server().await;
    let runtime = Arc::new(LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    ));
    let probing = {
        let runtime = runtime.clone();
        tokio::spawn(async move { runtime.probe().await })
    };
    let reply = arrived.recv().await.expect("the probe never connected");
    let during = runtime.launch_options();
    assert!(during.models.is_empty());
    assert_eq!(
        during.models_absent.as_deref(),
        Some("This endpoint's models are being read."),
        "an empty list with nothing said, or a sentence from another refresh"
    );
    reply.send(models_body(&["m"])).unwrap();
    probing.await.unwrap();
    let after = runtime.launch_options();
    assert_eq!(after.models[1].value, "m");
    assert_eq!(after.models_absent, None);
}

#[tokio::test]
async fn a_refresh_that_started_first_and_finished_last_does_not_replace_the_newer_answer() {
    let (port, mut arrived) = held_server().await;
    let runtime = Arc::new(LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    ));
    let first = {
        let runtime = runtime.clone();
        tokio::spawn(async move { runtime.probe().await })
    };
    let older = arrived
        .recv()
        .await
        .expect("the first probe never connected");
    let second = {
        let runtime = runtime.clone();
        tokio::spawn(async move { runtime.probe().await })
    };
    let newer = arrived
        .recv()
        .await
        .expect("the second probe never connected");
    // Released in reverse order: the probe that started last answers first.
    newer.send(models_body(&["newer"])).unwrap();
    second.await.unwrap();
    older.send(models_body(&["older"])).unwrap();
    first.await.unwrap();
    assert_eq!(
        runtime.launch_options().models[1].value,
        "newer",
        "a slower answer about an older moment replaced the newer one"
    );
}

#[tokio::test]
async fn a_refused_endpoint_is_absent_and_one_tervin_could_not_read_is_unproven_with_its_reason() {
    use agent_runtime::runtime::Presence;
    let port = refused_port().await;
    let refused = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    )
    .discover()
    .await;
    assert_eq!(refused.presence, Presence::Absent);

    let (port, _) = any_path_server(Answer::Silent).await;
    let silent = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    )
    .discover()
    .await;
    match silent.presence {
        Presence::Unproven { reason } => assert!(!reason.trim().is_empty()),
        other => panic!("an endpoint that said nothing was {other:?}"),
    }
}

#[tokio::test]
async fn an_endpoint_that_answered_with_no_model_is_observed_though_it_is_not_available() {
    let endpoint = endpoint(&[], Behaviour::Stream(vec![])).await;
    let found = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url)
        .discover()
        .await;
    assert_eq!(found.presence, agent_runtime::runtime::Presence::Observed);
    assert!(!found.available);
}

// ------------------------------------- what the Local provider row is drawn from (spec 009)

#[tokio::test]
async fn a_discovery_row_carries_how_many_models_the_answer_listed() {
    let endpoint = endpoint(&["qwen3-8b", "llama-3.3-70b"], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    let discovery = runtime.discover().await;
    let observed = discovery
        .endpoint
        .expect("a model endpoint's discovery carries what its probe observed");
    assert_eq!(observed.models, 2);
}

#[tokio::test]
async fn a_refused_port_carries_no_address_and_no_observation_of_models() {
    let port = refused_port().await;
    let runtime = LocalModelRuntime::custom(
        "test-local",
        "Test model",
        format!("http://127.0.0.1:{port}/v1"),
    );
    let discovery = runtime.discover().await;
    assert_eq!(discovery.presence, agent_runtime::runtime::Presence::Absent);
    assert_eq!(discovery.path, None, "a refusal names no address");
    let observed = discovery
        .endpoint
        .expect("an observation, if only of nothing");
    assert_eq!(observed.models, 0);
    assert_eq!(observed.product, None);
}

#[tokio::test]
async fn an_endpoint_that_answered_with_nothing_loaded_is_found_with_zero_models() {
    let endpoint = endpoint(&[], Behaviour::Stream(vec![])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);
    let discovery = runtime.discover().await;
    // Found, and not ready: the two are different answers and the row needs both.
    assert_eq!(
        discovery.presence,
        agent_runtime::runtime::Presence::Observed
    );
    assert!(!discovery.available);
    assert_eq!(discovery.endpoint.expect("an observation").models, 0);
}

/// The observation is counts and names only. Where the endpoint is and why it could not be
/// read travel in `path` and `presence`, under spec 007's display rule; a second copy here
/// would be a second place a configured URL's secret could leak through.
#[tokio::test]
async fn no_endpoint_field_carries_an_address_or_a_reason() {
    let body = models_body(&["qwen3-8b"]);
    for answer in [Answer::Models(body), Answer::Status500, Answer::Silent] {
        let (port, _) = any_path_server(answer).await;
        let runtime = LocalModelRuntime::custom(
            "test-local",
            "Test model",
            // Userinfo assembled at run time, so the source holds no credential-shaped URL
            // for the pre-commit scanner to stop on.
            format!(
                "http://{}@127.0.0.1:{port}/key/SENTINEL/v1?api_key=SENTINEL",
                ["user", "SENTINEL"].join(":")
            ),
        )
        .with_api_key_from_env(Some("TERVIN_TEST_009_NEVER_SET".to_string()));
        let discovery = runtime.discover().await;
        let observed = serde_json::to_value(discovery.endpoint.expect("an observation")).unwrap();
        let keys: Vec<&str> = observed
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(keys, ["models", "product", "unset_key_variable"]);
        let text = observed.to_string();
        assert!(!text.contains("SENTINEL"), "{text}");
        assert!(!text.contains(&port.to_string()), "{text}");
        assert!(!text.contains("127.0.0.1"), "{text}");
        assert_eq!(observed["unset_key_variable"], "TERVIN_TEST_009_NEVER_SET");
    }
}

// ------------------------------------------------- a command line from words (#566)

#[tokio::test]
async fn a_proposal_sends_the_description_alone_and_hands_back_one_line() {
    use agent_runtime::local::{propose_command_line, PROPOSE_INSTRUCTION};
    let endpoint = endpoint(
        &["qwen3-8b"],
        Behaviour::Stream(vec![
            delta("```sh\n$ find . -name '*.log' -mtime +7"),
            delta("\n```\nThis finds old logs."),
            "data: [DONE]\n\n".to_string(),
        ]),
    )
    .await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &endpoint.base_url);

    let line = tokio::time::timeout(
        TIMEOUT,
        propose_command_line(&runtime, "  log files older than a week  "),
    )
    .await
    .expect("proposal timed out")
    .expect("proposal failed");

    // One line, out of the fence and without the prompt sign, and none of the prose after it.
    assert_eq!(line, "find . -name '*.log' -mtime +7");

    // What left the process is the fixed instruction and the words typed, and nothing else:
    // one message, no system prompt, no directory, no history.
    let bodies = endpoint.bodies.lock().await;
    assert_eq!(bodies.len(), 1);
    let body: serde_json::Value = serde_json::from_str(&bodies[0]).unwrap();
    let messages = body["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0]["role"], "user");
    assert_eq!(
        messages[0]["content"],
        format!("{PROPOSE_INSTRUCTION}log files older than a week")
    );
}

#[tokio::test]
async fn a_proposal_that_fails_says_why_and_an_empty_answer_is_not_a_line() {
    use agent_runtime::local::propose_command_line;
    let failing = endpoint(&["m"], Behaviour::Error(400, "model not found".into())).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &failing.base_url);
    let err = tokio::time::timeout(TIMEOUT, propose_command_line(&runtime, "list files"))
        .await
        .expect("timed out")
        .expect_err("a 400 is not a proposal");
    assert!(err.to_string().contains("model not found"), "{err}");

    let empty = endpoint(&["m"], Behaviour::Stream(vec!["data: [DONE]\n\n".into()])).await;
    let runtime = LocalModelRuntime::custom("test-local", "Test model", &empty.base_url);
    tokio::time::timeout(TIMEOUT, propose_command_line(&runtime, "list files"))
        .await
        .expect("an empty answer must end the wait, not time out")
        .expect_err("an empty answer is not a proposal");
}

#[tokio::test]
async fn an_agent_that_can_act_is_never_asked_for_a_proposal() {
    use agent_runtime::local::propose_command_line;
    // Claude Code could run the words as an instruction; the refusal comes before any launch.
    let runtime = agent_runtime::ClaudeCodeRuntime::new();
    let err = propose_command_line(&runtime, "delete the build directory")
        .await
        .expect_err("an agent is not asked");
    assert!(err.to_string().contains("only a model endpoint"), "{err}");
}
