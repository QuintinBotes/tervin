//! A real container on a real docker, or nothing.
//!
//! Each test returns early, naming what was absent, when docker does not resolve, the
//! daemon does not answer, or an image is not in the local store. Nothing here pulls:
//! the images are fetched by a person, with `docker pull alpine:3.20.3` and
//! `docker pull hello-world:linux`. Every container is named `tervin-test-…`, started
//! with `--rm`, and removed by name when the test ends, pass or fail.

mod isolation_support;

use std::path::Path;
use std::process::Command;

use agent_runtime::isolation::{self, Plan};
use agent_runtime::runtime::LaunchConfig;
use isolation_support::{docker_with, scratch, Container};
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
    let container = Container::named(&docker, "observe");
    let mut plan =
        Plan::for_worktree(Isolation::Container, &docker, image, "claude", &scratch_dir).unwrap();
    plan.name = Some(container.name.clone());
    assert_eq!(
        isolation::observe(&plan, &scratch_dir),
        CapabilityLevel::Supported
    );
    assert!(
        std::fs::read_dir(&scratch_dir).unwrap().next().is_none(),
        "the observation cleans up the file it wrote"
    );

    let Some((_, no_shell)) = docker_with(NO_SHELL) else {
        return;
    };
    let second = Container::named(&docker, "observe-noshell");
    plan.image = no_shell;
    plan.name = Some(second.name.clone());
    let CapabilityLevel::Partial { note } = isolation::observe(&plan, &scratch_dir) else {
        panic!("an image the check cannot run in is never supported");
    };
    assert!(note.contains(NO_SHELL), "{note}");
}
