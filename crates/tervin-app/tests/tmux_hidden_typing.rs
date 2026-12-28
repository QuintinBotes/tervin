//! What is typed at a prompt that shows nothing stays out of tmux's message log (#1046): a real
//! tmux on a private socket, a real program reading, and the write the window makes for a key.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use session_manager::tmux_control::Attach;
use tervin_app::commands::write_to_pane;
use tervin_app::state::AppState;
use tervin_app::tmux_cc::{AttachedSession, CcEvent};
use tervin_core::PaneId;

/// `HOME` is the process's, so one test at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn until<T>(what: &str, mut seen: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + Duration::from_secs(40);
    loop {
        if let Some(found) = seen() {
            return found;
        }
        assert!(Instant::now() < deadline, "{what} did not happen");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Reads a line it shows, one it does not, and one it shows, and then says which it read.
const ASKS: &str = r#"read -r before
stty -echo
printf 'Password:'
read -r secret
stty echo
printf 'thanks\n'
read -r after
read -r last
printf '%s\n' "$before" "$secret" "$after" "$last" > "$OUT.part"
mv "$OUT.part" "$OUT"
exec sleep 600"#;

/// One session whose windows each run a script, attached as the window attaches one.
struct Tab {
    tmux: PathBuf,
    dir: tempfile::TempDir,
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    attached: AttachedSession,
    events: Arc<Mutex<Vec<CcEvent>>>,
}

impl Tab {
    /// With `scripts` side by side, each told in `OUT` where to write. `None` without tmux.
    fn running(scripts: &[&str]) -> Option<Self> {
        let tmux = tervin_core::binaries::locate("tmux").path()?.to_path_buf();
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        // Short, because a socket's path has a limit.
        let dir = tempfile::Builder::new()
            .prefix("tvh")
            .tempdir_in("/tmp")
            .ok()?;
        // The person's tmux, which a test can make fail.
        let binary = dir.path().join("tmux");
        let stand_in = format!(
            "#!/bin/sh\ncase \"$*\" in *load-buffer*)\n\
             [ -e '{0}/refuse' ] && {{ echo 'no room' >&2; exit 1; }}\n\
             [ -e '{0}/half' ] && {{ '{1}' \"$1\" \"$2\" \"$3\" \"$4\" \"$5\" -; echo 'stopped' >&2; exit 1; }}\n\
             [ -e '{0}/hang' ] && exec sleep 60;;\nesac\nexec '{1}' \"$@\"\n",
            dir.path().display(),
            tmux.display()
        );
        std::fs::write(&binary, stand_in).unwrap();
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();

        let state = AppState::new().unwrap();
        for (n, script) in scripts.iter().enumerate() {
            let file = dir.path().join(format!("script{n}"));
            let out = dir.path().join(format!("out{n}"));
            std::fs::write(&file, format!("OUT='{}'\n{script}", out.display())).unwrap();
            let run = format!("exec /bin/sh '{}'", file.display());
            let new: &[&str] = match n {
                0 => &["new-session", "-d", "-s", "w", "-x", "100", "-y", "30"],
                _ => &["split-window", "-t", "w"],
            };
            tmux_in(&tmux, dir.path(), &[new, &[&run]].concat());
        }
        // More than the polls below put in it.
        tmux_in(
            &tmux,
            dir.path(),
            &["set-option", "-g", "message-limit", "20000"],
        );
        let events: Arc<Mutex<Vec<CcEvent>>> = Arc::default();
        let heard = Arc::clone(&events);
        let spec = Attach {
            session: "w".to_string(),
            socket: Some(dir.path().join("sock")),
            binary: Some(binary),
            own: true,
            follow: true,
            ..Attach::default()
        };
        let sink = Arc::new(move |event| heard.lock().unwrap().push(event));
        let attached = state.tmux_cc.attach_with(spec, 100, 30, sink).unwrap();
        Some(Self {
            tmux,
            dir,
            _home: home,
            state,
            attached,
            events,
        })
    }

    fn tmux(&self, args: &[&str]) -> String {
        tmux_in(&self.tmux, self.dir.path(), args)
    }

    fn pane(&self) -> PaneId {
        let first = self.attached.panes.iter().find(|p| p.tmux_id == "%0");
        PaneId::from_external(first.unwrap().pane_id.clone())
    }

    /// As the window sends what a key or a paste gives it.
    fn types(&self, bytes: &[u8]) {
        let began = Instant::now();
        write_to_pane(&self.state, &self.pane(), bytes, None).unwrap();
        assert!(began.elapsed() < Duration::from_secs(2), "a key waited");
    }

    fn shows(&self, pane: &str, text: &str) {
        until(text, || {
            let screen = self.tmux(&["capture-pane", "-p", "-t", pane]);
            screen.contains(text).then_some(())
        });
    }

    fn out(&self, n: usize) -> String {
        let file = self.dir.path().join(format!("out{n}"));
        until("the program's answer", || {
            std::fs::read_to_string(&file).ok()
        })
    }

    /// Whether tmux's log has `text`, as it is or as `send-keys -H` writes it, in one command or
    /// a key at a time.
    fn logged(&self, text: &str) -> bool {
        let log = self.tmux(&["show-messages"]);
        let hex: Vec<String> = text.bytes().map(|b| format!("{b:02x}")).collect();
        let keys: String = log
            .lines()
            .rev()
            .filter_map(|line| line.split_once("send-keys -H -t ")?.1.split_once(' '))
            .map(|(_, bytes)| format!("{} ", bytes.trim()))
            .collect();
        log.contains(text) || log.contains(&hex.join(" ")) || keys.contains(&hex.join(" "))
    }

    fn not_typed(&self) -> Vec<(String, String)> {
        let events = self.events.lock().unwrap();
        let of = events.iter().filter_map(|event| match event {
            CcEvent::NotTyped {
                pane_id, reason, ..
            } => Some((pane_id.clone(), reason.clone())),
            _ => None,
        });
        of.collect()
    }
}

impl Drop for Tab {
    fn drop(&mut self) {
        self.state.tmux_cc.cut(&self.attached.connection_id);
        self.tmux(&["kill-server"]);
    }
}

fn tmux_in(tmux: &Path, dir: &Path, args: &[&str]) -> String {
    let out = Command::new(tmux)
        .arg("-S")
        .arg(dir.join("sock"))
        .args(["-f", "/dev/null"])
        .args(args)
        .env_remove("TMUX")
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{args:?}: {said}");
    String::from_utf8_lossy(&out.stdout).into_owned()
}

#[test]
fn a_password_typed_at_a_prompt_that_shows_nothing_is_not_in_tmuxs_log() {
    let _one = one_at_a_time();
    let Some(tab) = Tab::running(&[ASKS]) else {
        return;
    };
    for key in b"shown-before" {
        tab.types(&[*key]);
    }
    tab.types(b"\r");
    tab.shows("%0", "Password:");
    // A key at a time and faster than the way past the log takes, with a letter taken back, and
    // the next line typed before the program has read this one.
    for key in "dummy-pässX\u{7f}wörd\rtyped-behind\r".as_bytes() {
        tab.types(&[*key]);
    }
    tab.shows("%0", "thanks");
    until("typing goes the ordinary way again", || {
        tab.types(b"zzz");
        tab.logged("zzz").then_some(())
    });
    tab.types(b"shown-last\r");

    let read = tab.out(0);
    let lines: Vec<&str> = read.lines().collect();
    assert_eq!(
        lines[..3],
        ["shown-before", "dummy-pässwörd", "typed-behind"]
    );
    assert!(lines[3].trim_start_matches('z') == "shown-last", "{read:?}");
    // The log is being kept and read the right way, or its silence would say nothing.
    assert!(tab.logged("shown-before") && tab.logged("shown-last"));
    for part in ["dummy-p", "dummy", "ssX", "rd\r", "wörd"] {
        assert!(!tab.logged(part), "{part:?} is in tmux's log");
    }
    assert_eq!(tab.tmux(&["list-buffers"]), "", "a buffer was left");
    assert_eq!(tab.not_typed(), []);
}

#[test]
fn control_c_at_such_a_prompt_interrupts_and_a_long_paste_arrives_whole() {
    let _one = one_at_a_time();
    let script = r#"stty -echo
trap : INT
/bin/sh -c "printf 'Password:'; exec cat"
printf 'interrupted'
head -n 3000 > "$OUT.part"
mv "$OUT.part" "$OUT"
exec sleep 600"#;
    let Some(tab) = Tab::running(&[script]) else {
        return;
    };
    tab.shows("%0", "Password:");
    tab.types(b"half\x03");
    tab.shows("%0", "interrupted");
    let paste: String = (0..3000)
        .map(|n| format!("line {n} of a paste\n"))
        .collect();
    tab.types(paste.as_bytes());
    assert!(tab.out(0) == paste, "the paste was changed");
    assert!(!tab.logged("half") && !tab.logged("of a paste"));
    assert_eq!(tab.not_typed(), []);
}

#[test]
fn synchronized_panes_all_get_it_and_copy_mode_does_not_take_it() {
    let _one = one_at_a_time();
    let script = r#"stty -echo
printf 'Password:'
read -r secret
printf '%s\n' "$secret" > "$OUT.part"
mv "$OUT.part" "$OUT"
exec sleep 600"#;
    let Some(tab) = Tab::running(&[script, script]) else {
        return;
    };
    tab.shows("%0", "Password:");
    tab.shows("%1", "Password:");
    tab.tmux(&["set-option", "-w", "-t", "w", "synchronize-panes", "on"]);
    tab.tmux(&["copy-mode", "-t", "%0"]);
    tab.types(b"dummy-both\r");
    assert_eq!(tab.out(0), "dummy-both\n");
    assert_eq!(tab.out(1), "dummy-both\n");
    assert!(!tab.logged("dummy"));
}

#[test]
fn what_tmux_did_not_take_is_said_and_is_neither_logged_nor_typed_again() {
    let _one = one_at_a_time();
    let Some(tab) = Tab::running(&[ASKS]) else {
        return;
    };
    tab.types(b"b\r");
    tab.shows("%0", "Password:");
    for (n, (fault, why)) in [
        ("refuse", "no room"),
        // Loaded, and not pasted.
        ("half", "stopped"),
        ("hang", "did not answer"),
    ]
    .into_iter()
    .enumerate()
    {
        let fault = tab.dir.path().join(fault);
        std::fs::write(&fault, "").unwrap();
        tab.types(b"dummy-lost");
        // Behind it, so it goes with it: half a password is not one.
        tab.types(b"\r");
        let said = until("the window is told", || {
            tab.not_typed()
                .get(n)
                .map(|(pane, why)| (pane.clone(), why.clone()))
        });
        assert_eq!(said.0, tab.pane().as_str());
        assert!(said.1.contains(why), "{said:?}");
        assert!(!said.1.contains("dummy"), "{said:?}");
        assert_eq!(tab.tmux(&["list-buffers"]), "", "a buffer was left");
        std::fs::remove_file(fault).unwrap();
    }
    tab.types(b"dummy-again\r");
    tab.shows("%0", "thanks");
    tab.types(b"a\rl\r");
    assert_eq!(tab.out(0), "b\ndummy-again\na\nl\n");
    assert!(!tab.logged("dummy"));
    assert_eq!(tab.tmux(&["list-buffers"]), "");
    assert_eq!(tab.not_typed().len(), 3);
}

#[test]
fn a_terminal_that_cannot_be_read_is_taken_for_one_that_hides_what_is_typed() {
    let _one = one_at_a_time();
    // As `login` leaves it, which gives the terminal to the account it signs in.
    let script = r#"stty -echo
chmod 0 "$(tty)"
printf 'Password:'
read -r secret
printf '%s\n' "$secret" > "$OUT.part"
mv "$OUT.part" "$OUT"
exec sleep 600"#;
    let Some(tab) = Tab::running(&[script]) else {
        return;
    };
    tab.shows("%0", "Password:");
    tab.types(b"dummy-unread\r");
    assert_eq!(tab.out(0), "dummy-unread\n");
    assert!(!tab.logged("dummy"));
}
