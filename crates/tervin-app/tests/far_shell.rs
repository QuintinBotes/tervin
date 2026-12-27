//! Setting up a shell inside a pane's own (#994), through the application's own state and a real
//! PTY: the two bodies the window's commands call, `AppState::pane_write`, and a real zsh, sshd
//! or container behind them.
//!
//! macOS ships bash 3.2, which is refused, so bash is tried here only inside a container that is
//! already running and is named: `TERVIN_TEST_CONTAINER=name cargo test -p tervin-app --test
//! far_shell`. Nothing here starts or stops one.
//!
//! Every line a test expects to be refused is harmless if it is not: these are real shells.

mod throwaway_home;

use block_engine::{Block, BlockBuilder, BlockEvent};
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tervin_app::far_shell::{offer, send, wait, ANSWER_WITHIN};
use tervin_app::state::{AppState, PaneState};
use tervin_core::{PaneId, SessionId};

/// Longer than any shell here takes, on a machine that is running everything else as well.
const TIMEOUT: Duration = Duration::from_secs(60);

/// `HOME` is the process's, so one test at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Default)]
struct Seen {
    text: String,
    far: Vec<Block>,
    own: Vec<Block>,
}

struct Pane {
    /// Removed when this is dropped, and `HOME` names it until then.
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    id: PaneId,
    seen: Arc<Mutex<Seen>>,
}

impl Pane {
    /// A pane that runs `argv`, opened for `launched` where that is not a shell of Tervin's own.
    fn open(
        argv: &[&str],
        launched: Option<&[&str]>,
        hook: Option<shell_integration::Shell>,
    ) -> Self {
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        std::fs::write(home.path().join(".zshrc"), "").unwrap();
        let state = AppState::new().expect("could not build application state");
        let id = PaneId::new();
        let cwd = home.path().canonicalize().unwrap().display().to_string();
        let mut builder = BlockBuilder::new(
            id.clone(),
            SessionId::new(),
            cwd.clone(),
            state.spill_dir.clone(),
        );
        let args = argv[1..].iter().map(|arg| arg.to_string()).collect();
        let mut config = terminal_core::PtyConfig::command(id.clone(), argv[0], args, Some(cwd));
        if let Some(launched) = launched {
            let launched: Vec<_> = launched.iter().map(|arg| arg.to_string()).collect();
            builder.set_launch_command(&launched);
        }
        if let Some(shell) = hook {
            let injection = shell_integration::prepare_injection(
                shell,
                argv[0],
                &home.path().join("inject"),
                shell_integration::InjectionMode::Automatic,
            );
            assert!(injection.unavailable.is_none());
            config.args = injection.apply_args(&config.args);
            config.env.extend(injection.env.clone());
            config.mark_key_dir = Some(home.path().join("run"));
        }
        config.cols = 200;
        config.rows = 50;
        state.open_pane(
            id.clone(),
            PaneState {
                builder,
                thread_id: None,
                title: None,
                exited: false,
                supervisor_lost: None,
                window: "main".to_string(),
            },
        );
        let seen = Arc::new(Mutex::new(Seen::default()));
        let (sink, held, pane) = (Arc::clone(&seen), Arc::clone(&state), id.clone());
        state
            .terminals
            .spawn(
                config,
                Arc::new(move |event| {
                    let terminal_core::PtyEvent::Chunk(chunk) = event else {
                        return;
                    };
                    let events = match held.panes.write().get_mut(&pane) {
                        Some(pane) => pane.builder.consume(&chunk),
                        None => Vec::new(),
                    };
                    let mut seen = sink.lock().unwrap();
                    seen.text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                    for event in events {
                        match event {
                            BlockEvent::FarFinished(block) => seen.far.push(block),
                            BlockEvent::Finished(block) => seen.own.push(block),
                            _ => {}
                        }
                    }
                }),
            )
            .expect("could not open the pane");
        Self {
            _home: home,
            state,
            id,
            seen,
        }
    }

    fn until<T>(&self, what: &str, mut ready: impl FnMut() -> Option<T>) -> T {
        let deadline = Instant::now() + TIMEOUT;
        loop {
            if let Some(it) = ready() {
                return it;
            }
            let text = || self.seen.lock().unwrap().text.clone();
            assert!(Instant::now() < deadline, "no {what}: {:?}", text());
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn write(&self, text: &str) {
        self.state.pane_write(&self.id, text.as_bytes()).unwrap();
    }

    fn printed(&self, text: &str) {
        self.until(text, || {
            self.seen.lock().unwrap().text.contains(text).then_some(())
        });
    }

    fn at_its_own_prompt(&self) {
        self.until("prompt of its own shell", || {
            let panes = self.state.panes.read();
            panes[&self.id].builder.standing().map(|_| ())
        });
        // The mark comes a little before the editor that reads the keys.
        std::thread::sleep(Duration::from_millis(500));
    }

    fn offered(&self) -> String {
        self.until("offer", || offer(&self.state, &self.id).ok())
            .line
    }

    fn set_up(&self) {
        let line = self.offered();
        let token = send(&self.state, &self.id, &line, ANSWER_WITHIN).unwrap();
        wait(&self.state, &self.id, &token).unwrap();
    }

    /// Run `line` in the shell that was set up, and give back the card it made.
    fn far(&self, line: &str) -> Block {
        let before = self.seen.lock().unwrap().far.len();
        self.write(&format!("{line}\r"));
        self.until(line, || self.seen.lock().unwrap().far.get(before).cloned())
    }

    fn refused(&self, why: &str) {
        // Past the time a pane has to be quiet, which is refused for a reason of its own.
        std::thread::sleep(Duration::from_millis(500));
        let refusal = offer(&self.state, &self.id).expect_err(why);
        assert!(refusal.message.contains(why), "{refusal:?}");
        assert!(refusal.message.contains("Nothing was sent"));
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        let _ = self.state.pane_close(&self.id);
    }
}

const ZSH: &str = "/bin/zsh";

/// Tervin's own zsh, at a prompt, with an unconfigured one started in it.
fn nested() -> Option<Pane> {
    if !std::path::Path::new(ZSH).exists() {
        eprintln!("skipping: zsh is not installed");
        return None;
    }
    let pane = Pane::open(&[ZSH, "-l"], None, Some(shell_integration::Shell::Zsh));
    pane.at_its_own_prompt();
    pane.write("zsh -f\r");
    Some(pane)
}

#[test]
fn a_shell_in_a_shell_reports_after_one_press_and_only_until_it_ends() {
    let _one = one_at_a_time();
    let Some(pane) = nested() else { return };
    pane.set_up();
    let ran = pane.far("echo inside-$((21+21)); (exit 4)");
    assert_eq!(ran.command, "echo inside-$((21+21)); (exit 4)");
    assert_eq!(ran.exit_code, Some(4));
    assert!(ran.output.inline_text().contains("inside-42"));

    // The command that led there is still running.
    assert!(pane.seen.lock().unwrap().own.is_empty());
    assert_eq!(
        pane.state.panes.read()[&pane.id].builder.far_command(),
        Some("zsh -f")
    );
    // Nothing that needs to know where the pane stands takes the far shell's word.
    let standing = |pane: &Pane| {
        let panes = pane.state.panes.read();
        panes[&pane.id].builder.standing().is_some()
    };
    assert!(!standing(&pane));
    let twice = offer(&pane.state, &pane.id).unwrap_err();
    assert_eq!(twice.code, "far_shell_set_up");

    pane.write("exit 5\r");
    pane.at_its_own_prompt();
    let led = pane.seen.lock().unwrap().own[0].clone();
    assert_eq!((led.command.as_str(), led.exit_code), ("zsh -f", Some(5)));
    let far = pane.seen.lock().unwrap().far.len();
    pane.write("echo back\r");
    pane.until("card of its own shell", || {
        let seen = pane.seen.lock().unwrap();
        seen.own
            .iter()
            .any(|block| block.command == "echo back" && block.host == "local")
            .then_some(())
    });
    assert_eq!(pane.seen.lock().unwrap().far.len(), far);
    let over = offer(&pane.state, &pane.id).unwrap_err();
    assert_eq!(over.code, "far_shell_not_offered");

    // And a second one is a second offer: nothing was remembered.
    pane.at_its_own_prompt();
    pane.write("zsh -f\r");
    let again = pane.offered();
    assert!(!pane.seen.lock().unwrap().text.contains(&again));
}

#[test]
fn nothing_is_sent_while_a_prompt_is_not_seen_waiting() {
    let _one = one_at_a_time();
    let Some(pane) = nested() else { return };
    let line = pane.offered();

    // Another line than the one that was shown, and the one that was shown after that.
    let other = send(&pane.state, &pane.id, "echo not-shown", ANSWER_WITHIN).unwrap_err();
    assert_eq!(other.code, "far_shell_not_shown");
    let spent = send(&pane.state, &pane.id, &line, ANSWER_WITHIN).unwrap_err();
    assert_eq!(spent.code, "far_shell_not_shown");

    // Typed between the reading and the press.
    let line = pane.offered();
    pane.write("echo half");
    let typed = send(&pane.state, &pane.id, &line, ANSWER_WITHIN).unwrap_err();
    assert!(typed.message.contains("Something is typed"), "{typed:?}");
    pane.refused("Something is typed");
    pane.write("\x03");
    pane.offered();

    pane.write("echo run-$((1+1)); sleep 60\r");
    pane.printed("run-2");
    pane.refused("cannot tell that a prompt is waiting");
    pane.write("\x03");
    pane.offered();

    // A line that ran leaves a prompt that could also be asking for the rest of one.
    pane.write("echo ran-$((1+1))\r");
    pane.printed("ran-2");
    pane.refused("Press Control-C at the prompt");
    pane.write("\x03");
    pane.offered();

    pane.write("read -s 'secret?Pass''word: '\r");
    pane.printed("Password: ");
    pane.refused("cannot tell that a prompt is waiting");
    pane.write("x\r");
    pane.refused("Press Control-C at the prompt");
    pane.write("\x03");
    pane.offered();

    pane.write("printf '\\e[?1049h'full-$((1+1)); sleep 60\r");
    pane.printed("full-2");
    pane.refused("full-screen program");

    let seen = pane.seen.lock().unwrap();
    assert!(!seen.text.contains("__tervin_far") && !seen.text.contains("not-shown"));
}

/// A program that says a line editor is reading, keeps what it is sent, and says nothing back until
/// it is told to.
const RECORDER: &str = r#"
stty raw -echo
printf 'host$ \033[?2004h'
head -c "$1" > "$2"
printf 'got-it'
head -c 1 > /dev/null
cat "$3"
sleep 60
"#;

#[test]
fn what_is_sent_is_what_was_shown_and_one_return_and_silence_is_said_to_be_a_failure() {
    let _one = one_at_a_time();
    let length = shell_integration::set_up::line(&"0".repeat(32)).len() + 1;
    let kept = tempfile::TempDir::new().unwrap();
    let (sent, late) = (kept.path().join("sent"), kept.path().join("late"));
    let pane = Pane::open(
        &[
            "/bin/sh",
            "-c",
            RECORDER,
            "recorder",
            &length.to_string(),
            &sent.display().to_string(),
            &late.display().to_string(),
        ],
        Some(&["docker", "exec", "-it", "api", "bash"]),
        None,
    );
    let shown = pane.offered();
    let brief = Duration::from_secs(2);
    let token = send(&pane.state, &pane.id, &shown, brief).unwrap();
    pane.printed("got-it");
    let got = std::fs::read_to_string(&sent).unwrap();
    assert_eq!(got, format!("{shown}\r"));

    let silent = wait(&pane.state, &pane.id, &token).unwrap_err();
    assert_eq!(silent.code, "far_shell_silent");
    assert!(silent.message.contains("did not work"), "{silent:?}");

    // It answers after all, with everything a card needs. None is drawn.
    let mark = |body: &str| format!("\x1b]{body};far={token}\x07");
    let cycle = ["133;A", "7373;cmd=bHM=", "133;C", "133;D;0"].map(mark);
    std::fs::write(&late, cycle.concat() + "all-of-it").unwrap();
    pane.write("x");
    pane.printed("all-of-it");
    let seen = pane.seen.lock().unwrap();
    assert!(seen.far.is_empty() && seen.own.is_empty());
}

#[test]
fn a_line_filled_in_from_anywhere_waits_until_the_set_up_line_and_its_return_are_written() {
    let _one = one_at_a_time();
    let Some(pane) = nested() else { return };
    pane.offered();
    let order = pane.state.pane_order();
    let (state, id) = (Arc::clone(&pane.state), pane.id.clone());
    let filled = std::thread::spawn(move || state.pane_write(&id, b"echo filled"));
    std::thread::sleep(Duration::from_millis(300));
    assert!(!filled.is_finished(), "it went in front of the Return");
    assert!(offer(&pane.state, &pane.id).is_ok(), "or was counted");
    drop(order);
    filled.join().unwrap().unwrap();
    pane.refused("Something is typed");
}

#[test]
fn a_shell_that_stops_at_a_name_nobody_set_is_set_up_too() {
    let _one = one_at_a_time();
    if !std::path::Path::new(ZSH).exists() {
        return;
    }
    let argv = [ZSH, "-f", "-i", "-u"];
    let pane = Pane::open(&argv, Some(&argv[..3]), None);
    pane.set_up();
    assert_eq!(pane.far("(exit 6)").exit_code, Some(6));
}

#[test]
fn a_shell_over_a_real_ssh_connection_reports_after_one_press() {
    let _one = one_at_a_time();
    if !std::path::Path::new(ZSH).exists() {
        eprintln!("skipping: zsh is not installed");
        return;
    }
    let sshd = match SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(reason) => {
            eprintln!("skipping: {reason}");
            return;
        }
    };
    let far_home = tempfile::TempDir::new().unwrap();
    let home = format!("HOME={}", far_home.path().display());
    let config = sshd.client_config().display().to_string();
    // The account's own login shell and its files are not a test's to run, so the far side is a
    // zsh with none.
    let argv = [
        "ssh", "-t", "-F", &config, ALIAS, "env", &home, ZSH, "-f", "-i",
    ];
    let pane = Pane::open(&argv, Some(&["ssh", ALIAS]), None);
    pane.set_up();
    let ran = pane.far("echo over-$((21+21))");
    assert_eq!(ran.host, format!("ssh {ALIAS}"));
    assert_eq!((ran.cwd.as_str(), ran.exit_code), ("", Some(0)));
    assert!(ran.output.inline_text().contains("over-42"));
    let left: Vec<_> = std::fs::read_dir(far_home.path()).unwrap().collect();
    assert!(left.is_empty(), "a file was left there: {left:?}");
}

#[test]
fn bash_in_a_running_container_reports_after_one_press_and_forgets_the_line() {
    let _one = one_at_a_time();
    let Ok(container) = std::env::var("TERVIN_TEST_CONTAINER") else {
        eprintln!("skipping: TERVIN_TEST_CONTAINER names no running container");
        return;
    };
    // No history file, so nothing is written in a container that is somebody's.
    let argv = [
        "docker",
        "exec",
        "-it",
        "-e",
        "HISTFILE=/dev/null",
        &container,
        "bash",
    ];
    let pane = Pane::open(&argv, Some(&argv), None);
    // As a command that ran before it leaves the prompt, and under the setting that ends a shell
    // function at a name nobody set.
    pane.offered();
    pane.write("set -u\r");
    pane.refused("Press Control-C at the prompt");
    pane.write("\x03");
    pane.set_up();
    let ran = pane.far("(exit 3)");
    assert_eq!((ran.command.as_str(), ran.exit_code), ("(exit 3)", Some(3)));
    assert_eq!(ran.host, format!("container {container}"));
    let kept = pane.far("history").output.inline_text().to_string();
    assert!(
        kept.contains("(exit 3)") && !kept.contains("far="),
        "{kept}"
    );
    // Ended here, so no shell is left in the container.
    pane.write("exit\r");
    std::thread::sleep(Duration::from_millis(500));
}
