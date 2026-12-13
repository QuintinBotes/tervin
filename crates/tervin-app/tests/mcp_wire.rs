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
//! Not here: no real MCP client was run against this. Claude Code and Codex speak the
//! legacy handshake, and no modern client was installed on the machine these were
//! written on, so the modern half is proven against the specification's own examples.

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
        let mut child = Command::new(env!("CARGO_BIN_EXE_tervin"))
            .arg("mcp")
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

#[test]
fn a_knowledge_search_over_real_stdio_with_passages_off_returns_no_text() {
    let home = home();
    let workspace = store(home.path());
    workspace.kv_set(SERVE_KEY, "on").unwrap();
    let project = home.path().canonicalize().unwrap().join("proj");
    std::fs::create_dir(&project).unwrap();
    std::fs::write(project.join("a.md"), "SECRET walrus\n").unwrap();
    let db = data_dir(home.path()).join("knowledge.sqlite3");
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
