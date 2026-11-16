//! What the docker-backed tests share: finding docker and an image without pulling,
//! a name every container carries, and its removal whether the test passed or not.
//!
//! Each test binary that includes this uses part of it.
#![allow(dead_code)]

use std::path::PathBuf;

use agent_runtime::isolation::{self, Docker, Image};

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
            .output();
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
        let tag = format!("tervin-test-{what}-{}", std::process::id());
        let built = docker
            .command()
            .args(["build", "--pull=false", "-q", "-t", &tag])
            .arg(&context)
            .output()
            .expect("docker build starts");
        if !built.status.success() {
            eprintln!(
                "skipped: an image could not be built from the local alpine:3.20.3: {}",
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
            .output()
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
            let _ = self.docker.command().args(["rm", "-f", &name]).output();
        }
        let _ = self
            .docker
            .command()
            .args(["image", "rm", "-f", &self.tag])
            .output();
    }
}
