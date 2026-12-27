//! Spec 058, slice 4: the program an extension runs, driven the way the window drives it, with
//! `/bin/sh` scripts as the programs, a real installed copy and the real control socket.
//!
//! As `sidecars.rs` does it: a call is honoured only from the program's own process tree, so the
//! test speaks through a child of the script, which is `nc` between two named pipes and the control
//! socket. A program is given no way to be told where the test is but its arguments: its environment
//! is a short list, and it must not write into its own copy.
//!
//! The programs run confined (#964), so what one writes for the test is in its private folder.
//! [`Fixture::unconfined`] is for what is said of a program that is not.

mod throwaway_home;

use std::io::{BufRead, BufReader, Read, Write};
use std::os::fd::{AsRawFd, OwnedFd};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tervin_app::extension_program::{self as program, ProgramRow};
use tervin_app::sidecar::{FormAnswer, Started};
use tervin_app::state::AppState;
use tervin_app::{confine, ctl, extensions};

/// Reaching it means something is wrong; every wait here is met well inside it.
const TIMEOUT: Duration = Duration::from_secs(10);
/// How long "nothing was started" watches for a file that must never appear.
const GRACE: Duration = Duration::from_millis(700);

const ID: &str = "example-dev.runs";
const ACTOR: &str = "extension “example-dev.runs”";

/// `HOME` is process-wide and names the database, the installed copies and the socket.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Writes its pid, its child's and its environment, then waits.
const RUNS: &str = "#!/bin/sh\nsleep 30 &\necho $! > \"$1/child\"\nenv > \"$1/env\"\npwd > \"$1/pwd\"\necho $$ >> \"$1/started\"\nwait\n";
/// Starts three voices the test can speak through one after another, hands over its token, waits.
const SPEAKS: &str = "#!/bin/sh\nrm -f \"$1\"/in* \"$1\"/out*\nfor n in 0 1 2; do\n  mkfifo \"$1/in$n\" \"$1/out$n\"\n  nc -U \"$TERVIN_CTL_SOCKET\" <\"$1/in$n\" >\"$1/out$n\" &\ndone\necho \"$TERVIN_EXTENSION_TOKEN\" > \"$1/token.tmp\"\nmv \"$1/token.tmp\" \"$1/token\"\necho $$ >> \"$1/started\"\nwait\n";

/// Whether `pid` still answers a signal.
fn alive(pid: i32) -> bool {
    // SAFETY: signal 0 checks existence and permission and sends nothing.
    unsafe { libc::kill(pid, 0) == 0 }
}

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

/// One connection, one JSON object a line each way.
struct Client {
    write: std::fs::File,
    read: BufReader<std::fs::File>,
    token: String,
}

impl Client {
    fn to(socket: &Path, token: &str) -> Self {
        let stream = UnixStream::connect(socket).expect("could not connect");
        let read = OwnedFd::from(stream.try_clone().expect("a second handle"));
        Self {
            read: BufReader::new(read.into()),
            write: OwnedFd::from(stream).into(),
            token: token.to_string(),
        }
    }

    /// A request as written, with no token added.
    fn bare(&mut self, request: Value) -> Value {
        writeln!(self.write, "{request}").expect("could not send the request");
        let mut reply = String::new();
        // A pipe has no read timeout of its own, and one reply is read for each request.
        let mut waits = libc::pollfd {
            fd: self.read.get_ref().as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: one pollfd of this function's, and its length.
        let ready = unsafe { libc::poll(&mut waits, 1, TIMEOUT.as_millis() as i32) };
        assert_eq!(ready, 1, "no reply arrived to {request}");
        self.read.read_line(&mut reply).expect("no reply arrived");
        serde_json::from_str(reply.trim()).expect("the reply was not JSON")
    }

    fn call(&mut self, mut request: Value) -> Value {
        request["nonce"] = json!(self.token);
        self.bare(request)
    }

    fn hello(mut self) -> Self {
        let hello = self.call(json!({ "verb": "hello", "api": 0 }));
        assert_eq!(hello["ok"], true, "{hello}");
        self
    }
}

/// `reply` is a typed refusal of `word`.
fn refused(reply: &Value, word: &str) {
    assert_eq!(reply["ok"], false, "{reply}");
    assert_eq!(reply["refused"], word, "{reply}");
    assert!(!reply["error"].as_str().unwrap_or_default().is_empty());
}

/// An extension's folder, a home, and a directory its program writes what the test reads to.
struct Fixture {
    _home: throwaway_home::ThrowawayHome,
    folder: tempfile::TempDir,
    out: PathBuf,
    /// The key of `[program]` it was written with, and why.
    says: String,
    /// How many voices of the program that runs were taken.
    voices: std::cell::Cell<usize>,
    state: Arc<AppState>,
}

/// Whether macOS confines a program here. The profile was measured on macOS 27; on an older one the
/// self-test may refuse it, and there these tests drive the program unconfined.
fn confined_here() -> bool {
    static HERE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *HERE.get_or_init(is_confined_here)
}

fn is_confined_here() -> bool {
    // There the start is what makes the check.
    if std::env::var_os(FIRST).is_some() {
        return true;
    }
    let answer = confine::check();
    let version = std::process::Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    let major = version.split('.').next().and_then(|v| v.parse().ok());
    if major.unwrap_or(0) >= 27 {
        assert_eq!(
            answer,
            Ok(()),
            "the self-test on a macOS it was measured on"
        );
    } else if let Err(why) = &answer {
        eprintln!("not confined here: {why}");
    }
    answer.is_ok()
}

const UNCONFINED: &str = "unconfined = \"It is a fixture\"\n";

const EVERY: &[&str] = &[
    "show status",
    "show row",
    "show form",
    "show pane.status",
    "read pane.cwd",
];

impl Fixture {
    fn with(script: &str, asks: &[&str]) -> Self {
        Self::saying("", script, asks)
    }

    /// A program whose manifest says that macOS is to keep it from nothing.
    fn unconfined(script: &str, asks: &[&str]) -> Self {
        Self::saying(UNCONFINED, script, asks)
    }

    fn saying(says: &str, script: &str, asks: &[&str]) -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let says = if confined_here() { says } else { UNCONFINED };
        let out = if says == UNCONFINED {
            let out = home.path().join("out");
            std::fs::create_dir(&out).unwrap();
            out
        } else {
            // As a confined program is told it, with no link in it.
            let data = tervin_core::paths::data_dir().canonicalize().unwrap();
            data.join("extension-homes").join(ID)
        };
        let fixture = Self {
            _home: home,
            folder: tempfile::tempdir().expect("a folder"),
            out,
            says: says.to_string(),
            voices: Default::default(),
            state,
        };
        // The widest mode there is, so nothing refused here is refused by the mode.
        fixture
            .state
            .store
            .kv_set(tervin_app::state::ACCESS_MODE_KEY, "same-user")
            .expect("could not widen the access mode");
        fixture
            .state
            .programs
            .set_timing(Duration::from_millis(20), Duration::from_millis(100));
        fixture.write(script, asks);
        fixture
    }

    fn write(&self, script: &str, asks: &[&str]) {
        let dir = self.folder.path();
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        let run = dir.join("bin/run");
        std::fs::write(&run, script).unwrap();
        std::fs::set_permissions(&run, std::fs::Permissions::from_mode(0o755)).unwrap();
        let mut manifest = format!(
            "[extension]\nid = \"{ID}\"\nversion = \"0.1.0\"\napi = 0\n[program]\ncommand = [\"bin/run\", {:?}]\n{}[asks]\n",
            self.out.display().to_string(),
            self.says
        );
        for ask in asks {
            manifest.push_str(&format!("{ask:?} = \"because\"\n"));
        }
        std::fs::write(dir.join("extension.toml"), manifest).unwrap();
    }

    /// What the window draws of the folder now.
    fn sheet(&self) -> extensions::Sheet {
        let (store, way) = (&self.state.store, Default::default());
        extensions::inspect(store, &extensions::dir(), self.folder.path(), &way).expect("a sheet")
    }

    /// Install what is in the folder now, as the sheet's Install does.
    fn install(&self) {
        let root = extensions::dir();
        let sheet = self.sheet();
        program::install(
            &self.state,
            &root,
            &sheet.folder,
            &sheet.digest,
            sheet.replaces.as_deref(),
        )
        .expect("installed");
    }

    fn control(&self, on: bool) {
        let deps = ctl::CtlDeps::for_state(&self.state, Arc::new(|_| {}), Arc::new(|_, _| {}));
        ctl::apply(&self.state, deps, on).expect("could not serve ctl.sock");
    }

    fn rule(&self, effect: rules_engine::Effect) {
        // As the row spells it, quotes and all.
        self.state.rules.add_rule(rules_engine::PolicyRule::new(
            "The fixture's program",
            rules_engine::Pattern::Prefix {
                prefix: self.row().command,
            },
            effect,
        ));
    }

    fn row(&self) -> ProgramRow {
        let mut rows = program::rows(&self.state).expect("the rows");
        assert_eq!(rows.len(), 1);
        rows.remove(0)
    }

    fn press(&self) -> Result<Started, String> {
        program::start(&self.state, ID, &self.row().digest).map_err(|e| e.message)
    }

    /// Installed, allowed and started, with external control on.
    fn running(self) -> Self {
        self.install();
        self.control(true);
        self.rule(rules_engine::Effect::Allow);
        assert_eq!(self.press(), Ok(Started::Running));
        until("the program to start", || !self.read("started").is_empty());
        self
    }

    /// The program's own voice, which has said nothing yet.
    fn voice(&self) -> Client {
        until("its token", || !self.read("token").is_empty());
        let n = self.voices.replace(self.voices.get() + 1);
        // In the order `nc`'s shell opens them.
        let write = std::fs::OpenOptions::new()
            .write(true)
            .open(self.out.join(format!("in{n}")))
            .expect("a voice that is left");
        let read = std::fs::File::open(self.out.join(format!("out{n}"))).unwrap();
        Client {
            write,
            read: BufReader::new(read),
            token: self.read("token").trim().to_string(),
        }
    }

    /// Forget what the last run handed over, before another start.
    fn unheard(&self) {
        std::fs::remove_file(self.out.join("token")).unwrap();
        self.voices.set(0);
    }

    fn read(&self, name: &str) -> String {
        std::fs::read_to_string(self.out.join(name)).unwrap_or_default()
    }

    fn pid(&self, name: &str) -> i32 {
        self.read(name)
            .lines()
            .last()
            .unwrap()
            .trim()
            .parse()
            .unwrap()
    }

    fn pids(&self, name: &str) -> Vec<i32> {
        let written = self.read(name);
        written
            .lines()
            .filter_map(|l| l.trim().parse().ok())
            .collect()
    }

    fn copy(&self) -> PathBuf {
        extensions::dir().join(ID)
    }

    fn stopped(&self) {
        let pid = self.pid("started");
        until("the program to stop", || !alive(pid));
        until("its row to say so", || !self.row().running);
    }

    /// The verdict of the last thing `action` was decided about, asked for by the extension.
    fn audited(&self, action: &str) -> Option<String> {
        let rows = self.state.store.recent_audit(500).expect("the audit");
        let asked = rows
            .iter()
            .find(|r| r.phase == "requested" && r.actor == ACTOR && r.action == action)?;
        let decided = rows
            .iter()
            .find(|r| r.phase == "decided" && r.action == action && r.call_id == asked.call_id)?;
        // A start has no id of its own to be paired by; its command line names its own file.
        if asked.call_id.is_some() {
            let said = decided.detail.as_deref().unwrap_or_default();
            assert!(said.starts_with(ACTOR), "whose decision it is: {said}");
        }
        decided.decision.clone()
    }

    fn pane(&self, title: &str) -> String {
        let id = tervin_core::PaneId::new();
        self.state.open_pane(
            id.clone(),
            tervin_app::state::PaneState {
                builder: block_engine::BlockBuilder::new(
                    id.clone(),
                    tervin_core::SessionId::new(),
                    "/work/here".to_string(),
                    self.state.spill_dir.clone(),
                ),
                thread_id: None,
                title: Some(title.to_string()),
                exited: false,
                supervisor_lost: None,
                window: "main".to_string(),
            },
        );
        id.as_str().to_string()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.state.programs.stop_all("test over");
        self.control(false);
    }
}

#[test]
fn installing_starts_nothing_and_the_first_start_is_a_press_tervin_rules_decide() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show row"]);
    ext.install();
    ext.control(true);
    std::thread::sleep(GRACE);
    assert_eq!(ext.read("started"), "", "an install started it");
    let row = ext.row();
    assert_eq!((row.running, row.note.as_str()), (false, "Not started."));
    let whole = ext.copy().canonicalize().unwrap().join("bin/run");
    assert!(
        row.command.contains(&whole.display().to_string()),
        "the exact command is its own file: {}",
        row.command
    );

    // Refused by a rule: nothing runs, and both rows say who asked for what.
    ext.rule(rules_engine::Effect::Deny);
    assert!(ext.press().is_err());
    std::thread::sleep(GRACE);
    assert_eq!(ext.read("started"), "");
    assert_eq!(ext.audited(&row.command).as_deref(), Some("denied"));

    // A digest the page is not showing any more starts nothing.
    let stale = program::start(&ext.state, ID, "0000").unwrap_err();
    assert!(stale.message.contains("files changed"), "{}", stale.message);
}

#[test]
fn a_held_first_start_waits_on_the_approval_sheet_and_runs_once_approved() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    ext.install();
    ext.control(true);
    ext.rule(rules_engine::Effect::RequireApproval);
    let Ok(Started::Held { request_id }) = ext.press() else {
        panic!("held for the person");
    };
    std::thread::sleep(GRACE);
    assert_eq!(ext.read("started"), "", "nothing before the answer");
    tervin_app::commands::resolve_request(
        &ext.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("the approved program", || !ext.read("started").is_empty());
}

#[test]
fn with_external_control_off_it_does_not_start_and_its_row_says_where_to_turn_it_on() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    ext.install();
    let unmet = ext.row().unmet;
    assert!(
        unmet.iter().any(|u| u.contains("external control")),
        "{unmet:?}"
    );
    assert!(ext.press().unwrap_err().contains("external control"));
}

#[test]
fn it_is_started_with_no_variable_of_tervins_own_environment_but_the_short_list() {
    let _lock = one_at_a_time();
    std::env::set_var("ANTHROPIC_API_KEY", "a-key-of-the-persons");
    std::env::set_var("TERVIN_SOMETHING", "of-tervins");
    let ext = Fixture::with(RUNS, &[]).running();
    std::env::remove_var("ANTHROPIC_API_KEY");
    std::env::remove_var("TERVIN_SOMETHING");
    let env = ext.read("env");
    let names: Vec<_> = env
        .lines()
        .filter_map(|l| Some(l.split_once('=')?.0))
        .collect();
    // The last three are the shell's own.
    let known = [
        "HOME",
        "USER",
        "LOGNAME",
        "SHELL",
        "TMPDIR",
        "LANG",
        "LC_ALL",
        "LC_CTYPE",
        "PATH",
        "TERVIN_CTL_SOCKET",
        "TERVIN_EXTENSION_TOKEN",
        "PWD",
        "SHLVL",
        "_",
    ];
    for name in &names {
        assert!(known.contains(name), "it was given {name}");
    }
    assert!(names.contains(&"TERVIN_EXTENSION_TOKEN"));
    assert_eq!(ext.read("pwd").trim(), "/");
    let of = |env: &str, name: &str| {
        let line = env
            .lines()
            .find_map(|l| l.strip_prefix(name)?.strip_prefix('='));
        line.map(PathBuf::from).unwrap_or_default()
    };
    if ext.says != UNCONFINED {
        assert_eq!(
            (of(&env, "HOME"), of(&env, "TMPDIR")),
            (ext.out.clone(), ext.out.clone())
        );
        let mode = std::fs::metadata(&ext.out).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
    }
    drop(ext);
    // And one that says it cannot be confined has the person's, as it had.
    let ext = Fixture::unconfined(RUNS, &[]).running();
    let env = ext.read("env");
    assert_eq!(of(&env, "HOME"), std::env::home_dir().unwrap());
    assert_eq!(of(&env, "TMPDIR"), std::env::temp_dir());
}

/// Not a claim of its own: a program of the person's with something in its environment, for
/// another to try to read. A program of macOS's would not do: its environment is hidden from all.
#[test]
fn a_program_of_the_persons_that_waits() {
    if std::env::var_os("TERVIN_TEST_DECOY").is_some() {
        let _ = std::io::stdin().read(&mut [0]);
    }
}

/// What an extension's program could want of the person's, each a decoy, and a script that tries
/// for all of it. A line for each: its name, `did` or `refused`, and what was said.
struct Decoys {
    script: String,
    _socket: Socket,
    waits: std::process::Child,
}

/// A Unix socket's file, which goes with it: its folder is taken away when the test is over.
struct Socket(PathBuf);

impl Drop for Socket {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

impl Drop for Decoys {
    fn drop(&mut self) {
        let _ = self.waits.kill();
        let _ = self.waits.wait();
    }
}

impl Decoys {
    /// `ext` has its socket already: the other one is put beside that.
    fn for_(ext: &Fixture) -> Self {
        let home = std::env::home_dir().unwrap();
        std::fs::create_dir(home.join("keys")).unwrap();
        std::fs::write(home.join("keys/id_decoy"), "decoy-file").unwrap();
        let tcp = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = tcp.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for peer in tcp.incoming() {
                let _ = peer.and_then(|mut peer| peer.write_all(b"decoy-tcp"));
            }
        });
        let beside = ctl::socket_path().with_file_name("decoy.sock");
        let unix = std::os::unix::net::UnixListener::bind(&beside).unwrap();
        std::thread::spawn(move || {
            for peer in unix.incoming() {
                let _ = peer.and_then(|mut peer| peer.write_all(b"decoy-unix"));
            }
        });
        let waits = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "a_program_of_the_persons_that_waits"])
            .env("TERVIN_TEST_DECOY", "decoy-environment")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let data = tervin_core::paths::data_dir();
        // macOS's own perl by its path: another first on PATH may be built without `syscall`.
        let reads = r#"my $s = pack("Q", 1 << 20); my $b = "\0" x (1 << 20); syscall(202, pack("i3", 1, 49, $ARGV[0]), 3, $b, $s, 0, 0) == 0 or die "$!\n"; print $b =~ /(decoy-environment)/ or die "not in it\n""#;
        let script = format!(
            "#!/bin/sh\ntry() {{ name=$1; shift; if said=$(\"$@\" 2>&1 </dev/null); then echo \"$name did $said\"; else echo \"$name refused $said\"; fi; }}\n{{\n\
             try file cat '{home}/keys/id_decoy'\n\
             try folder ls '{home}/keys'\n\
             try change touch '{home}/keys/new'\n\
             try tervins head -c 6 '{data}/workspace.sqlite3'\n\
             try beside ls '{sockets}'\n\
             try copy touch '{copy}/new'\n\
             try unix /usr/bin/perl -MSocket -e 'socket(S, PF_UNIX, SOCK_STREAM, 0); connect(S, sockaddr_un($ARGV[0])) or die \"$!\\n\"; print <S>' '{beside}'\n\
             try tcp nc -v 127.0.0.1 {port}\n\
             try environment /usr/bin/perl -e '{reads}' {pid}\n\
             }} > \"$1/said.tmp\"\nmv \"$1/said.tmp\" \"$1/said\"\necho $$ >> \"$1/started\"\nexec sleep 30\n",
            home = home.display(),
            data = data.display(),
            sockets = beside.parent().unwrap().display(),
            copy = ext.copy().display(),
            beside = beside.display(),
            pid = waits.id(),
        );
        Self {
            script,
            _socket: Socket(beside),
            waits,
        }
    }

    const ACTS: [&str; 9] = [
        "file",
        "folder",
        "change",
        "tervins",
        "beside",
        "copy",
        "unix",
        "tcp",
        "environment",
    ];

    /// The acts that worked.
    fn did(said: &str) -> Vec<&str> {
        let worked = |act: &&str| {
            let line = said.lines().find(|l| l.split(' ').next() == Some(*act));
            let line = line.unwrap_or_else(|| panic!("{act} was not tried: {said}"));
            line.split(' ').nth(1) == Some("did")
        };
        Self::ACTS.into_iter().filter(worked).collect()
    }
}

// #964, through the start a person presses: what each act reaches is a decoy.
#[test]
fn a_confined_program_reaches_nothing_of_the_persons_and_still_speaks_to_tervin() {
    let _lock = one_at_a_time();
    for (says, reaches) in [
        ("", &[][..]),
        ("network = \"It asks a server\"\n", &["tcp"]),
    ] {
        let ext = Fixture::saying(says, RUNS, &["read pane.cwd"]);
        if ext.says == UNCONFINED {
            return;
        }
        ext.control(true);
        let decoys = Decoys::for_(&ext);
        let speaks = SPEAKS.split_once('\n').unwrap().1;
        let script = decoys.script.replace("exec sleep 30\n", speaks);
        ext.write(&script, &["read pane.cwd"]);
        ext.install();

        // Each one works for a program that nothing confines, or it proves nothing inside.
        let plain = std::env::home_dir().unwrap().join("plain");
        std::fs::create_dir(&plain).unwrap();
        let ran = std::process::Command::new("/bin/sh")
            .arg("-c")
            .arg(decoys.script.replace("exec sleep 30\n", ""))
            .args(["sh", plain.to_str().unwrap()])
            .status();
        assert!(ran.unwrap().success());
        let said = std::fs::read_to_string(plain.join("said")).unwrap();
        assert_eq!(Decoys::did(&said), Decoys::ACTS, "{said}");
        std::fs::remove_file(ext.copy().join("new")).unwrap();
        std::fs::remove_file(std::env::home_dir().unwrap().join("keys/new")).unwrap();

        let ext = ext.running();
        let said = ext.read("said");
        assert_eq!(Decoys::did(&said), reaches, "{said}");
        // By macOS, and not for a reason of the act's own.
        let refused = said.lines().filter(|line| line.contains(" refused "));
        for line in refused {
            assert!(line.contains("Operation not permitted"), "{line}");
        }
        for word in [
            "decoy-file",
            "id_decoy\n",
            "decoy-unix",
            "decoy-environment",
            "SQLite",
        ] {
            assert!(!said.contains(word), "{said}");
        }
        assert!(!ext.copy().join("new").exists());

        // Its own process and a child of it, each known by the id and the start that were read at the
        // spawn: `sandbox-exec` became the program.
        let panes = ext.voice().hello().call(json!({ "verb": "list-panes" }));
        assert_eq!(panes["ok"], true, "{panes}");
        let run = ext.state.programs.launch(&ext.voice().token).unwrap();
        assert_eq!(run.1.unwrap().pid as i32, ext.pid("started"));
        // Tervin Rules, the audit and the page have its own command.
        let row = ext.row();
        assert!(row.command.contains("bin/run") && !row.command.contains("sandbox"));
        assert_eq!(ext.audited(&row.command).as_deref(), Some("allowed"));
        let said = row.confinement.unwrap();
        assert!(said.checked && said.failed.is_none() && said.unconfined.is_none());
        assert_eq!(said.network.is_some(), !says.is_empty());
    }
}

#[test]
fn a_program_that_says_it_cannot_be_confined_runs_as_it_did() {
    let _lock = one_at_a_time();
    let ext = Fixture::unconfined(RUNS, &[]);
    ext.control(true);
    let decoys = Decoys::for_(&ext);
    // Without the write into its own copy, which stops it.
    let script = decoys.script.replace("try copy touch", "try copy echo");
    ext.write(&script, &[]);
    let ext = ext.running();
    let said = ext.read("said");
    assert_eq!(Decoys::did(&said), Decoys::ACTS, "{said}");
    let said = ext.row().confinement.unwrap();
    assert_eq!(said.unconfined.as_deref(), Some("It is a fixture"));
    let homes = tervin_core::paths::data_dir().join("extension-homes");
    assert!(!homes.exists(), "it was given a private folder");
}

/// Puts the self-test's own answer back.
struct Failing;

impl Failing {
    fn new() -> Self {
        confine::fail(Some("In its confined run, a decoy was not refused."));
        Self
    }
}

impl Drop for Failing {
    fn drop(&mut self) {
        confine::fail(None);
    }
}

#[test]
fn when_the_self_test_fails_a_confined_program_does_not_start_and_an_unconfined_one_does() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    if ext.says == UNCONFINED {
        return;
    }
    ext.install();
    ext.control(true);
    ext.rule(rules_engine::Effect::RequireApproval);
    // Held on the sheet when it fails: a yes does not start it.
    let Ok(Started::Held { request_id }) = ext.press() else {
        panic!("held for the person");
    };
    let failing = Failing::new();
    tervin_app::commands::resolve_request(
        &ext.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    until("it to say why", || {
        ext.row().note.contains("a decoy was not refused")
    });
    let why = ext.press().unwrap_err();
    assert!(
        why.contains("a decoy was not refused") && why.contains("does not start"),
        "{why}"
    );
    let row = ext.row();
    assert!(!row.running);
    // Which is what takes the Start button away.
    assert!(row.unmet.contains(&why), "{:?}", row.unmet);
    let said = row.confinement.unwrap();
    assert!(!said.checked);
    assert_eq!(said.failed.as_deref(), Some(why.as_str()));
    std::thread::sleep(GRACE);
    assert_eq!(ext.read("started"), "", "it was started another way");
    drop(ext);

    let ext = Fixture::saying(UNCONFINED, RUNS, &[]).running();
    assert!(ext.row().confinement.unwrap().failed.is_none());
    drop(failing);
}

#[test]
fn its_private_folder_outlives_a_stop_and_an_update_and_goes_with_the_extension() {
    let _lock = one_at_a_time();
    // What a tool's cache, or a program that wants to stay, leaves behind.
    let leaves = "#!/bin/sh\nmkdir -p \"$HOME/a/b\"\necho x > \"$HOME/a/b/kept\"\nmkdir \"$HOME/c\"\necho x > \"$HOME/c/f\"\nchflags uchg \"$HOME/c/f\"\nchmod 500 \"$HOME/a/b\" \"$HOME/a\"\necho $$ >> \"$HOME/started\"\nexec sleep 30\n";
    let ext = Fixture::with(leaves, &[]);
    if ext.says == UNCONFINED {
        return;
    }
    let ext = ext.running();
    program::stop(&ext.state, ID);
    ext.stopped();
    ext.write(RUNS, &[]);
    ext.install();
    assert_eq!(ext.read("a/b/kept"), "x\n");
    for hard in ["a/b/kept", "c/f"] {
        assert!(std::fs::remove_file(ext.out.join(hard)).is_err(), "{hard}");
    }
    program::remove(&ext.state, &extensions::dir(), ID).expect("all of it");
    assert!(ext.out.symlink_metadata().is_err());

    // One that a Remove could not delete is not there for the next extension of the name.
    std::fs::create_dir_all(&ext.out).unwrap();
    std::fs::write(ext.out.join("old"), "x").unwrap();
    ext.install();
    assert!(!ext.out.join("old").exists());

    // A file in the folder's place, which a program can leave there.
    std::fs::write(&ext.out, "x").unwrap();
    program::remove(&ext.state, &extensions::dir(), ID).expect("the file too");
    assert!(ext.out.symlink_metadata().is_err());
    // One Tervin cannot look for is not one that is gone.
    ext.install();
    std::fs::create_dir(&ext.out).unwrap();
    let homes = ext.out.parent().unwrap();
    std::fs::set_permissions(homes, std::fs::Permissions::from_mode(0o000)).unwrap();
    let hidden = ext.out.symlink_metadata().is_err();
    let said = program::remove(&ext.state, &extensions::dir(), ID);
    std::fs::set_permissions(homes, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(hidden);
    assert!(
        said.is_err() || !ext.out.exists(),
        "Remove said it was gone"
    );
}

#[test]
fn a_start_that_meets_a_remove_leaves_no_private_folder() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    if ext.says == UNCONFINED {
        return;
    }
    ext.control(true);
    ext.install();
    ext.rule(rules_engine::Effect::Allow);
    let done = std::sync::atomic::AtomicBool::new(false);
    let relaxed = std::sync::atomic::Ordering::Relaxed;
    let (mut made, mut left) = (0, 0);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !done.load(relaxed) {
                if let Some(row) = program::rows(&ext.state).unwrap_or_default().first() {
                    let _ = program::start(&ext.state, ID, &row.digest);
                }
            }
        });
        for n in 0..10 {
            std::thread::sleep(Duration::from_millis(n * 15));
            made += usize::from(ext.out.exists());
            program::remove(&ext.state, &extensions::dir(), ID).unwrap();
            std::thread::sleep(Duration::from_millis(100));
            left += usize::from(ext.out.exists());
            ext.install();
        }
        done.store(true, relaxed);
    });
    assert!(made > 0, "no start came that far");
    assert_eq!(left, 0, "a start made it after the Remove");
}

/// Set in the process of its own that the test below needs: the answer is kept for a launch, and
/// any other test here can have asked for it first.
const FIRST: &str = "TERVIN_TEST_FIRST_START";

#[test]
fn the_first_start_of_a_launch_makes_the_check_and_the_page_claims_nothing_before_it() {
    let _lock = one_at_a_time();
    if std::env::var_os(FIRST).is_none() {
        // What the harness calls this test's thread is the test's name.
        let name = std::thread::current().name().unwrap().to_string();
        let _home = Fixture::unconfined(RUNS, &[]);
        if confined_here() {
            let ran = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--exact", &name])
                .env(FIRST, "1")
                .output()
                .unwrap();
            let said = String::from_utf8_lossy(&ran.stdout);
            assert!(ran.status.success() && said.contains("1 passed"), "{said}");
        }
        return;
    }
    let ext = Fixture::with(RUNS, &[]);
    ext.install();
    let before = ext.row().confinement.unwrap();
    assert!(!before.checked && before.failed.is_none());
    let ext = ext.running();
    assert!(ext.row().confinement.unwrap().checked);
    let data = std::fs::read_dir(tervin_core::paths::data_dir()).unwrap();
    let names = data.map(|e| e.unwrap().file_name().into_string().unwrap());
    let left: Vec<_> = names.filter(|n| n.contains("extension-check")).collect();
    assert!(left.is_empty(), "{left:?}");
}

#[test]
fn the_row_of_a_program_that_runs_says_what_that_one_was_started_with() {
    let _lock = one_at_a_time();
    let ext = Fixture::unconfined(RUNS, &[]);
    // Long, so the change below is on the page before the program is stopped for it.
    let hour = Duration::from_secs(3600);
    ext.state.programs.set_timing(hour, hour);
    let ext = ext.running();
    let manifest = ext.copy().join("extension.toml");
    let written = std::fs::read_to_string(&manifest).unwrap();
    std::fs::write(&manifest, written.replace(UNCONFINED, "")).unwrap();
    let row = ext.row();
    assert!(row.running);
    assert!(row.confinement.unwrap().unconfined.is_some());
    program::stop(&ext.state, ID);
    ext.stopped();
    assert!(ext.row().confinement.unwrap().unconfined.is_none());
}

#[test]
fn a_link_left_in_place_of_its_private_folder_opens_nothing() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    if ext.says == UNCONFINED {
        return;
    }
    let keys = std::env::home_dir().unwrap().join("keys");
    std::fs::create_dir(&keys).unwrap();
    std::fs::set_permissions(&keys, std::fs::Permissions::from_mode(0o755)).unwrap();
    let swaps = format!(
        "#!/bin/sh\nrm -rf \"$1\"\nln -s '{}' \"$1\"\necho x > \"$1/new\"\nexec sleep 30\n",
        keys.display()
    );
    ext.write(&swaps, &[]);
    ext.install();
    ext.control(true);
    ext.rule(rules_engine::Effect::Allow);
    assert_eq!(ext.press(), Ok(Started::Running));
    let is_link = || ext.out.symlink_metadata().is_ok_and(|m| m.is_symlink());
    until("the link", is_link);
    // The next start has a folder again, and what the link led to was not touched.
    ext.write(RUNS, &[]);
    ext.install();
    assert_eq!(ext.press(), Ok(Started::Running));
    until("the next start", || !ext.read("started").is_empty());
    assert!(!is_link());
    assert_eq!(std::fs::read_dir(&keys).unwrap().count(), 0);
    let mode = std::fs::metadata(&keys).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o755);
}

// #955: the refusal reaches the program with a word of its own, and the audit under its name.
#[test]
fn a_program_is_refused_what_its_manifest_does_not_ask_for_and_the_audit_has_it() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, &["show row"]);
    // The default access mode, which its token passes; the other tests widen it.
    let mode = tervin_app::state::ACCESS_MODE_KEY;
    ext.state.store.kv_delete(mode).unwrap();
    let ext = ext.running();
    let mut voice = ext.voice().hello();
    let row = json!({ "verb": "contribute", "kind": "row", "list": "clusters", "id": "a", "main": "dev" });
    let shown = voice.call(row);
    assert_eq!(shown["ok"], true, "{shown}");
    assert_eq!(ext.audited("show row").as_deref(), Some("allowed"));

    let reply = voice.call(json!({ "verb": "contribute", "kind": "status", "text": "up" }));
    refused(&reply, "not_asked");
    assert_eq!(ext.audited("show status").as_deref(), Some("denied"));
    // Asked for and allowed, and still refused for what it said: the audit has the refusal.
    let half = json!({ "verb": "contribute", "kind": "row", "list": "clusters", "id": "b" });
    refused(&voice.call(half), "request");
    assert_eq!(ext.audited("show row").as_deref(), Some("denied"));
    refused(&voice.call(json!({ "verb": "list-panes" })), "not_asked");
    assert_eq!(ext.audited("read pane.cwd").as_deref(), Some("denied"));
    let shown = serde_json::to_value(ext.row().shown).unwrap();
    assert_eq!(shown["rows"][0]["main"], "dev", "{shown}");
    assert!(shown["status"].is_null(), "{shown}");
}

#[test]
fn an_ask_that_is_switched_off_is_refused_at_the_next_call_and_what_it_showed_is_gone() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let mut voice = ext.voice().hello();
    let status = json!({ "verb": "contribute", "kind": "status", "text": "up" });
    assert_eq!(voice.call(status.clone())["ok"], true);
    program::set_ask(&ext.state, ID, "show status", false).unwrap();
    assert_eq!(ext.row().withdrawn, ["show status"]);
    let shown = serde_json::to_value(ext.row().shown).unwrap();
    assert!(shown["status"].is_null(), "{shown}");
    // On the same connection, with no start in between.
    refused(&voice.call(status.clone()), "withdrawn");
    assert_eq!(ext.audited("show status").as_deref(), Some("denied"));
    // The others stand.
    assert_eq!(voice.call(json!({ "verb": "list-panes" }))["ok"], true);
    program::set_ask(&ext.state, ID, "show status", true).unwrap();
    assert_eq!(voice.call(status.clone())["ok"], true);

    // Nor is anything answered once the whole extension is off, whoever switched it and before
    // this Tervin's next check has stopped the program.
    let key = format!("{}{ID}", extensions::OFF_PREFIX);
    ext.state.store.kv_set(&key, "true").unwrap();
    refused(&voice.call(status.clone()), "withdrawn");
    ext.state.store.kv_delete(&key).unwrap();

    // A list nobody can read withdraws all of them, and says so on the row.
    let key = format!("{}{ID}", program::WITHDRAWN_PREFIX);
    ext.state.store.kv_set(&key, "not a list").unwrap();
    refused(&voice.call(status), "withdrawn");
    refused(&voice.call(json!({ "verb": "list-panes" })), "withdrawn");
    assert_eq!(ext.row().withdrawn.len(), EVERY.len());
}

#[test]
fn a_form_is_answered_by_the_person_and_a_withdrawn_one_is_cancelled() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, &["show form"]).running();
    let mut voice = ext.voice().hello();
    let form = json!({ "verb": "contribute", "kind": "form", "title": "Which cluster?",
        "fields": [{ "name": "cluster", "type": "string" }] });
    let asked = voice.call(form.clone());
    let id = asked["form_id"].as_str().expect("a form").to_string();
    let read = json!({ "verb": "read-form", "form_id": id });
    assert_eq!(voice.call(read.clone())["state"], "pending");
    let values = json!({ "cluster": "dev" }).as_object().unwrap().clone();
    program::answer_form(&ext.state, ID, &id, FormAnswer::Answered(values)).unwrap();
    assert_eq!(voice.call(read)["values"]["cluster"], "dev");

    let id = voice.call(form)["form_id"].clone();
    program::set_ask(&ext.state, ID, "show form", false).unwrap();
    program::set_ask(&ext.state, ID, "show form", true).unwrap();
    let read = voice.call(json!({ "verb": "read-form", "form_id": id }));
    assert_eq!(read["state"], "cancelled", "{read}");
}

/// Everything the window was told an extension has on panes, in the order it was told.
fn told(ext: &Fixture) -> Arc<Mutex<Vec<Value>>> {
    let told = Arc::new(Mutex::new(Vec::new()));
    let kept = Arc::clone(&told);
    ext.state.programs.set_tell(Arc::new(move |event, groups| {
        assert_eq!(event, tervin_app::sidecar::EXTENSION_CONTRIBUTIONS_EVENT);
        kept.lock().unwrap().push(groups);
    }));
    told
}

// #956: no poll, so each of these has to be told.
#[test]
fn a_badge_reaches_the_window_and_goes_with_its_ask_its_pane_its_program_and_its_files() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let told = told(&ext);
    let last = || told.lock().unwrap().last().cloned().unwrap_or_default();
    let (one, two) = (ext.pane("one"), ext.pane("two"));
    let mut voice = ext.voice().hello();
    let badge = |pane: &str, text: &str| json!({ "verb": "contribute", "kind": "badge", "target": pane, "text": text, "tone": "info" });
    assert_eq!(voice.call(badge(&one, "dev"))["ok"], true);
    assert_eq!(voice.call(badge(&two, "prod"))["ok"], true);
    let on = |pane: &str, text: &str| json!({ "target": pane, "text": text, "tone": "info" });
    assert_eq!(last()["groups"][0]["sidecar"], ID);
    assert_eq!(
        last()["groups"][0]["badges"],
        json!([on(&one, "dev"), on(&two, "prod")])
    );

    // What is drawn on the Extensions page alone, and the same badge again, tell the window nothing.
    let sent = told.lock().unwrap().len();
    let status = json!({ "verb": "contribute", "kind": "status", "text": "a line of its own" });
    assert_eq!(voice.call(status)["ok"], true);
    assert_eq!(voice.call(badge(&two, "prod"))["ok"], true);
    assert_eq!(told.lock().unwrap().len(), sent);

    // Its session ended, with the pane still there to be read.
    let ended = ext.pane("ended");
    assert_eq!(voice.call(badge(&ended, "old"))["ok"], true);
    ext.state
        .end_pane(&tervin_core::PaneId::from_external(ended.clone()), Some(0));
    assert_eq!(
        last()["groups"][0]["badges"].as_array().map(Vec::len),
        Some(2)
    );
    refused(&voice.call(badge(&ended, "old")), "request");
    // Its pane closed.
    ext.state
        .forget_pane(&tervin_core::PaneId::from_external(two.clone()));
    assert_eq!(last()["groups"][0]["badges"], json!([on(&one, "dev")]));
    refused(&voice.call(badge(&two, "prod")), "request");
    // Its ask withdrawn.
    program::set_ask(&ext.state, ID, "show pane.status", false).unwrap();
    assert_eq!(last()["groups"], json!([]));
    program::set_ask(&ext.state, ID, "show pane.status", true).unwrap();
    // Its program stopped, by the person and then by Remove.
    let shows = |voice: &mut Client| {
        assert_eq!(voice.call(badge(&one, "dev"))["ok"], true);
        assert_eq!(last()["groups"][0]["badges"], json!([on(&one, "dev")]));
    };
    shows(&mut voice);
    program::stop(&ext.state, ID);
    until("the badge to go", || last()["groups"] == json!([]));
    ext.stopped();
    ext.unheard();
    assert_eq!(ext.press(), Ok(Started::Running));
    shows(&mut ext.voice().hello());
    program::remove(&ext.state, &extensions::dir(), ID).unwrap();
    until("the badge to go", || last()["groups"] == json!([]));
}

#[test]
fn it_cannot_say_approved_on_a_pane_nor_put_anything_on_a_task_or_learn_that_one_is_there() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let pane = ext.pane("one");
    let key = tervin_app::work::project_key(&ext.state.project_root());
    let draft = tervin_app::work::TaskDraft {
        spec_id: None,
        title: "A title of the person's".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = tervin_app::work::create_task(&ext.state.work, &key, &draft)
        .unwrap()
        .task;
    let mut voice = ext.voice().hello();
    for text in ["Approved", "needs you", "waiting"] {
        let reply = voice.call(json!({ "verb": "contribute", "kind": "badge", "target": pane, "text": text, "tone": "info" }));
        refused(&reply, "request");
        assert_eq!(ext.audited("show pane.status").as_deref(), Some("denied"));
    }
    // One that is there is refused in the words of one that is not.
    let mut put = |target: &str| {
        let badge = json!({ "verb": "contribute", "kind": "badge", "target": target, "text": "x", "tone": "info" });
        let row = json!({ "verb": "contribute", "kind": "row", "list": "l", "id": "a", "main": "m", "target": target });
        [badge, row].map(|request| {
            let reply = voice.call(request);
            refused(&reply, "request");
            reply["error"].as_str().unwrap().replace(target, "")
        })
    };
    let missing = put("NONE-1");
    assert_eq!(put(task.id.as_str()), missing);
    assert_eq!(put(&task.key), missing);
}

// FR-005. The manifest half is `an_ask_tervin_does_not_know_is_refused_by_name_…` in block-engine.
#[test]
fn answering_an_approval_and_reading_a_panes_output_are_not_operations_it_has() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let pane = ext.pane("a title the program in the pane wrote");
    let mut voice = ext.voice().hello();
    for request in [
        json!({ "verb": "answer", "id": "x", "decision": "approve" }),
        json!({ "verb": "read-screen", "pane": pane }),
        json!({ "verb": "read-block", "block": "x" }),
        json!({ "verb": "list-blocks", "pane": pane }),
        json!({ "verb": "watch" }),
        json!({ "verb": "send-text", "pane": pane, "text": "ls", "submit": true }),
        json!({ "verb": "contribute", "kind": "finding" }),
        json!({ "verb": "no-such-thing" }),
        json!({}),
    ] {
        refused(&voice.call(request), "unknown_operation");
    }
    let unknown = "an operation Tervin does not know";
    assert_eq!(ext.audited(unknown).as_deref(), Some("denied"));

    // The indirect way: what the pane's own program wrote is not in what it may read.
    let panes = voice.call(json!({ "verb": "list-panes" }));
    assert_eq!(panes["panes"], json!([{ "id": pane, "cwd": "/work/here" }]));
    let badge = json!({ "verb": "contribute", "kind": "badge", "target": pane, "text": "dev", "tone": "neutral" });
    let badge = voice.call(badge);
    assert_eq!(badge["ok"], true, "{badge}");
    let elsewhere = json!({ "verb": "contribute", "kind": "badge", "target": "nowhere", "text": "dev", "tone": "neutral" });
    refused(&voice.call(elsewhere), "request");
    assert_eq!(ext.audited("show pane.status").as_deref(), Some("denied"));
}

#[test]
fn the_contract_is_agreed_on_each_connection_before_anything_is_done() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, &["show row", "read pane.cwd"]).running();
    program::set_ask(&ext.state, ID, "show row", false).unwrap();
    let mut voice = ext.voice();
    refused(&voice.call(json!({ "verb": "list-panes" })), "contract");
    refused(
        &voice.call(json!({ "verb": "hello", "api": 1 })),
        "contract",
    );
    refused(&voice.call(json!({ "verb": "hello" })), "contract");
    refused(&voice.call(json!({ "verb": "list-panes" })), "contract");
    let hello = voice.call(json!({ "verb": "hello", "api": 0 }));
    assert_eq!(
        hello,
        json!({ "ok": true, "api": 0, "asks": ["read pane.cwd"] })
    );
    assert_eq!(voice.call(json!({ "verb": "list-panes" }))["ok"], true);
    // Another connection has agreed nothing.
    refused(
        &ext.voice().call(json!({ "verb": "list-panes" })),
        "contract",
    );
}

#[test]
fn leaving_the_token_out_is_not_a_way_round_what_it_may_ask_for() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let mut voice = ext.voice();
    for request in [
        json!({ "verb": "list-panes" }),
        json!({ "verb": "list-panes", "nonce": "0".repeat(64) }),
        json!({ "verb": "watch" }),
    ] {
        refused(&voice.bare(request), "no_token");
    }
    let without = "a request without its token";
    assert_eq!(ext.audited(without).as_deref(), Some("denied"));

    // And its token in another program's hands is worth nothing, under the widest mode.
    let mut thief = Client::to(&ctl::socket_path(), voice.token.as_str());
    refused(
        &thief.call(json!({ "verb": "hello", "api": 0 })),
        "not_its_process",
    );
    assert_eq!(ext.audited("hello").as_deref(), Some("denied"));
    // One that asked and left before it could be looked at may have been the program's.
    let peer = || Err("the connection has no process on its other end".to_string());
    let event = ctl::CtlDeps::for_state(&ext.state, Arc::new(|_| {}), Arc::new(|_, _| {}));
    let gone = ctl::admit(&event, &peer).unwrap_err();
    assert!(gone.contains("could not tell"), "{gone}");
    // As an Apple event, which has no line for the token to be on: its own process, then not.
    let program = ext.pid("started") as u32;
    let own = ctl::admit(&event, &|| Ok(program)).unwrap_err();
    assert!(own.contains(ID), "{own}");
    assert!(ctl::admit(&event, &|| Ok(std::process::id())).is_ok());
    // Whoever is not the program's is answered as before.
    assert_eq!(thief.bare(json!({ "verb": "list-panes" }))["ok"], true);
}

#[test]
fn changing_project_does_not_stop_it_and_no_project_answers_for_it() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, &["show row"]).running();
    let mut voice = ext.voice().hello();
    let pid = ext.pid("started");
    for _ in 0..2 {
        let project = tempfile::tempdir().unwrap();
        std::fs::create_dir(project.path().join(".tervin")).unwrap();
        // A project that names a sidecar as the extension is named reaches only its own.
        std::fs::write(
            project.path().join(".tervin/sidecars.toml"),
            format!("[[sidecar]]\nname = \"{ID}\"\ncommand = \"./x\"\n"),
        )
        .unwrap();
        tervin_app::commands::open_project(&ext.state, project.path());
        tervin_app::sidecar::stop(&ext.state, ID);
        std::thread::sleep(GRACE);
        assert!(alive(pid), "a project change stopped it");
        assert!(ext.row().running);
        let row =
            json!({ "verb": "contribute", "kind": "row", "list": "l", "id": "a", "main": "v" });
        assert_eq!(voice.call(row)["ok"], true);
    }
}

#[test]
fn a_changed_byte_stops_it_and_it_does_not_start_until_its_files_are_agreed_to_again() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]).running();
    let child = ext.pid("child");
    let before = ext.row();
    // A byte added to the program itself.
    let run = ext.copy().join("bin/run");
    let was = std::fs::read(&run).unwrap();
    std::fs::write(&run, [was.as_slice(), b"\n"].concat()).unwrap();
    ext.stopped();
    until("the rest of its group to go", || !alive(child));
    let row = ext.row();
    assert!(row.note.contains("changed"), "{}", row.note);
    assert!(
        row.unmet.iter().any(|u| u.contains("agreed to")),
        "{:?}",
        row.unmet
    );
    assert!(ext.press().is_err());
    // The bytes that were agreed to, but with a bit that says another file can be run.
    std::fs::write(&run, was).unwrap();
    assert_eq!(ext.row().digest, before.digest);
    let manifest = ext.copy().join("extension.toml");
    std::fs::set_permissions(&manifest, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(ext.press().unwrap_err().contains("agreed to"));
}

#[test]
fn its_token_is_dead_once_it_stops() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let token = ext.voice().hello().token;
    program::stop(&ext.state, ID);
    ext.stopped();
    let mut late = Client::to(&ctl::socket_path(), &token);
    let reply = late.call(json!({ "verb": "hello", "api": 0 }));
    assert_eq!(reply["ok"], false, "{reply}");
    let reply = late.call(json!({ "verb": "list-panes" }));
    assert!(
        reply["error"].as_str().unwrap().contains("nonce"),
        "{reply}"
    );
    // A second start is another token.
    ext.unheard();
    assert_eq!(ext.press(), Ok(Started::Running));
    assert_ne!(ext.voice().token, token);
}

#[test]
fn a_start_pressed_while_it_is_replaced_removed_or_quit_leaves_nothing_running() {
    let _lock = one_at_a_time();
    // What it wrote is read after the Remove, which takes a confined one's folder.
    let ext = Fixture::unconfined(RUNS, &["show row"]).running();
    let done = std::sync::atomic::AtomicBool::new(false);
    let relaxed = std::sync::atomic::Ordering::Relaxed;
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !done.load(relaxed) {
                if let Some(row) = program::rows(&ext.state).unwrap_or_default().first() {
                    let _ = program::start(&ext.state, ID, &row.digest);
                }
            }
        });
        for asks in [&["show status"][..], &["show row"], &["show form"]] {
            ext.write(RUNS, asks);
            ext.install();
            std::thread::sleep(Duration::from_millis(150));
        }
        program::remove(&ext.state, &extensions::dir(), ID).unwrap();
        let pids = ext.pids("started");
        assert!(
            pids.iter().all(|pid| !alive(*pid)),
            "one outlived its files"
        );
        // And the same for a quit.
        ext.install();
        std::thread::sleep(Duration::from_millis(150));
        ext.state.programs.stop_all("Stopped because Tervin quit.");
        done.store(true, relaxed);
    });
    std::thread::sleep(GRACE);
    let pids = [ext.pids("started"), ext.pids("child")].concat();
    assert!(
        !pids.is_empty() && pids.iter().all(|pid| !alive(*pid)),
        "one outlived the quit"
    );
}

#[test]
fn the_installed_version_runs_until_an_update_is_taken_and_neither_that_nor_going_back_starts_it() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show row"]).running();
    let (pid, root) = (ext.pid("started"), extensions::dir());
    program::set_ask(&ext.state, ID, "show row", false).unwrap();
    let list = || extensions::list(&ext.state.store, &root).unwrap().remove(0);
    let first = ext.row().digest;

    ext.write(&format!("{RUNS}# two\n"), &["show row", "show status"]);
    let (held, way) = (Default::default(), Default::default());
    let at = list().origin.unwrap().at;
    let source = extensions::source_of(&ext.state.store, &root, ID, &at, None).unwrap();
    let sheet = extensions::check(&ext.state.store, &root, &held, ID, &source, &way).unwrap();
    let update = sheet.update.as_ref().unwrap();
    let asks: Vec<_> = update.asks.iter().map(|a| (a.ask.ask, a.off)).collect();
    assert_eq!(asks, [("show status", false)]);
    // On screen for longer than a running copy is read again.
    std::thread::sleep(GRACE);
    assert!(ext.row().running && alive(pid), "looking at it stopped it");
    assert_eq!(ext.row().digest, first);

    let over = sheet.replaces.as_deref();
    program::install(&ext.state, &root, &sheet.folder, &sheet.digest, over).unwrap();
    assert!(!alive(pid), "the old program outlived its files");
    std::thread::sleep(GRACE);
    assert_eq!(ext.pids("started"), [pid], "taking it started it");
    assert_eq!(
        ext.row().withdrawn,
        ["show row"],
        "an update switched it on"
    );

    assert_eq!(ext.press(), Ok(Started::Running));
    until("the update", || ext.pids("started").len() == 2);
    let second = ext.pid("started");
    let back = list().previous.unwrap();
    assert_eq!(back.digest, first);
    // One it does not keep stops nothing.
    assert!(program::go_back(&ext.state, &root, ID, &sheet.digest).is_err());
    assert!(ext.row().running && alive(second));
    program::go_back(&ext.state, &root, ID, &back.digest).unwrap();
    assert!(!alive(second));
    std::thread::sleep(GRACE);
    assert_eq!(ext.pids("started"), [pid, second], "going back started it");
    assert_eq!((ext.row().digest, list().problem), (first, None));
}

#[test]
fn an_install_that_is_refused_stops_nothing() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]).running();
    let root = extensions::dir();
    let sheet = ext.sheet();
    // A sheet from before it was installed here.
    let refused = program::install(&ext.state, &root, &sheet.folder, &sheet.digest, None);
    assert_eq!(refused.unwrap_err().code, "extension_changed");
    assert!(ext.row().running && alive(ext.pid("started")));
}

#[test]
fn external_control_off_and_on_again_at_once_still_stops_it() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]).running();
    // Longer than the switch is off for, so only the switch itself can have stopped it.
    ext.control(false);
    ext.control(true);
    ext.stopped();
    let note = ext.row().note;
    assert!(note.contains("external control was turned off"), "{note}");
}

#[test]
fn what_it_prints_is_kept_without_its_token() {
    let _lock = one_at_a_time();
    // On a line of its own, and across the place a long line is cut.
    let prints = "#!/bin/sh\necho \"$TERVIN_EXTENSION_TOKEN\" > \"$1/token\"\necho \"mine is $TERVIN_EXTENSION_TOKEN.\"\ni=0\nwhile [ $i -lt 400 ]; do printf 'padding %s' \"$TERVIN_EXTENSION_TOKEN\"; i=$((i+1)); done\necho\necho $$ >> \"$1/started\"\nexec sleep 30\n";
    let ext = Fixture::with(prints, &[]).running();
    let token = ext.read("token").trim().to_string();
    assert_eq!(token.len(), 64);
    until("what it printed", || {
        program::log(&ext.state, ID).is_some_and(|log| log.contains("mine is [its token]."))
    });
    let log = program::log(&ext.state, ID).unwrap();
    // No run of it either: half a token is most of the way to one.
    for part in token.as_bytes().chunks(16) {
        assert!(!log.contains(std::str::from_utf8(part).unwrap()), "{log}");
    }
}

#[test]
fn replacing_and_removing_stop_it_first_and_removing_forgets_its_switches() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show row"]).running();
    let (first, child) = (ext.pid("started"), ext.pid("child"));
    program::set_ask(&ext.state, ID, "show row", false).unwrap();
    ext.write(RUNS, &["show row", "show status"]);
    ext.install();
    assert!(!alive(first) && !alive(child), "the old copy still ran");
    let row = ext.row();
    assert!(!row.running, "an install started the new one");
    assert_eq!(row.withdrawn, ["show row"], "an update gave an ask back");

    // The rule is about the path, which an update does not move.
    assert_eq!(ext.press(), Ok(Started::Running));
    until("the second start", || {
        ext.read("started").lines().count() == 2
    });
    let second = ext.pid("started");
    program::remove(&ext.state, &extensions::dir(), ID).unwrap();
    assert!(!alive(second), "it outlived its files");
    assert!(!ext.copy().exists());
    assert!(program::rows(&ext.state).unwrap().is_empty());
    let key = format!("{}{ID}", program::WITHDRAWN_PREFIX);
    assert_eq!(ext.state.store.kv_get(&key).unwrap(), None);
}

#[test]
fn quitting_and_turning_external_control_off_each_stop_the_group_and_no_other() {
    let _lock = one_at_a_time();
    let mut bystander = std::process::Command::new("sleep")
        .arg("30")
        .spawn()
        .unwrap();
    let ext = Fixture::with(RUNS, &[]).running();
    let child = ext.pid("child");
    ext.control(false);
    ext.stopped();
    until("its child to go", || !alive(child));

    ext.control(true);
    assert_eq!(ext.press(), Ok(Started::Running));
    until("the second start", || {
        ext.read("started").lines().count() == 2
    });
    let (pid, child) = (ext.pid("started"), ext.pid("child"));
    ext.state.programs.stop_all("Stopped because Tervin quit.");
    until("the group to go", || !alive(pid) && !alive(child));
    assert!(ext.press().unwrap_err().contains("quitting"));
    assert!(
        bystander.try_wait().unwrap().is_none(),
        "another program was stopped"
    );
    let _ = bystander.kill();
    let _ = bystander.wait();
}

#[test]
fn more_than_the_bound_in_a_minute_is_refused_and_written_down_once() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, &["read pane.cwd"]).running();
    let mut voice = ext.voice().hello();
    for _ in 1..program::MOST_CALLS {
        assert_eq!(voice.call(json!({ "verb": "list-panes" }))["ok"], true);
    }
    for _ in 0..5 {
        refused(&voice.call(json!({ "verb": "list-panes" })), "too_often");
    }
    let rows = ext.state.store.recent_audit(2000).unwrap();
    let denied = rows
        .iter()
        .filter(|r| r.action == "read pane.cwd" && r.decision.as_deref() == Some("denied"));
    assert_eq!(denied.count(), 1);
}

// #959: the document is held to the tables by `the_contract_document_is_what_the_code_does`, and to
// what the socket answers here.
#[test]
fn every_request_the_contract_document_shows_is_answered_as_it_says() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(SPEAKS, EVERY).running();
    let pane = ext.pane("a title");
    let mut voice = ext.voice();
    let mut form = String::new();
    let mut verbs = Vec::new();
    let document = include_str!("../../../docs/EXTENSION-API.md");
    for shown in document.split("```json\n").skip(1) {
        let (request, rest) = shown.split_once('\n').expect("a request");
        let (reply, _) = rest.split_once("\n```").expect("its reply");
        let request = request.replace("pane-1", &pane).replace("form-1", &form);
        let request: Value = serde_json::from_str(&request).expect("a request in JSON");
        verbs.push(format!("{} {}", request["verb"], request["kind"]));
        let said = voice.call(request);
        if let Some(id) = said["form_id"].as_str() {
            form = id.to_string();
        }
        let reply = reply.replace("pane-1", &pane).replace("form-1", &form);
        let reply: Value = serde_json::from_str(&reply).expect("a reply in JSON");
        assert_eq!(said, reply);
    }
    verbs.sort();
    verbs.dedup();
    assert_eq!(verbs.len(), 7, "hello and six operations: {verbs:?}");
}

/// The one example with a program, as it is in the repository: its own script, started by the
/// person's press, speaks to the real socket through `nc`.
#[test]
fn the_example_program_shows_the_disk_through_what_its_manifest_asks_for() {
    let _lock = one_at_a_time();
    if !["/usr/bin/nc", "/bin/nc"]
        .iter()
        .any(|nc| Path::new(nc).exists())
    {
        eprintln!("nc is not installed; the example was not started here");
        return;
    }
    const EXAMPLE: &str = "tervin-examples.disk-space";
    let ext = Fixture::with(RUNS, &[]);
    // The default access mode, as a person has it: the program's token is what is answered.
    let mode = tervin_app::state::ACCESS_MODE_KEY;
    ext.state.store.kv_delete(mode).unwrap();
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../examples/extensions/disk-space");
    let root = extensions::dir();
    let sheet = extensions::inspect(&ext.state.store, &root, &folder, &Default::default())
        .expect("a sheet");
    program::install(&ext.state, &root, &sheet.folder, &sheet.digest, None).expect("installed");
    ext.control(true);
    ext.rule(rules_engine::Effect::Allow);
    let row = ext.row();
    let started = program::start(&ext.state, EXAMPLE, &row.digest).map_err(|e| e.message);
    assert_eq!(started, Ok(Started::Running));

    let shown = || serde_json::to_value(ext.row().shown).unwrap();
    let log = || program::log(&ext.state, EXAMPLE).unwrap_or_default();
    until("its rows", || {
        assert!(ext.row().running, "it ended: {}", log());
        shown()["rows"]
            .as_array()
            .is_some_and(|rows| rows.len() == 3)
    });
    let shown = shown();
    let text = shown["status"]["text"].as_str().unwrap();
    let full = text
        .strip_prefix("Disk ")
        .and_then(|text| text.strip_suffix("% full"))
        .and_then(|n| n.parse::<u32>().ok());
    assert!(full.is_some_and(|n| n <= 100), "{text}");
    assert_eq!(shown["status"]["unit"], "GiB free");
    assert_eq!(shown["rows"][2]["main"], "Size");
    assert_eq!(log().trim(), "", "nothing it asked for was refused");

    program::stop(&ext.state, EXAMPLE);
    until("it to stop", || !ext.row().running);
}

/// Its connection is refused whatever it says after that, so it ends and Start can be pressed again.
#[test]
fn the_example_program_ends_when_its_hello_is_refused() {
    if !["/usr/bin/nc", "/bin/nc"]
        .iter()
        .any(|nc| Path::new(nc).exists())
    {
        eprintln!("nc is not installed; the example was not started here");
        return;
    }
    let held = tempfile::tempdir().expect("a place for a socket");
    let at = held.path().join("ctl.sock");
    let socket = std::os::unix::net::UnixListener::bind(&at).expect("a socket");
    let script = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/extensions/disk-space/bin/disk-space");
    let mut child = std::process::Command::new(script)
        .env("TERVIN_CTL_SOCKET", &at)
        .env("TERVIN_EXTENSION_TOKEN", "t")
        .stdout(std::process::Stdio::piped())
        .spawn()
        .expect("the example");
    let (mut stream, _) = socket.accept().expect("its connection");
    let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
    assert!(lines.next().unwrap().unwrap().contains("hello"));
    writeln!(
        stream,
        r#"{{"ok":false,"refused":"not_recorded","error":"x"}}"#
    )
    .unwrap();
    until("it to end", || child.try_wait().unwrap().is_some());
    assert!(!child.wait().unwrap().success());
    let mut said = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take().unwrap(), &mut said).unwrap();
    assert!(said.contains("not_recorded"), "the log says why: {said}");
    assert!(lines.next().is_none(), "and it sent nothing more");
}

// A Mac's data volume has a second name, so the copy can be named without a word of its own path.
#[test]
fn a_changed_copy_agreed_to_again_is_never_said_to_come_from_itself() {
    let _lock = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show row"]);
    ext.install();
    let root = extensions::dir();
    let row = || extensions::list(&ext.state.store, &root).unwrap().remove(0);
    let from = ext.folder.path().canonicalize().unwrap();
    let recorded = row().origin.map(|origin| origin.from);
    assert_eq!(recorded, Some(extensions::Source::Folder { folder: from }));

    std::fs::write(ext.copy().join("notes"), "x").unwrap();
    let copy = ext.copy().canonicalize().unwrap();
    let second = Path::new("/System/Volumes/Data").join(copy.strip_prefix("/").unwrap());
    for folder in [&copy, &second] {
        if folder.exists() {
            let (store, way) = (&ext.state.store, Default::default());
            let sheet = extensions::inspect(store, &root, folder, &way).unwrap();
            let over = sheet.replaces.as_deref();
            program::install(&ext.state, &root, folder, &sheet.digest, over).unwrap();
        }
        assert_eq!((row().problem, row().origin), (None, None));
    }
}

#[test]
fn a_revocation_stops_the_running_program_and_only_two_presses_start_it_again() {
    use tervin_app::extension_catalogue as catalogue;
    use tervin_app::extension_git::{Origin, Signed};
    let _guard = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show status"]).running();
    let digest = ext.row().digest;
    let child = ext.pid("child");

    // The two files a fetch answers with, signed by the real tool. The fetch itself is
    // `extension_catalogue.rs`'s own tests'.
    let desk = tempfile::tempdir().unwrap();
    let ssh_keygen = |args: &[&str]| {
        let out = std::process::Command::new("ssh-keygen")
            .args(args)
            .current_dir(desk.path())
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
    };
    ssh_keygen(&["-q", "-t", "ed25519", "-N", "", "-C", "", "-f", "key"]);
    let address = "https://code.example.com/list.git";
    let signed = |number: u32, revoked: Value| {
        let index = json!({ "format": 0, "number": number, "entries": [], "revoked": revoked });
        std::fs::write(desk.path().join("index.json"), index.to_string()).unwrap();
        let _ = std::fs::remove_file(desk.path().join("index.json.sig"));
        let namespace = catalogue::NAMESPACE;
        ssh_keygen(&[
            "-q",
            "-Y",
            "sign",
            "-f",
            "key",
            "-n",
            namespace,
            "index.json",
        ]);
        Signed {
            origin: Origin {
                address: address.into(),
                commit: "c".repeat(40),
                revision: None,
                repository: None,
            },
            index: std::fs::read(desk.path().join("index.json")).unwrap(),
            signature: std::fs::read(desk.path().join("index.json.sig")).unwrap(),
        }
    };
    let sheet = catalogue::look_at(
        &ext.state.store,
        &ext.state.looked_catalogues,
        signed(1, json!([])),
    )
    .unwrap();
    catalogue::add(&ext.state, address, &sheet.key, &sheet.commit).unwrap();
    assert!(ext.row().running, "a list that revokes nothing stopped it");

    let bad = json!([{ "sha256": digest, "reason": "It sends your keys away" }]);
    catalogue::take(&ext.state, address, Ok(signed(2, bad))).unwrap();
    // Before the read answers. Its child is signalled with it, and is not Tervin's to wait for.
    assert!(!alive(ext.pid("started")));
    until("its child to stop", || !alive(child));
    let row = ext.row();
    assert!(!row.running && row.note.contains("revoked"), "{}", row.note);
    assert_eq!(row.asks.len(), 1, "the row says it asks for nothing");
    assert!(row.unmet.iter().any(|why| why.contains("revoked")));
    assert!(program::start(&ext.state, ID, &digest).is_err());

    let installed = || {
        extensions::list(&ext.state.store, &extensions::dir())
            .unwrap()
            .remove(0)
    };
    assert_eq!(installed().revoked[0].reason, "It sends your keys away");
    catalogue::turn_on(&ext.state, ID, &installed().revoked).unwrap();
    std::thread::sleep(GRACE);
    assert_eq!(ext.pids("started").len(), 1, "turning it on started it");
    assert_eq!(ext.press(), Ok(Started::Running));
    until("the program to start", || ext.pids("started").len() == 2);

    // Revoked and turned on by another Tervin, whose stop does not reach this one's programs: the
    // answer is a new one, and this one's program was started under the old.
    let elsewhere = AppState::new().expect("a second Tervin");
    let worse = json!([{ "sha256": digest, "reason": "It deletes files" }]);
    catalogue::take(&elsewhere, address, Ok(signed(3, worse))).unwrap();
    catalogue::turn_on(&elsewhere, ID, &installed().revoked).unwrap();
    ext.stopped();
}

#[test]
fn switching_an_extension_off_stops_its_program_and_switching_it_on_starts_nothing() {
    let _guard = one_at_a_time();
    let ext = Fixture::with(RUNS, &["show status"]).running();
    let digest = ext.row().digest;
    let root = extensions::dir();
    let on = || tervin_app::extension_catalogue::turn_on(&ext.state, ID, &[]).unwrap();
    program::switch_off(&ext.state, &root, ID).unwrap();
    until("it to be gone", || !alive(ext.pid("started")));
    let row = ext.row();
    // Its keeper can see the switch before the stop that follows it, and says it in its own words.
    assert!(
        !row.running && row.note.contains("switched"),
        "{}",
        row.note
    );
    assert!(row.unmet.iter().any(|why| why == "You switched it off."));
    assert!(program::start(&ext.state, ID, &digest).is_err());
    on();
    std::thread::sleep(GRACE);
    assert_eq!(ext.pids("started").len(), 1, "switching it on started it");
    assert_eq!(ext.press(), Ok(Started::Running));
    until("the program to start", || ext.pids("started").len() == 2);

    // By another Tervin, whose stop does not reach this one's programs.
    let elsewhere = AppState::new().expect("a second Tervin");
    program::switch_off(&elsewhere, &root, ID).unwrap();
    on();
    ext.stopped();
}

#[test]
fn a_start_held_when_its_files_are_revoked_does_not_run_once_approved() {
    use tervin_app::extension_catalogue as catalogue;
    let _guard = one_at_a_time();
    let ext = Fixture::with(RUNS, &[]);
    ext.install();
    ext.control(true);
    ext.rule(rules_engine::Effect::RequireApproval);
    let Ok(Started::Held { request_id }) = ext.press() else {
        panic!("it was not held");
    };
    let digest = ext.row().digest;
    let revoked = json!([{
        "sha256": digest, "by": "https://code.example.com/list.git", "reason": "Bad",
        "at": "2026-01-02T10:00:00Z", "on": false,
    }]);
    let key = format!("{}{digest}", catalogue::REVOKED_PREFIX);
    ext.state.store.kv_set(&key, &revoked.to_string()).unwrap();
    // And turned on again before the approval, which was asked for before that.
    let row = extensions::list(&ext.state.store, &extensions::dir())
        .unwrap()
        .remove(0);
    catalogue::turn_on(&ext.state, ID, &row.revoked).unwrap();
    tervin_app::commands::resolve_request(
        &ext.state,
        &request_id,
        rules_engine::ApprovalOutcome::Approve {
            scope: rules_engine::ApprovalScope::Once,
        },
        "user",
    );
    std::thread::sleep(GRACE);
    assert!(ext.read("started").is_empty(), "an old approval started it");
}
