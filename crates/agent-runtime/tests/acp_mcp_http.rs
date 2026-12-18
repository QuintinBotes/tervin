//! An MCP server reached over HTTP, from `mcp.json` to a tool call (#176).
//!
//! The whole path: Tervin reads `mcp.json`, reads the token from the variable it names,
//! hands the server to an ACP agent in `session/new`, and the agent lists the server's
//! tools and calls one over streamable HTTP. The agent is a small Python script and the
//! MCP server is a stub on a loopback port in this file; the stub refuses any request
//! without the token, so a tool answer is proof the token arrived.
//!
//! One test in its own binary because it points `HOME` at a temporary directory, which
//! is process-wide: `McpConfig::path` is resolved from it.

use agent_runtime::acp::AcpRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, PermissionArbiter,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tervin_core::{EventPayload, ThreadId};

const TIMEOUT: Duration = Duration::from_secs(30);
const TOKEN: &str = "tok-176-never-shown";
const LOGIN_TOKEN: &str = "tok-042-from-the-login-shell";

/// An ACP agent that connects to every HTTP MCP server it is given, lists its tools,
/// calls the first, and says what it saw. It also says what it was given for stdio.
const AGENT: &str = r#"
import json, sys, urllib.request

servers = []

def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()

def say(text):
    send({"jsonrpc": "2.0", "method": "session/update", "params": {"sessionId": "s1",
          "update": {"sessionUpdate": "agent_message_chunk",
                     "content": {"type": "text", "text": text + "\n"}}}})

def mcp(server, session, method, params, rid):
    body = {"jsonrpc": "2.0", "method": method, "params": params}
    if rid is not None:
        body["id"] = rid
    headers = {"Content-Type": "application/json",
               "Accept": "application/json, text/event-stream"}
    for h in server["headers"]:
        headers[h["name"]] = h["value"]
    if session:
        headers["Mcp-Session-Id"] = session
    request = urllib.request.Request(server["url"], json.dumps(body).encode(), headers)
    with urllib.request.urlopen(request, timeout=10) as reply:
        text = reply.read().decode()
        return reply.headers.get("Mcp-Session-Id"), (json.loads(text) if text else None)

def prompt():
    for server in servers:
        if server.get("type") != "http":
            say("STDIO=" + json.dumps(server, sort_keys=True))
            continue
        session, _ = mcp(server, None, "initialize", {"protocolVersion": "2025-06-18",
                         "capabilities": {}, "clientInfo": {"name": "fake", "version": "1"}}, 1)
        mcp(server, session, "notifications/initialized", {}, None)
        _, listed = mcp(server, session, "tools/list", {}, 2)
        names = [t["name"] for t in listed["result"]["tools"]]
        say("TOOLS=" + ",".join(names))
        _, called = mcp(server, session, "tools/call",
                        {"name": names[0], "arguments": {"text": "hello"}}, 3)
        say("CALLED=" + called["result"]["content"][0]["text"])

while True:
    line = sys.stdin.readline()
    if not line:
        break
    msg = json.loads(line)
    method, mid = msg.get("method"), msg.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": 1,
              "agentCapabilities": {"mcpCapabilities": {"http": True}}, "authMethods": []}})
    elif method == "session/new":
        servers = msg["params"]["mcpServers"]
        send({"jsonrpc": "2.0", "id": mid, "result": {"sessionId": "s1"}})
    elif method == "session/prompt":
        try:
            prompt()
        except Exception as e:
            say("FAILED=%r" % e)
        send({"jsonrpc": "2.0", "id": mid, "result": {"stopReason": "end_turn"}})
    elif mid is not None:
        send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "no"}})
"#;

/// A streamable-HTTP MCP server with one tool, `echo`, that answers only a request
/// carrying the bearer token. Returns its URL and every Authorization value it saw.
fn mcp_stub() -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").expect("could not bind");
    let url = format!("http://{}/mcp", listener.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(Vec::new()));
    let record = Arc::clone(&seen);
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let (mut length, mut auth) = (0usize, String::new());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                let header = line.trim_end();
                if header.is_empty() {
                    break;
                }
                let (name, value) = header.split_once(':').unwrap_or((header, ""));
                match name.to_ascii_lowercase().as_str() {
                    "content-length" => length = value.trim().parse().unwrap(),
                    "authorization" => auth = value.trim().to_string(),
                    _ => {}
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            record.lock().unwrap().push(auth.clone());
            let request: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let id = request["id"].clone();
            let result = match request["method"].as_str() {
                _ if auth != format!("Bearer {TOKEN}") => None,
                Some("initialize") => Some(json!({
                    "protocolVersion": "2025-06-18",
                    "capabilities": { "tools": {} },
                    "serverInfo": { "name": "stub", "version": "1" },
                })),
                Some("tools/list") => Some(json!({ "tools": [{
                    "name": "echo",
                    "description": "Says its text back.",
                    "inputSchema": { "type": "object" },
                }]})),
                Some("tools/call") => Some(json!({ "content": [{
                    "type": "text",
                    "text": format!("echo: {}", request["params"]["arguments"]["text"].as_str().unwrap_or("")),
                }]})),
                _ => Some(Value::Null),
            };
            let response = match result {
                None => {
                    "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .to_string()
                }
                Some(_) if id.is_null() => {
                    "HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .to_string()
                }
                Some(result) => {
                    let body = json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string();
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nMcp-Session-Id: stub-1\r\n\
                         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    )
                }
            };
            let _ = stream.write_all(response.as_bytes());
        }
    });
    (url, seen)
}

struct Allow;

#[async_trait]
impl PermissionArbiter for Allow {
    async fn decide(&self, _request: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Allow
    }
}

fn python() -> Option<&'static str> {
    ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
}

#[tokio::test]
async fn an_acp_agent_lists_and_calls_the_tools_of_an_http_mcp_server_from_mcp_json() {
    let Some(python) = python() else {
        return; // No Python; nothing to prove here.
    };
    let home = tempfile::tempdir().unwrap();
    std::env::set_var("HOME", home.path());
    std::env::remove_var("XDG_CONFIG_HOME");
    std::env::set_var("TERVIN_TEST_176_TOKEN", TOKEN);
    std::env::remove_var("TERVIN_TEST_176_UNSET");
    // 042 T017: an `envFrom` name exported only in the login profile is read through the shell.
    std::env::set_var("SHELL", "/bin/sh");
    std::env::remove_var("TERVIN_TEST_042_LOGIN");
    std::env::remove_var("TERVIN_TEST_042_UNSET");
    std::fs::write(
        home.path().join(".profile"),
        format!("export TERVIN_TEST_042_LOGIN={LOGIN_TOKEN}\n"),
    )
    .unwrap();

    let (url, seen) = mcp_stub();
    let path = agent_runtime::McpConfig::path();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(
        &path,
        json!({ "mcpServers": {
            "forge": { "type": "http", "url": url, "bearerTokenEnv": "TERVIN_TEST_176_TOKEN" },
            "locked": { "type": "http", "url": url, "bearerTokenEnv": "TERVIN_TEST_176_UNSET" },
            "files": { "command": "files-mcp", "args": ["--root", "/tmp"], "env": { "K": "V" } },
            "scf": { "command": "scf-mcp",
                     "envFrom": ["TERVIN_TEST_042_LOGIN", "TERVIN_TEST_042_UNSET"] },
        }})
        .to_string(),
    )
    .unwrap();

    let script = home.path().join("agent.py");
    std::fs::write(&script, AGENT).unwrap();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec![script.display().to_string()],
    )
    .with_arbiter(Arc::new(Allow));
    let config = LaunchConfig::new(ThreadId::new(), home.path().display().to_string())
        .with_prompt("use forge");
    let mut launched = tokio::time::timeout(TIMEOUT, runtime.launch(config))
        .await
        .expect("launch timed out")
        .expect("launch failed");

    let mut events = Vec::new();
    tokio::time::timeout(TIMEOUT, async {
        while let Some(event) = launched.events.recv().await {
            let done = matches!(
                event.payload,
                EventPayload::ThreadCompleted { .. } | EventPayload::ThreadFailed { .. }
            );
            events.push(event);
            if done {
                break;
            }
        }
    })
    .await
    .expect("the turn never ended");

    let said: String = events
        .iter()
        .filter_map(|e| match &e.payload {
            EventPayload::AgentMessage { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    assert!(said.contains("TOOLS=echo"), "the agent said: {said}");
    assert!(
        said.contains("CALLED=echo: hello"),
        "the agent said: {said}"
    );
    // Once: the server whose variable is unset was never handed over.
    assert_eq!(said.matches("TOOLS=").count(), 1, "the agent said: {said}");
    // The stdio entry reached the agent exactly as it did before HTTP existed.
    let stdio = |name: &str| -> Value {
        said.lines()
            .filter_map(|l| l.strip_prefix("STDIO="))
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .find(|server| server["name"] == name)
            .unwrap_or_else(|| panic!("no stdio server `{name}` reached the agent: {said}"))
    };
    assert_eq!(
        stdio("files"),
        json!({ "name": "files", "command": "files-mcp", "args": ["--root", "/tmp"],
                "env": [{ "name": "K", "value": "V" }] })
    );
    // a_server_with_env_from_reaches_the_acp_agent_as_one_stdio_server_with_the_value (042
    // T017), here rather than in acp_session.rs because it needs this binary's own HOME.
    assert_eq!(
        stdio("scf"),
        json!({ "name": "scf", "command": "scf-mcp", "args": [],
                "env": [{ "name": "TERVIN_TEST_042_LOGIN", "value": LOGIN_TOKEN }] })
    );
    assert_eq!(said.matches("\"name\": \"scf\"").count(), 1, "{said}");
    assert!(seen
        .lock()
        .unwrap()
        .iter()
        .all(|auth| auth == &format!("Bearer {TOKEN}")));

    let told: Vec<String> = launched
        .session
        .diagnostics()
        .into_iter()
        .map(|d| d.message)
        .collect();
    assert!(
        told.iter()
            .any(|m| m.contains("`locked`") && m.contains("`TERVIN_TEST_176_UNSET`")),
        "the person was not told which variable is missing: {told:?}"
    );
    assert!(
        told.iter()
            .any(|m| m.contains("`scf`") && m.contains("`TERVIN_TEST_042_UNSET`")),
        "the person was not told which envFrom variable is missing: {told:?}"
    );

    // The token went to the agent and nowhere Tervin records: not the Thread's events,
    // not its notes, not the session's metadata.
    // Less the fake agent's own `STDIO=` echo of what it was given.
    let tervins: Vec<_> = events
        .iter()
        .filter(|e| {
            !matches!(&e.payload, EventPayload::AgentMessage { text, .. } if text.starts_with("STDIO="))
        })
        .collect();
    let recorded = format!(
        "{}{told:?}{}",
        serde_json::to_string(&tervins).unwrap(),
        serde_json::to_string(&launched.session.session_metadata()).unwrap()
    );
    assert!(!recorded.contains(TOKEN), "the token was recorded");
    assert!(
        !recorded.contains(LOGIN_TOKEN),
        "the envFrom value was recorded"
    );
    assert!(recorded.contains("forge") && !recorded.contains("\"locked\""));
}
