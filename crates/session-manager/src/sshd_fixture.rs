//! A real `sshd`, stood up for one test and torn down with it.
//!
//! The claims that need a daemon, a hook loading over an `ssh` hop, prompt marks
//! crossing a real TTY allocated by a real daemon, `LC_TERVIN` surviving
//! `AcceptEnv`, cannot be made against anything but `sshd` itself, and mocking
//! it would be mocking the thing under test. This module is the far side those
//! tests speak to: OpenSSH's own daemon, run as the test's own user, on a
//! loopback port nothing else is using, with keys that exist for minutes.
//!
//! It is a cargo feature rather than a test module so that other crates can
//! dev-depend on the one fixture — `tervin-app`'s Blocks-over-ssh proof today,
//! the SSH-depth slices next — instead of each growing an `sshd` of its own.
//!
//! Everything the fixture writes lives inside its own `TempDir`: host and user
//! keys, `authorized_keys`, both configuration files, the pid file and the log.
//! The daemon listens on `127.0.0.1` only and accepts exactly one identity,
//! generated here, so the fixture is unreachable from off the machine and
//! useless to anything that is not holding the key.
//!
//! [`SshdFixture::start`] returns `Err` with a reason when this machine cannot
//! serve — no `sshd` binary, no `$USER`, a refused bind. That is a *skip*, in
//! the sense the testing standard gives the word: the caller prints the reason
//! and returns early, the way every test here treats an absent binary.

use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// The `Host` alias the fixture's client config defines.
///
/// A constant rather than a parameter so a test can hand it straight to
/// `session_manager::resolve` as the alias of an [`crate::SessionKind::Ssh`]
/// session — the product's own launch path, pointed at the fixture by nothing
/// more than `-F`.
pub const ALIAS: &str = "tervin-sshd-fixture";

/// Where `sshd` actually lives, tried in order.
///
/// Named absolutely rather than resolved from `PATH` for two reasons: it sits
/// in `sbin`, which interactive PATHs routinely lack; and it refuses a relative
/// invocation outright — it re-executes itself for every connection and needs
/// its own absolute path to do it.
const SSHD_CANDIDATES: &[&str] = &[
    "/usr/sbin/sshd",
    "/usr/local/sbin/sshd",
    "/opt/homebrew/sbin/sshd",
];

/// How long the daemon gets from spawn to answering its port.
///
/// Measured at well under a second on an idle machine; the margin is for a
/// loaded CI runner, and it is only waited out when something is actually
/// wrong — the ordinary path leaves the loop on the first successful connect.
const STARTUP: Duration = Duration::from_secs(10);

/// A running throwaway `sshd` and the directory that owns everything it uses.
pub struct SshdFixture {
    /// Holds keys, configs, pid file and log; its removal on drop is the
    /// second half of the teardown.
    dir: tempfile::TempDir,
    child: Child,
    port: u16,
    user: String,
}

impl SshdFixture {
    /// Stand up a throwaway `sshd` on a loopback port, or say why this machine
    /// cannot.
    ///
    /// An `Err` is a reason to skip, not a failure: the machines that produce
    /// one — no `sshd` installed, a sandbox that refuses the bind — are machines
    /// the test cannot make its claim on, and the testing standard's answer to
    /// that is an early return that says so.
    pub fn start() -> Result<Self, String> {
        Self::start_with("")
    }

    /// [`SshdFixture::start`] with `extra` appended to the daemon's config: a `SetEnv` that
    /// gives the host a `PATH`, or a `ForceCommand` that records what reached its shell.
    pub fn start_with(extra: &str) -> Result<Self, String> {
        let sshd = SSHD_CANDIDATES
            .iter()
            .map(Path::new)
            .find(|p| p.is_file())
            .ok_or_else(|| format!("sshd is not installed (looked in {SSHD_CANDIDATES:?})"))?;
        let keygen =
            find_on_path("ssh-keygen").ok_or_else(|| "ssh-keygen is not installed".to_string())?;
        // The connecting user has to be the user the daemon runs as — a non-root
        // sshd can become nobody else — so the fixture needs the name to put in
        // its client config.
        let user = std::env::var("USER").map_err(|_| "no $USER to authenticate as".to_string())?;

        let dir = tempfile::TempDir::new()
            .map_err(|e| format!("could not create a scratch directory: {e}"))?;

        let host_key = dir.path().join("host_key");
        let user_key = dir.path().join("user_key");
        generate_key(&keygen, &host_key)?;
        generate_key(&keygen, &user_key)?;

        let authorized_keys = dir.path().join("authorized_keys");
        std::fs::copy(user_key.with_extension("pub"), &authorized_keys)
            .map_err(|e| format!("could not write authorized_keys: {e}"))?;

        // Asking the kernel for a free port and then releasing it is a race —
        // something else could take it in the gap — but the loser is loud: sshd
        // exits with "address already in use" and the startup wait below reports
        // it. A fixed port would lose the same race every time two test binaries
        // run at once, which `cargo test --workspace` does.
        let port = TcpListener::bind(("127.0.0.1", 0))
            .and_then(|l| l.local_addr())
            .map(|a| a.port())
            .map_err(|e| format!("could not probe for a free port: {e}"))?;

        // Line by line, because each one is a decision:
        //
        // - `ListenAddress 127.0.0.1` — never reachable from off this machine.
        // - `StrictModes no` — sshd's ownership checks assume `~/.ssh`; a
        //   `TempDir`'s ancestry fails them. The keys themselves are still 0600,
        //   because ssh-keygen writes them that way.
        // - `UsePAM no` — PAM needs root, and this daemon is the test's own user.
        // - `AuthenticationMethods publickey` with passwords off — nothing
        //   interactive, and nothing that could touch the user's real credentials.
        // - `AcceptEnv LANG LC_*` — the stock line from the sshd_config that
        //   Debian, Fedora and macOS ship, and the exact line `LC_TERVIN` was
        //   named to pass. The fixture must not be more generous than a real
        //   host, or it would prove the marker crosses a door no real door is.
        // - `Subsystem sftp internal-sftp` — in-process, so the SFTP half of the
        //   SSH-depth work can use this same fixture without depending on where
        //   a given machine keeps `sftp-server`.
        // - `PrintMotd no`, `PrintLastLog no` — banner noise the block scanner
        //   would otherwise have to be tested against separately.
        // - `PidFile` inside the TempDir — the default is under /var/run, which
        //   is not the fixture's to write.
        let config_path = dir.path().join("sshd_config");
        let config = format!(
            "ListenAddress 127.0.0.1\n\
             Port {port}\n\
             HostKey \"{host_key}\"\n\
             AuthorizedKeysFile \"{authorized_keys}\"\n\
             StrictModes no\n\
             UsePAM no\n\
             PasswordAuthentication no\n\
             KbdInteractiveAuthentication no\n\
             PubkeyAuthentication yes\n\
             AuthenticationMethods publickey\n\
             AcceptEnv LANG LC_*\n\
             Subsystem sftp internal-sftp\n\
             PrintMotd no\n\
             PrintLastLog no\n\
             PidFile \"{pid_file}\"\n\
             {extra}\n",
            host_key = host_key.display(),
            authorized_keys = authorized_keys.display(),
            pid_file = dir.path().join("sshd.pid").display(),
        );
        std::fs::write(&config_path, config)
            .map_err(|e| format!("could not write sshd_config: {e}"))?;

        // The client's half, so that a test reaches this daemon and only this
        // daemon: its own known_hosts, its own identity, no agent, no files of
        // the user's. `BatchMode` is what turns any authentication surprise into
        // an immediate failure instead of a prompt nobody is there to answer.
        let known_hosts = dir.path().join("known_hosts");
        // The daemon's key, known before the first connection, as a host the person has
        // reached before is: a launch refuses a host whose key it cannot read.
        let host_pub = std::fs::read_to_string(host_key.with_extension("pub"))
            .map_err(|e| format!("could not read the host key: {e}"))?;
        std::fs::write(&known_hosts, format!("[127.0.0.1]:{port} {host_pub}"))
            .map_err(|e| format!("could not write known_hosts: {e}"))?;
        let client_config_path = dir.path().join("ssh_config");
        let client_config = format!(
            "Host {ALIAS}\n\
             \x20 HostName 127.0.0.1\n\
             \x20 Port {port}\n\
             \x20 User {user}\n\
             \x20 IdentityFile \"{user_key}\"\n\
             \x20 IdentitiesOnly yes\n\
             \x20 IdentityAgent none\n\
             \x20 StrictHostKeyChecking no\n\
             \x20 UserKnownHostsFile \"{known_hosts}\"\n\
             \x20 BatchMode yes\n\
             \x20 ConnectTimeout 10\n",
            user_key = user_key.display(),
            known_hosts = known_hosts.display(),
        );
        std::fs::write(&client_config_path, client_config)
            .map_err(|e| format!("could not write the client config: {e}"))?;

        let log = dir.path().join("sshd.log");
        let mut child = Command::new(sshd)
            .arg("-D") // stay in the foreground, so the Child handle is the daemon
            .arg("-f")
            .arg(&config_path)
            .arg("-E")
            .arg(&log)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("could not start {}: {e}", sshd.display()))?;

        // Wait for the port rather than for a delay: a connect that succeeds is
        // the daemon saying it is ready, and anything else inside the window is
        // either "not yet" or the child having already said why not.
        let deadline = Instant::now() + STARTUP;
        loop {
            if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                break;
            }
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!(
                    "sshd exited at startup ({status}); its log said: {}",
                    log_tail(&log)
                ));
            }
            if Instant::now() >= deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!(
                    "sshd never answered port {port} within {STARTUP:?}; its log said: {}",
                    log_tail(&log)
                ));
            }
            std::thread::sleep(Duration::from_millis(50));
        }

        Ok(Self {
            dir,
            child,
            port,
            user,
        })
    }

    /// The port the daemon is answering on, always on `127.0.0.1`.
    pub fn port(&self) -> u16 {
        self.port
    }

    /// The one account the daemon will authenticate: the user running the test.
    pub fn user(&self) -> &str {
        self.user.as_str()
    }

    /// A client config whose [`ALIAS`] stanza carries everything a connection
    /// needs — host, port, user, identity, known-hosts — so a test's `ssh`
    /// command line stays the product's own plus `-F` this file.
    pub fn client_config(&self) -> PathBuf {
        self.dir.path().join("ssh_config")
    }

    /// The daemon's log, for a test that needs to say why a connection died.
    pub fn log(&self) -> String {
        log_tail(&self.dir.path().join("sshd.log"))
    }
}

impl Drop for SshdFixture {
    fn drop(&mut self) {
        // Kill before the TempDir goes: a daemon that outlived its config would
        // hold the port and re-exec against a path that no longer exists.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Generate one passphrase-less ed25519 key pair at `path`.
///
/// ed25519 because it is the fastest to generate and universally supported by
/// the OpenSSH versions that ship `internal-sftp`; the keys live only as long
/// as the TempDir, so strength-over-time is not a consideration.
fn generate_key(keygen: &Path, path: &Path) -> Result<(), String> {
    let out = Command::new(keygen)
        .args(["-q", "-t", "ed25519", "-N", ""])
        .arg("-f")
        .arg(path)
        .output()
        .map_err(|e| format!("could not run ssh-keygen: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "ssh-keygen failed for {}: {}",
            path.display(),
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(())
}

/// Find a binary on `PATH`, plus the standard bins a launchd-spawned test
/// process does not inherit — the same problem `tervin_core::binaries` records,
/// answered locally because a fixture cannot depend on a login shell.
fn find_on_path(name: &str) -> Option<PathBuf> {
    let from_path = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect::<Vec<_>>())
        .unwrap_or_default();
    from_path
        .into_iter()
        .chain(["/usr/bin", "/bin", "/usr/local/bin", "/opt/homebrew/bin"].map(PathBuf::from))
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file())
}

/// The last few lines of the daemon's log, for error messages that would
/// otherwise say only "it did not work".
fn log_tail(log: &Path) -> String {
    match std::fs::read_to_string(log) {
        Ok(text) => {
            let lines: Vec<&str> = text.lines().rev().take(5).collect();
            let mut ordered: Vec<&str> = lines.into_iter().rev().collect();
            if ordered.is_empty() {
                ordered.push("(nothing)");
            }
            ordered.join(" | ")
        }
        Err(_) => "(no log was written)".to_string(),
    }
}
