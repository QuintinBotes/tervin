//! What the docker-backed tests share: finding docker and an image without pulling,
//! a name every container carries, and its removal whether the test passed or not.
//!
//! Each test binary that includes this uses part of it.
#![allow(dead_code)]

use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

use agent_runtime::isolation::{self, Docker, Image};

/// How long one docker command in a test may take before the test says docker stopped
/// answering. A minute: the slowest call here, a `docker build` of the local alpine with a
/// few `COPY` lines, takes seconds. Unbounded, a daemon that stops answering holds the whole
/// workspace run, which it did for 2 h 50 min on 2026-11-19 (#283).
pub const DOCKER_ANSWERS_WITHIN: Duration = Duration::from_secs(60);

/// `output()`, bounded by [`DOCKER_ANSWERS_WITHIN`], for every docker command a test runs,
/// cleanup in a `Drop` included: a drop that runs while a test unwinds would otherwise hang
/// on the same daemon the test just failed on.
pub trait Bounded {
    fn bounded_output(&mut self) -> std::io::Result<Output>;
}

impl Bounded for Command {
    fn bounded_output(&mut self) -> std::io::Result<Output> {
        output_within(self, DOCKER_ANSWERS_WITHIN)
    }
}

/// The command's output, or `TimedOut` once `within` has passed, with the client killed and
/// reaped so nothing outlives the test.
pub fn output_within(command: &mut Command, within: Duration) -> std::io::Result<Output> {
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    // Read on threads: a client that fills a pipe nobody drains would never exit.
    let drain = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut read = Vec::new();
            if let Some(mut pipe) = pipe {
                let _ = pipe.read_to_end(&mut read);
            }
            read
        })
    };
    let stdout = drain(
        child
            .stdout
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let stderr = drain(
        child
            .stderr
            .take()
            .map(|p| Box::new(p) as Box<dyn Read + Send>),
    );
    let until = Instant::now() + within;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= until {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                format!(
                    "{:?} did not answer within {}s",
                    command.get_program(),
                    within.as_secs_f32()
                ),
            ));
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    Ok(Output {
        status,
        stdout: stdout.join().unwrap_or_default(),
        stderr: stderr.join().unwrap_or_default(),
    })
}

/// Docker as the probe pinned it, and the image, or `None` after saying which was absent.
///
/// The lookup is `locate`, which may read the login shell, because the probe's own
/// `locate_cached` answers nothing until something has: a test process has no launch.
pub fn docker_with(tag: &str) -> Option<(Docker, Image)> {
    let probe = isolation::probe_with(
        tervin_core::binaries::locate("docker"),
        &|name| std::env::var_os(name),
        Some(tag),
        None,
        std::time::Instant::now() + isolation::READ_DEADLINE,
    );
    if probe.docker.path().is_none() {
        eprintln!("skipped: docker did not resolve ({:?})", probe.docker);
        return None;
    }
    if let Some(why) = &probe.destination_unmet {
        eprintln!("skipped: {why}");
        return None;
    }
    if probe.daemon.is_none() {
        eprintln!("skipped: `docker info` did not answer");
        return None;
    }
    let Some(image) = probe.image.clone() else {
        eprintln!("skipped: image {tag} is not present locally, and no test pulls one");
        return None;
    };
    Some((probe.pinned().expect("a pinned docker"), image))
}

/// Removes the named container when dropped, so a failed assertion leaves nothing.
pub struct Container {
    docker: Docker,
    pub name: String,
}

impl Container {
    pub fn named(docker: &Docker, what: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or_default();
        Self {
            docker: docker.clone(),
            name: format!("tervin-test-{what}-{}-{nanos}", std::process::id()),
        }
    }
}

impl Drop for Container {
    fn drop(&mut self) {
        let _ = self
            .docker
            .command()
            .args(["rm", "-f", &self.name])
            .bounded_output();
    }
}

/// A temporary directory at its real path: docker is handed `/private/var/…`, not the
/// `/var/…` link macOS answers with.
pub fn scratch() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let real = dir.path().canonicalize().expect("its real path");
    (dir, real)
}

/// An image built in the test from the local `alpine:3.20.3`, never pulled, holding each
/// `(name, script)` as an executable in `/usr/local/bin`, which is before `/bin` on alpine's
/// PATH. Removed with every container started from it when dropped.
pub struct BuiltImage {
    docker: Docker,
    pub tag: String,
    pub image: Image,
}

impl BuiltImage {
    pub fn new(
        docker: &Docker,
        what: &str,
        scripts: &[(&str, &str)],
        entrypoint: Option<&str>,
    ) -> Option<Self> {
        let (_dir, context) = scratch();
        let mut dockerfile = "FROM alpine:3.20.3\n".to_string();
        for (name, script) in scripts {
            let path = context.join(name);
            std::fs::write(&path, format!("#!/bin/busybox sh\n{script}\n")).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            dockerfile.push_str(&format!("COPY {name} /usr/local/bin/{name}\n"));
        }
        if let Some(entrypoint) = entrypoint {
            dockerfile.push_str(&format!("ENTRYPOINT {entrypoint}\n"));
        }
        std::fs::write(context.join("Dockerfile"), dockerfile).unwrap();
        Self::of(docker, what, &context, &[])
    }

    /// An image built from `context`, with `extra` arguments to the build.
    pub fn of(
        docker: &Docker,
        what: &str,
        context: &std::path::Path,
        extra: &[&str],
    ) -> Option<Self> {
        let tag = format!("tervin-test-{what}-{}", std::process::id());
        let built = docker
            .command()
            .args(["build", "--pull=false", "-q", "-t", &tag])
            .args(extra)
            .arg(context)
            .bounded_output()
            .expect("docker build starts");
        if !built.status.success() {
            eprintln!(
                "skipped: an image could not be built from a local one: {}",
                String::from_utf8_lossy(&built.stderr)
            );
            return None;
        }
        let deadline = std::time::Instant::now() + isolation::READ_DEADLINE;
        let image = isolation::inspect_image(docker, &tag, deadline).expect("the image just built");
        Some(Self {
            docker: docker.clone(),
            tag,
            image,
        })
    }

    /// Every container, running or not, started from this image.
    pub fn containers(&self) -> Vec<String> {
        let out = self
            .docker
            .command()
            .args([
                "container",
                "ls",
                "-a",
                "--format",
                "{{.Names}}",
                "--filter",
            ])
            .arg(format!("ancestor={}", self.image.digest))
            .bounded_output()
            .expect("docker lists containers");
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(String::from)
            .collect()
    }
}

impl Drop for BuiltImage {
    fn drop(&mut self) {
        for name in self.containers() {
            let _ = self
                .docker
                .command()
                .args(["rm", "-f", &name])
                .bounded_output();
        }
        let _ = self
            .docker
            .command()
            .args(["image", "rm", "-f", &self.tag])
            .bounded_output();
    }
}
