//! A home folder too deep for a socket beside Tervin's data still gets a gate (#823).
//!
//! Alone in its file, because `HOME` belongs to the whole process.
#![cfg(unix)]

use std::os::unix::fs::PermissionsExt;
use std::sync::Arc;

use agent_runtime::claude::ClaudeCodeRuntime;
use agent_runtime::runtime::{
    AgentRuntime, ArbiterDecision, ArbiterRequest, LaunchConfig, PermissionArbiter,
};
use tervin_core::ThreadId;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

struct Refuses;

#[async_trait::async_trait]
impl PermissionArbiter for Refuses {
    async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Deny {
            reason: "not under this home".into(),
            role: None,
        }
    }
}

#[tokio::test]
async fn claude_code_is_gated_under_a_home_too_deep_for_a_socket() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("h".repeat(80));
    std::fs::create_dir_all(&home).unwrap();
    std::env::set_var("HOME", &home);
    std::env::remove_var("XDG_DATA_HOME");

    let program = dir.path().join("claude");
    let log = dir.path().join("log");
    std::fs::write(
        &program,
        "#!/bin/sh\ncase \"$*\" in *--version*) echo '2.1.318 (Claude Code)'; exit 0 ;; esac\n\
         for word in \"$@\"; do echo \"$word\" >> \"$FAKE_LOG\"; done\n\
         read line\n\
         id=$(printf '%s' \"$line\" | sed 's/.*\"request_id\":\"\\([^\"]*\\)\".*/\\1/')\n\
         printf '{\"type\":\"control_response\",\"response\":{\"subtype\":\"success\",\"request_id\":\"%s\"}}\\n' \"$id\"\n\
         cat > /dev/null\n",
    )
    .unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();

    let mut config = LaunchConfig::new(ThreadId::new(), dir.path().to_string_lossy());
    config.binary = Some(program.to_string_lossy().into_owned());
    config.env = vec![("FAKE_LOG".into(), log.to_string_lossy().into_owned())];
    let runtime = ClaudeCodeRuntime::new().with_arbiter(Arc::new(Refuses));
    let launched = runtime.launch(config).await.unwrap();

    // The program was started with hook settings that name a socket, and a call put to that
    // socket is refused.
    let words = std::fs::read_to_string(&log).unwrap();
    let settings = words
        .lines()
        .skip_while(|word| *word != "--settings")
        .nth(1)
        .unwrap_or_else(|| panic!("no hook settings: {words}"));
    let hooks: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(settings).unwrap()).unwrap();
    let socket = hooks["hooks"]["PreToolUse"][0]["hooks"][0]["args"][1]
        .as_str()
        .expect("a socket");
    let folder = std::path::Path::new(socket).parent().unwrap();
    assert!(!folder.starts_with(&home), "{folder:?}");
    let mode = std::fs::metadata(folder).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o700);

    let call = serde_json::json!({
        "hook_event_name": "PreToolUse",
        "tool_name": "Bash",
        "tool_input": { "command": "ls" },
        "cwd": "/tmp",
    });
    let mut stream = tokio::net::UnixStream::connect(socket).await.unwrap();
    stream
        .write_all(format!("{call}\n").as_bytes())
        .await
        .unwrap();
    let mut answer = String::new();
    BufReader::new(&mut stream)
        .read_line(&mut answer)
        .await
        .unwrap();
    assert!(
        answer.contains("deny") && answer.contains("not under this home"),
        "{answer}"
    );

    launched.session.shutdown().await.unwrap();
    drop(launched);
    // Only where it is empty: another process with this home would keep its own there.
    let _ = std::fs::remove_dir(folder);
}
