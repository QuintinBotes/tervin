//! The Muse adapter against the installed host, with the echo provider.
//!
//! Every host here runs under research R6's seatbelt profile, which denies every outbound
//! IP connection, with an environment of its own: an empty temporary `HOME`, `XDG_CONFIG_HOME`
//! and `XDG_DATA_HOME` (research R9), in an empty temporary workspace, with
//! `MUSE_NO_AUTO_UPDATE=1` and no variable of the person's, so no credential among them. So `cargo test` never runs an unrestricted Muse host and never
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
    // Proven before a host is started, rather than taken from the profile's text: a listener
    // on this machine answers a plain connection and does not answer one under the profile.
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port().to_string();
    let reaches = |sandboxed: bool| {
        let mut nc = std::process::Command::new("/usr/bin/env");
        if sandboxed {
            nc.args(["/usr/bin/sandbox-exec", "-p", NO_NETWORK]);
        }
        nc.args(["/usr/bin/nc", "-z", "-G", "5", "127.0.0.1", &port]);
        nc.output().unwrap().status.success()
    };
    assert!(reaches(false), "the listener answers without the seatbelt");
    assert!(!reaches(true), "the seatbelt let a connection out");
    let dir = tempfile::tempdir().unwrap();
    for sub in ["workspace", "home", "config", "data"] {
        std::fs::create_dir(dir.path().join(sub)).unwrap();
    }
    let root = dir.path().display();
    let run = format!(
        "/usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR=\"$TMPDIR\" \
         MUSE_NO_AUTO_UPDATE=1 HOME='{root}/home' XDG_CONFIG_HOME='{root}/config' \
         XDG_DATA_HOME='{root}/data' /usr/bin/sandbox-exec -p '{NO_NETWORK}' '{}'",
        muse.display()
    );
    let program = dir.path().join("muse");
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\n\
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
        .env(
            agent_runtime::muse::NO_AUTO_UPDATE.0,
            agent_runtime::muse::NO_AUTO_UPDATE.1,
        )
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

    // The same session, resumed on a host of its own: a launch comes back only once the real
    // host has answered that it asks (`session/setApprovalMode`, research R11).
    config.prompt = None;
    let id = metadata.resume_id.unwrap();
    let resumed = runtime.resume(&id, config).await.unwrap();
    assert_eq!(resumed.session.session_metadata().resume_id, Some(id));
    resumed.session.shutdown_and_wait().await.unwrap();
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

/// T029's premise, with no model turn: a project's own skill is loaded only by a host started
/// with `--trust-workspace`. On the echo provider, an empty configuration and no network, but
/// only under `TERVIN_LIVE_MUSE=1`, because that flag also starts a project's MCP servers and
/// nothing in Tervin passes it yet (`specs/003-muse-runtime/live-run.md`).
#[tokio::test]
async fn a_projects_skill_loads_only_on_a_host_started_to_trust_the_workspace() {
    if std::env::var("TERVIN_LIVE_MUSE").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_MUSE=1 to start a host that trusts its workspace");
        return;
    }
    let mut loaded = Vec::new();
    for trusted in [false, true] {
        let Some((dir, mut config)) = sandboxed_muse() else {
            return;
        };
        let skill = std::path::Path::new(&config.cwd).join(".agents/skills/tervin-probe");
        std::fs::create_dir_all(&skill).unwrap();
        std::fs::write(
            skill.join("SKILL.md"),
            "---\nname: tervin-probe\ndescription: A probe that does nothing.\n---\n\nNothing.\n",
        )
        .unwrap();
        if trusted {
            // Around the adapter, which passes the flag only on a person's answer and refuses it here.
            let inner = config.binary.take().unwrap();
            let outer = dir.path().join("muse-trusting");
            std::fs::write(
                &outer,
                format!("#!/bin/sh\nexec '{inner}' \"$@\" --trust-workspace\n"),
            )
            .unwrap();
            std::fs::set_permissions(&outer, std::fs::Permissions::from_mode(0o755)).unwrap();
            config.binary = Some(outer.to_str().unwrap().to_string());
        }
        let runtime = MuseRuntime::new().with_gating_profile(PROFILE);
        let launched = runtime.launch(config).await.unwrap();
        let skills = launched.session.session_metadata().slash_commands;
        // The session goes on after a refused list, whose empty answer would read as an absence.
        let notes = launched.session.diagnostics();
        assert!(
            !notes.iter().any(|n| n.message.starts_with("skill/list")),
            "the skills were not read: {notes:?}"
        );
        launched.session.shutdown_and_wait().await.unwrap();
        eprintln!("RECORD trusted {trusted}: skills {skills:?}");
        loaded.push(skills.iter().any(|s| s.ends_with("tervin-probe")));
    }
    assert_eq!(loaded, [false, true]);
}
