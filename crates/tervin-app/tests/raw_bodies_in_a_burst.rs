//! Every event a burst of output leaves keeps the raw body its pointer names (#203).
//!
//! The Thread event pump paired each event with its raw body by draining every raw already
//! sent into a map, taking the one for the event in hand, and clearing the whole map once it
//! held more than 64. A burst that queued more than that before the pump ran lost every
//! body but the first. A real Claude Code adapter here reads a real child over a real pipe,
//! the child prints the burst, and the pump's own rule, `agent_runtime::runtime::RawBodies`,
//! persists the result into a real SQLite file. The pump is not driven: it needs an
//! `AppHandle`.

#![cfg(unix)]

use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::time::Duration;

use agent_runtime::runtime::RawBodies;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use tervin_core::{EventPayload, ThreadId};

const PYTHON: &str = "/usr/bin/python3";

/// More than the 64 the pump held, by two, as the issue's input.
const BURST: usize = 66;

/// The thirty seconds the other real Python fixtures allow for interpreter startup on a
/// loaded machine, not a product timeout.
const WAIT: Duration = Duration::from_secs(30);

/// Prints the burst as soon as it starts, then answers control requests as Claude Code does.
const CLAUDE: &str = r#"
import json, sys
if '--version' in sys.argv:
    print('2.1.326 (Claude Code)')
    sys.exit(0)
for _ in range(BURST):
    print(json.dumps({'type': 'system', 'subtype': 'status', 'status': 'compacting', 'session_id': 'burst'}), flush=True)
for line in sys.stdin:
    request = json.loads(line)
    if request.get('type') == 'control_request':
        response = {'subtype': 'success', 'request_id': request['request_id'], 'response': {}}
        print(json.dumps({'type': 'control_response', 'response': response}), flush=True)
"#;

#[tokio::test]
async fn every_event_in_a_burst_queued_before_the_pump_runs_keeps_its_raw_body() {
    if !Path::new(PYTHON).is_file() {
        eprintln!("skipped: the Claude Code fixture needs {PYTHON}");
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let script = dir.path().join("claude.py");
    std::fs::write(&script, CLAUDE.replace("BURST", &BURST.to_string())).unwrap();
    let claude = dir.path().join("claude");
    std::fs::write(
        &claude,
        format!("#!/bin/sh\nexec {PYTHON} {} \"$@\"\n", script.display()),
    )
    .unwrap();
    std::fs::set_permissions(&claude, std::fs::Permissions::from_mode(0o700)).unwrap();

    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().display().to_string());
    config.binary = Some(claude.display().to_string());
    let launched = tokio::time::timeout(
        WAIT,
        agent_runtime::claude::ClaudeCodeRuntime::new().launch(config),
    )
    .await
    .expect("the launch timed out")
    .expect("the launch failed");
    let mut raws = launched.session.take_raw_stream().expect("no raw stream");
    let mut events = launched.events;

    // Everything the burst published, before the consumer reads a single raw: each raw is
    // sent before its event, so once the last status event is here every raw is queued.
    let mut published = Vec::new();
    let mut statuses = 0;
    while statuses < BURST {
        let event = tokio::time::timeout(WAIT, events.recv())
            .await
            .expect("the burst did not arrive")
            .expect("the event stream ended");
        if matches!(
            &event.payload,
            EventPayload::RuntimeUnclassified { source_type } if source_type == "system/status"
        ) {
            statuses += 1;
        }
        published.push(event);
    }

    let store = block_engine::Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
    let mut bodies = RawBodies::default();
    for event in &published {
        let body = bodies.take(&mut raws, event);
        store.append_event(event, body.as_deref()).unwrap();
    }

    let pointed: Vec<_> = published.iter().filter_map(|e| e.raw.as_ref()).collect();
    assert!(
        pointed.len() >= BURST,
        "the burst's events carry no raw pointers"
    );
    let missing: Vec<_> = pointed
        .iter()
        .filter(|raw| store.raw_payload(&raw.pointer).unwrap().is_none())
        .map(|raw| raw.pointer.clone())
        .collect();
    assert!(
        missing.is_empty(),
        "{} of {} persisted events point at a body that was dropped: {missing:?}",
        missing.len(),
        pointed.len()
    );
    launched.session.shutdown().await.unwrap();
}
