//! An agent finding the control surface and following what happens, over the real socket
//! (#559, #560).
//!
//! The server is the one the Settings toggle starts, bound under a throwaway home, and the
//! client is a real `UnixStream` or the real `tervin` binary. What is not driven here, said
//! plainly: the pane-exit line is told from the pty sink in `commands.rs`, which takes a Tauri
//! handle, so `the_pane_exit_arm_tells_the_watch` reads that seam in the source, the way
//! `block_watch.rs` holds its own producers.

mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use rules_engine::{ActionContext, ActionKind, ApprovalOutcome, Decision};
use serde_json::{json, Value};
use tervin_app::state::AppState;
use tervin_app::{cli, ctl};

/// Far past a local socket round trip; reaching it means a line that was owed never came.
const TIMEOUT: Duration = Duration::from_secs(10);

/// `HOME` is process-wide and points both the database and the socket at the throwaway home.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

struct Workspace {
    home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
}

impl Workspace {
    fn open() -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        // The test process asks, and no pane started it: the wide mode, for that reason.
        state
            .store
            .kv_set(tervin_app::state::ACCESS_MODE_KEY, "same-user")
            .expect("could not widen the access mode");
        Self { home, state }
    }

    fn deps(&self) -> ctl::CtlDeps {
        ctl::CtlDeps::for_state(&self.state, Arc::new(|_| {}), Arc::new(|_, _| {}))
    }

    fn switch(&self, on: bool) {
        ctl::apply(&self.state, self.deps(), on).expect("could not switch external control");
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = ctl::apply(&self.state, self.deps(), false);
    }
}

/// A connection that sent `watch` and read its first line.
fn watching() -> (UnixStream, BufReader<UnixStream>, Value) {
    let mut stream = UnixStream::connect(ctl::socket_path()).expect("could not connect");
    stream.set_read_timeout(Some(TIMEOUT)).unwrap();
    stream.write_all(b"{\"verb\":\"watch\"}\n").unwrap();
    let mut read = BufReader::new(stream.try_clone().unwrap());
    let first = next(&mut read).expect("no first line");
    (stream, read, first)
}

fn next(read: &mut BufReader<UnixStream>) -> Option<Value> {
    let mut line = String::new();
    match read.read_line(&mut line) {
        Ok(0) | Err(_) => None,
        Ok(_) => Some(serde_json::from_str(line.trim()).expect("not JSON")),
    }
}

fn tervin(home: &std::path::Path, args: &[&str]) -> (Option<i32>, String, String) {
    let out = std::process::Command::new(env!("CARGO_BIN_EXE_tervin"))
        .args(args)
        .env("HOME", home)
        .output()
        .expect("could not run tervin");
    (
        out.status.code(),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    )
}

#[test]
fn a_watcher_hears_a_finished_block_and_an_answered_request_and_never_the_output() {
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let (_stream, mut read, first) = watching();
    assert_eq!(first["ok"], true, "{first}");
    assert_eq!(
        first["watching"],
        json!(["approval-answered", "block-finished", "pane-exited"])
    );

    let mut block = block_engine::Block::new(
        tervin_core::PaneId::new(),
        tervin_core::SessionId::new(),
        "cargo test",
        "/tmp",
        "local",
    );
    block.status = block_engine::BlockStatus::Failed;
    block.exit_code = Some(101);
    block.output.inline = b"a line the command printed".to_vec();
    ws.state.blocks.finished(&block);
    let line = next(&mut read).expect("the Block's end was not told");
    assert_eq!(line["event"], "block-finished", "{line}");
    assert_eq!(line["block_id"], block.id.as_str());
    assert_eq!(line["exit_code"], 101);
    assert!(!line.to_string().contains("printed"), "{line}");

    let cwd = ws.home.path().display().to_string();
    let ctx = ActionContext::user(cwd.clone()).standing_in(None, Some(cwd), None);
    let request = match ws
        .state
        .rules
        .evaluate("rm -rf build/", ActionKind::Command, &ctx)
    {
        Decision::RequireApproval { request } => request,
        other => panic!("not held: {other:?}"),
    };
    let answer = tervin_app::commands::resolve_request(
        &ws.state,
        request.id.as_str(),
        ApprovalOutcome::Deny { reason: None },
        "user",
    );
    assert_eq!(answer["result"], "denied", "{answer}");
    let line = next(&mut read).expect("the answer was not told");
    assert_eq!(line["event"], "approval-answered", "{line}");
    assert_eq!(line["request_id"], request.id.as_str());
    assert_eq!(line["outcome"], "denied");
    assert_eq!(line["actor"], "user");
}

#[test]
fn an_approval_answered_with_an_edit_is_told_as_edited() {
    // Review round 1: the request ended and a watcher heard nothing.
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let (_stream, mut read, _) = watching();
    let cwd = ws.home.path().display().to_string();
    let ctx = ActionContext::user(cwd.clone()).standing_in(None, Some(cwd), None);
    let request = match ws
        .state
        .rules
        .evaluate("rm -rf build/", ActionKind::Command, &ctx)
    {
        Decision::RequireApproval { request } => request,
        other => panic!("not held: {other:?}"),
    };
    let answer = tervin_app::commands::resolve_request(
        &ws.state,
        request.id.as_str(),
        ApprovalOutcome::EditAndRun {
            command: "rm -rf build/old".to_string(),
        },
        "user",
    );
    assert_eq!(answer["result"], "re_evaluate", "{answer}");
    let line = next(&mut read).expect("the edit was not told");
    assert_eq!(line["request_id"], request.id.as_str());
    assert_eq!(line["outcome"], "edited", "{line}");
}

#[test]
fn a_second_request_on_a_watch_connection_is_refused_and_ends_it() {
    // Review round 1: input after `watch` was read and dropped on the server's one worker.
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let (mut stream, mut read, _) = watching();
    stream.write_all(b"{\"verb\":\"list-panes\"}\n").unwrap();
    let refusal = next(&mut read).expect("no refusal");
    assert_eq!(refusal["ok"], false, "{refusal}");
    assert!(next(&mut read).is_none(), "the watch went on");
}

#[test]
fn narrowing_the_access_mode_ends_a_watch_it_admitted_only_while_wide() {
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let (_stream, mut read, first) = watching();
    assert_eq!(first["ok"], true, "{first}");
    ws.state
        .store
        .kv_delete(tervin_app::state::ACCESS_MODE_KEY)
        .expect("could not narrow the access mode");
    ws.state.blocks.events.pane_exited("pane-gone", Some(0));
    let ended = next(&mut read).expect("the watch said nothing");
    assert_eq!(
        ended["ok"], false,
        "the event reached a caller the mode no longer admits: {ended}"
    );
    assert!(next(&mut read).is_none(), "the watch went on");
}

#[test]
fn switching_external_control_off_ends_every_watch() {
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let (_stream, mut read, first) = watching();
    assert_eq!(first["ok"], true, "{first}");
    ws.switch(false);
    // The end of the stream, not a timeout: a timeout would read as a quiet machine.
    let mut rest = String::new();
    let read = read.read_line(&mut rest);
    assert!(matches!(read, Ok(0)), "{read:?} {rest}");
}

#[test]
fn the_real_binary_watch_prints_lines_and_says_when_the_stream_ends() {
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    ws.switch(true);
    let mut child = std::process::Command::new(env!("CARGO_BIN_EXE_tervin"))
        .args(["ctl", "watch"])
        .env("HOME", ws.home.path())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let block = block_engine::Block::new(
        tervin_core::PaneId::new(),
        tervin_core::SessionId::new(),
        "make",
        "/tmp",
        "local",
    );
    let deadline = std::time::Instant::now() + TIMEOUT;
    let mut out = BufReader::new(child.stdout.take().unwrap());
    let (tx, rx) = std::sync::mpsc::channel();
    let mut ack = String::new();
    out.read_line(&mut ack).unwrap();
    // Printed, so a script can wait for it before causing what it watches for (review round 1).
    let ack: Value = serde_json::from_str(ack.trim()).expect("the acknowledgement was not printed");
    assert_eq!(ack["ok"], true);
    std::thread::spawn(move || {
        let mut line = String::new();
        let _ = out.read_line(&mut line);
        let _ = tx.send(line);
    });
    let line = loop {
        ws.state.blocks.finished(&block);
        if let Ok(line) = rx.recv_timeout(Duration::from_millis(100)) {
            break line;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "the binary printed nothing"
        );
    };
    let line: Value = serde_json::from_str(line.trim()).expect("not JSON");
    assert_eq!(line["event"], "block-finished");
    ws.switch(false);
    let status = child.wait().unwrap();
    let mut err = String::new();
    std::io::Read::read_to_string(&mut child.stderr.take().unwrap(), &mut err).unwrap();
    assert_eq!(status.code(), Some(cli::EXIT_NOT_RUNNING), "{err}");
    assert!(err.contains("external control was switched off"), "{err}");
}

#[test]
fn capabilities_lists_every_verb_on_when_served_and_off_with_the_reason_when_not() {
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    let verbs: Vec<&str> = cli::CTL.verbs.iter().map(|v| v.verb).collect();

    let (code, out, err) = tervin(ws.home.path(), &["ctl", "capabilities"]);
    assert_eq!(code, Some(cli::EXIT_NOT_RUNNING), "{err}");
    assert!(err.contains("external control"), "{err}");
    let off: Value = serde_json::from_str(out.trim()).expect("no table on stdout");
    assert_eq!(off["serving"], false);
    for verb in off["verbs"].as_array().unwrap() {
        assert_eq!(verb["on"], false, "{verb}");
        assert!(verb["off_because"].as_str().unwrap().contains("Settings"));
    }

    ws.switch(true);
    let (code, out, err) = tervin(ws.home.path(), &["ctl", "capabilities"]);
    assert_eq!(code, Some(cli::EXIT_OK), "{err}");
    let on: Value = serde_json::from_str(out.trim()).unwrap();
    assert_eq!(on["serving"], true);
    let listed: Vec<&str> = on["verbs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["verb"].as_str().unwrap())
        .collect();
    assert_eq!(listed, verbs);
    assert!(on["verbs"]
        .as_array()
        .unwrap()
        .iter()
        .all(|v| v["on"] == true));
    assert!(!on["parity"].as_array().unwrap().is_empty());
    assert_eq!(on["guide"], "docs/AGENT-GUIDE.md");
}

#[test]
fn capabilities_shows_an_agent_the_mcp_servers_a_person_configured_and_no_secret() {
    // #176: what a person can configure, an agent can see, served or not.
    let _guard = one_at_a_time();
    let ws = Workspace::open();
    // On Linux an inherited XDG_CONFIG_HOME would aim the write below at the person's own file.
    std::env::set_var("XDG_CONFIG_HOME", ws.home.path().join(".config"));
    let path = agent_runtime::McpConfig::path();
    assert!(path.starts_with(ws.home.path()), "{}", path.display());
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(
        &path,
        r#"{"mcpServers":{
             "forge":{"type":"http","url":"https://forge.example/mcp?k=sk-q","bearerTokenEnv":"FORGE_TOKEN"},
             "files":{"command":"files-mcp","env":{"KEY":"sk-env"}}}}"#,
    )
    .unwrap();
    for serving in [false, true] {
        ws.switch(serving);
        let (_, out, err) = tervin(ws.home.path(), &["ctl", "capabilities"]);
        let answer: Value = serde_json::from_str(out.trim()).unwrap_or_else(|_| panic!("{err}"));
        assert_eq!(answer["serving"], serving, "{answer}");
        let servers = &answer["mcp"]["servers"];
        assert_eq!(servers[0]["name"], "files", "{answer}");
        assert_eq!(servers[0]["transport"], "stdio");
        assert_eq!(servers[1]["name"], "forge");
        assert_eq!(servers[1]["url"], "https://forge.example");
        assert_eq!(servers[1]["bearer_token_env"], "FORGE_TOKEN");
        assert!(!out.contains("sk-"), "{out}");
    }
    std::env::remove_var("XDG_CONFIG_HOME");
}

#[test]
fn the_pane_exit_arm_tells_the_watch() {
    let source = include_str!("../src/commands.rs");
    let arm = source
        .split_once("PtyEvent::Exited { pane_id, exit_code } =>")
        .expect("the exit arm moved")
        .1;
    let arm = &arm[..arm.find("\"pane://exited\"").expect("no exit event")];
    assert!(
        arm.contains("blocks.events.pane_exited("),
        "the exit arm lost the watch"
    );
    let spawn = source
        .split_once("pub async fn pty_spawn(")
        .expect("pty_spawn moved")
        .1;
    let spawn = &spawn[..spawn
        .find("Shell::detect")
        .expect("pty_spawn changed shape")];
    assert!(
        spawn.contains("ctl::discovery::pane_env(pane_id"),
        "a pane is no longer told where the control surface is"
    );
}
