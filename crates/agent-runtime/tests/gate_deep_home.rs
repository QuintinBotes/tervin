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

struct Refuses;

#[async_trait::async_trait]
impl PermissionArbiter for Refuses {
    async fn decide(&self, _: ArbiterRequest<'_>) -> ArbiterDecision {
        ArbiterDecision::Deny {
            reason: "no".into(),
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

    // The program was started with hook settings, whose socket is there and answers.
    let words = std::fs::read_to_string(&log).unwrap();
    let settings = words
        .lines()
        .skip_while(|word| *word != "--settings")
        .nth(1)
        .unwrap_or_else(|| panic!("no hook settings: {words}"));
    let folder = std::path::Path::new(settings).parent().unwrap();
    assert!(!folder.starts_with(&home), "{folder:?}");
    let mode = std::fs::metadata(folder).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o700);
    let socket = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .find(|path| path.extension().is_some_and(|e| e == "sock"))
        .expect("a socket");
    std::os::unix::net::UnixStream::connect(&socket).expect("a gate that listens");

    launched.session.shutdown().await.unwrap();
    drop(launched);
    let _ = std::fs::remove_dir_all(folder);
}
