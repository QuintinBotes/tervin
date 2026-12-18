//! A Task on a host the person brings (spec 045), against a real `sshd` on loopback.
//!
//! The far side is this machine wearing the fixture's port, so the host's `tmux` and `git`
//! are this machine's, and a path made here is the same path on the "host". The person's
//! own `~/.ssh` is never read or written: [`Host::start`] puts a config in a temporary
//! `HOME` that includes the fixture's stanza, and every `ssh` a test runs is given it.

// The helper lands before the tests that use it (T001), and a test crate warns on
// anything unused.
#![allow(dead_code)]

use std::path::{Path, PathBuf};
use std::process::Command;

use session_manager::sshd_fixture::{SshdFixture, ALIAS};

/// A fixture host with a repository on it, or the reason this machine cannot stand one up.
pub struct Host {
    pub sshd: SshdFixture,
    /// The temporary `HOME` holding `.ssh/config`.
    pub home: tempfile::TempDir,
    /// The repository on the host, a clone of [`Host::origin`].
    pub repo: PathBuf,
    /// A bare repository both sides can fetch from.
    pub origin: PathBuf,
    pub tmux: PathBuf,
    pub git: PathBuf,
    /// The commit `main` points at in both.
    pub head: String,
    _work: tempfile::TempDir,
}

impl Host {
    pub const ALIAS: &'static str = ALIAS;

    /// Stand the host up, or name what is absent so the caller can return early.
    pub fn start() -> Result<Self, String> {
        let found = |name: &str| {
            tervin_core::binaries::locate(name)
                .path()
                .map(Path::to_path_buf)
                .ok_or_else(|| format!("no {name} on this machine"))
        };
        let tmux = found("tmux")?;
        let git = found("git")?;
        let sshd = SshdFixture::start()?;

        let home = tempfile::tempdir().map_err(|e| e.to_string())?;
        let ssh_dir = home.path().join(".ssh");
        std::fs::create_dir(&ssh_dir).map_err(|e| e.to_string())?;
        std::fs::write(
            ssh_dir.join("config"),
            format!("Include \"{}\"\n", sshd.client_config().display()),
        )
        .map_err(|e| e.to_string())?;

        let work = tempfile::tempdir().map_err(|e| e.to_string())?;
        let origin = work.path().join("origin.git");
        let repo = work.path().join("host-repo");
        let run = |args: &[&str], dir: &Path| -> Result<String, String> {
            let out = Command::new(&git)
                .args(args)
                .current_dir(dir)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(format!(
                    "git {args:?}: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
            Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
        };
        run(
            &["init", "-q", "--bare", "-b", "main", "origin.git"],
            work.path(),
        )?;
        run(&["clone", "-q", "origin.git", "host-repo"], work.path())?;
        run(
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "first",
            ],
            &repo,
        )?;
        run(&["push", "-q", "origin", "HEAD:main"], &repo)?;
        let head = run(&["rev-parse", "HEAD"], &repo)?;

        Ok(Self {
            sshd,
            home,
            repo,
            origin,
            tmux,
            git,
            head,
            _work: work,
        })
    }

    /// `ssh` as the product runs it, pointed at the temporary `HOME`'s config.
    pub fn ssh(&self) -> Command {
        let mut ssh = Command::new("ssh");
        ssh.env("HOME", self.home.path())
            .arg("-F")
            .arg(self.home.path().join(".ssh/config"));
        ssh
    }
}
