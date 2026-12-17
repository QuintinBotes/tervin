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
/// Hands the nonce and the socket path it was given to the test, then waits.
const SPEAKS: &str = "#!/bin/sh\nprintf '%s\\n%s\\n' \"$TERVIN_SIDECAR_TOKEN\" \"$TERVIN_CTL_SOCKET\" > \"$(dirname \"$0\")/handed.tmp\"\nmv \"$(dirname \"$0\")/handed.tmp\" \"$(dirname \"$0\")/handed\"\nexec sleep 30\n";
/// Prints more than a log ring holds, then waits.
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
        ] {
            let path = bin.join(name);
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
        let builder = block_engine::BlockBuilder::new(
            pane_id.clone(),
            tervin_core::SessionId::new(),
            cwd.clone(),
            self.state.spill_dir.clone(),
        );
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

    fn speaking(&self) -> (String, Client) {
        self.control_on();
        self.allow_bin();
        self.consent();
        self.start("speaks").expect("started");
        let (nonce, socket) = self.handed();
        assert_eq!(nonce.len(), 64, "32 bytes, as hex");
        assert_eq!(socket, ctl::socket_path());
        (nonce, Client::connect_to(&socket))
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
    let (nonce, mut client) = project.speaking();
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
