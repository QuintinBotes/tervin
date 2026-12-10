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
use agent_runtime::runtime::{AgentRuntime, LaunchConfig, RuntimeError};
use std::os::unix::fs::PermissionsExt;
use std::time::Duration;
use tervin_core::{EventPayload, ThreadId, ThreadState};

/// An echo turn finished in under half a second on this machine (research R9); this is
/// the budget for a host start and one turn on a loaded one.
const TIMEOUT: Duration = Duration::from_secs(60);

/// Starts of the host allowed when a start runs out of the adapter's own budget.
///
/// The installed host is one Mach-O of several hundred megabytes, and it answers in under a
/// second here. Under load it has failed the adapter's 10 s model read and its 30 s
/// `session/start`. That is the clock's answer, not the host's. The likeliest cost is paging
/// the binary in, which a second start does not pay again; that was not reproduced here.
/// Any other error fails at once.
const TRIES: usize = 3;

/// Denies every outbound IP connection, as research R6 checked against `curl`.
const NO_NETWORK: &str = "(version 1)(allow default)(deny network-outbound (remote ip))";

/// A profile a fresh host admits (research R9). Named so the session is explicit, as every
/// launch is; whether it is the one that gates is T002's question, and this file asks none.
const PROFILE: &str = ":read-only";

/// A `muse` that runs the installed one inside the seatbelt, on an empty configuration,
/// with the echo provider after the adapter's own `serve` unless the caller named one,
/// and a launch in an empty workspace. `None`, with the reason printed, where either the
/// host or the seatbelt is absent.
///
/// The configuration is set by the wrapper rather than by the launch's environment, so
/// the model read, which takes no launch environment, is held to it too.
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
    for sub in ["workspace", "config", "data"] {
        std::fs::create_dir(dir.path().join(sub)).unwrap();
    }
    let root = dir.path().display();
    let run = format!(
        "/usr/bin/sandbox-exec -p '{NO_NETWORK}' '{}'",
        muse.display()
    );
    let program = dir.path().join("muse");
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\nexport XDG_CONFIG_HOME='{root}/config' XDG_DATA_HOME='{root}/data'\n\
             case \" $* \" in *\" --provider \"*) exec {run} \"$@\" ;; esac\n\
             exec {run} \"$@\" --provider echo\n"
        ),
    )
    .unwrap();
    std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
    let workspace = dir.path().join("workspace");
    let mut config = LaunchConfig::new(ThreadId::new(), workspace.to_str().unwrap());
    config.binary = Some(program.to_str().unwrap().to_string());
    Some((dir, config))
}

#[tokio::test]
async fn an_echo_turn_streams_an_agent_message_and_ends_idle() {
    let Some((_dir, mut config)) = sandboxed_muse() else {
        return;
    };
    config.prompt = Some("hello from tervin".into());
    let runtime = MuseRuntime::new().with_gating_profile(PROFILE);
    let mut launched = runtime.launch(config.clone()).await;
    for _ in 1..TRIES {
        match &launched {
            Err(RuntimeError::Protocol(e)) if e.contains("was not answered within") => {
                launched = runtime.launch(config.clone()).await;
            }
            _ => break,
        }
    }
    let mut launched = launched.unwrap();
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
    // What the installed binary prints, not a literal: the claim is that the session reports
    // the host that is running, and a pinned number failed on the first upgrade of it.
    let muse = tervin_core::binaries::locate("muse");
    let printed = std::process::Command::new(muse.path().unwrap())
        .arg("--version")
        .output()
        .unwrap();
    let installed = agent_runtime::muse::parse_version(&String::from_utf8_lossy(&printed.stdout))
        .expect("`muse --version` prints Muse Code's version line");
    assert_eq!(
        metadata.runtime_version.as_deref(),
        Some(installed.version.as_str())
    );
    // The installed host's own skills, as `skill/list` named them (research R9).
    assert!(!metadata.slash_commands.is_empty(), "{metadata:?}");
    launched.session.shutdown_and_wait().await.unwrap();
}

#[tokio::test]
async fn read_models_finishes_against_the_installed_host() {
    let Some((_dir, config)) = sandboxed_muse() else {
        return;
    };
    let runtime = MuseRuntime::new().with_binary(config.binary.clone().unwrap());
    assert!(
        runtime.launch_options().models.is_empty(),
        "nothing read before the press"
    );
    let mut read = runtime.read_models().await;
    for _ in 1..TRIES {
        match &read {
            Err(e) if e.contains("did not finish within") => read = runtime.read_models().await,
            _ => break,
        }
    }
    read.unwrap();
    // On an empty configuration the host answers its bundled catalogue, which is empty
    // (research R10), so what this shows is that the read finishes against the real host.
    assert!(runtime.launch_options().models.is_empty());
}
