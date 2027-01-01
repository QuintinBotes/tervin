//! A separate test binary because `McpConfig::path` reads the process-wide `HOME`.

use agent_runtime::mcp::OfferedServer;
use agent_runtime::{AcpRuntime, AgentRuntime, LaunchConfig, McpConfig};
use serde_json::{json, Value};
use std::path::Path;
use tervin_core::{events::Severity, ThreadId};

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
async fn an_mcp_offer_reaches_the_acp_session_and_thread_unless_mcp_json_has_the_name() {
    let Some(python) = ["/usr/bin/python3", "/opt/homebrew/bin/python3"]
        .into_iter()
        .find(|p| Path::new(p).is_file())
    else {
        return;
    };
    let home = tempfile::tempdir().unwrap();
    std::env::set_var("HOME", home.path());
    std::env::remove_var("XDG_CONFIG_HOME");
    let path = McpConfig::path();
    assert!(path.starts_with(home.path()));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let file = r#"{"mcpServers":{"files":{"command":"files-mcp"}}}"#;
    std::fs::write(&path, file).unwrap();
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent",
        python,
        vec!["-c".into(), AGENT.into()],
    );

    for name in ["proofmesh", "files"] {
        let server = OfferedServer::new(name, "/opt/Proof Mesh/bin", vec!["mcp".into()]).unwrap();
        let mut expected = vec![json!({"name":"files","command":"files-mcp","args":[],"env":[]})];
        if name != "files" {
            expected.push(server.acp_entry());
        }
        // A name mcp.json already holds is not offered: the preview could not show what wins.
        assert_eq!(
            runtime.mcp_offer(&server),
            (name != "files").then(|| format!("mcpServers in session/new: {}", server.acp_entry()))
        );
        let mut config = LaunchConfig::new(ThreadId::new(), home.path().display().to_string());
        config.offered_mcp = Some(server);
        let session = runtime.launch(config).await.unwrap().session;
        let received = std::fs::read(home.path().join("received.json")).unwrap();
        assert_eq!(
            serde_json::from_slice::<Vec<Value>>(&received).unwrap(),
            expected
        );
        let states = session.session_metadata().mcp_servers;
        assert_eq!(states.len(), expected.len());
        for (state, entry) in states.iter().zip(&expected) {
            assert_eq!(state.name, entry["name"]);
            assert!(state.status.contains("declared"));
        }
        let warned = session.diagnostics().iter().any(|d| {
            d.severity == Severity::Warning
                && d.message.contains("mcp.json")
                && d.message.contains(name)
        });
        assert_eq!(warned, name == "files");
        session.shutdown_and_wait().await.unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), file);
    }

    // What the project has switched off is not in what Tervin sends, and the offer still is (#1070).
    let server = OfferedServer::new("proofmesh", "/opt/p", vec![]).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), home.path().display().to_string());
    config.leave_out = Some(agent_runtime::LeaveOut {
        servers: agent_runtime::Servers::AllBut(vec![]),
        ..Default::default()
    });
    config.offered_mcp = Some(server.clone());
    let session = runtime.launch(config).await.unwrap().session;
    let received = std::fs::read(home.path().join("received.json")).unwrap();
    assert_eq!(
        serde_json::from_slice::<Vec<Value>>(&received).unwrap(),
        [server.acp_entry()]
    );
    session.shutdown_and_wait().await.unwrap();
}
