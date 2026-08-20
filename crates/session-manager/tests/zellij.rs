//! The verbs against a real zellij, which is the only thing that can prove them.
//!
//! Every test here stands up its own zellij session, fully isolated from the user's:
//! one tempdir is both TMPDIR and HOME for every zellij process the test runs — the
//! attached client and each verb — because on 0.44.3 the socket keys off TMPDIR and
//! the resurrection metadata off HOME, and ZELLIJ_SOCK_DIR and ZELLIJ_CACHE_DIR were
//! observed ignored. The client runs `--data-dir` into the same tempdir and either
//! `--config /dev/null` or a config this test wrote there, so nobody's config changes
//! what a test observes and nothing lands outside a directory that deletes itself. A machine without zellij returns early
//! rather than failing — the suite stays green for a contributor who never installed
//! it, and the capability code is what tells the user so.
//!
//! One failure here is somebody else's: zellij 0.44.3's server panics during its own
//! startup on a loaded machine, leaving no socket for any verb to reach.
//! [`START_ATTEMPTS`] is what that costs, and the retry is gated on zellij's log saying
//! so — everything else fails with [`TestSession::evidence`], which is the client's exit
//! status, the server's log and the client's screen. Before that existed, a server that
//! had died and a session that was merely slow produced the same sentence after the same
//! thirty seconds, and only one of them was a wait worth having.
//!
//! One test binary on purpose: the layout-import tests at the bottom share
//! [`TestSession`] rather than standing up a fixture of their own, and one of them
//! starts a session *from* a layout — so what Tervin reads out of a file can be checked
//! against what zellij draws from the same file, which is the only check of a mapping
//! that does not come down to trusting the person who wrote it.

use std::io::Read;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use session_manager::zellij::{run_with_env, Verb};
use session_manager::zellij_layout::{self, ImportedNode, SplitDirection};
use tervin_core::binaries::Located;

/// How long a fresh session may take to answer its first verb, and how long a verb's
/// visible effect may take to appear in a read verb's answer.
///
/// Generous because a loaded machine schedules the server, the client, the panes'
/// shells and this test against each other, and this binary now brings up seven zellij
/// servers at once — at fifteen seconds one of them missed the deadline on a machine
/// where every other session was up in under three. Every wait ends at the first good
/// answer, so the ceiling is only ever paid by a genuine failure.
const SESSION_WAIT: Duration = Duration::from_secs(30);

/// How many of this binary's sessions may be live at once.
///
/// A session is a server, a client, a PTY and a shell per pane, and the tests here want
/// seven of them. With all seven racing, a session that comes up in under three seconds
/// on its own missed a fifteen-second deadline once and a thirty-second one once more —
/// a different test each time, which is what a starved machine looks like rather than a
/// verb that stopped working. Three runs the binary in about the time its slowest test
/// takes, without the starvation.
const AT_ONCE: usize = 3;

static LIVE: std::sync::Mutex<usize> = std::sync::Mutex::new(0);
static ENDED: std::sync::Condvar = std::sync::Condvar::new();

/// How many times a session may be stood up before the test gives up on it.
///
/// zellij 0.44.3's server panics during its own startup under load —
/// `zellij-server/src/lib.rs:1403`, `called `Option::unwrap()` on a `None` value`, about
/// 120ms in, with the client still running and no socket ever appearing. It is not
/// Tervin's bug and there is nothing on this side to fix; what the tests here are a
/// claim about is the verbs, which cannot be reached at all through a server that died.
/// So a start is retried, but only when zellij's own log says its server panicked, and
/// only twice more: a third failure is a machine on which zellij does not run, and
/// saying that is more useful than a fourth attempt.
const START_ATTEMPTS: usize = 3;

/// How long a session must keep answering before the test believes in it.
///
/// The same panic has been seen just *after* the first verb was answered — a probe
/// succeeded and the next one, milliseconds later, said "There is no active session!" in
/// the middle of a test that had already begun. One answer therefore proves the server
/// was alive rather than that it is; a second answer after this pause is what tells the
/// two apart, and it is paid once per session.
const STILL_THERE: Duration = Duration::from_millis(250);

/// How much of a failing session's evidence a panic quotes, per source.
///
/// A zellij client repaints a whole screen many times a second and the server's log runs
/// to hundreds of lines, so a full quote would be a wall nobody reads. Two kilobytes is
/// the last screenful and the last dozen log lines, which is where a program that has
/// just died says why.
const EVIDENCE_BYTES: usize = 2048;

/// A live session's place in [`AT_ONCE`], given up when that session goes.
struct Permit;

impl Permit {
    fn wait_for_one() -> Self {
        let mut live = LIVE.lock().expect("the session count is not poisoned");
        while *live >= AT_ONCE {
            live = ENDED.wait(live).expect("the session count is not poisoned");
        }
        *live += 1;
        Permit
    }
}

impl Drop for Permit {
    fn drop(&mut self) {
        let mut live = LIVE.lock().expect("the session count is not poisoned");
        *live = live.saturating_sub(1);
        ENDED.notify_one();
    }
}

/// What one go at standing a session up produced.
enum Attempt {
    /// No zellij on this machine, which is not a failure — see the module comment.
    NoZellij,
    Ready(TestSession),
    /// zellij's own log records its server panicking. Retryable, and only this is.
    ServerPanicked(String),
    /// Anything else, carrying everything that can be said about it.
    NeverAnswered(String),
}

/// One disposable zellij session: its own TMPDIR and HOME inside a tempdir, no config,
/// killed and deleted on drop. `None` only when there is no zellij to run.
struct TestSession {
    zellij: Located,
    binary: PathBuf,
    name: String,
    dir: tempfile::TempDir,
    // Behind a mutex because asking whether the client is still alive needs `&mut` and
    // every verb here runs off `&self`. A session that has stopped answering is exactly
    // when that question has to be askable.
    client: std::sync::Mutex<Box<dyn portable_pty::Child + Send + Sync>>,
    /// The tail of what the client drew, for [`TestSession::evidence`].
    screen: std::sync::Arc<std::sync::Mutex<Vec<u8>>>,
    // Held for the client's lifetime: dropping the master is a hangup, and a client
    // that loses its terminal detaches — which would end the session under the test.
    _master: Box<dyn portable_pty::MasterPty + Send>,
    // Last, so it is given up after `Drop` has killed the session rather than while the
    // next test is already standing one up.
    _permit: Permit,
}

impl TestSession {
    fn start() -> Option<Self> {
        Self::start_with_layout(None)
    }

    /// The same session, drawn from `layout` when one is given.
    ///
    /// [`START_ATTEMPTS`] of them, because zellij's own server sometimes does not
    /// survive its startup. Only a server that left a panic in its log is retried: a
    /// session that is merely slow is still waited for, and one that failed for any
    /// other reason fails the test with what it said.
    fn start_with_layout(layout: Option<&str>) -> Option<Self> {
        let mut refused = Vec::new();
        for attempt in 1..=START_ATTEMPTS {
            match Self::attempt(layout) {
                Attempt::NoZellij => return None,
                Attempt::Ready(session) => return Some(session),
                Attempt::ServerPanicked(said) => refused.push(format!("attempt {attempt}: {said}")),
                Attempt::NeverAnswered(said) => {
                    panic!("zellij is installed but the session never answered: {said}")
                }
            }
        }
        panic!(
            "zellij's server panicked on every one of {START_ATTEMPTS} attempts to start a \
             session, so nothing here could reach a verb:\n{}",
            refused.join("\n")
        );
    }

    /// One attempt at a session, and what became of it.
    fn attempt(layout: Option<&str>) -> Attempt {
        let zellij = tervin_core::binaries::locate("zellij");
        let Some(binary) = zellij.path().map(|path| path.to_path_buf()) else {
            return Attempt::NoZellij;
        };
        // After the early return, so a machine with no zellij queues for nothing.
        let permit = Permit::wait_for_one();

        // Under /tmp with a three-byte prefix rather than in the ambient TMPDIR: the
        // session's socket lives at $TMPDIR/zellij-<uid>/contract_version_1/<name>,
        // a Unix socket path holds 104 bytes on macOS, and the per-user temp dir is
        // ~50 characters before tempfile adds its own. Run from there, 0.44.3 refused
        // every session name with "session name must be less than 0 characters" — the
        // budget arithmetic gone negative.
        let dir = tempfile::Builder::new()
            .prefix("tz.")
            .tempdir_in("/tmp")
            .expect("a tempdir under /tmp");
        let dir_path = dir
            .path()
            .to_str()
            .expect("a /tmp tempdir path is UTF-8")
            .to_string();

        // A UUID because the session namespace is machine-global per TMPDIR and tests
        // in this binary run in parallel; the `t-` keeps the name recognisably a
        // test's in any stray `list-sessions` output.
        let name = format!("t-{}", uuid::Uuid::new_v4());

        // The client needs a real terminal — zellij's client is a full-screen program
        // and refuses a pipe — so it gets a PTY, the same way a user's does.
        let pty = portable_pty::native_pty_system();
        let pair = pty
            .openpty(portable_pty::PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .expect("a PTY for the zellij client");

        let mut cmd = portable_pty::CommandBuilder::new(&binary);
        cmd.args(["--data-dir", &dir_path, "--session", &name]);
        match layout {
            // 0.44.3 reads `--layout` as "add these tabs to the session I am already
            // in", so it cannot start a *named* session from a file at all; the route
            // that can is `default_layout` in a config file. Both files are written
            // inside the tempdir, so a session drawn from a layout is exactly as
            // isolated as one drawn without: nothing is read from a directory this test
            // did not write.
            Some(text) => {
                let layouts = dir.path().join("layouts");
                std::fs::create_dir(&layouts).expect("a layouts directory");
                std::fs::write(layouts.join("imported.kdl"), text).expect("the layout is written");
                let config = dir.path().join("config.kdl");
                std::fs::write(&config, "default_layout \"imported\"\n")
                    .expect("the config is written");
                let config = config.to_str().expect("a /tmp tempdir path is UTF-8");
                cmd.args(["--config", config, "--config-dir", &dir_path]);
            }
            // Nobody's own config decides what a test observes.
            None => cmd.args(["--config", "/dev/null"]),
        }
        cmd.cwd(dir.path());
        cmd.env("TMPDIR", &dir_path);
        cmd.env("HOME", &dir_path);
        // /bin/sh in every pane the session opens: the tests assert on tabs and panes,
        // never on bytes, and nobody's zshrc should decide how long a pane takes to
        // come up.
        cmd.env("SHELL", "/bin/sh");
        // The suite may itself be running inside someone's zellij; the client must not
        // refuse to nest, and nothing here may mean "the session this process sits
        // inside". The config variables go too — `--config` pins the file, but the
        // config *dir* would still contribute layouts and themes.
        for key in [
            "ZELLIJ",
            "ZELLIJ_SESSION_NAME",
            "ZELLIJ_CONFIG_FILE",
            "ZELLIJ_CONFIG_DIR",
        ] {
            cmd.env_remove(key);
        }

        let client = pair
            .slave
            .spawn_command(cmd)
            .expect("the zellij client spawns");
        drop(pair.slave);

        // Drain the client's screen for as long as it draws: a full PTY buffer blocks
        // the client, and a blocked client stops answering the server. The bytes still
        // prove nothing — the read verbs are the observations — but the tail of them is
        // the only place a client that refused to start says so, so it is kept rather
        // than dropped on the floor.
        let mut reader = pair
            .master
            .try_clone_reader()
            .expect("a reader on the client's PTY");
        let screen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let drained = std::sync::Arc::clone(&screen);
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                let mut kept = drained.lock().expect("the screen tail is not poisoned");
                kept.extend_from_slice(&buf[..n]);
                if kept.len() > EVIDENCE_BYTES {
                    let from = kept.len() - EVIDENCE_BYTES;
                    kept.drain(..from);
                }
            }
        });

        let session = Self {
            zellij,
            binary,
            name,
            dir,
            client: std::sync::Mutex::new(client),
            screen,
            _master: pair.master,
            _permit: permit,
        };

        // Ready means the server answers a verb and is still there when asked again, not
        // that the client painted: the verbs are what is under test, and the probe is one
        // of them. The second ask is what [`STILL_THERE`] is for.
        let deadline = Instant::now() + SESSION_WAIT;
        loop {
            if session.run(&Verb::QueryTabNames).is_ok() {
                std::thread::sleep(STILL_THERE);
                match session.run(&Verb::QueryTabNames) {
                    Ok(_) => return Attempt::Ready(session),
                    Err(said) if session.server_panicked() => {
                        return Attempt::ServerPanicked(format!("{said}{}", session.evidence()));
                    }
                    // Answered once and not twice, with nothing in the log to say why.
                    // Not retried, because a retry would be a guess about a failure this
                    // test has never seen: it fails with everything that can be said.
                    Err(said) => {
                        return Attempt::NeverAnswered(format!(
                            "it answered once and then stopped: {said}{}",
                            session.evidence()
                        ));
                    }
                }
            }
            if session.server_panicked() {
                return Attempt::ServerPanicked(session.evidence());
            }
            if Instant::now() >= deadline {
                return Attempt::NeverAnswered(format!(
                    "There is no active session after {}s{}",
                    SESSION_WAIT.as_secs(),
                    session.evidence()
                ));
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    /// One verb against this session, with every process pointed inside the tempdir.
    fn run(&self, verb: &Verb) -> Result<String, String> {
        run_with_env(&self.zellij, &self.name, verb, &self.env())
    }

    /// The two variables that are the whole of the isolation on 0.44.3.
    fn env(&self) -> Vec<(&str, &str)> {
        let dir = self
            .dir
            .path()
            .to_str()
            .expect("a /tmp tempdir path is UTF-8");
        vec![("TMPDIR", dir), ("HOME", dir)]
    }

    /// Whether zellij's own log records its server panicking.
    ///
    /// "Panic occured" is zellij 0.44.3's spelling, in
    /// `zellij-utils/src/errors.rs`, and matching on it is matching on somebody else's
    /// string — so a zellij that changes the wording turns the retry off rather than on,
    /// which is the safe direction: the test then fails with the log quoted in full.
    fn server_panicked(&self) -> bool {
        self.server_log()
            .and_then(|path| std::fs::read(path).ok())
            .is_some_and(|bytes| String::from_utf8_lossy(&bytes).contains("Panic occured"))
    }

    /// Where the server put its log, asked of the directory rather than computed.
    ///
    /// The name carries this user's uid, and reading the directory back beats a second
    /// implementation of how zellij spells it.
    fn server_log(&self) -> Option<PathBuf> {
        std::fs::read_dir(self.dir.path())
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| entry.path())
            .find(|path| {
                path.file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("zellij-"))
            })
            .map(|path| path.join("zellij-log").join("zellij.log"))
    }

    /// Everything that can be asked about a session that has stopped answering.
    ///
    /// Three questions, in the order a person would ask them: is the client still
    /// running, what did zellij's own server log say last, and what was on the client's
    /// screen. None of them was recorded before, so a session whose server had died
    /// produced the same sentence as one that was merely slow — and those two need
    /// opposite fixes. Everything read here lives inside this session's own tempdir and
    /// goes with it.
    fn evidence(&self) -> String {
        let mut said = String::from("\n");

        match self
            .client
            .lock()
            .expect("the client handle is not poisoned")
            .try_wait()
        {
            Ok(Some(status)) => said.push_str(&format!("  the client exited with {status}\n")),
            Ok(None) => said.push_str("  the client is still running\n"),
            Err(e) => said.push_str(&format!("  the client could not be waited on: {e}\n")),
        }

        match self.server_log().as_ref().map(std::fs::read) {
            Some(Ok(bytes)) => {
                said.push_str("  zellij's own log, last of it:\n");
                said.push_str(&indented(&bytes));
            }
            Some(Err(e)) => said.push_str(&format!("  zellij wrote no readable log: {e}\n")),
            None => said.push_str("  zellij never made its log directory\n"),
        }

        said.push_str("  the client's screen, last of it:\n");
        said.push_str(&indented(
            &self.screen.lock().expect("the screen tail is not poisoned"),
        ));
        said
    }

    /// Re-ask a read verb until the claim holds or the wait runs out, returning the
    /// final answer either way so the assertion that follows fails with the real text
    /// rather than a timeout.
    fn eventually(&self, verb: &Verb, holds: impl Fn(&str) -> bool) -> String {
        let deadline = Instant::now() + SESSION_WAIT;
        loop {
            let answer = self.run(verb).unwrap_or_else(|said| {
                panic!("{verb:?} stopped answering: {said}{}", self.evidence())
            });
            if holds(&answer) || Instant::now() >= deadline {
                return answer;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

/// The tail of some bytes, printable and indented under the line that introduced it.
///
/// Escape sequences are dropped rather than rendered: what is wanted here is the words a
/// program printed, and a cursor-positioning sequence quoted verbatim into a test failure
/// moves the *reader's* cursor.
fn indented(bytes: &[u8]) -> String {
    let from = bytes.len().saturating_sub(EVIDENCE_BYTES);
    let text = String::from_utf8_lossy(&bytes[from..]);
    let mut out = String::new();
    let mut chars = text.chars().peekable();
    let mut line = String::new();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' {
            // CSI and OSC both end at the first byte in their final range; anything
            // shorter is a two-character escape and the next character is all of it.
            match chars.peek() {
                Some('[') | Some(']') => {
                    for c in chars.by_ref() {
                        if matches!(c, '@'..='~') && c != '[' {
                            break;
                        }
                    }
                }
                _ => {
                    chars.next();
                }
            }
        } else if c == '\n' {
            out.push_str("    ");
            out.push_str(line.trim_end());
            out.push('\n');
            line.clear();
        } else if c == '\r' || (c.is_control() && c != '\t') {
            // A repaint's carriage returns would fold the whole screen onto one line.
            line.push(' ');
        } else {
            line.push(c);
        }
    }
    if !line.trim().is_empty() {
        out.push_str("    ");
        out.push_str(line.trim_end());
        out.push('\n');
    }
    out
}

impl Drop for TestSession {
    fn drop(&mut self) {
        // kill-session ends the server; delete-session clears what resurrection kept.
        // Through the same env, so the server that dies is this test's and never a
        // user's. Results are ignored — the tempdir's removal is the cleanup of
        // record, and a session that already died has nothing left to refuse about.
        for args in [
            vec!["kill-session", self.name.as_str()],
            vec!["delete-session", "--force", self.name.as_str()],
        ] {
            let mut cmd = std::process::Command::new(&self.binary);
            cmd.args(&args);
            cmd.env_remove("ZELLIJ");
            cmd.env_remove("ZELLIJ_SESSION_NAME");
            for (key, value) in self.env() {
                cmd.env(key, value);
            }
            let _ = cmd
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
        let mut client = self
            .client
            .lock()
            .expect("the client handle is not poisoned");
        let _ = client.kill();
        let _ = client.wait();
    }
}

#[test]
fn a_new_tab_created_from_outside_is_listed_by_the_session() {
    let Some(session) = TestSession::start() else {
        return;
    };
    let before = session
        .run(&Verb::QueryTabNames)
        .expect("query-tab-names answers");
    assert!(
        !before.lines().any(|line| line == "tervin-made"),
        "a fresh session already had the tab this test creates: {before}"
    );

    session
        .run(&Verb::NewTab {
            name: Some("tervin-made".to_string()),
        })
        .expect("new-tab is accepted");

    let after = session.eventually(&Verb::QueryTabNames, |names| {
        names.lines().any(|line| line == "tervin-made")
    });
    assert!(
        after.lines().any(|line| line == "tervin-made"),
        "the created tab is missing from query-tab-names: {after}"
    );
}

#[test]
fn a_new_pane_appears_in_the_sessions_own_layout() {
    let Some(session) = TestSession::start() else {
        return;
    };
    // A count rather than a shape: the dump carries a large constant body of swap
    // layouts and templates, identical before and after, so growth in pane nodes can
    // only be the pane this test made.
    let before = session.run(&Verb::DumpLayout).expect("dump-layout answers");
    let panes_before = before.matches("pane").count();

    session.run(&Verb::NewPane).expect("new-pane is accepted");

    let after = session.eventually(&Verb::DumpLayout, |layout| {
        layout.matches("pane").count() > panes_before
    });
    assert!(
        after.matches("pane").count() > panes_before,
        "the session's layout gained no pane node after new-pane: {after}"
    );
}

#[test]
fn a_renamed_tab_is_listed_under_its_new_name_and_not_its_old_one() {
    let Some(session) = TestSession::start() else {
        return;
    };
    session
        .run(&Verb::NewTab {
            name: Some("before-rename".to_string()),
        })
        .expect("new-tab is accepted");
    // rename-tab renames the focused tab, and creating a tab focuses it — so this
    // lands on the tab just made, not on the session's default one.
    session
        .run(&Verb::RenameTab {
            name: "after-rename".to_string(),
        })
        .expect("rename-tab is accepted");

    let names = session.eventually(&Verb::QueryTabNames, |names| {
        names.lines().any(|line| line == "after-rename")
    });
    assert!(
        names.lines().any(|line| line == "after-rename"),
        "the new name never appeared: {names}"
    );
    assert!(
        !names.lines().any(|line| line == "before-rename"),
        "the old name is still listed, so the rename landed on some other tab: {names}"
    );
}

#[test]
fn go_to_tab_name_moves_focus_where_the_layout_can_see_it() {
    let Some(session) = TestSession::start() else {
        return;
    };
    session
        .run(&Verb::NewTab {
            name: Some("first-stop".to_string()),
        })
        .expect("new-tab is accepted");
    session
        .run(&Verb::NewTab {
            name: Some("second-stop".to_string()),
        })
        .expect("new-tab is accepted");

    // Creation focuses the newest tab, so moving back to the older one is a change
    // dump-layout can only show if go-to actually happened.
    session
        .run(&Verb::GoToTabName {
            name: "first-stop".to_string(),
        })
        .expect("go-to-tab-name is accepted");

    // The attribute order is 0.44.3's own dump format: name first, then focus.
    let focused = r#"tab name="first-stop" focus=true"#;
    let layout = session.eventually(&Verb::DumpLayout, |layout| layout.contains(focused));
    assert!(
        layout.contains(focused),
        "focus did not move to first-stop: {layout}"
    );
}

#[test]
fn a_verb_against_a_session_that_is_not_there_returns_zellijs_own_sentence() {
    // The live session matters even here: it proves the refusal is about the named
    // session being absent, not about there being no server at all.
    let Some(session) = TestSession::start() else {
        return;
    };
    let said = run_with_env(
        &session.zellij,
        "t-absent",
        &Verb::QueryTabNames,
        &session.env(),
    )
    .expect_err("a session nothing created cannot answer");
    assert!(
        said.contains("not found"),
        "the refusal stopped naming the problem: {said}"
    );
}

// Layouts. The fixtures under `tests/fixtures/zellij-docs-*.kdl` are verbatim copies of
// the examples in zellij's own documentation, each with its origin written at the top
// of the file, so that what is asserted here is a mapping of the layouts zellij tells
// people to write rather than of layouts written to be easy to parse.

fn fixture(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name)
}

/// A pane tree as one line, so a failed comparison prints two trees instead of two
/// hundred lines of `Debug`.
///
/// Fractions are rounded to two places. The two sides of the round-trip arrive at the
/// same arrangement by different arithmetic — equal shares on one side, zellij's own
/// `size="50%"` on the other — and an exact float comparison would fail on the last bit
/// of a mantissa while the two layouts agreed about everything a person can see.
fn shape(node: &ImportedNode) -> String {
    match node {
        ImportedNode::Leaf(pane) => match &pane.command {
            Some(command) => format!("pane[{command}]"),
            None => "pane".to_string(),
        },
        ImportedNode::Split {
            direction,
            fractions,
            children,
        } => {
            let word = match direction {
                SplitDirection::Row => "row",
                SplitDirection::Column => "column",
            };
            let inside: Vec<String> = children
                .iter()
                .zip(fractions)
                .map(|(child, fraction)| format!("{} {fraction:.2}", shape(child)))
                .collect();
            format!("{word}({})", inside.join(", "))
        }
    }
}

#[test]
fn the_layout_from_zellijs_own_documentation_becomes_the_pane_tree_it_describes() {
    let import = zellij_layout::import(&fixture("zellij-docs-layout.kdl"))
        .expect("zellij's own example imports");
    assert_eq!(import.tabs.len(), 1, "a layout of panes is one tab");
    assert_eq!(
        shape(&import.tabs[0].root),
        "column(pane 0.50, row(pane 0.50, pane[htop] 0.50) 0.50)",
        "the docs example did not import as the shape it draws"
    );
    assert!(
        import.notes.is_empty(),
        "a layout Tervin read in full still had something to say: {:?}",
        import.notes
    );
}

#[test]
fn a_docs_layout_of_three_tabs_becomes_three_tabs_named_as_the_file_names_them() {
    let import = zellij_layout::import(&fixture("zellij-docs-tabs.kdl"))
        .expect("zellij's own tab example imports");
    assert_eq!(import.tabs.len(), 3);
    // A bare `tab` is one pane, and it is unnamed rather than called "Tab #1": the
    // number is zellij's, and putting it here would be a name that is not in the file.
    assert_eq!(shape(&import.tabs[0].root), "pane");
    assert_eq!(import.tabs[0].name, None);
    assert_eq!(
        shape(&import.tabs[1].root),
        "column(pane 0.33, pane 0.33, pane 0.33)"
    );
    assert_eq!(import.tabs[2].name.as_deref(), Some("my third tab"));
    assert_eq!(shape(&import.tabs[2].root), "row(pane 0.50, pane 0.50)");
}

#[test]
fn a_docs_size_in_percent_is_a_fraction_and_a_size_in_rows_is_an_equal_share_with_a_note() {
    let import = zellij_layout::import(&fixture("zellij-docs-sizes.kdl"))
        .expect("zellij's own size example imports");
    assert_eq!(
        shape(&import.tabs[0].root),
        "column(pane 0.33, row(pane 0.80, pane 0.20) 0.33, pane 0.33)",
        "percentages and rows are not being told apart"
    );
    assert!(
        import
            .notes
            .iter()
            .any(|note| note.contains("rows or columns")),
        "a size Tervin could not honour was dropped without a word: {:?}",
        import.notes
    );
}

#[test]
fn the_docs_tab_template_is_resolved_and_its_plugin_panes_are_named_rather_than_dropped() {
    let import = zellij_layout::import(&fixture("zellij-docs-tab-template.kdl"))
        .expect("zellij's own template example imports");
    assert_eq!(import.tabs.len(), 3);
    assert_eq!(shape(&import.tabs[0].root), "pane");
    assert_eq!(import.tabs[1].name.as_deref(), Some("second tab"));
    assert_eq!(
        shape(&import.tabs[2].root),
        "row(pane 0.33, pane 0.33, pane 0.33)",
        "the tab's own panes did not land where `children` sits"
    );
    for plugin in ["zellij:tab-bar", "zellij:status-bar"] {
        assert!(
            import.notes.iter().any(|note| note.contains(plugin)),
            "the {plugin} pane vanished without a word: {:?}",
            import.notes
        );
    }
}

#[test]
fn a_docs_layout_that_names_its_own_node_types_is_refused_and_says_what_to_do_instead() {
    let said = zellij_layout::import(&fixture("zellij-docs-pane-template.kdl"))
        .expect_err("a layout with a pane_template is refused");
    assert!(
        said.contains("vertical-sandwich"),
        "the refusal does not name the template: {said}"
    );
    assert!(
        said.contains("dump-layout"),
        "the refusal does not say what to do instead: {said}"
    );
    assert!(
        said.ends_with("Nothing was imported."),
        "the refusal does not say nothing was imported: {said}"
    );
}

#[test]
fn every_layout_file_that_cannot_be_read_says_which_of_the_reasons_it_is() {
    let dir = tempfile::tempdir().expect("a tempdir");

    let absent = dir.path().join("nothing-here.kdl");

    // The half-written file this repository has actually produced: an editor or an
    // agent killed mid-write leaves a file that is bytes rather than text.
    let not_text = dir.path().join("not-text.kdl");
    std::fs::write(&not_text, [0x7f, b'E', b'L', b'F', 0x00, 0xff, 0xfe])
        .expect("the fixture is written");

    let malformed = dir.path().join("half-written.kdl");
    std::fs::write(
        &malformed,
        "layout {\n    pane\n    pane split_direction=\n",
    )
    .expect("the fixture is written");

    for (path, named) in [
        (&absent, "is not there"),
        (&not_text, "is not text"),
        (&malformed, "line 3"),
    ] {
        let said = zellij_layout::import(path).expect_err("this file is refused");
        assert!(
            said.contains(named),
            "the refusal stopped saying `{named}`: {said}"
        );
        assert!(
            said.ends_with("Nothing was imported."),
            "a refusal stopped saying nothing was imported: {said}"
        );
        let file = path
            .file_name()
            .and_then(|name| name.to_str())
            .expect("the fixture has a name");
        assert!(
            said.contains(file),
            "the refusal stopped naming the file: {said}"
        );
    }
}

#[test]
fn the_tree_read_from_a_docs_layout_is_the_tree_zellij_draws_from_the_same_file() {
    // htop is not on every machine, and a pane whose command does not exist is a pane
    // zellij still draws but that nobody can predict the contents of. `cat` is on all of
    // them, and the geometry under test is the same either way.
    let text = std::fs::read_to_string(fixture("zellij-docs-layout.kdl"))
        .expect("the fixture is readable")
        .replace("htop", "cat");
    let Some(session) = TestSession::start_with_layout(Some(&text)) else {
        return;
    };

    let from_file = zellij_layout::import_text(&text, "the fixture").expect("the fixture imports");
    let want = shape(&from_file.tabs[0].root);
    // The wait is on the imported tab and not on the dump's text. A session that has
    // read its layout but not yet drawn it dumps that layout under `new_tab_template`
    // and an empty tab above it, so anything looking for `command="cat"` in the text
    // was satisfied a beat before the panes existed.
    let dumped = session.eventually(&Verb::DumpLayout, |layout| {
        zellij_layout::import_text(layout, "the dump")
            .map(|import| import.tabs.len() == 1 && shape(&import.tabs[0].root) == want)
            .unwrap_or(false)
    });
    let from_zellij = zellij_layout::import_text(&dumped, "the dump").expect("the dump imports");

    assert_eq!(from_file.tabs.len(), 1);
    assert_eq!(from_zellij.tabs.len(), 1, "zellij drew {dumped}");
    assert_eq!(
        shape(&from_zellij.tabs[0].root),
        want,
        "Tervin read one tree out of the layout and a different one out of the session \
         zellij drew from it:\n{dumped}"
    );
}

#[test]
fn a_session_this_test_built_imports_as_the_tabs_and_splits_it_built() {
    let Some(session) = TestSession::start() else {
        return;
    };
    session
        .run(&Verb::NewTab {
            name: Some("second".to_string()),
        })
        .expect("new-tab is accepted");
    // The panes must land in the new tab, and a verb returns when the server accepted
    // it rather than when the tab exists — so the tab is observed before they are sent.
    session.eventually(&Verb::QueryTabNames, |names| {
        names.lines().any(|line| line == "second")
    });
    for _ in 0..2 {
        session.run(&Verb::NewPane).expect("new-pane is accepted");
    }

    // Observed on 0.44.3 at 80x24: a new pane halves the focused pane along its longer
    // axis, so the first lands beside the original and the second below itself.
    const BUILT: &str = "row(pane 0.50, column(pane 0.50, pane 0.50) 0.50)";
    let dumped = session.eventually(&Verb::DumpLayout, |layout| {
        zellij_layout::import_text(layout, "the dump")
            .map(|import| import.tabs.len() == 2 && shape(&import.tabs[1].root) == BUILT)
            .unwrap_or(false)
    });
    let import = zellij_layout::import_text(&dumped, "the dump").expect("the dump imports");

    assert_eq!(import.tabs.len(), 2, "zellij dumped {dumped}");
    assert_eq!(import.tabs[0].name.as_deref(), Some("Tab #1"));
    assert_eq!(
        shape(&import.tabs[0].root),
        "pane",
        "the untouched tab did not import as its one pane: {dumped}"
    );
    assert_eq!(import.tabs[1].name.as_deref(), Some("second"));
    assert_eq!(
        shape(&import.tabs[1].root),
        BUILT,
        "the tab this test built did not import as the shape it built: {dumped}"
    );

    // The tab bar and the status bar are panes of every zellij tab and cannot be panes
    // here; a note is the difference between an import and a quiet loss.
    assert!(
        import
            .notes
            .iter()
            .any(|note| note.contains("zellij:tab-bar")),
        "the plugin panes went missing without a word: {:?}",
        import.notes
    );
    assert!(
        import
            .notes
            .iter()
            .any(|note| note.contains("swap layouts")),
        "the swap layouts every dump carries went unmentioned: {:?}",
        import.notes
    );

    // Inheritance, against a file nobody wrote to make it easy: a dump factors the
    // common prefix out, so this one says `cwd "/"` at the top and gives each pane a
    // cwd relative to it. The pane's real directory exists only once the two are joined.
    let expected = session
        .dir
        .path()
        .file_name()
        .expect("the tempdir has a name");
    let ImportedNode::Leaf(pane) = &import.tabs[0].root else {
        panic!("the untouched tab is not one pane: {dumped}");
    };
    assert!(
        pane.cwd.as_ref().is_some_and(|cwd| cwd.ends_with(expected)),
        "the layout's cwd and the pane's were not joined: {:?} in {dumped}",
        pane.cwd
    );
}
