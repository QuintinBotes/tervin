//! Spec 021 T032: Unknot's MCP server, named in `mcp.json`, reaches an ACP host's `session/new`
//! as written. A binary of its own for `acp_mcp_offer.rs`'s reason: `McpConfig::path` reads the
//! process-wide `HOME`.
//!
//! `mcp.rs` already forwards every stdio server, so this passed on its first run; it holds the
//! forwarding for the one server spec 021 names, with its arguments and environment intact.

use agent_runtime::{AcpRuntime, AgentRuntime, LaunchConfig, McpConfig};
use serde_json::{json, Value};
use std::path::Path;
use tervin_core::{binaries, ThreadId};

const AGENT: &str = r#"
import json, sys

for line in sys.stdin:
    msg = json.loads(line)
    if msg.get("method") == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}
    elif msg.get("method") == "session/new":
        with open("received.json", "w") as log:
            json.dump(msg["params"]["mcpServers"], log)
        result = {"sessionId": "s1"}
    else:
        continue
    print(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result}), flush=True)
"#;

#[tokio::test]
async fn an_mcp_json_naming_unknot_mcp_reaches_session_new_with_args_and_env_intact() {
    let Some(python) = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
    else {
        return;
    };
    let Some(unknot_mcp) = binaries::locate("unknot-mcp").path().map(Path::to_path_buf) else {
        eprintln!("skipped: unknot-mcp does not resolve");
        return;
    };
    let home = tempfile::tempdir().unwrap();
    std::env::set_var("HOME", home.path());
    std::env::remove_var("XDG_CONFIG_HOME");
    let path = McpConfig::path();
    assert!(path.starts_with(home.path()));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let file = json!({"mcpServers": {"unknot": {
        "command": unknot_mcp,
        "args": ["--stdio"],
        "env": {"CLAUDE_PROJECT_DIR": "/projects/mapped"},
    }}});
    std::fs::write(&path, file.to_string()).unwrap();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec!["-c".into(), AGENT.into()],
    );
    let config = LaunchConfig::new(ThreadId::new(), home.path().display().to_string());
    let session = runtime.launch(config).await.unwrap().session;
    let received: Vec<Value> =
        serde_json::from_slice(&std::fs::read(home.path().join("received.json")).unwrap()).unwrap();
    assert_eq!(
        received,
        [json!({
            "name": "unknot",
            "command": unknot_mcp,
            "args": ["--stdio"],
            "env": [{"name": "CLAUDE_PROJECT_DIR", "value": "/projects/mapped"}],
        })]
    );
    session.shutdown_and_wait().await.unwrap();
}
