//! Control mode against a real tmux, which is the only thing that can prove it.
//!
//! Every test here speaks the control-mode protocol to the machine's own tmux over
//! a private socket in a tempdir (`-S`), with `-f /dev/null` so nobody's
//! `~/.tmux.conf` changes what a test observes, and `kill-server` on drop so no
//! server outlives its test. The user's own tmux server is never touched. A machine
//! without tmux returns early rather than failing — the suite stays green for a
//! contributor who never installed it, and the capability code is what tells the
//! user so.

use std::path::PathBuf;
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use session_manager::tmux_control::{Attach, ControlMode, Notification};

/// How long a test waits for output the shell is already producing.
///
/// Generous because a loaded CI machine schedules the shell, tmux, and this test
/// process against each other; the wait ends at the first matching byte, so the
/// ceiling is only ever paid by a genuine failure.
const OUTPUT_WAIT: Duration = Duration::from_secs(15);

fn tmux_binary() -> Option<PathBuf> {
    tervin_core::binaries::locate("tmux")
        .path()
        .map(|p| p.to_path_buf())
}

/// A private tmux server for one test: its own socket, no config, killed on drop.
struct TestServer {
    binary: PathBuf,
    socket: PathBuf,
    _dir: tempfile::TempDir,
}

impl TestServer {
    fn start(session: &str) -> Option<Self> {
        let binary = tmux_binary()?;
        let dir = tempfile::tempdir().ok()?;
        let socket = dir.path().join("sock");
        let server = Self {
            binary,
            socket,
            _dir: dir,
        };
        // `sh` rather than the user's shell: the tests assert on bytes, and a
        // configured zsh prompt writes escape sequences no assertion should have to
        // dodge. `-x -y` pins a size so geometry assertions are about real numbers.
        let status = server
            .tmux()
            .args([
                "new-session",
                "-d",
                "-s",
                session,
                "-x",
                "80",
                "-y",
                "24",
                "/bin/sh",
            ])
            .status()
            .ok()?;
        status.success().then_some(server)
    }

    fn tmux(&self) -> Command {
        let mut cmd = Command::new(&self.binary);
        cmd.arg("-S").arg(&self.socket).arg("-f").arg("/dev/null");
        // The tests may themselves run inside a tmux session; the plain CLI refuses
        // to nest under an inherited $TMUX for a reason that does not apply to a
        // scripted client on a private socket.
        cmd.env_remove("TMUX");
        cmd
    }

    fn attach_spec(&self, session: &str) -> Attach {
        Attach {
            session: session.to_string(),
            socket: Some(self.socket.clone()),
            config: Some(PathBuf::from("/dev/null")),
            binary: Some(self.binary.clone()),
            ..Attach::default()
        }
    }
}

impl Drop for TestServer {
    fn drop(&mut self) {
        let _ = self.tmux().arg("kill-server").status();
    }
}

/// Everything the sink heard, kept in stream order for the assertions.
#[derive(Clone, Default)]
struct Heard {
    notifications: Arc<Mutex<Vec<Notification>>>,
}

impl Heard {
    fn sink(&self) -> session_manager::tmux_control::EventSink {
        let notifications = Arc::clone(&self.notifications);
        Arc::new(move |n| {
            notifications.lock().unwrap().push(n);
        })
    }

    /// All bytes heard so far for one pane, concatenated in arrival order.
    fn output_for(&self, pane: &str) -> Vec<u8> {
        self.notifications
            .lock()
            .unwrap()
            .iter()
            .filter_map(|n| match n {
                Notification::Output { pane: p, bytes } if p == pane => Some(bytes.clone()),
                _ => None,
            })
            .flatten()
            .collect()
    }

    /// Wait until the pane's accumulated output contains `needle`.
    fn wait_for_output(&self, pane: &str, needle: &[u8]) -> Vec<u8> {
        let deadline = Instant::now() + OUTPUT_WAIT;
        loop {
            let bytes = self.output_for(pane);
            if bytes.windows(needle.len().max(1)).any(|w| w == needle) {
                return bytes;
            }
            assert!(
                Instant::now() < deadline,
                "no {:?} in pane {pane} output within {OUTPUT_WAIT:?}; got {:?}",
                String::from_utf8_lossy(needle),
                String::from_utf8_lossy(&bytes),
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    fn wait_for<F: Fn(&Notification) -> bool>(&self, what: &str, matches: F) -> Notification {
        let deadline = Instant::now() + OUTPUT_WAIT;
        loop {
            if let Some(n) = self
                .notifications
                .lock()
                .unwrap()
                .iter()
                .find(|n| matches(n))
            {
                return n.clone();
            }
            assert!(
                Instant::now() < deadline,
                "no {what} notification within {OUTPUT_WAIT:?}"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}

#[test]
fn an_attach_round_trips_the_sessions_windows_and_panes() {
    let Some(server) = TestServer::start("shape") else {
        return; // No tmux on this machine; the capability says so to the user.
    };
    // Two windows, the second split, built with the plain CLI before the control
    // client ever connects — so what the attach reports is discovery, not an echo of
    // anything this client did.
    assert!(server
        .tmux()
        .args(["new-window", "-t", "shape", "-n", "second", "/bin/sh"])
        .status()
        .unwrap()
        .success());
    assert!(server
        .tmux()
        .args(["split-window", "-h", "-t", "shape:1", "/bin/sh"])
        .status()
        .unwrap()
        .success());

    let heard = Heard::default();
    let control = ControlMode::attach(&server.attach_spec("shape"), heard.sink()).unwrap();

    let windows = control.list_windows().unwrap();
    assert_eq!(windows.len(), 2, "two windows were created: {windows:?}");
    assert!(
        windows.iter().any(|w| w.name == "second"),
        "the named window came back by name: {windows:?}"
    );
    assert_eq!(
        windows.iter().filter(|w| w.active).count(),
        1,
        "exactly one window is active: {windows:?}"
    );

    let panes = control.list_panes().unwrap();
    assert_eq!(panes.len(), 3, "one pane plus a split pair: {panes:?}");
    let second = windows.iter().find(|w| w.name == "second").unwrap();
    let split: Vec<_> = panes.iter().filter(|p| p.window == second.id).collect();
    assert_eq!(
        split.len(),
        2,
        "the split window holds two panes: {panes:?}"
    );
    // The geometry is tmux's own: a horizontal split of an 80-column window puts the
    // right pane at a left offset the left pane's width explains.
    let left = split.iter().find(|p| p.left == 0).unwrap();
    let right = split.iter().find(|p| p.left > 0).unwrap();
    assert!(
        right.left > left.width.saturating_sub(1),
        "the right pane starts past the left one: {left:?} then {right:?}"
    );
}

#[test]
fn bytes_a_real_command_writes_arrive_decoded_through_output() {
    let Some(server) = TestServer::start("bytes") else {
        return;
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&server.attach_spec("bytes"), heard.sink()).unwrap();
    let pane = &control.list_panes().unwrap()[0].id.clone();

    // The escaping edge cases, produced by a real program in the pane rather than
    // typed into the parser: ESC (arrives as \033), CR LF (\015\012), a literal
    // backslash (\134), a tab (\011), and UTF-8 that must survive as its own bytes.
    // Sent with the plain CLI so this test is about the *output* path alone.
    assert!(server
        .tmux()
        .args([
            "send-keys",
            "-t",
            pane,
            r"printf 'edge:\033[1mZ\134tail\011done\n'; printf 'acute:\303\251\n'",
            "Enter",
        ])
        .status()
        .unwrap()
        .success());

    let bytes = heard.wait_for_output(pane, "acute:é".as_bytes());
    let text = String::from_utf8_lossy(&bytes);
    // The pty turned printf's \n into CR LF, which crossed the wire as \015\012 —
    // so finding the full line with its \r\n proves the line endings decode too.
    assert!(
        text.contains("edge:\x1b[1mZ\\tail\tdone\r\n"),
        "ESC, backslash, tab and CR LF decoded to the bytes printf wrote: {text:?}"
    );
    assert!(
        text.contains("acute:é"),
        "UTF-8 passed through as its own bytes: {text:?}"
    );
}

#[test]
fn send_keys_input_demonstrably_reaches_a_real_shell() {
    let Some(server) = TestServer::start("typing") else {
        return;
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&server.attach_spec("typing"), heard.sink()).unwrap();
    let pane = control.list_panes().unwrap()[0].id.clone();

    // Typed through the control client itself — hex `send-keys -H`, the product's
    // input path — and proven by the shell computing something the input string does
    // not contain: the echo of `$((6 * 7))` cannot produce `answer 42`, only `sh`
    // evaluating it can.
    control
        .send_bytes(&pane, b"echo answer $((6 * 7))\r")
        .unwrap();
    let bytes = heard.wait_for_output(&pane, b"answer 42");
    assert!(
        !bytes.is_empty(),
        "the shell answered, so the keystrokes arrived"
    );

    // A control character through the same path: 0x0c is ^L, and `sh` redraws its
    // prompt only if the byte truly reached its line editor... which /bin/sh does not
    // promise, so the claim stays with what was proven above. This second send only
    // proves a byte below 0x20 is not refused by the hex encoding.
    control.send_bytes(&pane, &[0x0c]).unwrap();
}

#[test]
fn a_detach_is_reported_and_a_reattach_finds_the_same_windows() {
    let Some(server) = TestServer::start("survive") else {
        return;
    };
    assert!(server
        .tmux()
        .args(["new-window", "-t", "survive", "-n", "keeper", "/bin/sh"])
        .status()
        .unwrap()
        .success());

    let heard = Heard::default();
    let control = ControlMode::attach(&server.attach_spec("survive"), heard.sink()).unwrap();
    let before = control.list_windows().unwrap();
    assert_eq!(before.len(), 2);

    control.detach().unwrap();
    // The report is `%exit`: this client stopped seeing the session. Nothing here
    // may claim any process exited, because none did — that is the assertion two
    // lines down, made against the server.
    heard.wait_for("%exit", |n| matches!(n, Notification::Exit { .. }));
    let deadline = Instant::now() + OUTPUT_WAIT;
    while !control.is_ended() {
        assert!(
            Instant::now() < deadline,
            "the stream did not end after %exit"
        );
        std::thread::sleep(Duration::from_millis(10));
    }

    // The session survived the detach: a second attach — the reattach — finds both
    // windows still there, by the same names.
    let heard_again = Heard::default();
    let control_again =
        ControlMode::attach(&server.attach_spec("survive"), heard_again.sink()).unwrap();
    let after = control_again.list_windows().unwrap();
    assert_eq!(
        before.iter().map(|w| &w.name).collect::<Vec<_>>(),
        after.iter().map(|w| &w.name).collect::<Vec<_>>(),
        "the same windows, in the same order, under the same names"
    );
}

#[test]
fn a_window_killed_behind_the_clients_back_is_announced() {
    let Some(server) = TestServer::start("announce") else {
        return;
    };
    let heard = Heard::default();
    let _control = ControlMode::attach(&server.attach_spec("announce"), heard.sink()).unwrap();

    assert!(server
        .tmux()
        .args(["new-window", "-t", "announce", "-n", "doomed", "/bin/sh"])
        .status()
        .unwrap()
        .success());
    let added = heard.wait_for("%window-add", |n| {
        matches!(n, Notification::WindowAdd { .. })
    });
    let Notification::WindowAdd { window } = added else {
        unreachable!()
    };

    assert!(server
        .tmux()
        .args(["kill-window", "-t", "announce:doomed"])
        .status()
        .unwrap()
        .success());
    heard.wait_for(
        "window-close",
        |n| matches!(n, Notification::WindowClose { window: w } if *w == window),
    );
}

#[test]
fn attaching_to_a_session_that_does_not_exist_fails_with_tmuxs_own_sentence() {
    let Some(server) = TestServer::start("real") else {
        return;
    };
    let heard = Heard::default();
    let text = match ControlMode::attach(&server.attach_spec("no-such-session"), heard.sink()) {
        Err(e) => e.to_string(),
        Ok(_) => panic!("a missing session is an error, not a connection"),
    };
    assert!(
        text.contains("no-such-session") || text.contains("can't find") || text.contains("ended"),
        "the error carries something a user can act on: {text}"
    );
}

/// Spec 045 rests on tmux keeping a dead pane and its status (FR-002), on versions nobody
/// had measured. The version is printed so the run that passes records which one it was.
#[test]
fn remain_on_exit_keeps_a_dead_pane_and_tmux_reports_its_status() {
    let Some(server) = TestServer::start("dead") else {
        eprintln!("skipped: no tmux on this machine");
        return;
    };
    let version = server.tmux().arg("-V").output().unwrap();
    eprintln!(
        "measured on {}",
        String::from_utf8_lossy(&version.stdout).trim()
    );
    assert!(server
        .tmux()
        .args(["set-option", "-w", "-t", "dead", "remain-on-exit", "on"])
        .status()
        .unwrap()
        .success());
    assert!(server
        .tmux()
        .args([
            "respawn-pane",
            "-k",
            "-t",
            "dead",
            "/bin/sh",
            "-c",
            "exit 7"
        ])
        .status()
        .unwrap()
        .success());
    let deadline = Instant::now() + OUTPUT_WAIT;
    loop {
        let listed = server
            .tmux()
            .args([
                "list-panes",
                "-t",
                "dead",
                "-F",
                "#{pane_dead} #{pane_dead_status}",
            ])
            .output()
            .unwrap();
        let text = String::from_utf8_lossy(&listed.stdout).trim().to_string();
        if text == "1 7" {
            break;
        }
        assert!(
            Instant::now() < deadline,
            "the pane was not kept dead with status 7: {text:?}"
        );
        std::thread::sleep(Duration::from_millis(25));
    }
}

/// The fixture host is this machine wearing an sshd, so the private socket and the binary's
/// path name the same files on both sides; everything between is a real `ssh`.
fn through_the_fixture(
    server: &TestServer,
    session: &str,
) -> Option<(session_manager::sshd_fixture::SshdFixture, Attach)> {
    let sshd = match session_manager::sshd_fixture::SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(why) => {
            eprintln!("skipped: {why}");
            return None;
        }
    };
    let spec = Attach {
        via: Some(session_manager::sshd_fixture::ALIAS.to_string()),
        ssh_config: Some(sshd.client_config()),
        ..server.attach_spec(session)
    };
    Some((sshd, spec))
}

#[test]
fn control_mode_reaches_a_session_on_the_fixture_host_through_ssh() {
    let Some(server) = TestServer::start("far") else {
        eprintln!("skipped: no tmux on this machine");
        return;
    };
    let Some((_sshd, spec)) = through_the_fixture(&server, "far") else {
        return;
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&spec, heard.sink()).unwrap();
    let panes = control.list_panes().unwrap();
    assert_eq!(panes.len(), 1, "{panes:?}");
    control
        .send_bytes(&panes[0].id, b"echo over-the-hop\n")
        .unwrap();
    heard.wait_for_output(&panes[0].id, b"over-the-hop");
}

#[test]
fn killing_the_ssh_client_ends_control_mode_and_claims_no_exit() {
    let Some(server) = TestServer::start("cut") else {
        eprintln!("skipped: no tmux on this machine");
        return;
    };
    let Some((_sshd, spec)) = through_the_fixture(&server, "cut") else {
        return;
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&spec, heard.sink()).unwrap();
    // Dropping the client kills the local `ssh`, which is the connection going.
    drop(control);
    heard.wait_for("the stream's end", |n| {
        matches!(n, Notification::Exit { .. })
    });
    assert!(
        !heard
            .notifications
            .lock()
            .unwrap()
            .iter()
            .any(|n| matches!(n, Notification::WindowClose { .. })),
        "a cut connection closed no window"
    );
    // The session is still there, as tmux itself says.
    assert!(server
        .tmux()
        .args(["has-session", "-t", "cut"])
        .status()
        .unwrap()
        .success());
}

/// A stand-in tmux that records the words it was given and acknowledges the attach, so
/// the `ssh` hop itself is proven on a machine with an `sshd` and no tmux.
const RECORDING_TMUX: &str = "#!/bin/sh\n\
printf '%s\\n' \"$@\" > \"$(dirname \"$0\")/argv\"\n\
printf '%%begin 1 1 0\\n%%end 1 1 0\\n'\n\
exec cat > /dev/null\n";

#[test]
fn every_word_reaches_the_hosts_tmux_as_one_word_and_a_cut_ssh_ends_the_stream() {
    let sshd = match session_manager::sshd_fixture::SshdFixture::start() {
        Ok(sshd) => sshd,
        Err(why) => {
            eprintln!("skipped: {why}");
            return;
        }
    };
    let dir = tempfile::tempdir().unwrap();
    let fake = dir.path().join("tmux");
    std::fs::write(&fake, RECORDING_TMUX).unwrap();
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    // A session name the host's `sh` would run as a second command if a word escaped.
    let session = "it is $(echo injected); `x` & y";
    let spec = Attach {
        session: session.to_string(),
        binary: Some(fake),
        via: Some(session_manager::sshd_fixture::ALIAS.to_string()),
        ssh_config: Some(sshd.client_config()),
        ..Attach::default()
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&spec, heard.sink())
        .unwrap_or_else(|e| panic!("{e}; sshd said: {}", sshd.log()));
    let argv = std::fs::read_to_string(dir.path().join("argv")).unwrap();
    assert_eq!(
        argv.lines().collect::<Vec<_>>(),
        ["-C", "attach-session", "-t", &format!("={session}")]
    );
    drop(control);
    heard.wait_for("the stream's end", |n| {
        matches!(n, Notification::Exit { .. })
    });
}

/// A stand-in tmux that acknowledges the attach, waits for one command and then runs `then`,
/// for what no real tmux sends (#934). A script, and not a remote one: the reader is the same.
fn stand_in(then: &str) -> (tempfile::TempDir, Attach) {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let binary = dir.path().join("tmux");
    std::fs::write(
        &binary,
        format!(
            "#!/bin/sh\necho $$ > \"$(dirname \"$0\")/pid\"\n\
             printf '%%begin 1 1 0\\n%%end 1 1 0\\n'\nread -r _\n{then}\n"
        ),
    )
    .unwrap();
    std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
    let spec = Attach {
        session: "endless".to_string(),
        binary: Some(binary),
        ..Attach::default()
    };
    (dir, spec)
}

fn resident_mib() -> u64 {
    let out = Command::new("ps")
        .args(["-o", "rss=", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse::<u64>()
        .unwrap()
        / 1024
}

/// The command waiting on a stand-in that writes without end is failed with the reason, in
/// bounded memory, and the end is said once and as no exit of anything there.
fn ends_in_bounded_memory(then: &str, reason: &str) {
    // The reply's own 128 MiB, the copy a growing buffer makes, and the other tests beside it.
    const MOST_MIB: u64 = 700;
    let (dir, spec) = stand_in(then);
    let heard = Heard::default();
    let control = ControlMode::attach(&spec, heard.sink()).unwrap();
    let before = resident_mib();
    let (send, answer) = std::sync::mpsc::channel();
    control
        .command_with("list-windows", move |reply| {
            let _ = send.send(reply);
        })
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(60);
    let failed = loop {
        if let Ok(reply) = answer.recv_timeout(Duration::from_millis(20)) {
            break reply.expect_err("nothing was answered").to_string();
        }
        let grown = resident_mib().saturating_sub(before);
        assert!(grown < MOST_MIB, "{grown} MiB held and still reading");
        assert!(Instant::now() < deadline, "still reading after a minute");
    };
    assert!(failed.contains(reason), "{failed}");
    heard.wait_for("the stream's end", |n| {
        matches!(n, Notification::Exit { .. })
    });
    assert!(control.is_ended());
    let said = heard.notifications.lock().unwrap().clone();
    let [Notification::Exit { reason: Some(said) }] = said.as_slice() else {
        panic!("said more than the connection's end: {}", said.len());
    };
    assert!(said.contains(reason), "{said}");
    // The client is stopped too, while the connection is still held here.
    let pid = std::fs::read_to_string(dir.path().join("pid")).unwrap();
    assert!(!Command::new("ps")
        .args(["-p", pid.trim()])
        .output()
        .unwrap()
        .status
        .success());
}

#[test]
fn a_line_without_end_closes_the_connection_in_bounded_memory() {
    ends_in_bounded_memory("exec cat /dev/zero", "a line longer than 1 MiB");
}

#[test]
fn a_reply_without_end_closes_the_connection_in_bounded_memory() {
    ends_in_bounded_memory(
        "printf '%%begin 1 2 1\\n'\nexec yes \"$(printf '%0100d' 0)\"",
        "an answer longer than 128 MiB",
    );
}

/// What a host says on stderr is read for the reason an attach failed, and no further. The
/// answer comes only once all of it was taken, and this process never held it.
#[test]
fn a_host_that_writes_much_to_stderr_is_drained_and_not_kept() {
    let (_dir, spec) = stand_in(
        "yes \"$(printf '%0100d' 0)\" | head -c 1500000000 >&2\n\
         printf '%%begin 1 2 1\\n%%end 1 2 1\\n'\nread -r _",
    );
    let control = ControlMode::attach(&spec, Heard::default().sink()).unwrap();
    let before = resident_mib();
    let (send, answer) = std::sync::mpsc::channel();
    control
        .command_with("list-windows", move |reply| {
            let _ = send.send(reply.is_ok());
        })
        .unwrap();
    assert!(answer.recv_timeout(Duration::from_secs(60)).unwrap());
    let grown = resident_mib().saturating_sub(before);
    assert!(grown < 700, "{grown} MiB of stderr held");
}

/// A reply's handler may send the next command, and an end said twice is heard once.
#[test]
fn a_reply_handler_can_send_a_command_and_the_end_is_heard_once() {
    let (_dir, spec) = stand_in(
        "printf '%%begin 1 2 1\\n%%end 1 2 1\\n'\nread -r _\n\
         printf '%%begin 1 3 1\\n%%end 1 3 1\\n%%exit\\n%%exit\\n'",
    );
    let heard = Heard::default();
    let control = Arc::new(ControlMode::attach(&spec, heard.sink()).unwrap());
    let (send, answer) = std::sync::mpsc::channel();
    let again = Arc::clone(&control);
    control
        .command_with("first", move |_| {
            let _ = again.command_with("second", move |reply| {
                let _ = send.send(reply.is_ok());
            });
        })
        .unwrap();
    assert!(answer.recv_timeout(Duration::from_secs(10)).unwrap());
    heard.wait_for("the stream's end", |n| {
        matches!(n, Notification::Exit { .. })
    });
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(heard.notifications.lock().unwrap().len(), 1);
}

/// The largest capture a replay asks for is 100,000 rows; these are as heavy as coloured lines.
#[test]
fn the_largest_capture_tervin_asks_for_is_answered_whole() {
    let (_dir, spec) = stand_in(
        "printf '%%begin 1 2 1\\n'\nyes \"$(printf '%01200d' 0)\" | head -n 100000\n\
         printf '%%end 1 2 1\\n'\nread -r _",
    );
    let control = ControlMode::attach(&spec, Heard::default().sink()).unwrap();
    let (send, answer) = std::sync::mpsc::channel();
    control
        .command_with("capture-pane", move |reply| {
            let _ = send.send(reply.map(|r| r.body.len()));
        })
        .unwrap();
    let length = answer.recv_timeout(Duration::from_secs(60)).unwrap();
    assert_eq!(length.unwrap(), 100_000 * 1201 - 1);
}

/// Commands from many threads, between input for the pane, each get the answer to their own
/// question, and a paste longer than one command arrives whole and in order.
#[test]
fn every_caller_gets_its_own_answer_and_a_paste_arrives_in_order() {
    let Some(server) = TestServer::start("order") else {
        return;
    };
    let heard = Heard::default();
    let control = ControlMode::attach(&server.attach_spec("order"), heard.sink()).unwrap();
    let pane = control.list_panes().unwrap()[0].id.clone();
    let file = server.socket.with_file_name("pasted");
    let paste: String = (0..4000).map(|n| format!("line {n}\n")).collect();
    let start = format!("stty -echo; cat > '{}'\n", file.display());
    control.send_bytes(&pane, start.as_bytes()).unwrap();
    // `cat` reads from here on; before that the shell would read the paste as commands.
    let deadline = Instant::now() + OUTPUT_WAIT;
    while !file.exists() {
        assert!(Instant::now() < deadline, "cat never started");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::thread::scope(|scope| {
        for caller in 0..8 {
            let control = &control;
            scope.spawn(move || {
                for n in 0..100 {
                    let asked = format!("{caller}-{n}");
                    let reply = control.command(&format!("display-message -p {asked}"));
                    assert_eq!(reply.unwrap().text(), asked);
                }
            });
        }
        control.send_bytes(&pane, paste.as_bytes()).unwrap();
        control.send_bytes(&pane, b"\x04").unwrap();
    });
    let deadline = Instant::now() + OUTPUT_WAIT;
    while std::fs::read_to_string(&file).unwrap().len() < paste.len() {
        assert!(Instant::now() < deadline, "the paste never arrived");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(
        std::fs::read_to_string(&file).unwrap() == paste,
        "out of order"
    );
}
