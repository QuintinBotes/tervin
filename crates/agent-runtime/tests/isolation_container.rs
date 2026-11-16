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

    let mut plan =
        Plan::for_worktree(Isolation::Container, &docker, image, "/bin/sh", &worktree).unwrap();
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
        .envs(wrapped.env.iter().map(|(k, v)| (k, v)))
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
    let mut plan =
        Plan::for_worktree(Isolation::Container, &docker, image, "claude", &scratch_dir).unwrap();
    assert_eq!(
        isolation::observe(&plan, &scratch_dir, deadline()),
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
    let CapabilityLevel::Partial { note } = isolation::observe(&plan, &scratch_dir, deadline())
    else {
        panic!("an image the check cannot run in is never supported");
    };
    assert!(note.contains(NO_SHELL), "{note}");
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
    let probe = isolation::probe(Some(&built.tag), Some("tervin-agent"));
    assert_eq!(probe.agent_in_image.as_deref(), Some("tervin-agent 1.0"));

    let (_dir, scratch_dir) = scratch();
    let plan = Plan::for_worktree(
        Isolation::Container,
        &docker,
        built.image.clone(),
        "tervin-agent",
        &scratch_dir,
    )
    .unwrap();
    assert_eq!(
        isolation::observe(&plan, &scratch_dir, deadline()),
        CapabilityLevel::Supported
    );

    let mut config = LaunchConfig::new(ThreadId::new(), scratch_dir.to_string_lossy());
    config.extra_args = vec!["--version".into()];
    let wrapped = isolation::wrap(config, &plan);
    let launched = Command::new(&docker)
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
    let probe = isolation::probe(Some(&built.tag), Some("tervin-agent"));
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
        &docker,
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
    let level = isolation::observe(&plan, &scratch_dir, short());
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
    let plan =
        Plan::for_worktree(Isolation::Container, &docker, image, "/bin/sh", &worktree).unwrap();
    let mut config = LaunchConfig::new(ThreadId::new(), worktree.to_string_lossy());
    config.extra_args = vec!["-c".into(), "echo here > marker && pwd".into()];
    let wrapped = isolation::wrap(config, &plan);
    let output = Command::new(&docker)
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
