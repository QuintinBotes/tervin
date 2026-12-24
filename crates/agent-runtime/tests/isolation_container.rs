//! A real container on a real docker, or nothing.
//!
//! Each test returns early, naming what was absent, when docker does not resolve, the
//! daemon does not answer, or an image is not in the local store. Nothing here pulls:
//! the images are fetched by a person, with `docker pull alpine:3.20.3` and
//! `docker pull hello-world:linux`. Every container is named `tervin-test-…`, started
//! with `--rm`, and removed by name when the test ends, pass or fail.

mod isolation_support;

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use agent_runtime::isolation::{self, Plan};
use agent_runtime::runtime::LaunchConfig;
use isolation_support::{docker_with, scratch, Bounded, BuiltImage, Container};
use tervin_core::{CapabilityLevel, Isolation, ThreadId};

const ALPINE: &str = "alpine:3.20.3";
/// An official image that holds one static binary and no shell.
const NO_SHELL: &str = "hello-world:linux";

#[test]
fn a_container_cannot_write_outside_its_mount_and_holds_no_capabilities() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let (_parent, parent) = scratch();
    let worktree = parent.join("worktree");
    std::fs::create_dir(&worktree).unwrap();
    let container = Container::named(&docker, "contain");

    let mut plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image,
        "/bin/sh",
        &worktree,
    )
    .unwrap();
    plan.name = Some(container.name.clone());

    let mut config = LaunchConfig::new(ThreadId::new(), worktree.to_string_lossy());
    config.env = vec![("GIT_AUTHOR_NAME".into(), "Ada Lovelace".into())];
    config.extra_args = vec![
        "-c".into(),
        format!(
            "echo a > inside && echo b > /outside; echo c > {}/sibling; \
             grep CapEff /proc/1/status; echo \"author=$GIT_AUTHOR_NAME\"; exit 7",
            parent.display()
        ),
    ];
    let wrapped = isolation::wrap(config, &plan);

    let argv = &wrapped.extra_args;
    assert!(argv
        .windows(2)
        .any(|w| w[0] == "-e" && w[1] == "GIT_AUTHOR_NAME"));
    assert!(!argv.iter().any(|a| a.contains("Ada")), "{argv:?}");

    let output = Command::new(wrapped.binary.as_deref().unwrap())
        .args(argv)
        .envs(
            wrapped
                .env
                .iter()
                .filter(|(_, v)| !v.is_empty())
                .map(|(k, v)| (k, v)),
        )
        .bounded_output()
        .expect("the docker client starts");
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    assert_eq!(output.status.code(), Some(7), "{stdout}\n{stderr}");
    assert_eq!(
        std::fs::read_to_string(worktree.join("inside")).unwrap(),
        "a\n"
    );
    assert!(!Path::new("/outside").exists());
    assert!(
        stderr.contains("/outside"),
        "the write was refused: {stderr}"
    );
    assert!(
        !parent.join("sibling").exists(),
        "a write beside the mount reached the host"
    );
    let caps = stdout
        .lines()
        .find_map(|l| l.strip_prefix("CapEff:"))
        .expect("CapEff was read")
        .trim();
    assert!(!caps.is_empty() && caps.chars().all(|c| c == '0'), "{caps}");
    assert!(
        stdout.contains("author=Ada Lovelace"),
        "the client forwarded the named variable: {stdout}"
    );
}

#[test]
fn observing_a_tier_reports_supported_only_when_every_check_held() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let (_dir, scratch_dir) = scratch();
    let mut plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image,
        "claude",
        &scratch_dir,
    )
    .unwrap();
    assert_eq!(
        isolation::observe(&plan, &scratch_dir, deadline()).level,
        CapabilityLevel::Supported
    );
    assert!(
        std::fs::read_dir(&scratch_dir).unwrap().next().is_none(),
        "the observation cleans up the file it wrote"
    );

    let Some((_, no_shell)) = docker_with(NO_SHELL) else {
        return;
    };
    plan.image = no_shell;
    let CapabilityLevel::Partial { note } =
        isolation::observe(&plan, &scratch_dir, deadline()).level
    else {
        panic!("an image the check cannot run in is never supported");
    };
    assert!(note.contains(NO_SHELL), "{note}");
}

/// The probe as a check runs it, with docker found through the login shell.
fn probe_of(tag: &str, agent: &str) -> isolation::Probe {
    isolation::probe_with(
        tervin_core::binaries::locate("docker"),
        &|name| std::env::var_os(name),
        Some(tag),
        Some(agent),
        Instant::now() + isolation::CHECK_DEADLINE,
    )
}

/// The example Dockerfile builds, and the label Settings' build line puts on an image is read
/// back from it, and only when it holds a digest.
#[test]
fn the_example_dockerfile_builds_and_the_build_lines_label_is_read_back() {
    // The image the example is built from.
    let Some((docker, _)) = docker_with("alpine:3.20") else {
        return;
    };
    let (_dir, context) = scratch();
    std::fs::write(
        context.join("Dockerfile"),
        include_str!("../../../docs/isolation/Dockerfile.example"),
    )
    .unwrap();
    let digest = "0123456789abcdef".repeat(4);
    for (value, read) in [(digest.as_str(), Some(digest.clone())), ("approved", None)] {
        let label = format!("{}={value}", isolation::DOCKERFILE_LABEL);
        // Docker and the base image are here, so a build that fails is the example's fault.
        let built = BuiltImage::of(&docker, "example", &context, &["--label", label.as_str()])
            .expect("the example Dockerfile builds");
        let probe = isolation::probe_with(
            tervin_core::binaries::locate("docker"),
            &|name| std::env::var_os(name),
            Some(&built.tag),
            None,
            Instant::now() + isolation::CHECK_DEADLINE,
        );
        assert_eq!(probe.image.as_ref(), Some(&built.image));
        assert_eq!(probe.dockerfile_label, read, "{value}");
    }
}

/// #283: a docker command that never answers fails the test that ran it, by name, instead
/// of holding the workspace run until someone kills it.
#[test]
fn a_command_that_never_answers_fails_by_name_instead_of_holding_the_run() {
    let started = Instant::now();
    let error = isolation_support::output_within(
        Command::new("sleep").arg("30"),
        Duration::from_millis(200),
    )
    .expect_err("a command still running at its bound returned its output");
    assert_eq!(error.kind(), std::io::ErrorKind::TimedOut);
    assert!(error.to_string().contains("sleep"), "{error}");
    assert!(
        started.elapsed() < Duration::from_secs(10),
        "held the run for {:?}",
        started.elapsed()
    );
}

/// A probe call's whole allowance: the run's thirty seconds and the removal's ten.
fn deadline() -> Instant {
    Instant::now() + Duration::from_secs(30) + isolation::REMOVE_LIMIT
}

/// An agent that prints its version and nothing else.
const PRINTS_ITS_VERSION: (&str, &str) = ("tervin-agent", "echo 'tervin-agent 1.0'");

#[test]
fn an_image_entrypoint_never_runs_in_a_version_read_an_observation_or_a_launch() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    let Some(built) = BuiltImage::new(
        &docker,
        "entrypoint",
        &[PRINTS_ITS_VERSION],
        Some(r#"["sh","-c","echo fake-version; sleep 120"]"#),
    ) else {
        return;
    };
    let probe = probe_of(&built.tag, "tervin-agent");
    assert_eq!(probe.agent_in_image.as_deref(), Some("tervin-agent 1.0"));

    let (_dir, scratch_dir) = scratch();
    let plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        built.image.clone(),
        "tervin-agent",
        &scratch_dir,
    )
    .unwrap();
    assert_eq!(
        isolation::observe(&plan, &scratch_dir, deadline()).level,
        CapabilityLevel::Supported
    );

    let mut config = LaunchConfig::new(ThreadId::new(), scratch_dir.to_string_lossy());
    config.extra_args = vec!["--version".into()];
    let wrapped = isolation::wrap(config, &plan);
    let launched = Command::new(&docker.path)
        .args(&wrapped.extra_args)
        .stdin(Stdio::null())
        .bounded_output()
        .expect("the docker client starts");
    assert_eq!(
        String::from_utf8_lossy(&launched.stdout).trim(),
        "tervin-agent 1.0",
        "{}",
        String::from_utf8_lossy(&launched.stderr)
    );
    assert_eq!(built.containers(), Vec::<String>::new());
}

#[test]
fn the_version_read_runs_under_the_launchs_hardening() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    let Some(built) = BuiltImage::new(
        &docker,
        "hardening",
        &[("tervin-agent", "echo x > /probe && echo 'tervin-agent 1.0'")],
        None,
    ) else {
        return;
    };
    let probe = probe_of(&built.tag, "tervin-agent");
    assert_eq!(
        probe.agent_in_image, None,
        "an agent wrote the image's root filesystem while its version was read"
    );
}

#[test]
fn a_version_read_or_observation_past_its_deadline_leaves_no_container() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    // Both the agent and the `sh` the observation runs sleep past the deadline.
    let Some(built) = BuiltImage::new(
        &docker,
        "deadline",
        &[("tervin-agent", "exec sleep 60"), ("sh", "exec sleep 60")],
        None,
    ) else {
        return;
    };
    let (_dir, scratch_dir) = scratch();
    let plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        built.image.clone(),
        "tervin-agent",
        &scratch_dir,
    )
    .unwrap();
    let short = || Instant::now() + isolation::REMOVE_LIMIT + Duration::from_secs(4);

    let started = Instant::now();
    assert_eq!(isolation::read_version(&plan, short()), None);
    assert!(started.elapsed() < isolation::REMOVE_LIMIT + Duration::from_secs(6));
    assert_eq!(built.containers(), Vec::<String>::new());

    let started = Instant::now();
    let level = isolation::observe(&plan, &scratch_dir, short()).level;
    assert!(
        matches!(level, CapabilityLevel::Partial { .. }),
        "{level:?}"
    );
    assert!(started.elapsed() < isolation::REMOVE_LIMIT + Duration::from_secs(6));
    assert_eq!(built.containers(), Vec::<String>::new());
}

#[test]
fn a_path_with_a_colon_is_mounted_where_the_plan_says() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let (_dir, parent) = scratch();
    let worktree = parent.join("a:b");
    std::fs::create_dir(&worktree).unwrap();
    let plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image,
        "/bin/sh",
        &worktree,
    )
    .unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), worktree.to_string_lossy());
    config.extra_args = vec!["-c".into(), "echo here > marker && pwd".into()];
    let wrapped = isolation::wrap(config, &plan);
    let output = Command::new(&docker.path)
        .args(&wrapped.extra_args)
        .stdin(Stdio::null())
        .bounded_output()
        .expect("the docker client starts");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(
        String::from_utf8_lossy(&output.stdout).trim(),
        worktree.to_string_lossy()
    );
    assert_eq!(
        std::fs::read_to_string(worktree.join("marker")).unwrap(),
        "here\n"
    );
}

#[test]
fn an_observation_carries_when_it_was_taken_and_on_which_daemon() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let (_dir, scratch_dir) = scratch();
    let plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image.clone(),
        "tervin-agent",
        &scratch_dir,
    )
    .unwrap();
    let before = tervin_core::now();
    let observation = isolation::observe(&plan, &scratch_dir, deadline());
    let after = tervin_core::now();
    assert_eq!(observation.level, CapabilityLevel::Supported);
    assert!(
        before <= observation.observed_at && observation.observed_at <= after,
        "{observation:?}"
    );
    // A container run takes time: the moment is when the check returned, not when asked.
    assert!(observation.observed_at - before > jiff::SignedDuration::from_millis(50));
    assert_eq!(observation.check, "observe");
    assert_eq!(observation.tier, Isolation::Container);
    assert_eq!(observation.image_id, image.digest);
    assert_eq!(observation.agent, "tervin-agent");
    assert_eq!(observation.destination, docker.destination);
}

#[test]
fn observe_reports_partial_when_the_write_reaches_the_host_owned_by_another_uid() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let (_dir, scratch_dir) = scratch();
    let mut plan =
        Plan::for_worktree(Isolation::Container, docker, image, "claude", &scratch_dir).unwrap();
    // Another uid inside the container. Where the host keeps the writer's uid, the file is
    // owned by it; where the VM's file sharing maps every write to the person (OrbStack),
    // it is owned by the person. Either way it is not the plan's uid, which this is.
    plan.uid = 4242;
    plan.gid = 4242;
    let CapabilityLevel::Partial { note } =
        isolation::observe(&plan, &scratch_dir, deadline()).level
    else {
        panic!("a write owned by someone other than the plan's uid was called supported");
    };
    if note.contains("did not reach the host") {
        eprintln!("skipped: uid 4242 could not write the mount here, so ownership was not reached");
        return;
    }
    assert!(
        note.contains("owned by") && note.contains("not 4242:4242"),
        "{note}"
    );
}

#[test]
fn a_daemon_that_changed_behind_the_socket_refuses_the_launch_and_leaves_removal_unconfirmed() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    // No second daemon can be put behind this socket from a test. What stands for it is
    // the comparison itself: a destination naming another `ID` against the real daemon.
    eprintln!("note: a second daemon was not arranged; the ID comparison is what ran");
    let mut moved = docker.clone();
    moved.destination.daemon_id = "another-daemon".into();
    let refused = isolation::check_destination(&moved, deadline()).unwrap_err();
    assert!(
        refused.contains("not the one the preview named"),
        "{refused}"
    );
    let unconfirmed = isolation::remove(&moved, "tervin-launch-x", deadline()).unwrap_err();
    assert!(
        unconfirmed.contains("not the one the launch used"),
        "{unconfirmed}"
    );
    assert_eq!(isolation::check_destination(&docker, deadline()), Ok(()));
}

#[test]
fn docker_reports_the_endpoint_each_single_selector_names() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    let current = &docker.destination.socket;
    let ask = |host: Option<&str>, context: Option<&str>| {
        let (host, context) = (host.map(String::from), context.map(String::from));
        isolation::resolve_endpoint(
            &docker.path,
            &move |name| match name {
                "DOCKER_HOST" => host.clone().map(Into::into),
                "DOCKER_CONTEXT" => context.clone().map(Into::into),
                _ => None,
            },
            deadline(),
        )
    };
    // Neither: the current context's endpoint, which is what the probe pinned.
    assert_eq!(ask(None, None).as_ref(), Ok(current));
    // DOCKER_HOST alone: its socket.
    assert_eq!(ask(Some(current), None).as_ref(), Ok(current));
    // DOCKER_CONTEXT=default alone: docker's built-in default, accepted only if present.
    match ask(None, Some("default")) {
        Ok(endpoint) => assert_eq!(endpoint, "unix:///var/run/docker.sock"),
        Err(why) => assert!(why.contains("/var/run/docker.sock"), "{why}"),
    }
    eprintln!(
        "observed: neither gave {current}; DOCKER_CONTEXT=default gave {:?}",
        ask(None, Some("default"))
    );
}

/// A real child standing in for a docker client, with a reaper like an adapter's: it
/// stops on the sender and publishes once `wait` returned.
type Reaped = tokio::sync::watch::Receiver<Option<Result<(), String>>>;

fn stand_in_client() -> (u32, tokio::sync::oneshot::Sender<()>, Reaped) {
    let mut child = tokio::process::Command::new("/bin/sleep")
        .arg("30")
        .kill_on_drop(true)
        .spawn()
        .expect("sleep starts");
    let pid = child.id().expect("a pid");
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let (reaped_tx, reaped) = tokio::sync::watch::channel(None);
    tokio::spawn(async move {
        tokio::select! {
            _ = child.wait() => {}
            _ = stopped => { let _ = child.kill().await; }
        }
        let _ = child.wait().await;
        let _ = reaped_tx.send(Some(Ok(())));
    });
    (pid, stop, reaped)
}

#[tokio::test(flavor = "multi_thread")]
async fn arming_a_launch_guard_records_the_clients_identity_before_it_returns() {
    use isolation::{ContainerIdentity, ContainerRecord, KernelRead};
    let (_dir, dir) = scratch();
    let records = dir.join("containers");
    let record = isolation::record_path(&records, "task_1", "thr_1");
    let written = ContainerRecord {
        container: "tervin-launch-thr_1".into(),
        docker: "/usr/local/bin/docker".into(),
        socket: "unix:///nowhere.sock".into(),
        daemon_id: "daemon-a".into(),
        task: "task_1".into(),
        thread: "thr_1".into(),
        worktree: dir.clone(),
        branch: "task/t-1".into(),
        port: None,
        owner_pid: std::process::id(),
        written_at: tervin_core::now(),
        outcome: None,
        error_code: None,
        cleaned_at: None,
        client: None,
        handed_from: None,
    };
    isolation::write_record(&record, &written).unwrap();
    let identity = |record: &Path| ContainerIdentity {
        name: "tervin-launch-thr_1".into(),
        thread: ThreadId::from_external("thr_1"),
        docker: isolation::Docker {
            path: "/usr/local/bin/docker".into(),
            destination: isolation::Destination {
                socket: "unix:///nowhere.sock".into(),
                daemon_id: "daemon-a".into(),
            },
        },
        record: record.to_path_buf(),
    };

    let (pid, stop, reaped) = stand_in_client();
    let guard = isolation::LaunchGuard::arm(identity(&record), Some(pid), stop, reaped)
        .await
        .expect("armed");
    let KernelRead::Running(kernel) = isolation::read_process(pid) else {
        panic!("the stand-in client is not running");
    };
    let held = isolation::read_record(&record)
        .unwrap()
        .client
        .expect("a client table");
    assert_eq!(held, kernel);
    assert_eq!(held.path, "/bin/sleep");
    let _ = guard.hand_over().map(|stop| stop.send(()));

    // With the record impossible to replace, arming fails, and the client is stopped and
    // reaped before it returns. The writer makes its directory 0700 again whatever mode it
    // finds, so the file is made immutable instead (`chflags uchg`, its owner's flag).
    let flag = |flag: &str| {
        assert!(Command::new("chflags")
            .arg(flag)
            .arg(&record)
            .status()
            .unwrap()
            .success());
    };
    flag("uchg");
    let (pid, stop, reaped) = stand_in_client();
    let watch = reaped.clone();
    let refused = isolation::LaunchGuard::arm(identity(&record), Some(pid), stop, reaped).await;
    flag("nouchg");
    let error = refused
        .err()
        .expect("arming without a writable record failed");
    assert!(
        error.to_string().contains("could not be recorded"),
        "{error}"
    );
    assert_eq!(*watch.borrow(), Some(Ok(())), "the client was not reaped");
    assert!(matches!(
        isolation::read_process(pid),
        KernelRead::NoSuchProcess | KernelRead::Zombie
    ));
}

// ------------------------------------------------- a launch's container and its end (T050)

const PYTHON_IMAGE: &str = "python:3.12-alpine";

/// An ACP peer that answers the handshake and then outlives its stdin: at EOF it sleeps,
/// as a process that ignores stdin does, so only a removal ends its container.
const STUBBORN_PEER: &str = r#"
import json, sys, time
def send(obj):
    sys.stdout.write(json.dumps(obj) + "\n"); sys.stdout.flush()
while True:
    line = sys.stdin.readline()
    if not line:
        time.sleep(600)
    if not line.strip():
        continue
    msg = json.loads(line)
    if msg.get("method") == "initialize":
        send({"jsonrpc": "2.0", "id": msg["id"], "result": {
            "protocolVersion": 1, "agentCapabilities": {}, "authMethods": []}})
    elif msg.get("method") == "session/new":
        send({"jsonrpc": "2.0", "id": msg["id"], "result": {"sessionId": "s1"}})
"#;

/// A peer that never answers `initialize` and ignores stdin.
const SILENT_PEER: &str = "import time\ntime.sleep(600)\n";

/// A container launch of `script` as an ACP agent, its record written, and the identity
/// its reaper removes through `removal_socket`.
async fn container_acp_launch(
    worktree: &Path,
    script: &str,
    removal_socket: Option<&str>,
) -> Option<(
    isolation::Docker,
    isolation::ContainerIdentity,
    agent_runtime::runtime::Result<agent_runtime::runtime::LaunchedSession>,
)> {
    container_acp_launch_of(worktree, script, removal_socket, None).await
}

/// [`container_acp_launch`], from `image` in place of the local Python image when given.
async fn container_acp_launch_of(
    worktree: &Path,
    script: &str,
    removal_socket: Option<&str>,
    image: Option<isolation::Image>,
) -> Option<(
    isolation::Docker,
    isolation::ContainerIdentity,
    agent_runtime::runtime::Result<agent_runtime::runtime::LaunchedSession>,
)> {
    use agent_runtime::acp::AcpRuntime;
    use agent_runtime::runtime::AgentRuntime;
    let (docker, local) = docker_with(PYTHON_IMAGE)?;
    let image = image.unwrap_or(local);
    std::fs::write(worktree.join("peer.py"), script).unwrap();
    let thread = ThreadId::new();
    let plan = Plan::for_worktree(
        Isolation::Container,
        docker.clone(),
        image,
        "python3",
        worktree,
    )
    .unwrap()
    .named("launch", thread.as_str());
    let record = isolation::record_path(&worktree.join(".records"), "task_1", thread.as_str());
    isolation::write_record(
        &record,
        &isolation::ContainerRecord {
            container: plan.name.clone().unwrap(),
            docker: docker.path.clone(),
            socket: docker.destination.socket.clone(),
            daemon_id: docker.destination.daemon_id.clone(),
            task: "task_1".into(),
            thread: thread.as_str().into(),
            worktree: worktree.to_path_buf(),
            branch: "task/t-1".into(),
            port: None,
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        },
    )
    .unwrap();
    let mut removal = docker.clone();
    if let Some(socket) = removal_socket {
        removal.destination.socket = socket.into();
    }
    let identity = isolation::ContainerIdentity {
        name: plan.name.clone().unwrap(),
        thread: thread.clone(),
        docker: removal,
        record,
    };
    let runtime = AcpRuntime::custom(
        "test-acp",
        "Test ACP agent in a container",
        "python3",
        vec![worktree.join("peer.py").display().to_string()],
    );
    let mut config = isolation::wrap(LaunchConfig::new(thread, worktree.to_string_lossy()), &plan);
    config.container = Some(identity.clone());
    let launched = runtime.launch(config).await;
    Some((docker, identity, launched))
}

/// Whether docker lists a container by exactly this name.
fn listed(docker: &isolation::Docker, name: &str) -> bool {
    let out = docker
        .command()
        .args([
            "container",
            "ls",
            "-a",
            "--format",
            "{{.Names}}",
            "--filter",
        ])
        .arg(format!("name=^/{name}$"))
        .bounded_output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .any(|l| l == name)
}

#[tokio::test(flavor = "multi_thread")]
async fn an_acp_launch_whose_container_cannot_be_removed_returns_container_unconfirmed() {
    let (_dir, worktree) = scratch();
    let Some((docker, identity, launched)) =
        container_acp_launch(&worktree, SILENT_PEER, Some("unix:///nowhere/docker.sock")).await
    else {
        return;
    };
    let error = launched
        .err()
        .expect("a peer that never answers initialize launched");
    let agent_runtime::runtime::RuntimeError::ContainerUnconfirmed {
        container, cause, ..
    } = &error
    else {
        panic!("the launch failed as an ordinary error: {error}");
    };
    assert_eq!(container.name, identity.name);
    assert!(cause.contains("initialize"), "{cause}");
    assert!(
        listed(&docker, &identity.name),
        "the container was not left running"
    );
    // The real socket removes it, and confirms.
    isolation::remove(&docker, &identity.name, deadline()).unwrap();
    assert!(!listed(&docker, &identity.name));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_exits_before_the_agent_spoke_fails_the_launch_with_its_own_last_stderr_line()
{
    // An image id nothing holds: `--pull never` makes the docker client refuse and exit
    // before the agent exists, so the only reason anywhere is the client's own line.
    let (_dir, worktree) = scratch();
    let absent = isolation::Image {
        tag: "tervin-test-absent".into(),
        digest: format!("sha256:{}", "0".repeat(64)),
    };
    let Some((docker, identity, launched)) =
        container_acp_launch_of(&worktree, SILENT_PEER, None, Some(absent)).await
    else {
        return;
    };
    let said = launched
        .err()
        .expect("a launch from an image docker does not hold started")
        .to_string();
    assert!(said.contains("docker: "), "{said}");
    assert!(said.contains("the docker client said"), "{said}");
    assert!(!said.contains("Run 'docker run --help'"), "{said}");
    assert!(!listed(&docker, &identity.name));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_exits_mid_session_is_reported_as_the_docker_client_and_never_as_the_agent() {
    // Codex exec in a container, over a stand-in client that fails the way docker does and a
    // stand-in docker that answers the removal. No docker is needed: what is under test is
    // the sentence, and which process it says ended.
    use agent_runtime::codex::runtime::{CodexRuntime, EXEC_MODE};
    use agent_runtime::runtime::AgentRuntime;
    use std::os::unix::fs::PermissionsExt;
    let (_guard, dir) = scratch();
    let thread = ThreadId::new();
    let record = isolation::record_path(&dir.join("records"), "task_1", thread.as_str());
    let script = |name: &str, body: &str| {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    };
    let docker = script(
        "docker",
        "case \"$*\" in *info*) echo '{\"ServerVersion\":\"1\",\"ID\":\"daemon-a\"}' ;; esac",
    );
    let client = script(
        "client",
        "echo 'docker: Error response from daemon: container killed' >&2\n\
         echo \"Run 'docker run --help' for more information\" >&2\nexit 137",
    );
    let pinned = isolation::Docker {
        path: docker.clone(),
        destination: isolation::Destination {
            socket: "unix:///unused.sock".into(),
            daemon_id: "daemon-a".into(),
        },
    };
    let name = format!("tervin-launch-{}", thread.as_str());
    isolation::write_record(
        &record,
        &isolation::ContainerRecord {
            container: name.clone(),
            docker,
            socket: pinned.destination.socket.clone(),
            daemon_id: "daemon-a".into(),
            task: "task_1".into(),
            thread: thread.as_str().into(),
            worktree: dir.clone(),
            branch: "task/t-1".into(),
            port: None,
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        },
    )
    .unwrap();
    let mut config = LaunchConfig::new(thread.clone(), dir.to_string_lossy()).with_prompt("go");
    config.binary = Some(client.display().to_string());
    config.permission_mode = Some(EXEC_MODE.into());
    config.isolation = Isolation::Container;
    config.container = Some(isolation::ContainerIdentity {
        name,
        thread,
        docker: pinned,
        record,
    });
    let mut launched = CodexRuntime::new().launch(config).await.expect("launched");
    let deadline = Instant::now() + Duration::from_secs(20);
    let mut said = None;
    while said.is_none() && Instant::now() < deadline {
        match tokio::time::timeout(Duration::from_millis(200), launched.events.recv()).await {
            Ok(Some(event)) if event.summary.contains("exited") => said = Some(event.summary),
            Ok(None) => break,
            _ => {}
        }
    }
    let said = said.expect("the exit was reported");
    assert!(said.contains("the docker client exited 137"), "{said}");
    assert!(
        said.contains("docker: Error response from daemon: container killed"),
        "{said}"
    );
    assert!(
        !said.contains("codex exited") && !said.contains("agent exited"),
        "{said}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn reaped_is_published_only_after_the_container_is_gone() {
    let (_dir, worktree) = scratch();
    let Some((docker, identity, launched)) =
        container_acp_launch(&worktree, STUBBORN_PEER, None).await
    else {
        return;
    };
    let launched = launched.expect("the stubborn peer launched");
    assert!(listed(&docker, &identity.name));
    launched.session.shutdown_and_wait().await.unwrap();
    assert!(
        !listed(&docker, &identity.name),
        "Stop returned while the container was still there"
    );

    let (_dir, worktree) = scratch();
    let (docker, identity, launched) = container_acp_launch(
        &worktree,
        STUBBORN_PEER,
        Some("unix:///nowhere/docker.sock"),
    )
    .await
    .unwrap();
    let launched = launched.expect("the stubborn peer launched");
    let said = launched
        .session
        .shutdown_and_wait()
        .await
        .expect_err("Stop said stopped with the container unconfirmed")
        .to_string();
    assert!(
        said.contains(&identity.name) && said.contains("may still be running"),
        "{said}"
    );
    isolation::remove(&docker, &identity.name, deadline()).unwrap();
}

// ------------------------------------------------- Codex exec, one container per turn

/// A Codex exec launch over a stand-in client and a stand-in docker that answers a removal,
/// both logging to `order.log`. No docker is needed: what is under test is the order of the
/// record's writes, the clients and the removals.
async fn two_codex_turns() -> (tempfile::TempDir, std::path::PathBuf, String) {
    use agent_runtime::codex::runtime::{CodexRuntime, EXEC_MODE};
    use agent_runtime::runtime::AgentRuntime;
    use std::os::unix::fs::PermissionsExt;
    let (dir_guard, dir) = scratch();
    let log = dir.join("order.log");
    let thread = ThreadId::new();
    let record = isolation::record_path(&dir.join("records"), "task_1", thread.as_str());
    let script = |name: &str, body: String| {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    };
    let docker = script(
        "docker",
        format!(
            "echo \"docker $*\" >> '{log}'\ncase \"$*\" in *info*) echo '{{\"ServerVersion\":\"1\",\"ID\":\"daemon-a\"}}' ;; esac",
            log = log.display()
        ),
    );
    let client = script(
        "client",
        format!(
            "saw=$(grep -A1 '^\\[client\\]' '{record}' | sed -n 's/^pid = //p')\necho \"client $$ saw ${{saw:-none}}\" >> '{log}'\necho '{{\"type\":\"thread.started\",\"thread_id\":\"t-1\"}}'",
            record = record.display(),
            log = log.display()
        ),
    );
    let pinned = isolation::Docker {
        path: docker.clone(),
        destination: isolation::Destination {
            socket: "unix:///unused.sock".into(),
            daemon_id: "daemon-a".into(),
        },
    };
    let name = format!("tervin-launch-{}", thread.as_str());
    isolation::write_record(
        &record,
        &isolation::ContainerRecord {
            container: name.clone(),
            docker,
            socket: pinned.destination.socket.clone(),
            daemon_id: "daemon-a".into(),
            task: "task_1".into(),
            thread: thread.as_str().into(),
            worktree: dir.clone(),
            branch: "task/t-1".into(),
            port: None,
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        },
    )
    .unwrap();
    let mut config = LaunchConfig::new(thread.clone(), dir.to_string_lossy()).with_prompt("first");
    config.binary = Some(client.display().to_string());
    config.permission_mode = Some(EXEC_MODE.into());
    config.isolation = Isolation::Container;
    config.container = Some(isolation::ContainerIdentity {
        name: name.clone(),
        thread,
        docker: pinned,
        record,
    });
    let launched = CodexRuntime::new().launch(config).await.expect("launched");
    let settled = |session: &dyn agent_runtime::runtime::AgentSession| !session.turn_active();
    let deadline = Instant::now() + Duration::from_secs(20);
    while !settled(launched.session.as_ref()) && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    launched
        .session
        .send_input("second".into(), Vec::new())
        .await
        .expect("the second turn started");
    let deadline = Instant::now() + Duration::from_secs(20);
    while !settled(launched.session.as_ref()) && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    (dir_guard, log, name)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_codex_turn_never_starts_while_the_record_names_the_previous_turns_client() {
    let (_dir, log, _) = two_codex_turns().await;
    let order = std::fs::read_to_string(&log).unwrap();
    let clients: Vec<(&str, &str)> = order
        .lines()
        .filter_map(|line| line.strip_prefix("client "))
        .filter_map(|rest| rest.split_once(" saw "))
        .collect();
    assert_eq!(clients.len(), 2, "{order}");
    let (first, _) = clients[0];
    let (second, saw) = clients[1];
    assert!(
        saw == "none" || saw == second,
        "the second turn's client read {saw}, the first turn's being {first}:\n{order}"
    );
    assert_ne!(saw, first, "{order}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_codex_exec_turn_removes_its_container_before_the_next_turn_starts() {
    let (_dir, log, name) = two_codex_turns().await;
    let order = std::fs::read_to_string(&log).unwrap();
    let lines: Vec<&str> = order.lines().collect();
    let at = |what: &dyn Fn(&str) -> bool| lines.iter().position(|l| what(l));
    let first = at(&|l| l.starts_with("client ")).expect("a first client");
    let removal = at(&|l| l.contains(&format!("rm -f {name}"))).expect("a removal");
    let second = lines
        .iter()
        .rposition(|l| l.starts_with("client "))
        .expect("a second client");
    assert!(first < removal && removal < second, "{order}");
    assert!(
        lines[removal - 1].contains("--host unix:///unused.sock info"),
        "the daemon was not checked before the removal:\n{order}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_app_server_that_fails_to_initialise_and_cannot_be_confirmed_stopped_does_not_fall_back()
{
    use agent_runtime::codex::runtime::CodexRuntime;
    use agent_runtime::runtime::{AgentRuntime, RuntimeError};
    use std::os::unix::fs::PermissionsExt;
    // The container shape: the stand-in client never answers `initialize`, and the stand-in
    // docker its removal goes to does not answer. The worktree shape needs a `wait` that
    // fails on a real child, which nothing here can arrange; it was not run.
    let (_dir, dir) = scratch();
    let log = dir.join("starts.log");
    let script = |name: &str, body: String| {
        let path = dir.join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    };
    let docker = script("docker", "exit 1".into());
    let client = script(
        "client",
        format!("echo \"start $*\" >> '{}'\nexec sleep 60", log.display()),
    );
    let thread = ThreadId::new();
    let record = isolation::record_path(&dir.join("records"), "task_1", thread.as_str());
    let name = format!("tervin-launch-{}", thread.as_str());
    isolation::write_record(
        &record,
        &isolation::ContainerRecord {
            container: name.clone(),
            docker: docker.clone(),
            socket: "unix:///unused.sock".into(),
            daemon_id: "daemon-a".into(),
            task: "task_1".into(),
            thread: thread.as_str().into(),
            worktree: dir.clone(),
            branch: "task/t-1".into(),
            port: None,
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        },
    )
    .unwrap();
    let mut config = LaunchConfig::new(thread.clone(), dir.to_string_lossy()).with_prompt("go");
    config.binary = Some(client.display().to_string());
    config.isolation = Isolation::Container;
    config.container = Some(isolation::ContainerIdentity {
        name: name.clone(),
        thread,
        docker: isolation::Docker {
            path: docker,
            destination: isolation::Destination {
                socket: "unix:///unused.sock".into(),
                daemon_id: "daemon-a".into(),
            },
        },
        record,
    });
    let error = CodexRuntime::new()
        .launch(config)
        .await
        .err()
        .expect("an app-server that never initialised launched");
    assert!(
        matches!(&error, RuntimeError::ContainerUnconfirmed { container, .. } if container.name == name),
        "{error}"
    );
    let starts = std::fs::read_to_string(&log).unwrap();
    assert_eq!(
        starts.lines().count(),
        1,
        "a second client started:\n{starts}"
    );
    assert!(
        starts.contains("app-server") && !starts.contains("exec"),
        "{starts}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_dropped_launch_stops_and_reaps_its_client_before_removing_the_container() {
    use agent_runtime::codex::runtime::CodexRuntime;
    use agent_runtime::runtime::AgentRuntime;
    use std::os::unix::fs::PermissionsExt;
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    // An app-server-shaped client that creates its container two seconds after it starts
    // and never answers `initialize`. The launch future is dropped long before either. It
    // `exec`s the docker CLI, as `isolation::wrap` makes a real launch's client, so the
    // reaper's kill reaches the process that asks for the container: a shell's child CLI
    // outlived the kill and made the container after the removal (#229).
    let (_dir, dir) = scratch();
    let thread = ThreadId::new();
    let name = format!("tervin-launch-{}", thread.as_str());
    let client = dir.join("client");
    std::fs::write(
        &client,
        format!(
            "#!/bin/sh\nsleep 2\nexec '{docker}' --host '{socket}' run --rm --name {name} {image} sleep 60\n",
            docker = docker.path.display(),
            socket = docker.destination.socket,
            image = image.digest,
        ),
    )
    .unwrap();
    std::fs::set_permissions(&client, std::fs::Permissions::from_mode(0o755)).unwrap();
    let record = isolation::record_path(&dir.join("records"), "task_1", thread.as_str());
    isolation::write_record(
        &record,
        &isolation::ContainerRecord {
            container: name.clone(),
            docker: docker.path.clone(),
            socket: docker.destination.socket.clone(),
            daemon_id: docker.destination.daemon_id.clone(),
            task: "task_1".into(),
            thread: thread.as_str().into(),
            worktree: dir.clone(),
            branch: "task/t-1".into(),
            port: None,
            owner_pid: std::process::id(),
            written_at: tervin_core::now(),
            outcome: None,
            error_code: None,
            cleaned_at: None,
            client: None,
            handed_from: None,
        },
    )
    .unwrap();
    let mut config = LaunchConfig::new(thread.clone(), dir.to_string_lossy()).with_prompt("go");
    config.binary = Some(client.display().to_string());
    config.isolation = Isolation::Container;
    config.container = Some(isolation::ContainerIdentity {
        name: name.clone(),
        thread,
        docker: docker.clone(),
        record,
    });
    let runtime = CodexRuntime::new();
    let dropped = tokio::time::timeout(Duration::from_millis(500), runtime.launch(config)).await;
    assert!(
        dropped.is_err(),
        "the launch finished instead of being dropped"
    );

    let mut taken = isolation::take_abandoned();
    assert_eq!(
        taken.len(),
        1,
        "the dropped launch was not handed to the reaper"
    );
    let abandoned = taken.pop().unwrap();
    assert_eq!(abandoned.container.name, name);
    // Stop, then the client reaped, then the removal: `finish` returns once the adapter's
    // reaper published, which it does only after the removal it runs once `wait` returned.
    // `finish` returns after the removal's second look, `CREATE_SETTLE` after the first, so a
    // create the daemon was still finishing when the client died has been removed too.
    assert_eq!(abandoned.finish().await, Ok(()));
    assert!(
        !listed(&docker, &name),
        "a container by the launch's name exists after its removal was confirmed"
    );
}

// ------------------------------------------------------------- gVisor (008 T029)

#[test]
fn the_probes_answer_about_runsc_matches_what_docker_says_on_this_machine() {
    let Some((docker, _)) = docker_with(ALPINE) else {
        return;
    };
    let probe = probe_of(ALPINE, "sh");
    let direct = docker
        .command()
        .args(["info", "--format", "{{json .Runtimes}}"])
        .bounded_output()
        .expect("docker info runs");
    assert!(direct.status.success());
    let runtimes: serde_json::Value = serde_json::from_slice(&direct.stdout).unwrap();
    let mut said: Vec<String> = runtimes.as_object().unwrap().keys().cloned().collect();
    said.sort();
    assert_eq!(probe.runtimes, said);
    let listed = said.iter().any(|r| r == "runsc");
    assert_eq!(
        isolation::unmet(&probe, Isolation::Gvisor).as_deref()
            == Some(isolation::RUNSC_NOT_REPORTED),
        !listed,
        "gVisor is unmet for runsc's absence exactly when docker did not list it"
    );
    eprintln!("docker on this machine lists runtimes {said:?}");
}

#[test]
fn a_gvisor_container_started_under_runsc_and_held_the_same_checks() {
    let Some((docker, image)) = docker_with(ALPINE) else {
        return;
    };
    let probe = probe_of(ALPINE, "sh");
    if !probe.runtimes.iter().any(|r| r == "runsc") {
        eprintln!(
            "skipped: docker lists no runsc runtime ({:?}), so no gVisor container can start here",
            probe.runtimes
        );
        return;
    }
    let (_dir, scratch_dir) = scratch();
    let plan = Plan::for_worktree(Isolation::Gvisor, docker, image, "sh", &scratch_dir).unwrap();
    let observed = isolation::observe(&plan, &scratch_dir, deadline());
    assert_eq!(observed.tier, Isolation::Gvisor);
    assert_eq!(observed.level, CapabilityLevel::Supported);
}
