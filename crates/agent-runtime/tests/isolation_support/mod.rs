//! What the docker-backed tests share: finding docker and an image without pulling,
//! a name every container carries, and its removal whether the test passed or not.

use std::path::{Path, PathBuf};
use std::process::Command;

use agent_runtime::isolation::{self, Image};

/// Docker's path and the image, or `None` after saying which of them was absent.
pub fn docker_with(tag: &str) -> Option<(PathBuf, Image)> {
    let probe = isolation::probe(Some(tag), None);
    let Some(docker) = probe.docker.path() else {
        eprintln!("skipped: docker did not resolve ({:?})", probe.docker);
        return None;
    };
    if probe.daemon.is_none() {
        eprintln!("skipped: `docker info` did not answer");
        return None;
    }
    let Some(image) = probe.image else {
        eprintln!("skipped: image {tag} is not present locally, and no test pulls one");
        return None;
    };
    Some((docker.to_path_buf(), image))
}

/// Removes the named container when dropped, so a failed assertion leaves nothing.
pub struct Container {
    docker: PathBuf,
    pub name: String,
}

impl Container {
    pub fn named(docker: &Path, what: &str) -> Self {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or_default();
        Self {
            docker: docker.to_path_buf(),
            name: format!("tervin-test-{what}-{}-{nanos}", std::process::id()),
        }
    }
}

impl Drop for Container {
    fn drop(&mut self) {
        let _ = Command::new(&self.docker)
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
