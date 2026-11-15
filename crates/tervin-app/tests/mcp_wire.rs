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
    ENABLED_KEY, LEGACY_PROTOCOL_VERSION, PROTOCOL_VERSION, SEEN_KEY, TOOLS_TTL_MS,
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
    let mut child = Command::new(env!("CARGO_BIN_EXE_tervin"))
        .arg("mcp")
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
