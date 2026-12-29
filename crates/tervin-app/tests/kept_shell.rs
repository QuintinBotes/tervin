//! A shell on a host that is still there (spec 057, slice 1), against a real `sshd` on loopback
//! and a real `tmux`.
//!
//! The far side is this machine wearing the fixture's port, with a home, a shell and a tmux
//! server of the test's own. The person's `~/.ssh` and their tmux are never read.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use block_engine::Store;
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::commands::CommandError;
use tervin_app::remote::{
    shell::{self, Sheet},
    Heard, Reconnected, Ssh,
};
use tervin_app::tmux_cc::{CcEvent, TmuxCc};

/// What the host has: its `tmux`, a stand-in for it, or none.
enum Tmux {
    Real,
    StandIn(String),
    None,
}

struct Host {
    sshd: SshdFixture,
    work: tempfile::TempDir,
    root: PathBuf,
    tmux: PathBuf,
}

impl Host {
    fn start(with: Tmux) -> Result<Self, String> {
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

    fn ssh(&self) -> Ssh {
        Ssh {
            config: Some(self.sshd.client_config()),
            own: true,
            wait: None,
        }
    }

    fn folder(&self) -> String {
        self.root.join("srv").display().to_string()
    }

    fn sheet(&self) -> Sheet {
        shell::sheet(ALIAS, &self.folder(), &self.ssh()).unwrap()
    }

    /// The host's tmux, asked directly and not through Tervin.
    fn tmux(&self, args: &[&str]) -> String {
        let out = Command::new(&self.tmux)
            .env("TMUX_TMPDIR", self.root.join("tmux"))
            .env_remove("TMUX")
            .args(args)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    fn sessions(&self) -> String {
        self.tmux(&["list-sessions", "-F", "#{session_name}"])
    }

    /// (command line, standard input, environment) of each connection, in no order.
    fn reached(&self) -> Vec<(String, String, String)> {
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

fn executable(path: &Path, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::write(path, script).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

macro_rules! host_or_return {
    ($with:expr) => {
        match Host::start($with) {
            Ok(host) => host,
            Err(why) => {
                eprintln!("skipped: {why}");
                return;
            }
        }
    };
}

/// One window of Tervin: its connections, its store, and what it was told.
struct Window {
    cc: TmuxCc,
    store: Arc<Store>,
    events: Arc<Mutex<Vec<CcEvent>>>,
    drawn: Arc<Mutex<Vec<u8>>>,
}

impl Window {
    fn new() -> Self {
        Self::on(Arc::new(Store::open_in_memory().unwrap()))
    }

    fn on(store: Arc<Store>) -> Self {
        Self {
            cc: TmuxCc::new(),
            store,
            events: Arc::default(),
            drawn: Arc::default(),
        }
    }

    fn sink(&self) -> tervin_app::tmux_cc::CcEventSink {
        let events = Arc::clone(&self.events);
        Arc::new(move |event| events.lock().unwrap().push(event))
    }

    fn open(&self, host: &Host, shown: &Sheet) -> Result<Reconnected, CommandError> {
        shell::open(
            &self.store,
            &self.cc,
            shown,
            &host.ssh(),
            80,
            24,
            self.sink(),
        )
    }

    fn reconnect(&self, host: &Host, session: &str) -> Result<Reconnected, CommandError> {
        shell::reconnect(
            &self.store,
            &self.cc,
            session,
            &host.ssh(),
            80,
            24,
            self.sink(),
        )
    }

    /// Draw the one pane of `back`, as the window does, and give its id.
    fn draw(&self, back: &Reconnected) -> String {
        let pane = back.attached.as_ref().expect("attached").panes[0]
            .pane_id
            .clone();
        self.drawn.lock().unwrap().clear();
        let drawn = Arc::clone(&self.drawn);
        let sink = Arc::new(move |b: &[u8]| drawn.lock().unwrap().extend_from_slice(b));
        assert!(self.cc.open_pane(&pane, sink).unwrap());
        self.cc.resize(&pane, 80, 24).unwrap().unwrap();
        pane
    }

    fn type_line(&self, pane: &str, line: &str) {
        self.cc
            .write(pane, format!("{line}\r").as_bytes())
            .unwrap()
            .unwrap();
    }

    fn shows(&self, text: &str) -> String {
        wait_for(text, || self.text().contains(text));
        self.text()
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.drawn.lock().unwrap()).into_owned()
    }

    fn ended(&self) -> Option<String> {
        self.events.lock().unwrap().iter().find_map(|e| match e {
            CcEvent::Ended { reason, .. } => Some(reason.clone().unwrap_or_default()),
            _ => None,
        })
    }
}

fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn refusal(got: Result<Reconnected, CommandError>) -> CommandError {
    match got {
        Ok(back) => panic!("not refused: {back:?}"),
        Err(e) => e,
    }
}

/// Every file under `dir`, with its size.
fn files(dir: &Path) -> Vec<(PathBuf, u64)> {
    let mut all = Vec::new();
    let mut left = vec![dir.to_path_buf()];
    while let Some(dir) = left.pop() {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            match entry.file_type().unwrap().is_dir() {
                true => left.push(entry.path()),
                false => all.push((entry.path(), entry.metadata().unwrap().len())),
            }
        }
    }
    all.sort();
    all
}

#[test]
fn open_sends_what_the_sheet_showed_and_makes_one_session_and_no_file() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    assert_eq!(host.reached(), vec![], "a sheet reached the host");
    assert!(shown.resolved.contains("127.0.0.1"), "{}", shown.resolved);
    assert!(shown.host_keys[0].starts_with("SHA256:"), "{shown:?}");
    let before = files(&host.root.join("home"));

    let back = window.open(&host, &shown).unwrap();
    assert_eq!(back.heard, Heard::Live);
    let pane = window.draw(&back);
    window.type_line(&pane, "echo in=$PWD");
    window.shows(&format!("in={}", host.folder()));

    let reached = host.reached();
    assert_eq!(reached.len(), 2, "{reached:?}");
    let (made, drawn): (Vec<_>, Vec<_>) = reached
        .iter()
        .partition(|(line, ..)| *line == shown.command_line);
    assert_eq!(made[0].1, shown.script);
    assert_eq!(drawn[0].0, shown.attach_line);
    assert_eq!(host.sessions(), shown.session);
    assert_eq!(files(&host.root.join("home")), before);
}

#[test]
fn a_shell_outlives_a_killed_connection_and_the_window_and_is_the_same_one_afterwards() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    let back = window.open(&host, &shown).unwrap();
    let pane = window.draw(&back);
    window.type_line(&pane, "kept=before; echo set-$kept");
    window.shows("set-before\r\n");
    let pid = || host.tmux(&["list-panes", "-a", "-F", "#{pane_pid} #{pane_dead}"]);
    let first = pid();
    let cut_at = tervin_core::now();

    // The ssh client goes, as a closed lid or a dropped network takes it.
    window
        .cc
        .cut(&back.attached.as_ref().unwrap().connection_id);
    wait_for("the stream's end", || window.ended().is_some());
    std::thread::sleep(Duration::from_secs(30));
    assert_eq!(pid(), first);

    // Another window, as after a relaunch: it lists the shell and reaches nothing.
    let asked = host.reached().len();
    let later = Window::on(Arc::clone(&window.store));
    let listed = shell::list(&later.store).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].session, shown.session);
    let heard = listed[0].last_heard_at.unwrap();
    assert!(
        heard <= cut_at + jiff::SignedDuration::from_secs(5),
        "{heard:?}"
    );
    assert!(
        heard >= cut_at - jiff::SignedDuration::from_secs(20),
        "{heard:?}"
    );
    assert_eq!(host.reached().len(), asked, "a list reached the host");

    let back = later.reconnect(&host, &shown.session).unwrap();
    assert_eq!(back.heard, Heard::Live);
    let pane = later.draw(&back);
    later.shows("live from here");
    later.type_line(&pane, "echo still-$kept");
    let text = later.shows("still-before\r\n");
    assert_eq!(pid(), first);
    let (replayed, live) = text.split_once("live from here").unwrap();
    assert_eq!(replayed.matches("set-before\r\n").count(), 1, "{text}");
    assert_eq!(live.matches("set-before\r\n").count(), 0, "{text}");
    assert_eq!(live.matches("still-before\r\n").count(), 1, "{text}");
}

#[test]
fn a_reconnected_shell_draws_its_prompt_again_and_takes_the_size_of_its_pane() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let back = window.open(&host, &host.sheet()).unwrap();
    let pane = window.draw(&back);
    window.type_line(&pane, "PS1='ask> '");
    window.shows("\nask> ");
    window.cc.cut(&back.attached.unwrap().connection_id);
    wait_for("the end", || window.ended().is_some());

    let session = shell::list(&window.store).unwrap()[0].session.clone();
    let back = window.reconnect(&host, &session).unwrap();
    let pane = window.draw(&back);
    wait_for("a prompt after the replay", || {
        window
            .text()
            .split_once("live from here")
            .is_some_and(|(_, live)| live.contains("ask> "))
    });
    window.cc.resize(&pane, 101, 31).unwrap().unwrap();
    wait_for("the size", || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_width}x#{pane_height}"]) == "101x31"
    });
}

#[test]
fn a_host_without_tmux_is_named_and_nothing_is_made_or_listed() {
    let host = host_or_return!(Tmux::None);
    let window = Window::new();
    let refused = refusal(window.open(&host, &host.sheet()));
    assert_eq!(
        refused.message,
        format!(
            "{ALIAS} has no tmux on the PATH a non-interactive ssh command sees. Install it \
             there and open again."
        )
    );
    assert_eq!(shell::list(&window.store).unwrap(), vec![]);
    assert_eq!(files(&host.root.join("home")), vec![]);
}

#[test]
fn a_folder_reaches_the_host_as_one_word_and_a_missing_one_makes_nothing() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let absent = shell::sheet(ALIAS, "/no/such/folder", &host.ssh()).unwrap();
    let refused = refusal(window.open(&host, &absent)).message;
    assert!(
        refused.contains("has no folder /no/such/folder"),
        "{refused}"
    );
    // One the account cannot enter: tmux would start the shell somewhere else and not say so.
    let shut = host.root.join("srv/shut");
    std::fs::create_dir(&shut).unwrap();
    let mode = std::os::unix::fs::PermissionsExt::from_mode;
    std::fs::set_permissions(&shut, mode(0o600)).unwrap();
    let shown = shell::sheet(ALIAS, shut.to_str().unwrap(), &host.ssh()).unwrap();
    let refused = refusal(window.open(&host, &shown));
    std::fs::set_permissions(&shut, mode(0o700)).unwrap();
    assert_eq!(refused.code, "host_folder", "{}", refused.message);
    assert_eq!(host.sessions(), "");
    assert_eq!(shell::list(&window.store).unwrap(), vec![]);

    // Each of these is read by something on the way: sh, tmux's formats, tmux's own separator.
    let odd = host.root.join("srv/it's #(touch pwned) $(touch pwned) #S;");
    std::fs::create_dir(&odd).unwrap();
    let shown = shell::sheet(ALIAS, odd.to_str().unwrap(), &host.ssh()).unwrap();
    window.open(&host, &shown).unwrap();
    wait_for("the folder", || {
        host.tmux(&["list-panes", "-a", "-F", "#{pane_current_path}"]) == odd.to_str().unwrap()
    });
    let made = files(&host.root);
    assert!(!made.iter().any(|(p, _)| p.ends_with("pwned")), "{made:?}");

    for folder in ["srv", "~/srv", "/srv\nrm", ""] {
        assert!(
            shell::sheet(ALIAS, folder, &host.ssh()).is_err(),
            "{folder:?}"
        );
    }
}

#[test]
fn a_sheet_that_is_no_longer_true_or_was_pressed_already_sends_nothing() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    let changes: [fn(&mut Sheet); 4] = [
        |s| s.script.push_str("touch /tmp/never\n"),
        |s| s.host_keys = vec!["SHA256:another".into()],
        |s| s.folder = "/".into(),
        |s| s.session = "work".into(),
    ];
    for change in changes {
        let mut other = shown.clone();
        change(&mut other);
        refusal(window.open(&host, &other));
    }
    assert_eq!(host.reached(), vec![]);
    window.open(&host, &shown).unwrap();
    let reached = host.reached().len();
    assert_eq!(refusal(window.open(&host, &shown)).code, "already_opened");
    assert_eq!(host.reached().len(), reached);
}

#[test]
fn a_host_whose_key_is_unknown_or_changed_is_not_connected_to() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    window.open(&host, &shown).unwrap();
    let reached = host.reached().len();
    let known = host.sshd.client_config().with_file_name("known_hosts");
    std::fs::write(&known, "").unwrap();
    let refused = shell::sheet(ALIAS, &host.folder(), &host.ssh()).unwrap_err();
    assert_eq!(refused.code, "host_key_unread");
    let refused = refusal(window.reconnect(&host, &shown.session));
    assert_eq!(refused.code, "host_key_changed");
    let refused = shell::end(&window.store, &shown.session, &host.ssh()).unwrap_err();
    assert_eq!(refused.code, "host_key_changed");
    assert_eq!(host.reached().len(), reached);
}

#[test]
fn an_ssh_config_that_does_not_answer_holds_nothing_and_agrees_to_nothing() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    window.open(&host, &shown).unwrap();
    let reached = host.reached().len();
    let config = host.sshd.client_config();
    let good = std::fs::read_to_string(&config).unwrap();
    // What `ssh-keygen` opens and never reaches the end of.
    let pipe = config.with_file_name("a-pipe");
    let made = Command::new("mkfifo").arg(&pipe).status();
    assert!(made.unwrap().success());
    let ssh = Ssh {
        wait: Some(Duration::from_secs(1)),
        ..host.ssh()
    };
    for (line, asked) in [
        ("Match exec \"sleep 20\"\n".to_string(), "asked ssh on"),
        (
            format!("GlobalKnownHostsFile \"{}\"\n", pipe.display()),
            "asked ssh-keygen on",
        ),
    ] {
        std::fs::write(&config, format!("{line}{good}")).unwrap();
        let began = Instant::now();
        let slow = shell::sheet(ALIAS, &host.folder(), &ssh).unwrap_err();
        assert_eq!(slow.code, "host_config_slow", "{}", slow.message);
        assert!(slow.message.contains(asked), "{}", slow.message);
        let slow = shell::end(&window.store, &shown.session, &ssh).unwrap_err();
        assert_eq!(slow.code, "host_config_slow", "{}", slow.message);
        assert!(began.elapsed() < Duration::from_secs(15));
    }
    assert_eq!(host.reached().len(), reached);
}

#[test]
fn a_session_that_is_gone_is_said_to_be_gone_and_no_exit_is_claimed() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    window.open(&host, &shown).unwrap();
    // As after a restart of the host.
    host.tmux(&["kill-server"]);
    wait_for("the end", || window.ended().is_some());
    let back = window.reconnect(&host, &shown.session).unwrap();
    assert_eq!(back.heard, Heard::Missing);
    assert!(back.attached.is_none());
    let gone = format!("The session is no longer on {ALIAS}; no exit was observed.");
    assert_eq!(back.report, gone);
    assert!(shell::list(&window.store).unwrap()[0].missing_at.is_some());
    let said = shell::end(&window.store, &shown.session, &host.ssh()).unwrap();
    assert!(said.contains("no exit was observed"), "{said}");
    assert_eq!(shell::list(&window.store).unwrap(), vec![]);
}

#[test]
fn ending_a_shell_ends_that_one_on_the_host_and_forgetting_one_ends_nothing() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let (one, two) = (host.sheet(), host.sheet());
    window.open(&host, &one).unwrap();
    window.open(&host, &two).unwrap();
    let said = shell::end(&window.store, &one.session, &host.ssh()).unwrap();
    assert!(said.contains(&one.session), "{said}");
    assert_eq!(host.sessions(), two.session);
    let reached = host.reached().len();
    shell::forget(&window.store, &two.session).unwrap();
    assert_eq!(host.reached().len(), reached);
    assert_eq!(host.sessions(), two.session);
    assert_eq!(shell::list(&window.store).unwrap(), vec![]);
}

#[test]
fn closing_the_pane_ends_the_connection_and_not_the_shell() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    let shown = host.sheet();
    let back = window.open(&host, &shown).unwrap();
    let pane = window.draw(&back);
    assert!(window.cc.close(&pane));
    wait_for("the end", || window.ended().is_some());
    wait_for("no client there", || {
        host.tmux(&["list-clients", "-F", "#{client_name}"])
            .is_empty()
    });
    assert_eq!(host.sessions(), shown.session);
}

#[test]
fn nothing_is_forwarded_and_no_connection_is_shared_whatever_the_ssh_config_says() {
    let host = host_or_return!(Tmux::Real);
    let window = Window::new();
    // A real agent, so forwarding it would give the host's shell a socket.
    let socket = host.root.join("agent");
    let mut agent = Command::new("/usr/bin/ssh-agent")
        .args(["-D", "-a"])
        .arg(&socket)
        .stdout(std::process::Stdio::null())
        .spawn()
        .unwrap();
    wait_for("the agent", || socket.exists());
    let free = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let config = host.root.join("config");
    std::fs::write(
        &config,
        format!(
            "Host *\n ForwardAgent {agent}\n LocalForward {free} 127.0.0.1:{port}\n \
             ExitOnForwardFailure yes\n ControlMaster auto\n ControlPath {root}/shared\n \
             ControlPersist 60\nInclude \"{fixture}\"\n",
            agent = socket.display(),
            port = host.sshd.port(),
            root = host.root.display(),
            fixture = host.sshd.client_config().display(),
        ),
    )
    .unwrap();
    let ssh = Ssh {
        config: Some(config),
        own: true,
        wait: None,
    };
    let shown = shell::sheet(ALIAS, &host.folder(), &ssh).unwrap();
    let back = shell::open(
        &window.store,
        &window.cc,
        &shown,
        &ssh,
        80,
        24,
        window.sink(),
    );
    let forwarded = std::net::TcpStream::connect(("127.0.0.1", free)).is_ok();
    let shared = host.root.join("shared").exists();
    let _ = agent.kill();
    let _ = agent.wait();
    back.unwrap();
    assert!(!forwarded, "a port was forwarded");
    assert!(!shared, "the connection was offered to other ssh commands");
    for (line, _, env) in host.reached() {
        assert!(!env.contains("SSH_AUTH_SOCK"), "{line}: {env}");
    }
}

/// A `tmux` that makes the session and then answers the control client without end.
const ENDLESS_LINE: &str = "#!/bin/sh\n\
    [ \"$1\" = new-session ] && exit 0\n\
    printf '%%begin 1 1 0\\n%%end 1 1 0\\n%%output %%0 '\n\
    exec yes | tr -d '\\n'\n";

#[test]
fn a_host_that_writes_a_line_without_end_is_cut_off_and_the_shell_stays_listed() {
    let host = host_or_return!(Tmux::StandIn(ENDLESS_LINE.into()));
    let window = Window::new();
    let refused = refusal(window.open(&host, &host.sheet())).message;
    assert!(refused.contains("longer than 1 MiB"), "{refused}");
    wait_for("the end", || window.ended().is_some());
    let why = window.ended().unwrap();
    assert!(why.contains("Tervin closed the connection"), "{why}");
    assert_eq!(shell::list(&window.store).unwrap().len(), 1);
}

#[test]
fn a_shell_that_was_made_is_kept_when_tmux_reports_a_failure() {
    let host = host_or_return!(Tmux::StandIn(
        "#!/bin/sh\nREAL \"$@\"; s=$?\n[ \"$1\" = new-session ] && exit 1\nexit $s\n".into()
    ));
    let window = Window::new();
    let shown = host.sheet();
    assert_eq!(window.open(&host, &shown).unwrap().heard, Heard::Live);
    assert_eq!(
        shell::list(&window.store).unwrap()[0].session,
        shown.session
    );
}

#[test]
fn a_shell_being_opened_is_neither_ended_nor_forgotten_and_its_row_is_this_modules() {
    let host = host_or_return!(Tmux::StandIn(
        "#!/bin/sh\n[ \"$1\" = new-session ] && sleep 4\nexec REAL \"$@\"\n".into()
    ));
    let window = Window::new();
    let shown = host.sheet();
    std::thread::scope(|scope| {
        let opening = scope.spawn(|| window.open(&host, &shown).unwrap().heard);
        wait_for("the row", || {
            !shell::list(&window.store).unwrap().is_empty()
        });
        let ended = shell::end(&window.store, &shown.session, &host.ssh()).unwrap_err();
        assert_eq!(ended.code, "shell_busy");
        let forgot = shell::forget(&window.store, &shown.session).unwrap_err();
        assert_eq!(forgot.code, "shell_busy");
        assert_eq!(opening.join().unwrap(), Heard::Live);
    });
    let key = format!("{}{}", shell::KEPT_KEY, shown.session);
    let refused = tervin_app::commands::write_setting(&window.store, &key, "{}").unwrap_err();
    assert_eq!(refused.code, "reserved_setting");
    assert_eq!(shell::list(&window.store).unwrap().len(), 1);

    // A row about another session than the one it is kept under names nothing End may act on.
    let raw = window.store.kv_get(&key).unwrap().unwrap();
    let other = "tervin-ffffffffffff";
    window
        .store
        .kv_set(&format!("{}{other}", shell::KEPT_KEY), &raw)
        .unwrap();
    let refused = shell::end(&window.store, other, &host.ssh()).unwrap_err();
    assert_eq!(refused.code, "kept_shell_row");
    assert_eq!(host.sessions(), shown.session);
}

#[test]
fn the_sheet_says_what_the_persons_own_ssh_config_sends_or_goes_through() {
    let host = host_or_return!(Tmux::Real);
    let config = host.root.join("config");
    let fixture = host.sshd.client_config();
    let sheet = |lines: &str| {
        let text = format!("Host *\n{lines}\nInclude \"{}\"\n", fixture.display());
        std::fs::write(&config, text).unwrap();
        let ssh = Ssh {
            config: Some(config.clone()),
            own: true,
            wait: None,
        };
        shell::sheet(ALIAS, &host.folder(), &ssh)
            .unwrap()
            .crosses
            .join("\n")
    };
    let said = sheet(" SendEnv TMPDIR\n SetEnv STAGE=one\n ProxyJump other");
    assert!(said.contains("(SendEnv): TMPDIR"), "{said}");
    assert!(said.contains("(SetEnv): STAGE=one"), "{said}");
    assert!(said.contains("goes through another host"), "{said}");
    let plain = sheet("");
    assert!(
        !plain.contains("Env)") && !plain.contains("goes through"),
        "{plain}"
    );
}

#[test]
fn a_host_that_answers_the_script_without_end_or_lists_a_million_panes_is_refused() {
    // Before it says whether it has a tmux: `command -v` finds it, so the flood is new-session's.
    let host = host_or_return!(Tmux::StandIn(
        "#!/bin/sh\nexec yes 'tervin: opened?'\n".into()
    ));
    let window = Window::new();
    let started = Instant::now();
    let refused = refusal(window.open(&host, &host.sheet()));
    assert_eq!(refused.code, "host_unsure");
    assert!(refused.message.len() < 1000, "{}", refused.message.len());
    assert!(started.elapsed() < Duration::from_secs(30));
    drop(host);

    for (rows, says) in [
        (
            "yes '%0,@0,1,80,24,0,0,1,/dev/no-tty,/' | head -n 2000000",
            "more than 10000 windows or panes",
        ),
        (
            "yes '%0,@0,1,80,24,0,0,1,/dev/no-tty,/' | head -n 101",
            "more than 100 windows or panes",
        ),
        // The second listing asks for six fields, and one is not an answer to it.
        (
            "case $c in *pane_dead*) echo 0;; *) echo '%0,@0,1,80,24,0,0,1,/dev/no-tty,/';; esac",
            "answered the listing with",
        ),
    ] {
        let host = host_or_return!(Tmux::StandIn(
            "#!/bin/sh\n\
         [ \"$1\" = new-session ] && exit 0\n\
         printf '%%begin 1 1 0\\n%%end 1 1 0\\n'\n\
         say() { printf '%%begin 1 1 1\\n'; cat; printf '%%end 1 1 1\\n'; }\n\
         while read -r c; do case $c in\n\
         list-panes*) { ROWS; } | say;;\n\
         list-windows*) echo '@0,1,x' | say;;\n\
         *) : | say;; esac; done\n"
                .replace("ROWS", rows)
        ));
        let window = Window::new();
        let refused = refusal(window.open(&host, &host.sheet())).message;
        assert!(refused.contains(says), "{refused}");
        wait_for("the end", || window.ended().is_some());
    }
}
