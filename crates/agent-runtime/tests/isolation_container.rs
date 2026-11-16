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
use isolation_support::{docker_with, scratch, BuiltImage, Container};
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
        .output()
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
        .output()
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
        .output()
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
    let before = chrono::Utc::now();
    let observation = isolation::observe(&plan, &scratch_dir, deadline());
    let after = chrono::Utc::now();
    assert_eq!(observation.level, CapabilityLevel::Supported);
    assert!(
        before <= observation.observed_at && observation.observed_at <= after,
        "{observation:?}"
    );
    // A container run takes time: the moment is when the check returned, not when asked.
    assert!(observation.observed_at - before > chrono::Duration::milliseconds(50));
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
        written_at: chrono::Utc::now(),
        outcome: None,
        error_code: None,
        cleaned_at: None,
        client: None,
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
