//! Command cards in the person's own tmux (#991): a real tmux on a private socket, real zsh and
//! bash, and the bodies the window's commands call. The person's own server is never asked.

mod throwaway_home;

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

use block_engine::{Block, BlockEvent, BlockStatus, PaneIntegration};
use session_manager::tmux_control::Attach;
use shell_integration::Shell;
use tervin_app::far_shell;
use tervin_app::state::AppState;
use tervin_app::tmux_cc::cards::{self, Hooks};
use tervin_app::tmux_cc::{Act, AttachedSession, CcEvent};
use tervin_core::PaneId;

const WAIT: Duration = Duration::from_secs(40);

/// `HOME` is the process's, so one test at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn until<T>(what: &str, mut seen: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + WAIT;
    loop {
        if let Some(found) = seen() {
            return found;
        }
        assert!(Instant::now() < deadline, "{what} did not happen");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The person's tmux: a server whose shells are `shell`, with one session that was there first.
struct Server {
    binary: PathBuf,
    dir: tempfile::TempDir,
    home: throwaway_home::ThrowawayHome,
}

impl Server {
    fn new(shell: &str) -> Option<Self> {
        let binary = tervin_core::binaries::locate("tmux").path()?.to_path_buf();
        if !std::path::Path::new(shell).exists() {
            return None;
        }
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        std::env::remove_var("ZDOTDIR");
        std::fs::write(home.path().join(".zshrc"), "PS1='zsh%% '\n").unwrap();
        std::fs::write(home.path().join(".bash_profile"), "PS1='bash$ '\n").unwrap();
        // Short, because a socket's path has a limit.
        let dir = tempfile::Builder::new()
            .prefix("tvc")
            .tempdir_in("/tmp")
            .ok()?;
        std::fs::write(
            dir.path().join("conf"),
            format!("set -g default-shell {shell}\n"),
        )
        .unwrap();
        Some(Self { binary, dir, home })
    }

    fn configures(&self, line: &str) {
        let conf = self.dir.path().join("conf");
        let before = std::fs::read_to_string(&conf).unwrap();
        std::fs::write(conf, format!("{before}{line}\n")).unwrap();
    }

    fn run(&self, args: &[&str]) -> std::process::Output {
        Command::new(&self.binary)
            .arg("-S")
            .arg(self.dir.path().join("sock"))
            .arg("-f")
            .arg(self.dir.path().join("conf"))
            .args(args)
            .env_remove("TMUX")
            .current_dir(self.home.path())
            .output()
            .unwrap()
    }

    fn tmux(&self, args: &[&str]) -> String {
        let out = self.run(args);
        let said = String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "{args:?}: {said}");
        String::from_utf8_lossy(&out.stdout).trim_end().to_string()
    }

    fn session(&self) {
        self.tmux(&["new-session", "-d", "-s", "w", "-x", "100", "-y", "30"]);
    }

    fn spec(&self) -> Attach {
        Attach {
            session: "w".to_string(),
            socket: Some(self.dir.path().join("sock")),
            config: Some(self.dir.path().join("conf")),
            binary: Some(self.binary.clone()),
            own: true,
            follow: true,
            ..Attach::default()
        }
    }

    /// Type a line in `pane` as another client would.
    fn types(&self, pane: &str, line: &str) {
        self.tmux(&["send-keys", "-t", pane, "-l", line]);
        self.tmux(&["send-keys", "-t", pane, "Enter"]);
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.run(&["kill-server"]);
    }
}

#[derive(Default)]
struct Got {
    text: String,
    marks: Vec<String>,
    started: Vec<Block>,
    finished: Vec<Block>,
    said: Vec<PaneIntegration>,
}

impl Got {
    fn take_in(&mut self, events: Vec<BlockEvent>) {
        for event in events {
            match event {
                // Neither may come from a tmux pane: those two reach the ledger and `ctl`.
                BlockEvent::Started(_) | BlockEvent::Finished(_) => panic!("{event:?}"),
                BlockEvent::FarStarted(block) => self.started.push(block),
                BlockEvent::FarFinished(block) => self.finished.push(block),
                BlockEvent::IntegrationChanged { state, .. } => self.said.push(state),
                _ => {}
            }
        }
    }
}

/// What the window does, without one.
struct Window {
    state: Arc<AppState>,
    attached: AttachedSession,
    told: Arc<Mutex<Vec<AttachedSession>>>,
    /// Blocks closed because their pane went.
    let_go: Arc<Mutex<Got>>,
}

impl Window {
    fn attach(state: &Arc<AppState>, spec: Attach, hooks: Option<&Hooks>) -> Self {
        let told: Arc<Mutex<Vec<AttachedSession>>> = Arc::default();
        let let_go: Arc<Mutex<Got>> = Arc::default();
        let events = {
            let (told, let_go) = (Arc::clone(&told), Arc::clone(&let_go));
            let state: Weak<AppState> = Arc::downgrade(state);
            Arc::new(move |event| {
                if let Some(state) = state.upgrade() {
                    let closed = cards::let_go(&state);
                    let_go.lock().unwrap().take_in(closed);
                }
                if let CcEvent::Arranged(session) = event {
                    told.lock().unwrap().push(session);
                }
            })
        };
        let attached = state
            .tmux_cc
            .attach_hooked(spec, 100, 30, events, hooks)
            .unwrap();
        Self {
            state: Arc::clone(state),
            attached,
            told,
            let_go,
        }
    }

    fn pane(&self, tmux_id: &str) -> PaneId {
        until("the pane is drawn", || {
            let told = self.told.lock().unwrap();
            let now = told.last().unwrap_or(&self.attached);
            let pane = now.panes.iter().find(|p| p.tmux_id == tmux_id)?;
            Some(PaneId::from_external(pane.pane_id.clone()))
        })
    }

    fn open(&self, tmux_id: &str) -> Pane {
        let id = self.pane(tmux_id);
        let got: Arc<Mutex<Got>> = Arc::default();
        let out = {
            let got = Arc::clone(&got);
            Arc::new(move |heard: cards::Heard| {
                let mut got = got.lock().unwrap();
                got.marks.extend(heard.marks);
                got.text.push_str(&String::from_utf8_lossy(&heard.bytes));
                got.take_in(heard.events);
            })
        };
        let known = cards::open(&self.state, &id, out).unwrap();
        Pane {
            state: Arc::clone(&self.state),
            id,
            got,
            known,
        }
    }

    fn press(&self, beside: &str, act: Act) -> String {
        let hooks = Hooks::of(&self.state);
        let beside = self.pane(beside);
        self.state
            .tmux_cc
            .act_hooked(beside.as_str(), &act, Some(&hooks))
            .unwrap()
            .unwrap()
    }

    fn detach(&self) {
        self.state
            .tmux_cc
            .detach(&self.attached.connection_id)
            .unwrap();
        until("the panes are let go", || {
            self.state.tmux_panes.read().is_empty().then_some(())
        });
    }
}

struct Pane {
    state: Arc<AppState>,
    id: PaneId,
    got: Arc<Mutex<Got>>,
    known: Option<PaneIntegration>,
}

impl Pane {
    fn write(&self, text: &str) {
        self.state.pane_write(&self.id, text.as_bytes()).unwrap();
    }

    /// Until a prompt whose end is signed waits, which is where a person types.
    fn at_prompt(&self) {
        until("a signed prompt", || {
            let got = self.got.lock().unwrap();
            let last = got
                .marks
                .iter()
                .rev()
                .find(|m| m.starts_with(['A', 'B', 'C', 'D']))?;
            last.starts_with('B').then_some(())
        });
    }

    fn started(&self, command: &str) {
        until(command, || {
            let got = self.got.lock().unwrap();
            let mut started = got.started.iter();
            started.any(|b| b.command == command).then_some(())
        });
    }

    fn ran(&self, command: &str) -> Block {
        until(command, || {
            let got = self.got.lock().unwrap();
            got.finished
                .iter()
                .rev()
                .find(|b| b.command == command)
                .cloned()
        })
    }

    fn runs(&self, command: &str) -> Block {
        self.write(&format!("{command}\r"));
        self.ran(command)
    }
}

fn text(block: &Block) -> String {
    block.output.inline_text()
}

const SHELLS: [&str; 2] = ["/bin/zsh", "/bin/bash"];

#[test]
fn a_window_opened_here_records_what_an_ordinary_pane_does_and_tmux_keeps_no_secret() {
    let _one = one_at_a_time();
    for shell in SHELLS {
        let Some(server) = Server::new(shell) else {
            return;
        };
        // Both kinds of startup file hand all they set to every program, and list what one is given.
        let children = server.home.path().join("children");
        for file in [".zshrc", ".bash_profile"] {
            let file = server.home.path().join(file);
            let prompt = std::fs::read_to_string(&file).unwrap();
            let seen = children.display();
            std::fs::write(&file, format!("set -a\n/usr/bin/env >> '{seen}'\n{prompt}")).unwrap();
        }
        let kind = if shell.ends_with("zsh") {
            Shell::Zsh
        } else {
            Shell::Bash
        };
        shell_integration::install(kind, &tervin_core::paths::shell_dir()).unwrap();
        server.session();
        let options = [
            server.tmux(&["show-options", "-g"]),
            server.tmux(&["show-hooks", "-g"]),
        ];
        let state = AppState::new().unwrap();
        let window = Window::attach(&state, server.spec(), None);
        let made = window.press("%0", Act::NewWindow);
        let pane = window.open(&made);
        // A program can print a mark, and one without the secret starts nothing.
        let forged =
            r"printf '\033]7373;cmd=cm0gLXJm;shell=zsh\007\033]133;C\007x\033]133;D;0\007\n'";
        until("the shell reports", || {
            let known = matches!(pane.known, Some(PaneIntegration::Reporting { .. }));
            let said = pane
                .got
                .lock()
                .unwrap()
                .said
                .contains(&PaneIntegration::Reporting {
                    host: "local".to_string(),
                });
            (known || said).then_some(())
        });

        let block = pane.runs("echo one two");
        assert_eq!(text(&block).trim(), "one two", "{shell}");
        assert_eq!((block.exit_code, block.host.as_str()), (Some(0), "local"));
        assert_eq!(block.note, None);
        assert!(block.duration_ms.is_some());
        let home = server.home.path().canonicalize().unwrap();
        assert_eq!(PathBuf::from(&block.cwd).canonicalize().unwrap(), home);
        let failed = pane.runs("sh -c 'exit 3'");
        assert_eq!(failed.exit_code, Some(3));
        assert_eq!(failed.status, BlockStatus::Failed);
        std::fs::create_dir(home.join("in here")).unwrap();
        pane.runs("cd 'in here'");
        assert!(pane.runs("true").cwd.ends_with("in here"));
        let before = pane.got.lock().unwrap().finished.len();
        pane.runs(forged);
        assert_eq!(pane.got.lock().unwrap().finished.len(), before + 1);
        if tervin_core::binaries::locate("vim").path().is_some() {
            pane.at_prompt();
            pane.write("vim -u NONE -i NONE\r");
            until("vim has the screen", || {
                pane.got
                    .lock()
                    .unwrap()
                    .text
                    .contains("\u{1b}[?1049h")
                    .then_some(())
            });
            pane.write(":q\r");
            let note = pane.ran("vim -u NONE -i NONE").note.unwrap_or_default();
            assert!(note.contains("full-screen program"), "{note}");
        }

        pane.runs(&format!("/usr/bin/env >> '{}'", children.display()));
        // The secret, read out of its shell one half at a time. Last, since with both printed the
        // shell is believed no more.
        let half = |name: &str| {
            text(&pane.runs(&format!("echo ${name}")))
                .trim()
                .to_string()
        };
        let secret = [half("__tervin_k0"), half("__tervin_k1")];
        assert!(secret.iter().all(|half| half.len() == 10), "{secret:?}");
        let given = std::fs::read_to_string(&children).unwrap();
        assert!(given.contains("HOME="), "{given}");
        for name in ["TERVIN_MARK_KEY=", "__tervin_k0=", &secret[0], &secret[1]] {
            assert!(!given.contains(name), "{shell}: a program was given {name}");
        }
        // Another window's shell, a split's own secret, and all tmux lists.
        server.tmux(&["new-window", "-d", "-t", "w", "-n", "theirs"]);
        let theirs = server.tmux(&["list-panes", "-t", "w:theirs", "-F", "#{pane_id}"]);
        server.types(
            &theirs,
            "echo \"[$TERVIN_MARK_KEY$__tervin_k0$TERVIN_USER_ZDOTDIR]\"",
        );
        until("the other shell answers", || {
            let screen = server.tmux(&["capture-pane", "-p", "-t", &theirs]);
            screen.lines().any(|line| line == "[]").then_some(())
        });
        let split = window.open(&window.press(&made, Act::SplitRight));
        assert_ne!(text(&split.runs("echo $__tervin_k0")).trim(), secret[0]);
        assert!(split.runs("pwd").cwd.ends_with("in here"));
        let every = "#{pane_start_command} #{pane_path} #{pane_title} #{pane_current_command}";
        for told in [
            server.tmux(&["show-environment", "-g"]),
            server.tmux(&["show-environment", "-t", "w"]),
            server.tmux(&["list-panes", "-a", "-F", every]),
            server.tmux(&["show-messages"]),
        ] {
            assert!(
                !told.contains(&secret[0]) && !told.contains(&secret[1]),
                "{told}"
            );
        }
        let env = server.tmux(&["show-environment", "-g"])
            + &server.tmux(&["show-environment", "-t", "w"]);
        assert!(
            !env.contains("TERVIN_MARK_KEY") && !env.contains("ZDOTDIR"),
            "{env}"
        );
        assert_eq!(
            options,
            [
                server.tmux(&["show-options", "-g"]),
                server.tmux(&["show-hooks", "-g"])
            ]
        );
        // No key file is left for anybody to read.
        let keys = std::fs::read_dir(tervin_core::paths::runtime_dir()).unwrap();
        let left = keys
            .flatten()
            .filter(|f| f.file_name().to_string_lossy().starts_with("mark-"));
        assert_eq!(left.count(), 0);
        // Where every pane but these is looked up, they are not.
        assert!(state.panes.read().is_empty());
    }
}

#[test]
fn a_window_of_theirs_keeps_the_history_its_neighbours_have() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.session();
    let state = AppState::new().unwrap();
    let window = Window::attach(&state, server.spec(), None);
    let pane = window.open(&window.press("%0", Act::NewWindow));
    pane.runs("true");
    let asked = "echo \"<$HISTFILE>\"";
    server.types("%0", asked);
    let theirs = until("their shell answers", || {
        let screen = server.tmux(&["capture-pane", "-p", "-J", "-t", "%0"]);
        screen
            .lines()
            .find(|line| line.starts_with('<'))
            .map(String::from)
    });
    assert_eq!(text(&pane.runs(asked)).trim(), theirs);
}

#[test]
fn a_session_attached_again_goes_on_and_records_nothing_twice_and_says_what_it_missed() {
    let _one = one_at_a_time();
    for shell in SHELLS {
        let Some(server) = Server::new(shell) else {
            return;
        };
        server.session();
        let state = AppState::new().unwrap();
        let first = Window::attach(&state, server.spec(), None);
        let made = first.press("%0", Act::NewWindow);
        let pane = first.open(&made);
        pane.runs("echo before");
        pane.write("sleep 2\r");
        pane.started("sleep 2");
        first.detach();
        {
            let closed = first.let_go.lock().unwrap();
            let [block] = &closed.finished[..] else {
                panic!("{:?}", closed.finished);
            };
            assert_eq!((block.command.as_str(), block.exit_code), ("sleep 2", None));
            assert_eq!(block.status, BlockStatus::Unknown);
            assert!(block.note.as_ref().unwrap().contains("was not seen"));
        }
        server.types(&made, "echo while-away");
        until("it ran in tmux", || {
            let screen = server.tmux(&["capture-pane", "-p", "-t", &made]);
            screen
                .lines()
                .any(|line| line == "while-away")
                .then_some(())
        });

        let again = Window::attach(&state, server.spec(), None);
        // A prompt drawn before the pane is open counts on, and does not hide what was missed.
        server.types(&made, "");
        std::thread::sleep(Duration::from_millis(500));
        let pane = again.open(&made);
        assert!(matches!(
            pane.known,
            Some(PaneIntegration::Reporting { .. })
        ));
        let next = pane.runs("echo after");
        {
            let got = pane.got.lock().unwrap();
            assert!(got.text.contains("before") && got.text.contains("while-away"));
            assert_eq!(got.finished.len(), 1, "{:?}", got.finished);
        }
        let note = next.note.clone().unwrap_or_default();
        assert!(
            note.contains("none of that was recorded"),
            "{shell}: {note}"
        );
        assert_eq!(pane.runs("echo more").note, None, "{shell} more");

        // Nothing went by this time, so nothing is said to have.
        pane.at_prompt();
        again.detach();
        let third = Window::attach(&state, server.spec(), None);
        let pane = third.open(&made);
        assert_eq!(pane.runs("echo last").note, None, "{shell}");

        // A tmux that is gone is gone, and no exit.
        pane.write("sleep 30\r");
        until("it runs", || {
            let got = pane.got.lock().unwrap();
            got.started
                .iter()
                .any(|b| b.command == "sleep 30")
                .then_some(())
        });
        server.tmux(&["kill-server"]);
        let lost = until("the Block is closed", || {
            third.let_go.lock().unwrap().finished.first().cloned()
        });
        assert_eq!((lost.exit_code, lost.status), (None, BlockStatus::Unknown));
    }
}

#[test]
fn a_command_whose_output_runs_through_resizes_keeps_all_of_it() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.session();
    let state = AppState::new().unwrap();
    let window = Window::attach(&state, server.spec(), None);
    let pane = window.open(&window.press("%0", Act::NewWindow));
    pane.runs("true");
    let line = "for i in {1..40}; do echo row $i; sleep 0.03; done";
    pane.write(&format!("{line}\r"));
    for cols in [70, 90, 60, 100] {
        state.pane_resize(&pane.id, cols, 30).unwrap();
        std::thread::sleep(Duration::from_millis(200));
    }
    let block = pane.ran(line);
    let rows = text(&block);
    let rows: Vec<&str> = rows
        .lines()
        .map(str::trim_end)
        .filter(|l| !l.is_empty())
        .collect();
    let all: Vec<String> = (1..=40).map(|i| format!("row {i}")).collect();
    assert_eq!(rows, all);
    assert_eq!(block.exit_code, Some(0));
}

#[test]
fn a_session_started_here_has_the_hook_in_its_first_window_and_ends_nothing_beside_it() {
    let _one = one_at_a_time();
    for shell in SHELLS {
        let Some(server) = Server::new(shell) else {
            return;
        };
        // What the person has tmux open for every new session, in the window it ends up on.
        server.configures("set-hook -g after-new-session 'new-window -n notes /bin/cat'");
        let state = AppState::new().unwrap();
        let dir = server.home.path().canonicalize().unwrap().join("it's #{x}");
        std::fs::create_dir(&dir).unwrap();
        let spec = Attach {
            create_in: Some(dir.display().to_string()),
            ..server.spec()
        };
        let window = Window::attach(&state, spec, Some(&Hooks::of(&state)));
        let pane = window.open("%0");
        let block = pane.runs("echo first");
        assert_eq!(
            (block.exit_code, block.cwd),
            (Some(0), dir.display().to_string())
        );
        let open = server.tmux(&[
            "list-panes",
            "-s",
            "-t",
            "w",
            "-F",
            "#{pane_current_command}",
        ]);
        assert!(open.lines().any(|command| command == "cat"), "{open}");
    }
}

#[test]
fn a_default_command_of_the_persons_is_what_a_session_started_here_runs() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.configures("set -g default-command \"echo 'it is mine'; exec /bin/cat\"");
    let state = AppState::new().unwrap();
    let spec = Attach {
        create_in: Some("/tmp".to_string()),
        ..server.spec()
    };
    let window = Window::attach(&state, spec, Some(&Hooks::of(&state)));
    let pane = window.open("%0");
    until("their command runs", || {
        let got = pane.got.lock().unwrap();
        got.text.contains("it is mine").then_some(())
    });
}

#[test]
fn a_pane_whose_shell_was_replaced_is_another_pane() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.session();
    let state = AppState::new().unwrap();
    let window = Window::attach(&state, server.spec(), None);
    let made = window.press("%0", Act::NewWindow);
    let pane = window.open(&made);
    pane.runs("true");
    pane.write("sleep 30\r");
    pane.started("sleep 30");
    server.tmux(&["respawn-pane", "-k", "-t", &made, "/bin/zsh"]);
    let closed = until("the Block is closed", || {
        window.let_go.lock().unwrap().finished.first().cloned()
    });
    assert_eq!((closed.exit_code, closed.duration_ms), (None, None));
    until("the pane is another", || {
        (window.pane(&made) != pane.id).then_some(())
    });
    let now = window.open(&made);
    assert!(matches!(
        now.known,
        Some(PaneIntegration::Unreported { .. })
    ));
}

#[test]
fn a_pane_opened_again_while_a_command_runs_goes_on_being_recorded() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.session();
    let state = AppState::new().unwrap();
    let window = Window::attach(&state, server.spec(), None);
    let made = window.press("%0", Act::NewWindow);
    let pane = window.open(&made);
    pane.runs("true");
    pane.write("sleep 2\r");
    pane.started("sleep 2");
    let again = window.open(&made);
    assert!(matches!(
        again.known,
        Some(PaneIntegration::Reporting { .. })
    ));
    let closed = again.ran("sleep 2");
    assert_eq!((closed.exit_code, closed.duration_ms), (None, None));
    again.runs("echo on");
    let got = again.got.lock().unwrap();
    let ran: Vec<&str> = got.finished.iter().map(|b| b.command.as_str()).collect();
    assert_eq!(ran, ["sleep 2", "echo on"]);
}

#[test]
fn a_shell_tmux_already_had_is_left_alone_until_its_line_is_pressed() {
    let _one = one_at_a_time();
    let Some(server) = Server::new("/bin/zsh") else {
        return;
    };
    server.session();
    server.types("%0", "echo theirs");
    until("their command ran", || {
        let screen = server.tmux(&["capture-pane", "-p", "-t", "%0"]);
        screen.lines().any(|line| line == "theirs").then_some(())
    });
    let screen = || server.tmux(&["capture-pane", "-p", "-t", "%0"]);
    let before = screen();
    let state = AppState::new().unwrap();
    let window = Window::attach(&state, server.spec(), None);
    let pane = window.open("%0");
    let Some(PaneIntegration::Unreported { command, .. }) = &pane.known else {
        panic!("{:?}", pane.known);
    };
    assert_eq!(command, "tmux");
    std::thread::sleep(Duration::from_millis(600));
    assert_eq!(screen(), before, "something was typed into it");

    // What was typed before Tervin looked is not known, so the line may only be cleared first.
    let why = far_shell::offer(&state, &pane.id).unwrap_err().message;
    assert!(why.contains("Control-C"), "{why}");
    let offered = |pane: &Pane| {
        until("the line is offered", || {
            far_shell::offer(&pane.state, &pane.id).ok()
        })
    };
    pane.write("\u{3}");
    let offer = offered(&pane);

    let refused = |what: &str| {
        let why = far_shell::send(&state, &pane.id, &offer.line, WAIT).unwrap_err();
        assert!(why.message.contains(what), "{}", why.message);
    };
    server.tmux(&["split-window", "-d", "-t", "%0", "/bin/sh"]);
    server.tmux(&["set-option", "-w", "-t", "w", "synchronize-panes", "on"]);
    refused("synchronize-panes");
    server.tmux(&["set-option", "-w", "-t", "w", "synchronize-panes", "off"]);
    server.tmux(&["copy-mode", "-t", "%0"]);
    refused("copy mode");
    server.tmux(&["send-keys", "-t", "%0", "-X", "cancel"]);
    let other = Window::attach(&state, server.spec(), None);
    refused("attached to this tmux session");
    other.detach_only();
    server.tmux(&["new-session", "-d", "-s", "elsewhere", "/bin/cat"]);
    server.tmux(&["link-window", "-s", "w:0", "-t", "elsewhere:7"]);
    refused("another session has this window");
    server.tmux(&["unlink-window", "-t", "elsewhere:7"]);

    // What somebody typed between the look and the line is not run with it.
    let front = state.tmux_cc.front(pane.id.as_str()).unwrap();
    let Ok(front) = front else {
        panic!("nothing else is in the way");
    };
    server.tmux(&["send-keys", "-t", "%0", "-l", "echo not-mine"]);
    let typed = state.tmux_cc.write_if(pane.id.as_str(), &front, b"\r");
    assert!(!typed.unwrap().unwrap().recv_timeout(WAIT).unwrap());
    std::thread::sleep(Duration::from_millis(300));
    let ran = screen().lines().any(|line| line == "not-mine");
    assert!(!ran, "{}", screen());
    // tmux drew the pane again at another size, so it is asked once more.
    pane.write("\u{3}");
    let offer = offered(&pane);
    let token = far_shell::send(&state, &pane.id, &offer.line, WAIT).unwrap();
    far_shell::wait(&state, &pane.id, &token).unwrap();
    let block = pane.runs("echo mine");
    assert_eq!(block.host, "shell zsh");
    assert!(block.note.unwrap().contains("Tervin cannot check"));
    assert_eq!(text(&pane.runs("echo again")).trim(), "again");
    // Its completions too, under the same terms (#1033).
    let completed = |pane: &Pane| {
        pane.write("ls /etc/host");
        // tmux types the key only where the cursor stands as it did, so not into an echo.
        std::thread::sleep(Duration::from_millis(500));
        far_shell::ask(&pane.state, &pane.id, WAIT).unwrap()
    };
    let names = completed(&pane).names;
    assert!(names.contains(&"/etc/hosts".to_string()), "{names:?}");
    far_shell::fill(&state, &pane.id, "s").unwrap();
    pane.write("\r");
    pane.ran("ls /etc/hosts");
    completed(&pane);
    let other = Window::attach(&state, server.spec(), None);
    assert!(far_shell::fill(&state, &pane.id, "s").is_err());
    assert!(far_shell::ask(&state, &pane.id, WAIT).is_err());
    other.detach_only();
    pane.write("\u{3}");
    pane.runs("true");
    completed(&pane);
    // Typed by somebody else meanwhile, which only tmux can see.
    server.tmux(&["send-keys", "-t", "%0", "-l", "x"]);
    assert!(far_shell::fill(&state, &pane.id, "s").is_err());
    pane.write("\u{3}");
    // Attached again and set up again, it is one shell with one hook.
    window.detach();
    let window = Window::attach(&state, server.spec(), None);
    let pane = window.open("%0");
    pane.write("\u{3}");
    let offer = offered(&pane);
    let token = far_shell::send(&state, &pane.id, &offer.line, WAIT).unwrap();
    far_shell::wait(&state, &pane.id, &token).unwrap();
    pane.runs("echo once");
    pane.runs("echo twice");
    let ran: Vec<String> = (pane.got.lock().unwrap().finished.iter())
        .map(|block| block.command.clone())
        .collect();
    assert_eq!(ran, ["echo once", "echo twice"]);
    // For that shell only.
    let beside =
        window.open(&server.tmux(&["split-window", "-d", "-P", "-F", "#{pane_id}", "-t", "%0"]));
    assert!(matches!(
        beside.known,
        Some(PaneIntegration::Unreported { .. })
    ));
}

impl Window {
    fn detach_only(&self) {
        self.state
            .tmux_cc
            .detach(&self.attached.connection_id)
            .unwrap();
        std::thread::sleep(Duration::from_millis(300));
    }
}
