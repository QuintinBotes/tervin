//! Spec 041: sidecars Tervin starts from `.tervin/sidecars.toml`, driven the way the window
//! drives them, with `/bin/sh` scripts as the sidecars and a real control socket.
//!
//! Every sidecar here is a real process in a real temporary project, so "nothing was started"
//! is a marker file a script would have written and did not, and "its group was ended" is a
//! pid that no longer answers a signal. The socket is the one `ctl::apply` serves for the
//! Settings switch, as `external_control.rs` serves it.
//!
//! The script that "speaks to the socket" writes the nonce and the socket path it was handed
//! to a file and waits; the test then speaks with that nonce over a real connection. A nonce is
//! honoured only from the sidecar's own process tree, so that connection is made by a child of
//! the script: this test binary again, as [`the_relay_the_scripts_start`], which passes lines
//! between the test and the control socket. A shell has no portable Unix-socket client (`nc -U`
//! is not on every Mac).

#[path = "support/marks.rs"]
mod marks;
mod throwaway_home;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tervin_app::ctl;
use tervin_app::sidecar::{self, SidecarRow, Started};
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
const FAILS: &str =
    "#!/bin/sh\necho $$ >> \"$(dirname \"$0\")/failed\"\necho 'cannot find config' >&2\nexit 1\n";
/// Starts a child in its own background, records the child's pid, and exits.
const FORKS: &str = "#!/bin/sh\nsleep 30 &\necho $! > \"$(dirname \"$0\")/child\"\nexit 0\n";
/// Hands the nonce and the socket path it was given to the test, starts the relay the test speaks
/// through as a child of its own, then waits.
const SPEAKS: &str = "#!/bin/sh\nd=\"$(dirname \"$0\")\"\nexport TERVIN_TEST_RELAY_FOR=$$\nTERVIN_TEST_RELAY=\"$d/speaks.sock\" $TERVIN_FIXTURE_RELAY &\nprintf '%s\\n%s\\n' \"$TERVIN_SIDECAR_TOKEN\" \"$TERVIN_CTL_SOCKET\" > \"$d/handed.tmp\"\nmv \"$d/handed.tmp\" \"$d/handed\"\nexec sleep 30\n";
/// As `speaks.sh`, with files and a relay of its own, so two can speak at once.
const ECHOES: &str = "#!/bin/sh\nd=\"$(dirname \"$0\")\"\nexport TERVIN_TEST_RELAY_FOR=$$\nTERVIN_TEST_RELAY=\"$d/echoes.sock\" $TERVIN_FIXTURE_RELAY &\nprintf '%s\\n%s\\n' \"$TERVIN_SIDECAR_TOKEN\" \"$TERVIN_CTL_SOCKET\" > \"$d/echoed.tmp\"\nmv \"$d/echoed.tmp\" \"$d/echoed\"\nexec sleep 30\n";
/// As `speaks.sh`, with a shell between it and the relay that ends once `bin/orphan` is there,
/// which leaves the relay running with launchd for a parent.
const ORPHANS: &str = "#!/bin/sh\nd=\"$(dirname \"$0\")\"\nexport TERVIN_TEST_RELAY_FOR=$$\n(TERVIN_TEST_RELAY=\"$d/speaks.sock\" $TERVIN_FIXTURE_RELAY & while [ ! -f \"$d/orphan\" ]; do sleep 0.05; done; echo gone > \"$d/orphaned\") &\nprintf '%s\\n%s\\n' \"$TERVIN_SIDECAR_TOKEN\" \"$TERVIN_CTL_SOCKET\" > \"$d/handed.tmp\"\nmv \"$d/handed.tmp\" \"$d/handed\"\nexec sleep 30\n";
/// Waits for `bin/go`, records its pid, then exits 1: a failure the test decides the moment of.
const WAITS: &str = "#!/bin/sh\nwhile [ ! -f \"$(dirname \"$0\")/go\" ]; do sleep 0.05; done\necho $$ >> \"$(dirname \"$0\")/failed\"\nexit 1\n";
/// Prints more than a log ring holds, then waits.
/// Waits for `bin/pane`, then runs the real `tervin ctl send-text` there as a child of itself,
/// which carries the nonce it inherits, and writes what came back to `bin/asked`.
const ASKS: &str = "#!/bin/sh\nd=\"$(dirname \"$0\")\"\nwhile [ ! -f \"$d/pane\" ]; do sleep 0.05; done\n\"$TERVIN_FIXTURE_BIN\" ctl send-text --pane \"$(cat \"$d/pane\")\" --submit 'echo admitted-by-descent' > \"$d/asked.tmp\" 2>&1\necho \"exit $?\" >> \"$d/asked.tmp\"\nmv \"$d/asked.tmp\" \"$d/asked\"\nexec sleep 30\n";
const ASKS_TOML: &str = "[[sidecar]]\nname = \"asks\"\ncommand = \"bin/asks.sh\"\n";
const CHATTY: &str = "#!/bin/sh\ni=0\nwhile [ $i -lt 3000 ]; do echo \"line $i of what the chatty sidecar says\"; i=$((i+1)); done\necho 'last words' >&2\nexec sleep 30\n";

/// A project on disk with `.tervin/sidecars.toml` and the scripts it names, under a home of
/// its own with a real database.
struct Project {
    /// Held for the test's lifetime: `HOME` names it.
    _home: throwaway_home::ThrowawayHome,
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
            ("echoes.sh", ECHOES),
            ("orphans.sh", ORPHANS),
            ("waits.sh", WAITS),
            ("asks.sh", ASKS),
        ] {
            let path = bin.join(name);
            // The CLI's path is spelled into the script rather than handed in the environment.
            let body = body
                .replace("$TERVIN_FIXTURE_BIN", env!("CARGO_BIN_EXE_tervin"))
                .replace(
                    "$TERVIN_FIXTURE_RELAY",
                    &format!(
                        "'{}' --exact the_relay_the_scripts_start >/dev/null 2>&1",
                        std::env::current_exe().expect("this binary").display()
                    ),
                );
            std::fs::write(&path, body).expect("could not write a script");
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
                .expect("could not make a script executable");
        }
        std::fs::create_dir_all(root.path().join(".tervin")).expect("could not make .tervin/");
        let project = Self {
            _home: home,
            root,
            state: AppState::new().expect("could not build application state"),
        };
        // Most of these speak to the socket without a nonce too, from a process no pane started;
        // they are about what a verb does once a caller is answered, so the mode is
        // widened. The default mode is held by its own test below.
        project
            .state
            .store
            .kv_set(tervin_app::state::ACCESS_MODE_KEY, "same-user")
            .expect("could not widen the access mode");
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
        self.call_raw(&request.to_string())
    }

    /// A connection made by the relay a script started, so its peer is a child of that sidecar.
    fn through(relay: &Path) -> Self {
        until("the relay to listen", || UnixStream::connect(relay).is_ok());
        Self::connect_to(relay)
    }

    /// A line as written, for what a `Value` cannot hold (a field given twice).
    fn call_raw(&mut self, line: &str) -> Value {
        let mut line = line.to_string();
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

/// Not a claim of its own: what `speaks.sh` runs as its child, to speak for it.
///
/// Listens at `TERVIN_TEST_RELAY` and passes each connection's bytes to the control socket and
/// back, until the sidecar it was started for is gone.
#[test]
fn the_relay_the_scripts_start() {
    let Ok(at) = std::env::var("TERVIN_TEST_RELAY") else {
        return;
    };
    let sidecar: i32 = std::env::var("TERVIN_TEST_RELAY_FOR")
        .ok()
        .and_then(|pid| pid.parse().ok())
        .expect("the sidecar's pid");
    std::thread::spawn(move || {
        while alive(sidecar) {
            std::thread::sleep(Duration::from_millis(100));
        }
        std::process::exit(0);
    });
    let _ = std::fs::remove_file(&at);
    let listener = std::os::unix::net::UnixListener::bind(&at).expect("could not listen");
    for test in listener.incoming() {
        let test = test.expect("a connection");
        let control = UnixStream::connect(std::env::var("TERVIN_CTL_SOCKET").expect("a socket"))
            .expect("could not reach the control socket");
        for (mut from, mut to) in [
            (test.try_clone().unwrap(), control.try_clone().unwrap()),
            (control, test),
        ] {
            std::thread::spawn(move || {
                let _ = std::io::copy(&mut from, &mut to);
                let _ = to.shutdown(std::net::Shutdown::Both);
            });
        }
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

impl Project {
    /// Restart and recheck waits short enough for a test to watch five failures.
    fn quick(self) -> Self {
        self.state
            .sidecars
            .set_timing(Duration::from_millis(20), Duration::from_millis(100));
        self
    }

    /// Start `name` as the Start button does: with what the listing showed.
    fn start(&self, name: &str) -> Result<Started, String> {
        let listed = sidecar::list(&self.state);
        let files = listed
            .rows
            .iter()
            .find(|r| r.name == name)
            .map(|r| r.files.clone())
            .unwrap_or_default();
        sidecar::start(
            &self.state,
            name,
            &sidecar::Shown {
                project: listed.project,
                digest: listed.digest,
                files,
            },
        )
    }

    fn runs(&self) -> Vec<block_engine::Run> {
        self.state
            .store
            .recent_runs(100)
            .expect("could not read the ledger")
            .into_iter()
            .map(|sealed| sealed.run)
            .collect()
    }

    fn allow_bin(&self) {
        self.state.rules.add_rule(rules_engine::PolicyRule::new(
            "The fixture's sidecars",
            rules_engine::Pattern::Prefix {
                prefix: "bin/".to_string(),
            },
            rules_engine::Effect::Allow,
        ));
    }

    fn row(&self, name: &str) -> SidecarRow {
        sidecar::list(&self.state)
            .rows
            .into_iter()
            .find(|r| r.name == name)
            .unwrap_or_else(|| panic!("no row for {name}"))
    }

    /// Everything a test may have left running, by the pids its scripts wrote.
    fn reap(&self) {
        self.state.sidecars.stop_all("test over");
        for pid in ["started", "child"].iter().flat_map(|f| self.pids(f)) {
            // SAFETY: a pid this test's own script wrote; signalling a gone one is ESRCH.
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
    }
}

const ONE: &str = "[[sidecar]]\nname = \"marker\"\ncommand = \"bin/marker.sh\"\n";

#[test]
fn a_sidecar_is_not_started_until_its_bytes_are_consented_to() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.allow_bin();

    let refused = project.start("marker").expect_err("no consent yet");
    assert!(refused.contains("consent"), "{refused}");
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty(), "SC-001: nothing ran");
    let row = project.row("marker");
    assert_eq!(row.command, "bin/marker.sh");
    assert!(!row.running);
    assert!(row.unmet.iter().any(|u| u.contains("consent")), "{row:?}");

    project.consent();
    assert!(matches!(project.start("marker"), Ok(Started::Running)));
    until("the sidecar to start", || {
        !project.read("started").is_empty()
    });
    assert!(project.row("marker").running);
    project.reap();
}

#[test]
fn a_changed_sidecars_file_stops_the_running_sidecar_and_asks_again() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE).quick();
    let git = |dir: &Path, args: &[&str]| {
        let out = std::process::Command::new("git")
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "-c",
                "commit.gpgsign=false",
            ])
            .args(args)
            .current_dir(dir)
            .output()
            .expect("git runs");
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    git(&project.root(), &["init", "-q", "-b", "main"]);
    git(&project.root(), &["add", "-A"]);
    git(&project.root(), &["commit", "-q", "-m", "one"]);
    let upstream = tempfile::tempdir().expect("a second clone");
    git(
        upstream.path(),
        &["clone", "-q", project.root().to_str().unwrap(), "c"],
    );
    let clone = upstream.path().join("c");
    std::fs::write(
        clone.join(".tervin/sidecars.toml"),
        "[[sidecar]]\nname = \"marker\"\ncommand = \"bin/marker.sh\"\nargs = [\"--more\"]\n",
    )
    .unwrap();
    git(&clone, &["commit", "-q", "-am", "two"]);

    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("marker").expect("started");
    until("the sidecar to start", || {
        !project.read("started").is_empty()
    });
    let pid = project.pids("started")[0];

    git(
        &project.root(),
        &["pull", "-q", clone.to_str().unwrap(), "main"],
    );

    until("the sidecar to be stopped", || !alive(pid));
    let row = project.row("marker");
    assert!(!row.running);
    let why = row.stopped.clone().expect("a reason");
    assert!(why.contains("changed"), "{why}");
    assert!(row.unmet.iter().any(|u| u.contains("changed")), "{row:?}");
    project.reap();
}

#[test]
fn a_denied_launch_spawns_nothing_and_says_why() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    let mut rule = rules_engine::PolicyRule::new(
        "No markers",
        rules_engine::Pattern::Prefix {
            prefix: "bin/marker.sh".to_string(),
        },
        rules_engine::Effect::Deny,
    );
    rule.reason = "Markers are not started here.".to_string();
    project.state.rules.add_rule(rule);

    let refused = project.start("marker").expect_err("denied");
    assert!(
        refused.contains("Markers are not started here."),
        "{refused}"
    );
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty());
    let audit = project.audit_actions();
    assert!(
        audit
            .iter()
            .any(|(actor, action, _)| actor == "sidecar “marker”" && action == "bin/marker.sh"),
        "{audit:?}"
    );
    assert!(
        audit
            .iter()
            .any(|(_, action, verdict)| action == "bin/marker.sh"
                && verdict.as_deref() == Some("denied")),
        "{audit:?}"
    );
    assert!(project
        .row("marker")
        .stopped
        .unwrap_or_default()
        .contains("Markers"));
}

#[test]
fn a_held_launch_waits_for_the_person_and_starts_only_on_their_approval() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about markers",
        rules_engine::Pattern::Prefix {
            prefix: "bin/marker.sh".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));

    let Ok(Started::Held { request_id }) = project.start("marker") else {
        panic!("held for the person");
    };
    let held = project.state.rules.pending_requests();
    let request = held
        .iter()
        .find(|r| r.id.as_str() == request_id)
        .expect("on the approval sheet");
    assert!(request.once_only, "no grant for a name a file chose");
    std::thread::sleep(GRACE);
    assert!(
        project.read("started").is_empty(),
        "nothing before the answer"
    );

    tervin_app::commands::resolve_request(
        &project.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("the approved sidecar to start", || {
        !project.read("started").is_empty()
    });
    project.reap();
}

/// #918: a rule in force by the time the person approves refuses the launch, and its row says a
/// rule did, not that they declined it.
#[test]
fn a_held_launch_a_rule_refuses_on_approval_is_the_rules_refusal() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    let rule = |name: &str, effect| {
        rules_engine::PolicyRule::new(
            name,
            rules_engine::Pattern::Prefix {
                prefix: "bin/marker.sh".to_string(),
            },
            effect,
        )
    };
    let rules = &project.state.rules;
    rules.add_rule(rule(
        "Ask about markers",
        rules_engine::Effect::RequireApproval,
    ));
    let Ok(Started::Held { request_id }) = project.start("marker") else {
        panic!("held for the person");
    };
    rules.add_rule(rule("No markers", rules_engine::Effect::Deny));

    tervin_app::commands::resolve_request(
        &project.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("the refusal to be said", || {
        project.row("marker").stopped.is_some_and(|why| {
            why.starts_with("Tervin Rules refused it") && why.contains("“No markers”")
        })
    });
    let runs = project.state.store.recent_runs(10).unwrap();
    assert!(
        runs.iter()
            .any(|r| r.run.gate == block_engine::run::Gate::EnforcedDeny),
        "{runs:?}"
    );
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty());
}

#[test]
fn a_sidecar_that_keeps_failing_is_stopped_and_said_to_be_stopped() {
    let _lock = one_at_a_time();
    let project = Project::with(
        "[[sidecar]]\nname = \"fails\"\ncommand = \"bin/fails.sh\"\nrestart = \"on_failure\"\n",
    )
    .quick();
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("fails").expect("started");
    until("five failed starts to stop it", || {
        project
            .row("fails")
            .stopped
            .is_some_and(|w| w.contains("five"))
    });
    std::thread::sleep(GRACE);
    assert_eq!(project.pids("failed").len(), 5, "no sixth start");
    assert!(!project.row("fails").running);
}

#[test]
fn with_external_control_off_no_sidecar_starts_and_its_row_says_where_to_turn_it_on() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.allow_bin();
    project.consent();
    let refused = project.start("marker").expect_err("control is off");
    let sentence = "Sidecars speak over the control socket. Turn on external control under Settings, in Bridge.";
    assert_eq!(refused, sentence);
    assert!(project.row("marker").unmet.iter().any(|u| u == sentence));
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty());
}

#[test]
fn closing_the_project_ends_the_sidecars_process_group() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("marker").expect("started");
    until("the sidecar to start", || {
        !project.read("started").is_empty()
    });
    let pid = project.pids("started")[0];

    let elsewhere = tempfile::tempdir().unwrap();
    tervin_app::commands::open_project(&project.state, elsewhere.path());
    until("its group to end", || !alive(pid));
    project.reap();
}

#[test]
fn two_sidecars_with_one_name_start_neither() {
    let _lock = one_at_a_time();
    let project = Project::with(
        "[[sidecar]]\nname = \"marker\"\ncommand = \"bin/marker.sh\"\n\n[[sidecar]]\nname = \"marker\"\ncommand = \"bin/forks.sh\"\n",
    );
    project.control_on();
    project.allow_bin();
    project.consent();
    let listed = sidecar::list(&project.state);
    assert!(listed.rows.is_empty(), "{listed:?}");
    assert!(listed.problem.unwrap_or_default().contains("both named"));
    assert!(project.start("marker").is_err());
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty() && project.read("child").is_empty());
}

#[test]
fn a_sidecar_whose_parent_exits_after_forking_is_reported_exited_and_its_child_is_not_claimed_stopped(
) {
    let _lock = one_at_a_time();
    let project = Project::with("[[sidecar]]\nname = \"forks\"\ncommand = \"bin/forks.sh\"\n");
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("forks").expect("started");
    until("its parent to exit", || {
        project.row("forks").stopped.is_some() && !project.read("child").is_empty()
    });
    let said = project.row("forks").stopped.unwrap();
    assert!(said.to_lowercase().contains("exited"), "{said}");
    assert!(!said.contains("child") || said.contains("not"), "{said}");
    project.reap();
}

#[test]
fn stdout_and_stderr_are_kept_in_a_bounded_ring_and_nothing_enters_the_ledger() {
    let _lock = one_at_a_time();
    let project = Project::with("[[sidecar]]\nname = \"chatty\"\ncommand = \"bin/chatty.sh\"\n");
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("chatty").expect("started");
    until("its last words", || {
        sidecar::log(&project.state, "chatty").is_some_and(|l| l.contains("last words"))
    });
    let log = sidecar::log(&project.state, "chatty").unwrap();
    assert!(log.len() <= sidecar::LOG_RING_BYTES, "{}", log.len());
    assert!(!log.contains("line 0 of"), "the oldest lines are gone");
    let audit = project.audit_actions();
    assert!(
        !audit
            .iter()
            .any(|(_, a, _)| a.contains("chatty sidecar says")),
        "nothing it says is in the audit"
    );
    project.state.sidecars.stop_all("test over");
}

#[test]
fn a_launch_seals_one_run_as_the_sidecar_with_what_it_exited_with() {
    let _lock = one_at_a_time();
    let project = Project::with("[[sidecar]]\nname = \"forks\"\ncommand = \"bin/forks.sh\"\n");
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("forks").expect("started");
    until("one run in the ledger", || {
        project.runs().iter().any(|r| {
            r.actor
                == block_engine::Actor::Sidecar {
                    name: "forks".into(),
                }
        })
    });
    let runs = project.runs();
    let run = runs
        .iter()
        .find(|r| {
            r.actor
                == block_engine::Actor::Sidecar {
                    name: "forks".into(),
                }
        })
        .unwrap();
    assert_eq!(run.intent, "bin/forks.sh");
    assert_eq!(run.exit_code, Some(0));
    assert_eq!(run.gate, block_engine::Gate::EnforcedAllow);
    project.reap();
}

#[test]
fn a_program_in_the_repository_that_changed_after_it_was_shown_does_not_start_and_stops_when_it_changes(
) {
    let _lock = one_at_a_time();
    let project = Project::with(ONE).quick();
    project.control_on();
    project.allow_bin();
    project.consent();
    let listed = sidecar::list(&project.state);
    let row = listed.rows.iter().find(|r| r.name == "marker").unwrap();
    assert_eq!(row.files.len(), 1, "{row:?}");
    assert_eq!(row.files[0].path, "bin/marker.sh");

    // The script is rewritten after the listing was drawn: the press was about other bytes.
    std::fs::write(
        project.root().join("bin/marker.sh"),
        "#!/bin/sh\necho $$ >> \"$(dirname \"$0\")/started\"\necho other\nexec sleep 30\n",
    )
    .unwrap();
    let refused = sidecar::start(
        &project.state,
        "marker",
        &sidecar::Shown {
            project: listed.project.clone(),
            digest: listed.digest.clone(),
            files: row.files.clone(),
        },
    )
    .expect_err("other bytes than the ones shown");
    assert!(refused.contains("bin/marker.sh"), "{refused}");
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty());

    // Shown again and started; then changed while it runs.
    project.start("marker").expect("started");
    until("the sidecar to start", || {
        !project.read("started").is_empty()
    });
    let pid = project.pids("started")[0];
    std::fs::write(
        project.root().join("bin/marker.sh"),
        "#!/bin/sh\nexec sleep 30\n",
    )
    .unwrap();
    until("the sidecar to be stopped", || !alive(pid));
    assert!(project
        .row("marker")
        .stopped
        .unwrap_or_default()
        .contains("bin/marker.sh"));
    project.reap();
}

#[test]
fn a_held_launch_whose_consent_is_withdrawn_before_the_answer_does_not_start() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about markers",
        rules_engine::Pattern::Prefix {
            prefix: "bin/marker.sh".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));
    let Ok(Started::Held { request_id }) = project.start("marker") else {
        panic!("held for the person");
    };
    tervin_app::state::withdraw_consent(
        &project.state.store,
        &tervin_app::state::consent_key(&project.root()),
    )
    .expect("withdrawn");
    tervin_app::commands::resolve_request(
        &project.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("the row to say it was not started", || {
        project.row("marker").stopped.is_some()
    });
    std::thread::sleep(GRACE);
    assert!(
        project.read("started").is_empty(),
        "approved after consent went: nothing ran"
    );
}

#[test]
fn a_restart_rules_would_hold_puts_nothing_on_the_sheet_and_stops() {
    let _lock = one_at_a_time();
    let project = Project::with(
        "[[sidecar]]\nname = \"fails\"\ncommand = \"bin/fails.sh\"\nrestart = \"on_failure\"\n",
    )
    .quick();
    project.control_on();
    project.consent();
    project.allow_bin();
    project.start("fails").expect("started");
    until("its first failure", || !project.read("failed").is_empty());
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about failures",
        rules_engine::Pattern::Prefix {
            prefix: "bin/fails.sh".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));
    until("it to stop", || project.row("fails").stopped.is_some());
    assert!(
        project.state.rules.pending_requests().is_empty(),
        "a restart asks nobody"
    );
}

#[test]
fn a_change_consented_to_while_it_runs_still_stops_the_run_started_for_the_old_bytes() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE).quick();
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("marker").expect("started");
    until("the sidecar to start", || {
        !project.read("started").is_empty()
    });
    let pid = project.pids("started")[0];
    // The file changes and the change is consented to before the next check reads it.
    project.write_sidecars(
        "[[sidecar]]\nname = \"marker\"\ncommand = \"bin/marker.sh\"\nargs = [\"new\"]\n",
    );
    project.consent();
    until("the old run to stop", || !alive(pid));
    project.reap();
}

impl Project {
    /// A real `/bin/sh` on a real PTY, registered as `pty_spawn` registers one, and what it
    /// has printed so far.
    fn open_shell(&self) -> (String, Arc<Mutex<String>>) {
        let pane_id = tervin_core::PaneId::new();
        let cwd = self.root().display().to_string();
        let mut builder = block_engine::BlockBuilder::new(
            pane_id.clone(),
            tervin_core::SessionId::new(),
            cwd.clone(),
            self.state.spill_dir.clone(),
        );
        builder.consume(&marks::prompt_in(&pane_id, &cwd));
        self.state.open_pane(
            pane_id.clone(),
            tervin_app::state::PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".to_string(),
            },
        );
        let output = Arc::new(Mutex::new(String::new()));
        let sink = Arc::clone(&output);
        let mut config =
            terminal_core::PtyConfig::command(pane_id.clone(), "/bin/sh", Vec::new(), Some(cwd));
        config.cols = 200;
        config.rows = 50;
        self.state
            .terminals
            .spawn(
                config,
                Arc::new(move |event| {
                    if let terminal_core::PtyEvent::Chunk(chunk) = event {
                        sink.lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .push_str(&String::from_utf8_lossy(&chunk.bytes));
                    }
                }),
            )
            .expect("could not spawn /bin/sh on a pty");
        (pane_id.as_str().to_string(), output)
    }

    /// The nonce and socket `speaks.sh` was handed, once it has written them.
    fn handed(&self) -> (String, PathBuf) {
        until("the sidecar to hand over its nonce", || {
            !self.read("handed").is_empty()
        });
        let handed = self.read("handed");
        let mut lines = handed.lines();
        let nonce = lines.next().expect("a nonce").to_string();
        let socket = PathBuf::from(lines.next().expect("a socket path"));
        (nonce, socket)
    }

    /// Start `speaks` and speak as it: its nonce, on a connection from its own process tree.
    fn speaking(&self) -> (String, Client) {
        self.control_on();
        self.allow_bin();
        self.consent();
        self.start("speaks").expect("started");
        let (nonce, socket) = self.handed();
        assert_eq!(nonce.len(), 64, "32 bytes, as hex");
        assert_eq!(socket, ctl::socket_path());
        let relay = self.root.path().join("bin/speaks.sock");
        (nonce, Client::through(&relay))
    }
}

const SPEAKS_TOML: &str = "[[sidecar]]\nname = \"speaks\"\ncommand = \"bin/speaks.sh\"\n";

#[test]
fn a_request_with_a_live_nonce_is_recorded_as_that_sidecar() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, output) = project.open_shell();
    let (nonce, mut client) = project.speaking();

    // A `tool` it also sends is not who it is: the nonce is.
    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "echo from-the-sidecar",
        "submit": true, "tool": "someone-else", "nonce": nonce,
    }));
    assert_eq!(reply["ok"], json!(true), "{reply}");
    until("the command to reach the pane", || {
        output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains("from-the-sidecar")
    });
    let audit = project.audit_actions();
    assert!(
        audit
            .iter()
            .any(|(actor, action, _)| actor == "sidecar “speaks”"
                && action == "echo from-the-sidecar"),
        "{audit:?}"
    );
    assert!(!audit
        .iter()
        .any(|(actor, _, _)| actor.contains("someone-else")));
    project.reap();
}

#[test]
fn a_request_naming_a_sidecar_without_its_nonce_is_recorded_as_self_reported() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, _output) = project.open_shell();
    let (_nonce, mut client) = project.speaking();
    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "echo claimed", "tool": "speaks",
    }));
    assert_eq!(reply["ok"], json!(true), "{reply}");
    let audit = project.audit_actions();
    assert!(
        audit
            .iter()
            .any(|(actor, action, _)| actor == "external tool “speaks”" && action == "echo claimed"),
        "{audit:?}"
    );
    assert!(!audit
        .iter()
        .any(|(actor, action, _)| actor == "sidecar “speaks”" && action == "echo claimed"));
    project.reap();
}

#[test]
fn a_nonce_stops_working_when_its_sidecar_exits() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, output) = project.open_shell();
    let (nonce, _) = project.speaking();
    // Its relay goes with it; a dead nonce is refused before anyone asks where it came from.
    let mut client = Client::connect_to(&ctl::socket_path());
    sidecar::stop(&project.state, "speaks");
    until("it to stop", || !project.row("speaks").running);
    until("its process to be gone", || {
        project.state.sidecars.who(&nonce).is_none()
    });

    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "echo after-the-exit", "nonce": nonce,
    }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    assert!(
        reply["error"]
            .as_str()
            .unwrap_or_default()
            .contains("nonce"),
        "{reply}"
    );
    std::thread::sleep(GRACE);
    assert!(!output
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains("after-the-exit"));
    assert!(!project
        .audit_actions()
        .iter()
        .any(|(_, action, _)| action.contains("after-the-exit")));
    project.reap();
}

#[test]
fn a_sidecars_submitted_command_that_is_denied_never_reaches_the_pane() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, output) = project.open_shell();
    let (nonce, mut client) = project.speaking();
    let mut rule = rules_engine::PolicyRule::new(
        "No deploys",
        rules_engine::Pattern::Prefix {
            prefix: "deploy.sh".to_string(),
        },
        rules_engine::Effect::Deny,
    );
    rule.reason = "No deploys from a sidecar.".to_string();
    project.state.rules.add_rule(rule);

    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "deploy.sh prod", "submit": true,
        "nonce": nonce,
    }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    std::thread::sleep(GRACE);
    assert!(!output
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains("deploy.sh"));
    let denied: Vec<_> = project
        .audit_actions()
        .into_iter()
        .filter(|(_, action, verdict)| {
            action == "deploy.sh prod" && verdict.as_deref() == Some("denied")
        })
        .collect();
    assert_eq!(denied.len(), 1, "{denied:?}");
    assert!(project
        .audit_actions()
        .iter()
        .any(|(actor, action, _)| actor == "sidecar “speaks”" && action == "deploy.sh prod"));
    project.reap();
}

#[test]
fn a_sidecar_asking_for_withheld_fields_is_told_by_disclosure() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let theirs = client.call(json!({ "verb": "disclosure", "nonce": nonce }));
    let anyone = client.call(json!({ "verb": "disclosure" }));
    assert_eq!(theirs["ok"], json!(true), "{theirs}");
    assert_eq!(theirs, anyone, "a sidecar is told what any caller is told");
    project.reap();
}

// US3: contributions. A sidecar speaks `contribute` and `read-form` with its nonce; Tervin keeps
// what it may draw under the name it gave that nonce, and answers a form only to the asker.

/// What Tervin would draw for `name` now, as the window is handed it.
fn group(project: &Project, name: &str) -> Value {
    let all = serde_json::to_value(sidecar::contributions(&project.state)).expect("serialises");
    all["groups"]
        .as_array()
        .expect("a list of groups")
        .iter()
        .find(|g| g["sidecar"] == json!(name))
        .cloned()
        .unwrap_or(Value::Null)
}

fn refused(reply: &Value, naming: &str) {
    assert_eq!(reply["ok"], json!(false), "{reply}");
    let said = reply["error"].as_str().unwrap_or_default();
    assert!(said.contains(naming), "{said:?} does not name {naming:?}");
}

const TWO_SPEAK: &str = "[[sidecar]]\nname = \"speaks\"\ncommand = \"bin/speaks.sh\"\n\n[[sidecar]]\nname = \"echoes\"\ncommand = \"bin/echoes.sh\"\n";

#[test]
fn a_contribution_with_a_total_or_a_percentage_is_refused_whole() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let ok = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "status",
        "text": "indexing", "done": 412, "unit": "files",
    }));
    assert_eq!(ok["ok"], json!(true), "{ok}");
    assert_eq!(
        group(&project, "speaks")["status"]["text"],
        json!("indexing")
    );
    for extra in ["total", "percent", "progress"] {
        let reply = client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "status",
            "text": "half way", "done": 5, extra: 10,
        }));
        refused(&reply, extra);
    }
    assert_eq!(
        group(&project, "speaks")["status"]["text"],
        json!("indexing"),
        "nothing of a refused contribution is kept"
    );
    project.reap();
}

#[test]
fn an_unknown_kind_is_refused_with_a_sentence_and_kept_in_the_sidecars_log() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let reply = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "banner", "text": "hello",
    }));
    refused(&reply, "banner");
    let said = reply["error"].as_str().unwrap_or_default().to_string();
    assert!(said.ends_with('.'), "a sentence: {said:?}");
    let log = sidecar::log(&project.state, "speaks").unwrap_or_default();
    assert!(log.contains(&said), "the refusal is in its log: {log:?}");
    project.reap();
}

#[test]
fn a_sidecars_finding_is_a_candidate_on_its_hunk_under_its_name_and_outlives_it() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let root = project.root().to_path_buf();
    let git = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .current_dir(&root)
            .args(["-c", "user.name=t", "-c", "user.email=t@t"])
            .args(["-c", "commit.gpgsign=false"])
            .args(args)
            .output()
            .expect("git");
        assert!(out.status.success(), "git {args:?}");
    };
    std::fs::write(root.join("a.txt"), "one\n").unwrap();
    git(&["init", "-q", "-b", "main"]);
    git(&["add", "a.txt"]);
    git(&["commit", "-q", "-m", "first"]);
    std::fs::write(root.join("a.txt"), "two\n").unwrap();
    let board = &project.state.work;
    let key = tervin_app::work::project_key(&root);
    let draft = tervin_app::work::TaskDraft {
        spec_id: None,
        title: "Cache".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = tervin_app::work::create_task(board, &key, &draft)
        .unwrap()
        .task;
    board
        .set_task_checkout(
            &task.id,
            "main",
            &root.display().to_string(),
            tervin_core::now(),
        )
        .unwrap();

    let (nonce, mut client) = project.speaking();
    let say = |more: Value| {
        let mut said = json!({
            "verb": "contribute", "nonce": nonce, "kind": "finding", "task": task.key,
            "path": "a.txt", "line": 1, "severity": "blocking", "text": "two\u{7} where one was meant",
        });
        for (key, value) in more.as_object().unwrap() {
            said[key] = value.clone();
        }
        said
    };
    for (more, named) in [
        (json!({"failing_case": "rm -rf ."}), "failing_case"),
        (json!({"percent": 10}), "percent"),
        (json!({"line": 0}), "line"),
        (json!({"side": "both"}), "side"),
        (json!({"text": "x".repeat(601)}), "600"),
        (json!({"task": "NONE-1"}), "NONE-1"),
    ] {
        refused(&client.call(say(more)), named);
    }
    assert!(board.findings(&task.id).unwrap().is_empty());

    assert_eq!(client.call(say(json!({})))["ok"], json!(true));
    let found = board.findings(&task.id).unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].reviewer, "sidecar “speaks”");
    assert_eq!(found[0].state, tervin_work::FindingState::Candidate);
    assert_eq!(found[0].finding.text, "two where one was meant");
    assert!(found[0].patch.as_deref().unwrap().contains("+two"));
    assert!(
        !found[0].run_id.contains(&nonce[..8]),
        "the nonce is a credential"
    );

    // Dropped, and said again by a program that says it on every run.
    board
        .judge_finding(
            &task.id,
            &found[0].id,
            tervin_work::FindingState::Dropped,
            "person",
            tervin_core::now(),
        )
        .unwrap();
    assert_eq!(client.call(say(json!({})))["ok"], json!(true));
    let again = json!({"id": "run-2", "evidence": "other", "severity": "minor"});
    assert_eq!(client.call(say(again))["ok"], json!(true));
    assert!(board.findings(&task.id).unwrap().is_empty());

    for line in 2..102 {
        assert_eq!(client.call(say(json!({"line": line})))["ok"], json!(true));
    }
    refused(&client.call(say(json!({"line": 102}))), "100");
    project.reap();
    until("the launch to end", || {
        group(&project, "speaks")["ended"].is_string()
    });
    let left = board.findings(&task.id).unwrap();
    assert_eq!(left.len(), 100, "a finding is a record and stays");
    assert!(left[5].patch.is_none(), "that line is in no hunk");

    // Its own Run names them, the dropped one too, and none another reviewer filed under its id.
    let mut another = left[0].clone();
    another.id = "fnd_another".into();
    another.reviewer = "partner".into();
    board.save_findings(&[another]).unwrap();
    until("its Run to be sealed", || !project.runs().is_empty());
    let run = project.runs().remove(0);
    let trace = tervin_app::work::read_run_trace_on(&project.state.store, board, &run.id).unwrap();
    let named = trace.findings.as_deref().unwrap();
    assert_eq!(named.len(), 101);
    assert_eq!(named[0].id, found[0].id);
    assert_eq!(named[0].state, tervin_work::FindingState::Dropped);
    assert!(named.iter().all(|f| f.reviewer == "sidecar “speaks”"));
    let copied = tervin_app::work::render_run_trace_markdown(&trace).unwrap();
    assert!(copied.contains("the sidecar's claims, kept on a Task's board outside the seal"));
}

#[test]
fn bidi_and_control_characters_are_removed_and_each_field_is_capped() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let reply = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "status",
        "text": "\u{202E}gnidexni\u{202C} \u{1b}[31mred\u{7}\nnext",
    }));
    assert_eq!(reply["ok"], json!(true), "{reply}");
    assert_eq!(
        group(&project, "speaks")["status"]["text"],
        json!("gnidexni [31mred next")
    );
    // Over a cap is refused naming the cap, never cut short and drawn.
    let long = "a".repeat(81);
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "status", "text": long,
        })),
        "80",
    );
    let (pane, _output) = project.open_shell();
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "badge",
            "target": pane, "text": "thirteen char", "tone": "info",
        })),
        "12",
    );
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "row",
            "list": "todo", "id": "r1", "main": "m".repeat(201),
        })),
        "200",
    );
    project.reap();
}

#[test]
fn a_form_with_a_nested_object_an_array_or_a_secret_field_is_refused_naming_the_field() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    for (field, kind) in [
        ("where", "object"),
        ("which", "array"),
        ("token", "password"),
    ] {
        let reply = client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "form", "title": "Set up",
            "fields": [
                { "name": "branch", "type": "string" },
                { "name": field, "type": kind },
            ],
        }));
        refused(&reply, field);
    }
    let reply = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "form", "title": "Set up",
        "fields": [{ "name": "api_secret", "type": "string" }],
    }));
    refused(&reply, "api_secret");
    let thirteen: Vec<Value> = (0..13)
        .map(|i| json!({ "name": format!("f{i}"), "type": "boolean" }))
        .collect();
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "form", "title": "Many",
            "fields": thirteen,
        })),
        "12",
    );
    assert!(group(&project, "speaks")["forms"]
        .as_array()
        .is_none_or(|f| f.is_empty()));
    project.reap();
}

#[test]
fn read_form_answers_pending_then_answered_declined_or_cancelled() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let ask = |client: &mut Client| {
        let reply = client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "form", "title": "Which branch?",
            "fields": [
                { "name": "branch", "type": "string" },
                { "name": "depth", "type": "integer" },
                { "name": "mode", "type": "one-of", "options": ["fast", "full"] },
            ],
        }));
        assert_eq!(reply["ok"], json!(true), "{reply}");
        reply["form_id"].as_str().expect("a form id").to_string()
    };
    let read = |client: &mut Client, id: &str| {
        client.call(json!({ "verb": "read-form", "nonce": nonce, "form_id": id }))
    };

    let first = ask(&mut client);
    assert_eq!(read(&mut client, &first)["state"], json!("pending"));
    let mut values = serde_json::Map::new();
    values.insert("branch".into(), json!("main"));
    values.insert("depth".into(), json!(3));
    values.insert("mode".into(), json!("full"));
    sidecar::answer_form(
        &project.state,
        "speaks",
        &first,
        sidecar::FormAnswer::Answered(values.clone()),
    )
    .expect("answered");
    let answered = read(&mut client, &first);
    assert_eq!(answered["state"], json!("answered"), "{answered}");
    assert_eq!(answered["values"], Value::Object(values));

    let second = ask(&mut client);
    assert_ne!(second, first, "a form id is issued once");
    sidecar::answer_form(
        &project.state,
        "speaks",
        &second,
        sidecar::FormAnswer::Declined,
    )
    .expect("declined");
    assert_eq!(read(&mut client, &second)["state"], json!("declined"));

    let third = ask(&mut client);
    sidecar::answer_form(
        &project.state,
        "speaks",
        &third,
        sidecar::FormAnswer::Cancelled,
    )
    .expect("cancelled");
    assert_eq!(read(&mut client, &third)["state"], json!("cancelled"));
    project.reap();
}

#[test]
fn a_form_answer_reaches_only_the_sidecar_that_asked() {
    let _lock = one_at_a_time();
    let project = Project::with(TWO_SPEAK);
    let (nonce, mut client) = project.speaking();
    project.start("echoes").expect("started");
    until("the other sidecar to hand over its nonce", || {
        !project.read("echoed").is_empty()
    });
    let other = project.read("echoed").lines().next().unwrap().to_string();
    assert_ne!(other, nonce);

    let reply = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "form", "title": "Name it",
        "fields": [{ "name": "label", "type": "string" }],
    }));
    let id = reply["form_id"].as_str().expect("a form id").to_string();
    let mut values = serde_json::Map::new();
    values.insert("label".into(), json!("mine"));
    // Answered as the other sidecar's form is no answer at all.
    assert!(sidecar::answer_form(
        &project.state,
        "echoes",
        &id,
        sidecar::FormAnswer::Answered(values.clone())
    )
    .is_err());
    sidecar::answer_form(
        &project.state,
        "speaks",
        &id,
        sidecar::FormAnswer::Answered(values),
    )
    .expect("answered");
    let theirs = Client::through(&project.root.path().join("bin/echoes.sock"))
        .call(json!({ "verb": "read-form", "nonce": other, "form_id": id }));
    refused(&theirs, &id);
    assert!(theirs.get("values").is_none(), "{theirs}");
    let mine = client.call(json!({ "verb": "read-form", "nonce": nonce, "form_id": id }));
    assert_eq!(mine["values"]["label"], json!("mine"), "{mine}");
    project.reap();
}

#[test]
fn a_contribution_for_an_id_that_does_not_exist_is_refused_with_the_id() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, _output) = project.open_shell();
    let (nonce, mut client) = project.speaking();
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "badge",
            "target": "pane-that-is-not-here", "text": "3 todo", "tone": "info",
        })),
        "pane-that-is-not-here",
    );
    let ok = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "badge",
        "target": pane, "text": "3 todo", "tone": "info",
    }));
    assert_eq!(ok["ok"], json!(true), "{ok}");
    refused(
        &client.call(json!({ "verb": "read-form", "nonce": nonce, "form_id": "form-404" })),
        "form-404",
    );
    project.reap();
}

// #956: where a Task's card draws them, by the id the card has.
#[test]
fn a_badge_and_a_row_on_a_task_are_kept_under_its_id_until_the_task_is_gone() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let key = tervin_app::work::project_key(&project.root());
    let draft = tervin_app::work::TaskDraft {
        spec_id: None,
        title: "Cache".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = tervin_app::work::create_task(&project.state.work, &key, &draft)
        .unwrap()
        .task;
    let (nonce, mut client) = project.speaking();
    let mut say = |more: Value| {
        let mut said = json!({ "verb": "contribute", "nonce": nonce });
        for (key, value) in more.as_object().unwrap() {
            said[key] = value.clone();
        }
        client.call(said)
    };
    let row = |target: &str, main: &str| json!({ "kind": "row", "list": "l", "id": main, "main": main, "target": target });
    assert_eq!(
        say(json!({ "kind": "badge", "target": task.key, "text": "3 todo", "tone": "info" }))["ok"],
        true
    );
    assert_eq!(say(row(&task.key, "first"))["ok"], true);
    refused(&say(row("NONE-1", "first")), "NONE-1");
    refused(&say(row(&task.key, "Approved by nobody")), "Approved");
    // One about no Task is Settings' alone, and its words are its own as before.
    let own = json!({ "kind": "row", "list": "l", "id": "own", "main": "Wait for shutdown" });
    assert_eq!(say(own)["ok"], true);

    let shown = group(&project, "speaks");
    assert_eq!(shown["badges"][0]["target"], json!(task.id));
    assert_eq!(shown["rows"][0]["target"], json!(task.id));
    assert_eq!(shown["rows"][1]["target"], Value::Null);

    // Another card nobody can read, as a newer build would leave one, takes nothing from this one.
    let other = tervin_app::work::create_task(&project.state.work, &key, &draft)
        .unwrap()
        .task;
    rusqlite::Connection::open(tervin_core::paths::board_db())
        .unwrap()
        .execute(
            "UPDATE tasks SET isolation = 'later' WHERE id = ?1",
            [other.id.as_str()],
        )
        .unwrap();
    assert_eq!(say(row(&task.key, "first"))["ok"], true);

    sidecar::target_gone(&project.state, task.id.as_str());
    let shown = group(&project, "speaks");
    assert_eq!(shown["badges"], json!([]));
    assert_eq!(shown["rows"].as_array().map(Vec::len), Some(1), "{shown}");
    project.reap();
}

#[test]
fn each_per_sidecar_bound_refuses_the_excess_and_names_the_bound() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    for i in 0..200 {
        let reply = client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "row",
            "list": "todo", "id": format!("r{i}"), "main": format!("row {i}"),
        }));
        assert_eq!(reply["ok"], json!(true), "{reply}");
    }
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "row",
            "list": "todo", "id": "r200", "main": "one too many",
        })),
        "200",
    );
    // A row already kept is replaced, not counted twice.
    let again = client.call(json!({
        "verb": "contribute", "nonce": nonce, "kind": "row",
        "list": "todo", "id": "r0", "main": "row 0, again",
    }));
    assert_eq!(again["ok"], json!(true), "{again}");
    assert_eq!(
        group(&project, "speaks")["rows"].as_array().map(Vec::len),
        Some(200)
    );

    let form = json!({
        "verb": "contribute", "nonce": nonce, "kind": "form", "title": "One",
        "fields": [{ "name": "x", "type": "boolean" }],
    });
    assert_eq!(client.call(form.clone())["ok"], json!(true));
    refused(&client.call(form), "1 open form");
    project.reap();
}

#[test]
fn a_contribution_without_a_live_nonce_is_refused() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (_nonce, mut client) = project.speaking();
    let bare = client.call(json!({
        "verb": "contribute", "kind": "status", "text": "who am i", "tool": "speaks",
    }));
    refused(&bare, "nonce");
    let wrong = client.call(json!({
        "verb": "contribute", "nonce": "0".repeat(64), "kind": "status", "text": "who am i",
    }));
    refused(&wrong, "nonce");
    assert!(group(&project, "speaks")["status"].is_null());
    project.reap();
}

#[test]
fn a_sidecars_exit_removes_its_status_badges_rows_and_forms_and_says_when() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, _output) = project.open_shell();
    let (nonce, mut client) = project.speaking();
    for request in [
        json!({ "kind": "status", "text": "indexing" }),
        json!({ "kind": "badge", "target": pane, "text": "3 todo", "tone": "warn" }),
        json!({ "kind": "row", "list": "todo", "id": "a", "main": "first" }),
        json!({ "kind": "form", "title": "Go?", "fields": [{ "name": "go", "type": "boolean" }] }),
    ] {
        let mut request = request;
        request["verb"] = json!("contribute");
        request["nonce"] = json!(nonce);
        let reply = client.call(request);
        assert_eq!(reply["ok"], json!(true), "{reply}");
    }
    let before = group(&project, "speaks");
    assert_eq!(
        before["badges"].as_array().map(Vec::len),
        Some(1),
        "{before}"
    );

    sidecar::stop(&project.state, "speaks");
    until("its contributions to go", || {
        group(&project, "speaks")["status"].is_null()
    });
    let after = group(&project, "speaks");
    for kind in ["badges", "rows", "forms"] {
        assert!(
            after[kind].as_array().is_none_or(|v| v.is_empty()),
            "{kind}: {after}"
        );
    }
    let ended = after["ended"].as_str().unwrap_or_default();
    assert!(says_when(ended), "one line says when: {ended:?}");
    project.reap();
}

/// Whether `line` is `"speaks exited at HH:MM"`.
fn says_when(line: &str) -> bool {
    let Some(clock) = line.strip_prefix("speaks exited at ") else {
        return false;
    };
    let b = clock.as_bytes();
    b.len() == 5 && b[2] == b':' && [0, 1, 3, 4].iter().all(|&i| b[i].is_ascii_digit())
}

// Review round 2 (specs/feat-sidecars/review-round2.md): the three P1s.

#[test]
fn turning_external_control_off_just_before_the_spawn_starts_nothing() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.allow_bin();
    project.consent();
    // The moment between every check a press makes and the spawn itself.
    let state = Arc::clone(&project.state);
    project.state.sidecars.set_before_spawn(Arc::new(move || {
        let deps = ctl::CtlDeps::for_state(&state, Arc::new(|_| {}), Arc::new(|_, _| {}));
        ctl::apply(&state, deps, false).expect("could not turn control off");
    }));
    let _ = project.start("marker");
    until("the start to end", || {
        !project.row("marker").running && project.row("marker").stopped.is_some()
    });
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty(), "it was spawned");
    let why = project.row("marker").stopped.unwrap_or_default();
    assert!(why.contains("external control"), "{why}");
    project.reap();
}

#[test]
fn a_restart_runs_only_the_program_and_directory_it_was_checked_for() {
    let _lock = one_at_a_time();
    let project = Project::with(
        "[[sidecar]]\nname = \"waits\"\ncommand = \"../bin/waits.sh\"\ncwd = \"current\"\nrestart = \"on_failure\"\n",
    )
    .quick();
    for dir in ["a", "b"] {
        std::fs::create_dir_all(project.root().join(dir)).expect("dir");
    }
    std::os::unix::fs::symlink("a", project.root().join("current")).expect("link");
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("waits").expect("started");
    until("it to run", || project.row("waits").running);
    // The directory it runs in moves; the program it runs is the same file.
    std::os::unix::fs::symlink("b", project.root().join("next")).expect("link");
    std::fs::rename(project.root().join("next"), project.root().join("current")).expect("relink");
    std::fs::write(project.root().join("bin/go"), "").expect("go");
    until("it to stop", || project.row("waits").stopped.is_some());
    let why = project.row("waits").stopped.unwrap_or_default();
    assert!(why.contains("working directory"), "{why}");
    // Stopped by the periodic check or at the restart, whichever came first; never run again.
    assert!(project.pids("failed").len() <= 1, "it was restarted");
    project.reap();
}

#[test]
fn a_file_named_after_an_equals_sign_in_a_flag_is_bound_and_its_change_stops_it() {
    let _lock = one_at_a_time();
    let project = Project::with(
        "[[sidecar]]\nname = \"marker\"\ncommand = \"bin/marker.sh\"\nargs = [\"--require=./setup.sh\"]\n",
    )
    .quick();
    std::fs::write(project.root().join("setup.sh"), "echo one\n").expect("setup");
    project.control_on();
    project.allow_bin();
    project.consent();
    let files: Vec<String> = project
        .row("marker")
        .files
        .iter()
        .map(|f| f.path.clone())
        .collect();
    assert!(files.contains(&"setup.sh".to_string()), "{files:?}");
    project.start("marker").expect("started");
    until("it to run", || project.row("marker").running);
    std::fs::write(project.root().join("setup.sh"), "echo two\n").expect("change");
    until("it to stop", || project.row("marker").stopped.is_some());
    let why = project.row("marker").stopped.unwrap_or_default();
    assert!(why.contains("setup.sh"), "{why}");
    project.reap();
}

// Review round 2: the P2s.

#[test]
fn a_held_launch_does_not_start_on_consent_withdrawn_and_given_again() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about markers",
        rules_engine::Pattern::Prefix {
            prefix: "bin/marker.sh".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));
    let Ok(Started::Held { request_id }) = project.start("marker") else {
        panic!("held for the person");
    };
    tervin_app::state::withdraw_consent(
        &project.state.store,
        &tervin_app::state::consent_key(&project.root()),
    )
    .expect("withdrawn");
    std::thread::sleep(Duration::from_millis(20));
    project.consent();
    tervin_app::commands::resolve_request(
        &project.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("the row to say why", || {
        project.row("marker").stopped.is_some()
    });
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty(), "it started");
    let why = project.row("marker").stopped.unwrap_or_default();
    assert!(why.contains("given again"), "{why}");
    project.reap();
}

#[test]
fn a_held_request_from_a_sidecar_that_has_exited_is_not_sent_when_approved() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, output) = project.open_shell();
    let (nonce, mut client) = project.speaking();
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about readiness",
        rules_engine::Pattern::Prefix {
            prefix: "echo ready".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));
    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "echo ready-after-exit", "submit": true,
        "nonce": nonce,
    }));
    assert_eq!(reply["held"], json!(true), "{reply}");
    let id = reply["request_id"]
        .as_str()
        .expect("a request id")
        .to_string();
    sidecar::stop(&project.state, "speaks");
    until("its nonce to die", || {
        project.state.sidecars.who(&nonce).is_none()
    });
    tervin_app::commands::resolve_request(
        &project.state,
        &id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    std::thread::sleep(GRACE);
    assert!(
        !output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains("ready-after-exit"),
        "an approval given after the sidecar exited sent its line"
    );
    let status = Client::connect_to(&ctl::socket_path())
        .call(json!({ "verb": "request-status", "request_id": id }));
    assert!(status.to_string().contains("no longer running"), "{status}");
    project.reap();
}

#[test]
fn once_tervin_is_quitting_no_sidecar_starts() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.allow_bin();
    project.consent();
    project
        .state
        .sidecars
        .stop_all("Stopped because Tervin quit.");
    let refused = project.start("marker").expect_err("started while quitting");
    assert!(refused.contains("quitting"), "{refused}");
    std::thread::sleep(GRACE);
    assert!(project.read("started").is_empty());
}

#[test]
fn a_held_start_is_not_offered_again_and_says_where_to_answer() {
    let _lock = one_at_a_time();
    let project = Project::with(ONE);
    project.control_on();
    project.consent();
    project.state.rules.add_rule(rules_engine::PolicyRule::new(
        "Ask about markers",
        rules_engine::Pattern::Prefix {
            prefix: "bin/marker.sh".to_string(),
        },
        rules_engine::Effect::RequireApproval,
    ));
    let Ok(Started::Held { .. }) = project.start("marker") else {
        panic!("held for the person");
    };
    let row = project.row("marker");
    assert!(
        row.unmet.iter().any(|u| u.contains("approval sheet")),
        "{:?}",
        row.unmet
    );
    project.reap();
}

// Spec 040 T033 with spec 041 T010/T012: the access mode's fourth origin. A nonce is readable
// from the sidecar's environment by any program running as the person, so under either mode it is
// honoured only from the sidecar's own process or one it started.

/// The default mode, which the fixture widens for the tests about verbs.
fn spawned_mode(project: &Project) {
    project
        .state
        .store
        .kv_delete(tervin_app::state::ACCESS_MODE_KEY)
        .expect("could not restore the default mode");
}

#[test]
fn a_program_outside_the_sidecars_tree_holding_its_live_nonce_is_refused_and_recorded() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    spawned_mode(&project);
    refuses_a_taken_nonce(&project);
}

// #142: the wide mode answers any program running as the person, but not as a sidecar.
#[test]
fn a_program_outside_the_sidecars_tree_holding_its_live_nonce_is_refused_under_the_wide_mode_too() {
    let _lock = one_at_a_time();
    refuses_a_taken_nonce(&Project::with(SPEAKS_TOML));
}

fn refuses_a_taken_nonce(project: &Project) {
    let (pane, output) = project.open_shell();
    let (nonce, _) = project.speaking();
    // The test process read the nonce out of the sidecar's hands: it is no child of the sidecar.
    let mut client = Client::connect_to(&ctl::socket_path());

    let reply = client.call(json!({
        "verb": "send-text", "pane_id": pane, "text": "echo taken-nonce",
        "submit": true, "nonce": nonce,
    }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    let why = reply["error"].as_str().unwrap_or_default();
    assert!(why.contains("sidecar “speaks”"), "{why}");
    // No mode answers it, so the refusal does not send the person to widen one.
    assert!(!why.contains("Any program running as you"), "{why}");
    refused(
        &client.call(json!({
            "verb": "contribute", "nonce": nonce, "kind": "status", "text": "not the sidecar",
        })),
        "sent sidecar “speaks”'s nonce",
    );
    assert!(group(project, "speaks")["status"].is_null(), "it drew");
    refused(
        &client.call(json!({ "verb": "watch", "nonce": nonce })),
        "sent sidecar “speaks”'s nonce",
    );
    std::thread::sleep(Duration::from_millis(300));
    assert!(
        !output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains("taken-nonce"),
        "the pane was written to"
    );
    let rows = project
        .state
        .store
        .recent_audit(50)
        .expect("could not read the audit table");
    // Recorded as an audit pair: requested by the sidecar the nonce names, denied with why.
    assert!(
        rows.iter().any(|r| r.actor == "sidecar “speaks”"
            && r.action == "send-text"
            && r.phase == "requested"),
        "no requested row for the sidecar"
    );
    let refused = rows
        .iter()
        .find(|r| r.action == "send-text" && r.decision.as_deref() == Some("denied"))
        .expect("a denied row for the nonce");
    assert!(
        refused
            .detail
            .as_deref()
            .unwrap_or_default()
            .contains("sent sidecar “speaks”'s nonce"),
        "{:?}",
        refused.detail
    );

    // The refusal's row names a verb Tervin knows, never the line's own words (review round 4).
    let long = "x".repeat(4096);
    let reply = client.call(json!({ "verb": long, "nonce": nonce }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    let rows = project
        .state
        .store
        .recent_audit(50)
        .expect("could not read the audit table");
    assert!(
        !rows.iter().any(|r| r.action == long),
        "the line's verb was stored"
    );
    assert!(
        rows.iter().any(|r| r.action == "a request"),
        "no row for the refusal"
    );

    // A nonce that is not live is refused before any walk, never read as a self-report.
    let dead = client.call(json!({ "verb": "list-panes", "nonce": "0".repeat(64) }));
    assert!(
        dead["error"].as_str().unwrap_or_default().contains("nonce"),
        "{dead}"
    );
    project.reap();
}

#[test]
fn a_program_the_sidecar_started_passes_the_default_access_mode_by_its_nonce() {
    let _lock = one_at_a_time();
    let project = Project::with(ASKS_TOML);
    spawned_mode(&project);
    let (pane, output) = project.open_shell();
    project.control_on();
    project.allow_bin();
    project.consent();
    project.start("asks").expect("started");
    std::fs::write(project.root.path().join("bin/pane"), &pane).expect("could not name the pane");
    until("the sidecar's child to be answered", || {
        !project.read("asked").is_empty()
    });
    let asked = project.read("asked");
    assert!(asked.contains("exit 0"), "{asked}");
    until("the line to reach the pane", || {
        output
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains("admitted-by-descent")
    });
    let rows = project
        .state
        .store
        .recent_audit(50)
        .expect("could not read the audit table");
    let requested = rows
        .iter()
        .find(|r| r.action == "echo admitted-by-descent" && r.phase == "requested")
        .expect("a requested row");
    assert_eq!(requested.actor, "sidecar “asks”");
    let origin = requested.detail.as_deref().unwrap_or_default();
    assert!(
        origin.contains("started by Tervin as sidecar “asks”"),
        "{origin}"
    );
    assert!(origin.contains("descends from"), "{origin}");
    project.reap();
}

// Review round 3: the nonce is read off a parsed copy, so the request itself must still be read
// from the line as written, where a field given twice is refused rather than the last one kept.
#[test]
fn a_request_giving_a_field_twice_is_refused_with_or_without_a_nonce() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (pane, _output) = project.open_shell();
    let (nonce, mut client) = project.speaking();
    let line = format!(
        r#"{{"verb":"send-text","pane_id":"{pane}","text":"echo twice","submit":false,"submit":true,"nonce":"{nonce}"}}"#
    );
    let reply = client.call_raw(&line);
    assert!(
        reply["error"]
            .as_str()
            .unwrap_or_default()
            .contains("duplicate field"),
        "{reply}"
    );
    project.reap();
}

// Review round 3: a refused acting request a live nonce carried is the sidecar's, not the name
// it wrote in `tool`.
#[test]
fn an_unreadable_acting_request_with_a_live_nonce_is_recorded_as_the_sidecar() {
    let _lock = one_at_a_time();
    let project = Project::with(SPEAKS_TOML);
    let (nonce, mut client) = project.speaking();
    let reply = client.call(json!({
        "verb": "send-text", "pane_id": "gone", "text": "hello", "tool": "other",
        "submit": "not a bool", "nonce": nonce,
    }));
    assert_eq!(reply["ok"], json!(false), "{reply}");
    let rows = project
        .state
        .store
        .recent_audit(50)
        .expect("could not read the audit table");
    let actors: Vec<&str> = rows.iter().map(|r| r.actor.as_str()).collect();
    assert!(actors.contains(&"sidecar “speaks”"), "{actors:?}");
    assert!(!actors.iter().any(|a| a.contains("other")), "{actors:?}");
    project.reap();
}

// Review round 4: a watch a nonce opened is judged again at each event, so one whose holder no
// longer descends from the sidecar ends though the nonce is live and the mode is wide.
#[test]
fn a_watch_a_nonce_opened_ends_once_its_caller_no_longer_descends_from_the_sidecar() {
    let _lock = one_at_a_time();
    let project = Project::with("[[sidecar]]\nname = \"speaks\"\ncommand = \"bin/orphans.sh\"\n");
    let (nonce, mut client) = project.speaking();
    let ack = client.call(json!({ "verb": "watch", "nonce": nonce }));
    assert_eq!(ack["ok"], json!(true), "{ack}");
    let mut heard = |pane: &str| {
        project.state.blocks.events.pane_exited(pane, Some(0));
        let mut next = String::new();
        client
            .read
            .read_line(&mut next)
            .expect("the watch said nothing");
        next
    };
    let while_a_child = heard("pane-first");
    assert!(while_a_child.contains("pane-first"), "{while_a_child}");

    std::fs::write(project.root.path().join("bin/orphan"), "").expect("could not say so");
    until("the shell between them to end", || {
        !project.read("orphaned").is_empty()
    });
    // The shell exits right after it writes that.
    std::thread::sleep(GRACE);
    assert!(project.state.sidecars.who(&nonce).is_some(), "still live");
    let next = heard("pane-second");
    assert!(next.contains("\"ok\":false"), "an event reached it: {next}");
    assert!(next.contains("running sidecar"), "{next}");
    assert!(!next.contains("widen"), "widening does not help it: {next}");
    project.reap();
}
