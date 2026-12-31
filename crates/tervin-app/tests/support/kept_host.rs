//! A host that keeps shells: a real `sshd` on loopback and a real `tmux`, with a home, a shell and a
//! tmux server of the test's own. The person's `~/.ssh` and their tmux are never read.

#![allow(dead_code, reason = "each suite uses the half it needs")]

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::remote::shell::{self, Sheet};
use tervin_app::remote::Ssh;

/// What the host has: its `tmux`, a stand-in for it, or none.
pub enum Tmux {
    Real,
    StandIn(String),
    None,
}

pub struct Host {
    pub sshd: SshdFixture,
    work: tempfile::TempDir,
    pub root: PathBuf,
    tmux: PathBuf,
}

impl Host {
    pub fn start(with: Tmux) -> Result<Self, String> {
        let tmux = tervin_core::binaries::locate("tmux")
            .path()
            .map(Path::to_path_buf)
            .ok_or("no tmux on this machine")?;
        // A short path: tmux's socket goes under it, and a socket's path has a limit.
        let work = tempfile::Builder::new()
            .prefix("tvk")
            .tempdir_in("/tmp")
            .map_err(|e| e.to_string())?;
        let root = work.path().canonicalize().unwrap();
        for dir in ["bin", "tmux", "home", "said", "srv"] {
            std::fs::create_dir(root.join(dir)).unwrap();
        }
        let mut path = vec![root.join("bin").display().to_string()];
        match with {
            Tmux::Real => path.push(tmux.parent().unwrap().display().to_string()),
            Tmux::StandIn(script) => executable(
                &root.join("bin/tmux"),
                &script.replace("REAL", &tmux.display().to_string()),
            ),
            Tmux::None => {}
        }
        path.push("/usr/bin:/bin:/usr/sbin:/sbin".into());
        // Every command line and its standard input, as they reach the host.
        // `tee` is stopped with the command, or it would hold the channel open as `sshd` does not.
        let said = root.join("said").display().to_string();
        let record = root.join("record.sh");
        executable(
            &record,
            &format!(
                "#!/bin/sh\n\
                 printf '%s' \"$SSH_ORIGINAL_COMMAND\" > '{said}'/$$.cmd\n\
                 env > '{said}'/$$.env\n\
                 mkfifo '{said}'/$$.pipe\n\
                 exec 3<&0\n\
                 tee '{said}'/$$.stdin <&3 > '{said}'/$$.pipe &\n\
                 /bin/sh -c \"$SSH_ORIGINAL_COMMAND\" < '{said}'/$$.pipe 3<&-\n\
                 kill $!\n"
            ),
        );
        let sshd = SshdFixture::start_with(&format!(
            "SetEnv PATH={} TMUX_TMPDIR={root}/tmux HOME={root}/home SHELL=/bin/bash \
             BASH_SILENCE_DEPRECATION_WARNING=1\nForceCommand {}\n",
            path.join(":"),
            record.display(),
            root = root.display(),
        ))?;
        Ok(Self {
            sshd,
            work,
            root,
            tmux,
        })
    }

    pub fn ssh(&self) -> Ssh {
        Ssh {
            config: Some(self.sshd.client_config()),
            own: true,
            wait: None,
        }
    }

    pub fn folder(&self) -> String {
        self.root.join("srv").display().to_string()
    }

    pub fn sheet(&self) -> Sheet {
        shell::sheet(ALIAS, &self.folder(), &self.ssh()).unwrap()
    }

    /// The host's tmux, asked directly and not through Tervin.
    pub fn tmux(&self, args: &[&str]) -> String {
        let out = Command::new(&self.tmux)
            .env("TMUX_TMPDIR", self.root.join("tmux"))
            .env_remove("TMUX")
            .args(args)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    pub fn sessions(&self) -> String {
        self.tmux(&["list-sessions", "-F", "#{session_name}"])
    }

    /// (command line, standard input, environment) of each connection, in no order.
    pub fn reached(&self) -> Vec<(String, String, String)> {
        let read = |path: PathBuf| std::fs::read_to_string(path).unwrap_or_default();
        std::fs::read_dir(self.root.join("said"))
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|path| path.extension().is_some_and(|e| e == "cmd"))
            .map(|path| {
                (
                    read(path.clone()),
                    read(path.with_extension("stdin")),
                    read(path.with_extension("env")),
                )
            })
            .collect()
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        let _ = self.tmux(&["kill-server"]);
        let _ = &self.work;
    }
}

pub fn executable(path: &Path, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::write(path, script).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

macro_rules! host_or_return {
    ($with:expr) => {
        match $crate::kept_host::Host::start($with) {
            Ok(host) => host,
            Err(why) => {
                eprintln!("skipped: {why}");
                return;
            }
        }
    };
}

pub fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}
