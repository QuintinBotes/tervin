//! `tervin mcp` over its real stdin and stdout, the way an MCP client starts it.
//!
//! Spec 033 US4. Every test here spawns the real binary, `env!("CARGO_BIN_EXE_tervin")`,
//! with `HOME` at a throwaway home whose workspace database has the server switched on,
//! writes JSON-RPC lines to its stdin, closes it and reads every reply line back. The
//! in-process `Cursor` tests in `mcp_server.rs` stay as unit tests; these are the claim
//! about the surface a client reaches.
//!
//! The wire format is MCP revision 2026-07-28, read on 2026-11-15 from
//! `modelcontextprotocol.io/specification/2026-07-28/` (`changelog`, `basic/versioning`,
//! `server/discover`, `basic/transports/stdio`) and the revision's `schema.ts`; the
//! legacy half is 2025-06-18, which this server spoke before. `specs/033-protocol-currency/
//! research.md` R13 records the reading.
//!
//! No real MCP client has been run against this. Claude Code and Codex speak the legacy
//! handshake, and the two tests at the end that start them are skipped without
//! `TERVIN_LIVE_CLAUDE=1` or `TERVIN_LIVE_CODEX=1`. No modern client was installed on the
//! machine these were written on, so the modern half is proven against the specification's
//! own examples.

#[path = "support/contract.rs"]
mod contract;

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use agent_runtime::{ProtocolFamily, ProtocolSeen};
use block_engine::Store;
use serde_json::{json, Value};
use tervin_app::mcp_server::{
    ENABLED_KEY, LEGACY_PROTOCOL_VERSION, MAX_LINE_BYTES, PROTOCOL_VERSION, SEEN_KEY, SERVE_KEY,
    SWITCHED_OFF_CODE, TOOLS_TTL_MS,
};

/// Where `tervin_core::paths::data_dir` lands under a given home.
///
/// Spelled out rather than called, because calling it would read this test process's
/// own `HOME`. `XDG_DATA_HOME` is removed from the child's environment so the Linux arm
/// is the one `dirs` takes.
fn data_dir(home: &Path) -> PathBuf {
    if cfg!(target_os = "macos") {
        home.join("Library/Application Support/tervin")
    } else {
        home.join(".local/share/tervin")
    }
}

/// A home whose workspace has `tervin mcp` switched on.
fn home() -> tempfile::TempDir {
    let home = tempfile::tempdir().unwrap();
    let dir = data_dir(home.path());
    std::fs::create_dir_all(&dir).unwrap();
    let store = Store::open(&dir.join("workspace.sqlite3")).unwrap();
    store.kv_set(ENABLED_KEY, "on").unwrap();
    home
}

fn store(home: &Path) -> Store {
    Store::open(&data_dir(home).join("workspace.sqlite3")).unwrap()
}

/// One `tervin mcp` process: every request in, stdin closed, every reply out.
fn converse(home: &Path, requests: &[Value]) -> Vec<Value> {
    converse_in(home, Path::new("."), requests)
}

fn converse_in(home: &Path, cwd: &Path, requests: &[Value]) -> Vec<Value> {
    let mut child = Command::new(env!("CARGO_BIN_EXE_tervin"))
        .arg("mcp")
        .current_dir(cwd)
        .env("HOME", home)
        .env_remove("XDG_DATA_HOME")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("could not run the tervin binary");
    {
        let mut stdin = child.stdin.take().unwrap();
        for request in requests {
            writeln!(stdin, "{request}").unwrap();
        }
    }
    let out = child.wait_with_output().unwrap();
    assert!(
        out.status.success(),
        "tervin mcp failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout)
        .unwrap()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| serde_json::from_str(l).expect("every reply is JSON"))
        .collect()
}

/// The `_meta` a modern client puts on every request.
fn meta(version: &str) -> Value {
    json!({
        "io.modelcontextprotocol/protocolVersion": version,
        "io.modelcontextprotocol/clientCapabilities": {},
        "io.modelcontextprotocol/clientInfo": { "name": "mcp-wire-test", "version": "0" },
    })
}

fn modern(id: u64, method: &str, version: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": { "_meta": meta(version) } })
}

fn reply(replies: &[Value], id: u64) -> &Value {
    replies
        .iter()
        .find(|r| r["id"] == json!(id))
        .unwrap_or_else(|| panic!("no reply to request {id}: {replies:?}"))
}

#[test]
fn a_legacy_client_and_a_modern_client_are_both_served_by_one_process() {
    let home = home();
    let replies = converse(
        home.path(),
        &[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
                "protocolVersion":"2025-06-18","capabilities":{},
                "clientInfo":{"name":"legacy","version":"0"}}}),
            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}),
            modern(3, "tools/list", PROTOCOL_VERSION),
            json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{
                "_meta": meta(PROTOCOL_VERSION),
                "name":"tervin_verify_ledger","arguments":{}}}),
        ],
    );

    // Four replies for five messages: the notification is answered with nothing.
    assert_eq!(replies.len(), 4, "{replies:?}");
    assert_eq!(
        reply(&replies, 1)["result"]["protocolVersion"],
        LEGACY_PROTOCOL_VERSION
    );

    // The legacy list is today's answer, byte for byte in shape: no field a 2025-06-18
    // client was never told about.
    let legacy = &reply(&replies, 2)["result"];
    assert!(legacy["tools"].is_array(), "{legacy}");
    assert!(legacy.get("resultType").is_none(), "{legacy}");
    assert!(legacy.get("ttlMs").is_none(), "{legacy}");

    // The same process, the next line, a modern request: the modern answer.
    let listed = &reply(&replies, 3)["result"];
    assert_eq!(listed["resultType"], "complete", "{listed}");
    assert_eq!(
        listed["tools"], legacy["tools"],
        "the two eras list different tools"
    );

    let called = &reply(&replies, 4)["result"];
    assert_eq!(called["resultType"], "complete", "{called}");
    assert_eq!(called["isError"], json!(false), "{called}");
}

#[test]
fn server_discover_names_both_versions_and_the_server() {
    let home = home();
    let replies = converse(
        home.path(),
        &[
            modern(1, "server/discover", PROTOCOL_VERSION),
            // Without `_meta` the request is a legacy one, and legacy has no such method.
            // That is what keeps a dual-era client's stdio probe honest: a legacy answer
            // to the probe is an error, never a discovery.
            json!({"jsonrpc":"2.0","id":2,"method":"server/discover"}),
        ],
    );

    let found = &reply(&replies, 1)["result"];
    assert_eq!(found["resultType"], "complete", "{found}");
    assert_eq!(
        found["supportedVersions"],
        json!([PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION])
    );
    assert!(found["capabilities"]["tools"].is_object(), "{found}");
    // Tools and nothing else: a declared capability that is not served is fake parity.
    assert_eq!(
        found["capabilities"].as_object().unwrap().len(),
        1,
        "{found}"
    );
    let server = &found["_meta"]["io.modelcontextprotocol/serverInfo"];
    assert_eq!(server["name"], "tervin", "{found}");
    assert_eq!(server["version"], env!("CARGO_PKG_VERSION"), "{found}");
    assert!(found["ttlMs"].is_u64(), "{found}");
    assert_eq!(found["cacheScope"], "private", "{found}");

    assert_eq!(reply(&replies, 2)["error"]["code"], json!(-32601));
}

#[test]
fn a_modern_request_at_an_unknown_version_is_refused_with_both_lists() {
    let home = home();
    let before = store(home.path()).recent_runs(50).unwrap().len();
    let replies = converse(
        home.path(),
        &[
            modern(1, "server/discover", "1900-01-01"),
            json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
                "_meta": meta("1900-01-01"),
                "name":"tervin_recent_runs","arguments":{}}}),
        ],
    );

    for id in [1, 2] {
        let error = &reply(&replies, id)["error"];
        assert_eq!(error["code"], json!(-32022), "{error}");
        assert_eq!(
            error["data"]["supported"],
            json!([PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION]),
            "{error}"
        );
        assert_eq!(error["data"]["requested"], "1900-01-01", "{error}");
    }
    // A refused request answered nothing, so the Ledger has nothing to record.
    assert_eq!(
        store(home.path()).recent_runs(50).unwrap().len(),
        before,
        "a refused call was recorded as answered"
    );
}

#[test]
fn modern_ping_is_not_a_method() {
    let home = home();
    let replies = converse(
        home.path(),
        &[
            modern(1, "ping", PROTOCOL_VERSION),
            json!({"jsonrpc":"2.0","id":2,"method":"ping"}),
        ],
    );
    assert_eq!(reply(&replies, 1)["error"]["code"], json!(-32601));
    // Legacy keeps it: 2025-06-18 defines `ping` and a legacy client may send it.
    assert_eq!(reply(&replies, 2)["result"], json!({}));
}

#[test]
fn a_modern_tool_list_says_how_long_it_may_be_cached() {
    let home = home();
    let replies = converse(home.path(), &[modern(1, "tools/list", PROTOCOL_VERSION)]);
    let listed = &reply(&replies, 1)["result"];
    assert_eq!(listed["ttlMs"], json!(TOOLS_TTL_MS), "{listed}");
    // One person's ledger: nothing shared may hold it for anybody else.
    assert_eq!(listed["cacheScope"], "private", "{listed}");
}

#[test]
fn the_last_client_version_is_recorded_for_settings() {
    let home = home();
    let seen = |home: &Path| -> ProtocolSeen {
        let raw = store(home)
            .kv_get(SEEN_KEY)
            .unwrap()
            .expect("nothing was recorded");
        serde_json::from_str(&raw).unwrap()
    };

    // A legacy client asking for a version this server does not speak is answered at
    // the one it does, and the record keeps both: what was asked and what was served.
    converse(
        home.path(),
        &[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
            "protocolVersion":"2025-03-26","capabilities":{}}}),
        ],
    );
    let legacy = seen(home.path());
    assert_eq!(legacy.family, ProtocolFamily::Mcp);
    assert_eq!(legacy.requested.as_deref(), Some("2025-03-26"));
    assert_eq!(legacy.negotiated.as_deref(), Some(LEGACY_PROTOCOL_VERSION));
    assert_eq!(legacy.first_answer_at, None);

    // A later modern client replaces it, and a refused version does not: nothing was
    // served at `1900-01-01`, so nothing was negotiated there.
    converse(
        home.path(),
        &[
            modern(1, "tools/list", PROTOCOL_VERSION),
            modern(2, "tools/list", "1900-01-01"),
        ],
    );
    let modern = seen(home.path());
    assert_eq!(modern.requested.as_deref(), Some(PROTOCOL_VERSION));
    assert_eq!(modern.negotiated.as_deref(), Some(PROTOCOL_VERSION));
    assert!(modern.last_session_at >= legacy.last_session_at);
}

/// One `tervin mcp` process held open, the way a client holds its server: a request in, its
/// reply read before the next is written, and stdin never closed until the test says so.
struct Running {
    child: std::process::Child,
    stdin: Option<std::process::ChildStdin>,
    replies: std::sync::mpsc::Receiver<String>,
}

impl Running {
    fn start(home: &Path) -> Self {
        Self::start_in(home, Path::new("."))
    }

    fn start_in(home: &Path, cwd: &Path) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_tervin"))
            .arg("mcp")
            .current_dir(cwd)
            .env("HOME", home)
            .env_remove("XDG_DATA_HOME")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("could not run the tervin binary");
        let stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let (send, replies) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            use std::io::BufRead;
            for line in std::io::BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if send.send(line).is_err() {
                    break;
                }
            }
        });
        Self {
            child,
            stdin: Some(stdin),
            replies,
        }
    }

    fn ask(&mut self, request: &Value) -> Value {
        writeln!(self.stdin.as_mut().unwrap(), "{request}").unwrap();
        self.reply()
    }

    /// The next reply line; a failing test fails rather than waiting on one that never comes.
    fn reply(&self) -> Value {
        let line = self
            .replies
            .recv_timeout(std::time::Duration::from_secs(20))
            .expect("tervin mcp sent no reply");
        serde_json::from_str(&line).expect("every reply is JSON")
    }

    /// How the process ended, with stdin still open, so end-of-file cannot be the cause.
    fn ended(mut self) -> std::process::ExitStatus {
        let started = std::time::Instant::now();
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                drop(self.stdin);
                return status;
            }
            if started.elapsed() > std::time::Duration::from_secs(20) {
                let _ = self.child.kill();
                panic!("tervin mcp was still running with its stdin open");
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }
}

#[test]
fn switching_the_server_off_refuses_the_next_call_of_a_tervin_mcp_already_running() {
    let home = home();
    let mut running = Running::start(home.path());
    let initialized = running.ask(&json!({"jsonrpc":"2.0","id":1,"method":"initialize",
        "params":{"protocolVersion":LEGACY_PROTOCOL_VERSION,"capabilities":{}}}));
    assert!(initialized["result"].is_object(), "{initialized}");
    let call = |id: u64| {
        json!({"jsonrpc":"2.0","id":id,"method":"tools/call",
            "params":{"name":"tervin_recent_runs","arguments":{}}})
    };
    let answered = running.ask(&call(2));
    assert_eq!(answered["result"]["isError"], json!(false), "{answered}");

    // Off from Settings: a second connection to the same file, as the window makes it,
    // while this process is between two requests.
    store(home.path()).kv_set(ENABLED_KEY, "off").unwrap();
    let before = store(home.path()).recent_runs(50).unwrap().len();

    let refused = running.ask(&call(3));
    assert_eq!(refused["id"], json!(3), "{refused}");
    assert_eq!(
        refused["error"]["code"],
        json!(SWITCHED_OFF_CODE),
        "{refused}"
    );
    assert!(
        refused.get("result").is_none(),
        "tool data was sent: {refused}"
    );
    assert_eq!(
        store(home.path()).recent_runs(50).unwrap().len(),
        before,
        "a call refused after the switch went off was recorded as answered"
    );
}

#[test]
fn a_running_tervin_mcp_stops_reading_a_line_that_never_ends_at_its_bound() {
    let home = home();
    let mut running = Running::start(home.path());
    // Two bytes past the bound and no newline, from a thread, because the process stops
    // reading and a write it no longer drains may end in a broken pipe. stdin stays open.
    let mut writer = running.stdin.take().unwrap();
    let wrote = std::thread::spawn(move || {
        let _ = writer.write_all(&vec![b'x'; MAX_LINE_BYTES + 2]);
        writer
    });
    let refused = running.reply();
    assert_eq!(refused["id"], Value::Null, "{refused}");
    assert_eq!(refused["error"]["code"], json!(-32600), "{refused}");
    let status = running.ended();
    assert!(
        !status.success(),
        "the session ended as if nothing were wrong"
    );
    drop(wrote.join().unwrap());
}

#[test]
fn a_proposal_over_real_stdio_is_not_in_the_notes_file_until_approved() {
    let home = home();
    store(home.path()).kv_set(SERVE_KEY, "on").unwrap();
    let project = home.path().canonicalize().unwrap().join("proj");
    std::fs::create_dir(&project).unwrap();
    let call = |tool: &str, arguments: Value| {
        let replies = converse_in(
            home.path(),
            &project,
            &[json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
                "params":{"name":tool,"arguments":arguments}})],
        );
        reply(&replies, 1)["result"]["content"][0]["text"]
            .as_str()
            .unwrap()
            .to_string()
    };

    let said = call("tervin_memory_append", json!({"text": "One worker."}));
    assert!(said.starts_with("Proposed. A person decides"), "{said}");
    let listed = call("tervin_memory_list", json!({}));
    assert!(listed.contains("\"proposed\""), "{listed}");
    assert!(!listed.contains("One worker."), "{listed}");
    let file = project.join(".tervin/memory/proj.md");
    assert!(!file.exists());

    let board = tervin_work::Store::open(&data_dir(home.path()).join("board.sqlite3")).unwrap();
    let id = board.notes(&project.display().to_string()).unwrap()[0]
        .id
        .clone();
    tervin_app::knowledge::decide_note(
        &board,
        &store(home.path()),
        &project,
        &id,
        &tervin_work::NoteDecision::Approve,
    )
    .unwrap();
    assert!(std::fs::read_to_string(file)
        .unwrap()
        .contains("```text\nOne worker.\n```"));
    assert!(call("tervin_memory_list", json!({})).contains("One worker."));
}

/// A project under `home` holding one file of `text`, indexed, with the notes switch on and
/// the passages switch still off.
fn indexed(home: &Path, text: &str) -> PathBuf {
    let workspace = store(home);
    workspace.kv_set(SERVE_KEY, "on").unwrap();
    let project = home.canonicalize().unwrap().join("proj");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("a.md"), text).unwrap();
    let db = data_dir(home).join("knowledge.sqlite3");
    let indexing = tervin_app::knowledge::Indexing::default();
    tervin_app::knowledge::save_switch(
        &workspace,
        &indexing,
        &db,
        &project.display().to_string(),
        true,
    )
    .unwrap();
    tervin_app::knowledge::index_text(
        &workspace,
        &tervin_app::tasks::Tasks::new(),
        &indexing,
        &db,
        &project,
    )
    .unwrap();
    project
}

#[test]
fn a_knowledge_search_over_real_stdio_with_passages_off_returns_no_text() {
    let home = home();
    let workspace = store(home.path());
    let project = indexed(home.path(), "SECRET walrus\n");
    let search = || {
        let replies = converse_in(
            home.path(),
            &project,
            &[json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
                "params":{"name":"tervin_knowledge_search","arguments":{"query":"walrus"}}})],
        );
        reply(&replies, 1)["result"].clone()
    };

    let off = search();
    assert_eq!(off["isError"], json!(true));
    assert_eq!(
        off["content"][0]["text"],
        json!(tervin_app::mcp_server::NO_PASSAGES)
    );
    assert!(!off.to_string().contains("SECRET"), "{off}");

    workspace
        .kv_set(tervin_app::mcp_server::PASSAGES_KEY, "on")
        .unwrap();
    let on = search();
    assert!(
        on["content"][0]["text"]
            .as_str()
            .unwrap()
            .contains("SECRET walrus"),
        "{on}"
    );
}

#[test]
fn no_mcp_answer_loses_or_retypes_a_field_while_the_contract_number_stands() {
    let home = home();
    let project = indexed(home.path(), "walrus\n");
    let workspace = store(home.path());
    workspace
        .kv_set(tervin_app::mcp_server::PASSAGES_KEY, "on")
        .unwrap();
    let mut thread = tervin_core::thread::Thread::new(
        tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::Structured),
        "/tmp/a-project",
        "Bare",
    );
    workspace.upsert_thread(&thread).unwrap();
    thread.id = tervin_core::ThreadId::new();
    thread.agent.model = Some("m".into());
    thread.git_branch = Some("main".into());
    thread.worktree = Some("/tmp/w".into());
    thread.pane_id = Some(tervin_core::PaneId::new());
    workspace.upsert_thread(&thread).unwrap();
    let at = tervin_core::now();
    workspace
        .append_run(&block_engine::run::Run {
            id: tervin_core::RunId::new(),
            parent_id: None,
            actor: block_engine::run::Actor::Human,
            intent: "ls".into(),
            cwd: "/tmp".into(),
            repo_root: None,
            worktree: None,
            branch: Some("main".into()),
            started_at: at,
            ended_at: at,
            exit_code: Some(0),
            outcome: block_engine::run::Outcome::Ok,
            gate: block_engine::run::Gate::Ungated,
            thread_id: Some(thread.id.clone()),
            block_id: Some(tervin_core::BlockId::new()),
            cost_json: None,
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        })
        .unwrap();
    let board = tervin_work::Store::open(&data_dir(home.path()).join("board.sqlite3")).unwrap();
    board
        .add_note(&project.display().to_string(), "person", "Approved", at)
        .unwrap();

    let call = |id: u64, tool: &str, arguments: Value| {
        json!({"jsonrpc":"2.0","id":id,"method":"tools/call",
            "params":{"name":tool,"arguments":arguments}})
    };
    let replies = converse_in(
        home.path(),
        &project,
        &[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
            modern(2, "server/discover", PROTOCOL_VERSION),
            json!({"jsonrpc":"2.0","id":3,"method":"tools/list"}),
            call(4, "tervin_verify_ledger", json!({})),
            call(5, "tervin_memory_append", json!({"text": "Proposed"})),
            call(6, "tervin_fleet_status", json!({})),
            call(7, "tervin_recent_runs", json!({})),
            call(8, "tervin_knowledge_search", json!({"query": "walrus"})),
            call(9, "tervin_memory_list", json!({})),
            json!({"jsonrpc":"2.0","id":10,"method":"tools/call","params":{
                "_meta": meta(PROTOCOL_VERSION),
                "name":"tervin_verify_ledger","arguments":{}}}),
            modern(11, "tools/list", PROTOCOL_VERSION),
        ],
    );
    let number = json!(tervin_app::ctl::discovery::CONTRACT);
    let mut answers = contract::Answers::default();
    for (id, name) in [(1, "mcp initialize"), (2, "mcp server/discover")] {
        let result = &reply(&replies, id)["result"];
        assert_eq!(result["_meta"]["tervin/contract"], number, "{result}");
        answers.add(name, result.clone());
    }
    // The fields the modern revision puts around every tool's answer, and around a form.
    let form = Proposing::new().append(Some(json!({})), "Asked", json!({}));
    let mut listed = reply(&replies, 11)["result"].clone();
    // The tools themselves are held below, from the legacy list.
    listed["tools"] = json!(["held apart"]);
    for (result, name) in [
        (reply(&replies, 10)["result"].clone(), "mcp modern, called"),
        (listed, "mcp modern, listed"),
        (form["result"].clone(), "mcp modern, form"),
    ] {
        assert_eq!(result["_meta"]["tervin/contract"], number, "{result}");
        answers.add(name, result);
    }
    // A tool's arguments are what a caller sends, so their types are part of the shape too.
    let tools = reply(&replies, 3)["result"]["tools"].as_array().unwrap();
    for tool in tools {
        let name = tool["name"].as_str().unwrap();
        let schema = &tool["inputSchema"];
        let arguments: serde_json::Map<String, Value> = schema["properties"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(argument, of)| {
                let sample = match of["type"].as_str().unwrap() {
                    "string" => json!("x"),
                    "integer" => json!(1),
                    "boolean" => json!(true),
                    other => panic!("{name} takes a {other}, which this test has no sample of"),
                };
                // Required is a promise too: an optional argument made required breaks a caller.
                let required = schema["required"]
                    .as_array()
                    .is_some_and(|all| all.contains(&json!(argument)));
                let how = if required { "required" } else { "optional" };
                (format!("{argument} ({how})"), sample)
            })
            .collect();
        answers.add(&format!("mcp {name}, arguments"), Value::Object(arguments));
    }
    // Every answer is one text; four of them carry rows after its first line.
    for (id, name) in [
        (4, "tervin_verify_ledger"),
        (5, "tervin_memory_append"),
        (6, "tervin_fleet_status"),
        (7, "tervin_recent_runs"),
        (8, "tervin_knowledge_search"),
        (9, "tervin_memory_list"),
    ] {
        let result = &reply(&replies, id)["result"];
        assert_eq!(result["isError"], json!(false), "{name}: {result}");
        answers.add(&format!("mcp {name}"), result.clone());
        if id >= 6 {
            let text = result["content"][0]["text"].as_str().unwrap();
            let rows = text.split_once('\n').expect("no rows").1;
            let rows = serde_json::from_str(rows).expect("the rows are not JSON");
            answers.add(&format!("mcp {name}, rows"), rows);
        }
    }
    for tool in tools {
        let name = tool["name"].as_str().unwrap();
        assert!(
            answers.names(&format!("mcp {name}")),
            "{name} is not asked for"
        );
    }
    answers.hold(|name| name.starts_with("mcp "));
}

/// A project, and one `tervin mcp` started in it and held open: a form and its answer are
/// two requests, and only the process that sent the form can read the state that returns.
struct Proposing {
    home: tempfile::TempDir,
    project: PathBuf,
    running: Running,
    id: u64,
}

impl Proposing {
    fn new() -> Self {
        let home = home();
        store(home.path()).kv_set(SERVE_KEY, "on").unwrap();
        let project = home.path().canonicalize().unwrap().join("proj");
        std::fs::create_dir(&project).unwrap();
        let running = Running::start_in(home.path(), &project);
        Self {
            home,
            project,
            running,
            id: 0,
        }
    }

    /// One modern `tervin_memory_append` with `more` beside its name and arguments.
    fn append(&mut self, elicitation: Option<Value>, text: &str, more: Value) -> Value {
        self.id += 1;
        let mut meta = meta(PROTOCOL_VERSION);
        if let Some(modes) = elicitation {
            meta["io.modelcontextprotocol/clientCapabilities"]["elicitation"] = modes;
        }
        let mut params = json!({
            "_meta": meta, "name": "tervin_memory_append", "arguments": { "text": text },
        });
        for (key, value) in more.as_object().unwrap() {
            params[key] = value.clone();
        }
        self.running
            .ask(&json!({"jsonrpc":"2.0","id":self.id,"method":"tools/call","params":params}))
    }

    /// Ask for the form, and hand back the state it came with.
    fn asked(&mut self, text: &str) -> String {
        let asked = self.append(Some(json!({})), text, json!({}));
        assert_eq!(asked["result"]["resultType"], "input_required", "{asked}");
        asked["result"]["requestState"]
            .as_str()
            .unwrap()
            .to_string()
    }

    fn answer(&mut self, text: &str, state: &str, action: &str) -> Value {
        self.append(
            Some(json!({})),
            text,
            json!({ "requestState": state, "inputResponses": { "proposal": { "action": action } } }),
        )
    }

    fn notes(&self) -> Vec<tervin_work::MemoryNote> {
        tervin_work::Store::open(&data_dir(self.home.path()).join("board.sqlite3"))
            .unwrap()
            .notes(&self.project.display().to_string())
            .unwrap()
    }

    /// Every Ledger row's intent, newest first.
    fn ledger(&self) -> Vec<String> {
        store(self.home.path())
            .recent_runs(50)
            .unwrap()
            .into_iter()
            .map(|row| row.run.intent)
            .collect()
    }

    fn refused_and_recorded_nothing(&self, reply: &Value) {
        assert_eq!(reply["error"]["code"], json!(-32602), "{reply}");
        assert!(reply.get("result").is_none(), "{reply}");
        assert!(self.notes().is_empty(), "a refused state left a note");
        assert!(
            self.ledger().is_empty(),
            "a refused state left a Ledger row"
        );
    }
}

#[test]
fn an_accepted_form_records_the_proposal_and_says_the_client_confirmed() {
    let mut proposing = Proposing::new();
    let asked = proposing.append(Some(json!({"form": {}})), "One\r\nworker. ", json!({}));
    assert_eq!(asked["result"]["resultType"], "input_required", "{asked}");
    let form = &asked["result"]["inputRequests"]["proposal"];
    assert_eq!(form["method"], "elicitation/create", "{asked}");
    assert_eq!(form["params"]["mode"], "form", "{asked}");
    assert_eq!(form["params"]["requestedSchema"]["type"], "object");
    // The words that will be stored, and what an answer does not do.
    let message = form["params"]["message"].as_str().unwrap();
    assert!(
        message
            .starts_with("Tervin records this as a proposal; a person still approves it in Tervin"),
        "{message}"
    );
    assert!(message.ends_with("One\nworker."), "{message}");
    // A question is not an answer: nothing is on the board or in the Ledger yet.
    assert!(proposing.notes().is_empty());
    assert!(proposing.ledger().is_empty());

    let state = asked["result"]["requestState"]
        .as_str()
        .unwrap()
        .to_string();
    let proposed = proposing.answer("One\r\nworker. ", &state, "accept");
    assert_eq!(proposed["result"]["resultType"], "complete", "{proposed}");
    let notes = proposing.notes();
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0].text, "One\nworker.");
    // The client's answer is not the person's: the note still waits in the window.
    assert_eq!(notes[0].state, tervin_work::NoteState::Proposed);
    assert_eq!(
        proposing.ledger(),
        [format!(
            "mcp tervin_memory_append proposed {}; the client confirmed",
            notes[0].id
        )]
    );

    // One answer is one proposal, however often it is sent.
    let again = proposing.answer("One\r\nworker. ", &state, "accept");
    assert_eq!(again["error"]["code"], json!(-32602), "{again}");
    assert_eq!(proposing.notes().len(), 1);
    assert_eq!(proposing.ledger().len(), 1);
}

#[test]
fn a_declined_form_records_only_the_decline() {
    for action in ["decline", "cancel"] {
        let mut proposing = Proposing::new();
        let state = proposing.asked("One worker.");
        let declined = proposing.answer("One worker.", &state, action);
        assert_eq!(declined["result"]["resultType"], "complete", "{declined}");
        let row = ["mcp tervin_memory_append declined by the client"];
        assert!(proposing.notes().is_empty(), "{action} left a note");
        assert_eq!(proposing.ledger(), row);
        let runs = store(proposing.home.path()).recent_runs(1).unwrap();
        assert_eq!(runs[0].run.outcome, block_engine::run::Outcome::Refused);

        // And a decline is not turned into a yes by sending its state again.
        let turned = proposing.answer("One worker.", &state, "accept");
        assert_eq!(turned["error"]["code"], json!(-32602), "{turned}");
        assert!(proposing.notes().is_empty());
        assert_eq!(proposing.ledger(), row);
    }
}

#[test]
fn a_tampered_request_state_records_nothing() {
    let mut proposing = Proposing::new();
    let state = proposing.asked("One worker.");
    let (body, seal) = state.split_once('.').unwrap();
    let swapped = |part: &str| {
        let first = if part.starts_with('A') { "B" } else { "A" };
        format!("{first}{}", &part[1..])
    };
    for tampered in [
        format!("{}.{seal}", swapped(body)),
        format!("{body}.{}", swapped(seal)),
        body.to_string(),
        format!("{body}."),
        String::new(),
    ] {
        let reply = proposing.answer("One worker.", &tampered, "accept");
        proposing.refused_and_recorded_nothing(&reply);
    }
    // Whole, for words nobody was shown.
    let reply = proposing.answer("Nine workers.", &state, "accept");
    proposing.refused_and_recorded_nothing(&reply);
    // Whole, and sealed by another process.
    let elsewhere = Proposing::new().asked("One worker.");
    let reply = proposing.answer("One worker.", &elsewhere, "accept");
    proposing.refused_and_recorded_nothing(&reply);
    // A client that stops declaring elicitation is not let past the check.
    let reply = proposing.append(None, "One worker.", json!({ "requestState": "AAAA.AAAA" }));
    proposing.refused_and_recorded_nothing(&reply);
    // An answer that is none of the three is not taken for a yes.
    let reply = proposing.answer("One worker.", &state, "yes");
    proposing.refused_and_recorded_nothing(&reply);

    // Not one of those spent the state its form came with.
    let taken = proposing.answer("One worker.", &state, "accept");
    assert_eq!(taken["result"]["isError"], json!(false), "{taken}");
    assert_eq!(proposing.notes().len(), 1);
}

#[test]
fn a_client_without_elicitation_gets_the_plain_path_and_the_ledger_says_so() {
    let mut proposing = Proposing::new();
    let newest = |proposing: &mut Proposing, reply: Value| {
        assert_eq!(reply["result"]["isError"], json!(false), "{reply}");
        proposing.ledger().remove(0)
    };
    let undeclared = "; no host confirmation: the client did not declare elicitation";

    let modern = proposing.append(None, "Modern.", json!({}));
    let row = newest(&mut proposing, modern);
    assert!(row.ends_with(undeclared), "{row}");
    // Declared, for links or for something else, neither of which is a form Tervin may send.
    for modes in [
        json!({"url": {}}),
        json!({"other": {}}),
        json!({"form": false}),
    ] {
        let formless = proposing.append(Some(modes), "No forms.", json!({}));
        let row = newest(&mut proposing, formless);
        assert!(
            row.ends_with("; no host confirmation: the client declared elicitation without forms"),
            "{row}"
        );
    }

    let legacy = json!({"jsonrpc":"2.0","id":90,"method":"tools/call",
        "params":{"name":"tervin_memory_append","arguments":{"text":"Legacy."}}});
    let reply = proposing.running.ask(&legacy);
    let row = newest(&mut proposing, reply);
    assert!(row.ends_with(undeclared), "{row}");
    // A legacy client that did declare it is not said not to have.
    proposing.running.ask(
        &json!({"jsonrpc":"2.0","id":91,"method":"initialize","params":{
            "protocolVersion":LEGACY_PROTOCOL_VERSION,"capabilities":{"elicitation":{}}}}),
    );
    let reply = proposing.running.ask(&legacy);
    let row = newest(&mut proposing, reply);
    assert!(
        row.ends_with("; no host confirmation: Tervin asks a client only at MCP 2026-07-28"),
        "{row}"
    );
    assert_eq!(proposing.notes().len(), 6);
}

#[test]
fn a_note_tervin_would_refuse_is_never_put_in_front_of_the_hosts_user() {
    let mut proposing = Proposing::new();
    for text in ["", "one\u{202E}two"] {
        let reply = proposing.append(Some(json!({})), text, json!({}));
        assert_eq!(reply["result"]["isError"], json!(true), "{reply}");
        assert!(reply["result"].get("inputRequests").is_none(), "{reply}");
    }
    // A state returned without its answer is asked about again, as the revision has it.
    let state = proposing.asked("One worker.");
    let again = proposing.append(
        Some(json!({})),
        "One worker.",
        json!({ "requestState": state }),
    );
    assert_eq!(again["result"]["resultType"], "input_required", "{again}");
    assert!(proposing.notes().is_empty());
    // Each refusal is recorded with its reason and none of the note, and neither form is.
    assert_eq!(
        proposing.ledger(),
        [
            "mcp tervin_memory_append refused: A note may not hold U+202E, a character that \
             cannot be seen.",
            "mcp tervin_memory_append refused: A note needs some text."
        ]
    );

    // Nor is a note there is no room for.
    let board =
        tervin_work::Store::open(&data_dir(proposing.home.path()).join("board.sqlite3")).unwrap();
    for n in 0..tervin_work::MOST_PROPOSED {
        board
            .propose_note(
                &proposing.project.display().to_string(),
                "mcp",
                &format!("{n}"),
                tervin_core::now(),
            )
            .unwrap();
    }
    let full = proposing.append(Some(json!({})), "One more.", json!({}));
    assert!(full["result"].get("inputRequests").is_none(), "{full}");
    let said = full["result"]["content"][0]["text"].as_str().unwrap();
    assert!(said.starts_with("20 notes"), "{full}");
}

#[test]
fn a_form_nobody_answered_records_nothing_when_the_client_stops_declaring_forms() {
    let mut proposing = Proposing::new();
    let state = proposing.asked("One worker.");
    for modes in [None, Some(json!({"url": {}}))] {
        let reply = proposing.append(modes, "One worker.", json!({ "requestState": state }));
        proposing.refused_and_recorded_nothing(&reply);
    }
}

#[test]
fn an_answer_about_one_project_is_not_recorded_against_another() {
    let mut proposing = Proposing::new();
    let state = proposing.asked("One worker.");
    // The directory above becomes a repository between the question and its answer, and
    // the same working directory is now part of a different project.
    let above = proposing.project.parent().unwrap().to_path_buf();
    let made = Command::new("git")
        .arg("init")
        .arg("-q")
        .arg(&above)
        .status();
    assert!(made.unwrap().success());
    let reply = proposing.answer("One worker.", &state, "accept");
    proposing.refused_and_recorded_nothing(&reply);
    let board =
        tervin_work::Store::open(&data_dir(proposing.home.path()).join("board.sqlite3")).unwrap();
    assert!(board
        .notes(&above.display().to_string())
        .unwrap()
        .is_empty());
}

#[test]
fn an_answer_refused_by_the_knowledge_switch_can_be_given_again_once_it_is_on() {
    let mut proposing = Proposing::new();
    let state = proposing.asked("One worker.");
    let workspace = store(proposing.home.path());
    workspace.kv_set(SERVE_KEY, "off").unwrap();
    let off = proposing.answer("One worker.", &state, "accept");
    assert_eq!(off["result"]["isError"], json!(true), "{off}");
    assert!(proposing.notes().is_empty());
    workspace.kv_set(SERVE_KEY, "on").unwrap();
    let on = proposing.answer("One worker.", &state, "accept");
    assert_eq!(on["result"]["isError"], json!(false), "{on}");
    assert_eq!(proposing.notes().len(), 1);
}

// ------------------------------------------------------------------ real clients, gated

/// How long one short model turn with one tool call may take, and still finite.
const LIVE_TURN: std::time::Duration = std::time::Duration::from_secs(240);

/// What the client is asked. It names the tool and the word to look for, and not the text the
/// answer has to hold, so that text can reach the client only out of the index.
const ASK: &str = "Call the tervin_knowledge_search tool once with the query \"walrus\", and use \
                   no other tool. Then reply with the single word: done.";

/// A client's stdout as JSON lines, with the client killed when its time is up.
fn run_client(command: &mut Command) -> Vec<Value> {
    use std::io::Read;
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .expect("could not start the client");
    let mut stdout = child.stdout.take().unwrap();
    let read = std::thread::spawn(move || {
        let mut said = String::new();
        let _ = stdout.read_to_string(&mut said);
        said
    });
    let until = std::time::Instant::now() + LIVE_TURN;
    while child.try_wait().unwrap().is_none() {
        if std::time::Instant::now() > until {
            let _ = child.kill();
            let _ = child.wait();
            panic!("the client did not finish its turn within {LIVE_TURN:?}");
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    let said = read.join().unwrap();
    eprintln!("--- client ---\n{said}\n--- end ---");
    said.lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect()
}

/// A home that serves passages of one indexed file, its project, and a word only that file
/// holds.
fn serving() -> (tempfile::TempDir, PathBuf, String) {
    let home = home();
    let word = format!("tusk{}", std::process::id());
    let project = indexed(home.path(), &format!("The walrus answers to {word}.\n"));
    store(home.path())
        .kv_set(tervin_app::mcp_server::PASSAGES_KEY, "on")
        .unwrap();
    (home, project, word)
}

/// The first line a client prints for `--version`, for the record.
fn version(binary: &str) -> String {
    let out = Command::new(binary).arg("--version").output();
    out.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

/// A real Claude Code reading `tervin mcp` out of a project's `.mcp.json` (spec 014 T022).
///
/// The server gets the throwaway home and the client keeps the person's, which is what signs
/// it in. The file is named on the command line too, because `-p` cannot ask whether a
/// project's servers are trusted. Not run when it was written: whoever runs it writes the
/// `RECORD` line below this comment.
///
/// One turn: `TERVIN_LIVE_CLAUDE=1 cargo test -p tervin-app --test mcp_wire -- --nocapture
/// a_real_claude_session_with_tervin_mcp_in_mcp_json_gets_passages`.
#[test]
fn a_real_claude_session_with_tervin_mcp_in_mcp_json_gets_passages() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let Some(claude) = tervin_core::binaries::which("claude") else {
        eprintln!("skipped: claude is not on this PATH");
        return;
    };
    let (home, project, word) = serving();
    let config = project.join(".mcp.json");
    let server = json!({
        "command": env!("CARGO_BIN_EXE_tervin"),
        "args": ["mcp"],
        "env": {"HOME": home.path(), "XDG_DATA_HOME": home.path().join(".local/share")},
    });
    std::fs::write(
        &config,
        json!({"mcpServers": {"tervin": server}}).to_string(),
    )
    .unwrap();

    const TOOL: &str = "mcp__tervin__tervin_knowledge_search";
    let said = run_client(
        Command::new(&claude)
            .args(["-p", ASK, "--output-format", "stream-json", "--verbose"])
            .args(["--model", "haiku", "--allowedTools", TOOL])
            .args(["--setting-sources", "project", "--strict-mcp-config"])
            .arg("--mcp-config")
            .arg(&config)
            .current_dir(&project),
    );
    let blocks: Vec<&Value> = said
        .iter()
        .filter_map(|line| line["message"]["content"].as_array())
        .flatten()
        .collect();
    let asked: Vec<&Value> = blocks
        .iter()
        .filter(|b| b["type"] == "tool_use" && b["name"] == TOOL)
        .map(|b| &b["id"])
        .collect();
    let answered = blocks.iter().any(|b| {
        b["type"] == "tool_result"
            && asked.contains(&&b["tool_use_id"])
            && b["content"].to_string().contains(&word)
    });
    eprintln!(
        "RECORD claude {:?} asked={} got_the_passage={answered}",
        version(&claude),
        asked.len()
    );
    assert!(!asked.is_empty(), "Claude Code never called the tool");
    assert!(answered, "the passage never reached Claude Code");
}

/// The Codex half, through the project's own `.codex/config.toml` (spec 014 T022).
///
/// Codex reads a project's file only where the person has trusted the project, so the trust
/// is given for this one invocation and nothing is written to theirs. Not run when it was
/// written: whoever runs it writes the `RECORD` line below this comment.
///
/// One turn: `TERVIN_LIVE_CODEX=1 cargo test -p tervin-app --test mcp_wire -- --nocapture
/// a_real_codex_session_with_tervin_mcp_in_config_toml_gets_passages`.
#[test]
fn a_real_codex_session_with_tervin_mcp_in_config_toml_gets_passages() {
    if std::env::var("TERVIN_LIVE_CODEX").is_err() {
        return;
    }
    let Some(codex) = tervin_core::binaries::which("codex") else {
        eprintln!("skipped: codex is not on this PATH");
        return;
    };
    let (home, project, word) = serving();
    std::fs::create_dir(project.join(".codex")).unwrap();
    // JSON strings are TOML basic strings, so a path with a quote in it stays one value.
    let quoted = |path: &Path| json!(path).to_string();
    std::fs::write(
        project.join(".codex/config.toml"),
        format!(
            "[mcp_servers.tervin]\ncommand = {}\nargs = [\"mcp\"]\n\
             default_tools_approval_mode = \"approve\"\n\
             env = {{ HOME = {}, XDG_DATA_HOME = {} }}\n",
            quoted(Path::new(env!("CARGO_BIN_EXE_tervin"))),
            quoted(home.path()),
            quoted(&home.path().join(".local/share")),
        ),
    )
    .unwrap();

    let said = run_client(
        Command::new(&codex)
            .args(["exec", "--json", "--skip-git-repo-check", "--ephemeral"])
            .args(["--sandbox", "read-only", "--model", "gpt-6-luna"])
            .arg("-c")
            // A table and not a dotted key: `-c` splits its key on dots, quoted or not, and a
            // temporary directory's name can hold one.
            .arg(format!(
                "projects={{{}={{trust_level=\"trusted\"}}}}",
                quoted(&project)
            ))
            .arg(ASK)
            .current_dir(&project),
    );
    let calls: Vec<&Value> = said
        .iter()
        .filter(|line| line["type"] == "item.completed")
        .map(|line| &line["item"])
        .filter(|item| item["type"] == "mcp_tool_call" && item["tool"] == "tervin_knowledge_search")
        .collect();
    let answered = calls
        .iter()
        .any(|call| call["result"].to_string().contains(&word));
    eprintln!(
        "RECORD codex {:?} asked={} got_the_passage={answered}",
        version(&codex),
        calls.len()
    );
    assert!(!calls.is_empty(), "Codex never called the tool");
    assert!(answered, "the passage never reached Codex");
}
