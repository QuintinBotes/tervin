//! The Muse adapter against the installed host, with the echo provider.
//!
//! Every host here runs under research R6's seatbelt profile, which denies every outbound
//! IP connection, on an empty temporary configuration (`XDG_CONFIG_HOME` and
//! `XDG_DATA_HOME`, research R9), in an empty temporary workspace, with
//! `MUSE_NO_AUTO_UPDATE=1`. So `cargo test` never runs an unrestricted Muse host and never
//! reads or writes the person's Muse configuration, rules, sessions or credentials. Each
//! test returns early, saying why, where `muse` or `sandbox-exec` is absent.
//!
//! No assertion reads `sandboxAvailability` from inside the seatbelt: a process already in
//! one cannot apply another, so the host's answer there is the probe's (research R6).

use agent_runtime::muse::MuseRuntime;
use agent_runtime::runtime::{AgentRuntime, LaunchConfig};
use std::os::unix::fs::PermissionsExt;
use std::time::Duration;
use tervin_core::{EventPayload, ThreadId, ThreadState};

/// An echo turn finished in under half a second on this machine (research R9); this is
/// the budget for a host start and one turn on a loaded one.
const TIMEOUT: Duration = Duration::from_secs(60);

/// Denies every outbound IP connection, as research R6 checked against `curl`.
const NO_NETWORK: &str = "(version 1)(allow default)(deny network-outbound (remote ip))";

/// A profile a fresh host admits (research R9). Named so the session is explicit, as every
/// launch is; whether it is the one that gates is T002's question, and this file asks none.
const PROFILE: &str = ":read-only";

/// A `muse` that runs the installed one inside the seatbelt with the echo provider after
/// the adapter's own `serve`, and the launch that uses it on an empty configuration. `None`, with the reason printed, where either is absent.
fn sandboxed_muse() -> Option<(tempfile::TempDir, LaunchConfig)> {
    let located = tervin_core::binaries::locate("muse");
    let Some(muse) = located.path() else {
        eprintln!("skipped: `muse` was not found: {located:?}");
        return None;
    };
    if !std::path::Path::new("/usr/bin/sandbox-exec").exists() {
        eprintln!(
            "skipped: /usr/bin/sandbox-exec is absent, and no Muse host runs here without it"
        );
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let program = dir.path().join("muse");
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '{NO_NETWORK}' '{}' \"$@\" --provider echo\n",
            muse.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    for sub in ["workspace", "config", "data"] {
        std::fs::create_dir(dir.path().join(sub)).unwrap();
    }
    let workspace = dir.path().join("workspace");
    let mut config = LaunchConfig::new(ThreadId::new(), workspace.to_str().unwrap());
    config.binary = Some(program.to_str().unwrap().to_string());
    config.env = vec![
        (
            "XDG_CONFIG_HOME".into(),
            dir.path().join("config").to_str().unwrap().into(),
        ),
        (
            "XDG_DATA_HOME".into(),
            dir.path().join("data").to_str().unwrap().into(),
        ),
    ];
    Some((dir, config))
}

#[tokio::test]
async fn an_echo_turn_streams_an_agent_message_and_ends_idle() {
    let Some((_dir, mut config)) = sandboxed_muse() else {
        return;
    };
    config.prompt = Some("hello from tervin".into());
    let mut launched = MuseRuntime::new()
        .with_gating_profile(PROFILE)
        .launch(config)
        .await
        .unwrap();
    let mut said = Vec::new();
    let deadline = tokio::time::Instant::now() + TIMEOUT;
    let mut idle = false;
    while let Ok(Some(event)) = tokio::time::timeout_at(deadline, launched.events.recv()).await {
        match &event.payload {
            EventPayload::AgentMessage { text, .. } => said.push(text.clone()),
            EventPayload::ThreadState {
                state: ThreadState::Idle,
            } => {
                idle = true;
                break;
            }
            EventPayload::ThreadFailed { reason, .. } => panic!("the echo turn failed: {reason}"),
            _ => {}
        }
    }
    assert!(idle, "the turn never ended");
    assert_eq!(said, ["echo: hello from tervin"]);
    let metadata = launched.session.session_metadata();
    assert!(
        metadata.resume_id.is_some(),
        "the session id is the resume handle"
    );
    assert_eq!(metadata.runtime_version.as_deref(), Some("1.4.20"));
    launched.session.shutdown_and_wait().await.unwrap();
}
