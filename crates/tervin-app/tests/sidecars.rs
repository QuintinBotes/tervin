//! Spec 041: sidecars Tervin starts from `.tervin/sidecars.toml`, driven the way the window
//! drives them, with `/bin/sh` scripts as the sidecars and a real control socket.
//!
//! Every sidecar here is a real process in a real temporary project, so "nothing was started"
//! is a marker file a script would have written and did not, and "its group was ended" is a
//! pid that no longer answers a signal. The socket is the one `ctl::apply` serves for the
//! Settings switch, as `external_control.rs` serves it.
//!
//! The script that "speaks to the socket" writes the nonce and the socket path it was handed
//! to a file and waits; the test then speaks with that nonce over a real connection. A shell
//! has no portable Unix-socket client (`nc -U` is not on every Mac), and what is under test is
//! that the nonce Tervin handed out is the one it honours, not how a script sends a line.

// Fixtures first (T001): the tests that use them follow in later tasks.
#![allow(dead_code)]

mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::Value;
use tervin_app::ctl;
use tervin_app::state::AppState;

/// How long a script that writes a file or exits takes to be seen doing it, with room for a
/// loaded machine: reaching it means something is wrong.
const TIMEOUT: Duration = Duration::from_secs(10);

/// How long a negative claim ("nothing was started") watches for a marker that must never
/// appear. Every positive claim here lands well inside it.
const GRACE: Duration = Duration::from_millis(700);

/// `HOME` is process-wide and names the database and the socket directory.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Writes `started` with its pid and runs until it is signalled.
const MARKER: &str = "#!/bin/sh\necho $$ >> \"$(dirname \"$0\")/started\"\nexec sleep 30\n";
/// Exits 1 at once, every time.
const FAILS: &str = "#!/bin/sh\necho $$ >> \"$(dirname \"$0\")/failed\"\necho 'cannot find config' >&2\nexit 1\n";
/// Starts a child in its own background, records the child's pid, and exits.
const FORKS: &str = "#!/bin/sh\nsleep 30 &\necho $! > \"$(dirname \"$0\")/child\"\nexit 0\n";
/// Hands the nonce and the socket path it was given to the test, then waits.
const SPEAKS: &str = "#!/bin/sh\nprintf '%s\\n%s\\n' \"$TERVIN_SIDECAR_TOKEN\" \"$TERVIN_CTL_SOCKET\" > \"$(dirname \"$0\")/handed.tmp\"\nmv \"$(dirname \"$0\")/handed.tmp\" \"$(dirname \"$0\")/handed\"\nexec sleep 30\n";
/// Prints more than a log ring holds, then waits.
const CHATTY: &str = "#!/bin/sh\ni=0\nwhile [ $i -lt 3000 ]; do echo \"line $i of what the chatty sidecar says\"; i=$((i+1)); done\necho 'last words' >&2\nexec sleep 30\n";

/// A project on disk with `.tervin/sidecars.toml` and the scripts it names, under a home of
/// its own with a real database.
struct Project {
    home: throwaway_home::ThrowawayHome,
    root: tempfile::TempDir,
    state: Arc<AppState>,
}

impl Project {
    /// A project whose `sidecars.toml` is `toml`, with every fixture script in `bin/`.
    fn with(toml: &str) -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let root = tempfile::tempdir().expect("could not make a project");
        let bin = root.path().join("bin");
        std::fs::create_dir_all(&bin).expect("could not make bin/");
        for (name, body) in [
            ("marker.sh", MARKER),
            ("fails.sh", FAILS),
            ("forks.sh", FORKS),
            ("speaks.sh", SPEAKS),
            ("chatty.sh", CHATTY),
        ] {
            let path = bin.join(name);
            std::fs::write(&path, body).expect("could not write a script");
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
                .expect("could not make a script executable");
        }
        std::fs::create_dir_all(root.path().join(".tervin")).expect("could not make .tervin/");
        let project = Self {
            home,
            root,
            state: AppState::new().expect("could not build application state"),
        };
        project.write_sidecars(toml);
        *project.state.project_root.lock() = project.root();
        project
    }

    fn root(&self) -> PathBuf {
        std::fs::canonicalize(self.root.path()).expect("the project has a real path")
    }

    fn write_sidecars(&self, toml: &str) {
        std::fs::write(self.root.path().join(".tervin/sidecars.toml"), toml)
            .expect("could not write sidecars.toml");
    }

    /// What `bin/<name>` wrote, or empty.
    fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.root.path().join("bin").join(name)).unwrap_or_default()
    }

    fn pids(&self, name: &str) -> Vec<i32> {
        self.read(name)
            .lines()
            .filter_map(|l| l.trim().parse().ok())
            .collect()
    }

    /// Consent to `.tervin/` as it is now, as the panel's grant records it.
    fn consent(&self) {
        let found = block_engine::workspace_dir::discover(&self.root());
        tervin_app::state::record_consent(&self.state.store, &self.root(), &found.digest)
            .expect("could not record consent");
    }

    /// External control on, served for real, as the Bridge switch turns it on.
    fn control_on(&self) {
        let deps = ctl::CtlDeps::for_state(&self.state, Arc::new(|_| {}), Arc::new(|_, _| {}));
        let status = ctl::apply(&self.state, deps, true).expect("could not serve ctl.sock");
        assert!(status.listening, "the socket is not listening");
    }

    fn audit_actions(&self) -> Vec<(String, String, Option<String>)> {
        self.state
            .store
            .recent_audit(200)
            .expect("could not read the audit table")
            .into_iter()
            .map(|r| (r.actor, r.action, r.decision))
            .collect()
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        let deps = ctl::CtlDeps::for_state(&self.state, Arc::new(|_| {}), Arc::new(|_, _| {}));
        let _ = ctl::apply(&self.state, deps, false);
    }
}

/// A connected caller: one stream, one JSON object per line each way.
struct Client {
    write: UnixStream,
    read: BufReader<UnixStream>,
}

impl Client {
    fn connect_to(socket: &Path) -> Self {
        let stream = UnixStream::connect(socket).expect("could not connect");
        stream
            .set_read_timeout(Some(TIMEOUT))
            .expect("could not bound the read");
        let read = BufReader::new(stream.try_clone().expect("could not clone the stream"));
        Self {
            write: stream,
            read,
        }
    }

    fn call(&mut self, request: Value) -> Value {
        let mut line = request.to_string();
        line.push('\n');
        self.write
            .write_all(line.as_bytes())
            .expect("could not send the request");
        let mut response = String::new();
        self.read
            .read_line(&mut response)
            .expect("no response arrived");
        serde_json::from_str(response.trim()).expect("the response was not JSON")
    }
}

/// Wait until `done`, or fail naming `what`.
fn until(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + TIMEOUT;
    while Instant::now() < deadline {
        if done() {
            return;
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    panic!("timed out waiting for {what}");
}

/// Whether `pid` still answers a signal.
fn alive(pid: i32) -> bool {
    // SAFETY: signal 0 checks existence and permission and sends nothing.
    unsafe { libc::kill(pid, 0) == 0 }
}
