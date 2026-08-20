//! The verbs against a real zellij, which is the only thing that can prove them.
//!
//! Every test here stands up its own zellij session, fully isolated from the user's:
//! one tempdir is both TMPDIR and HOME for every zellij process the test runs — the
//! attached client and each verb — because on 0.44.3 the socket keys off TMPDIR and
//! the resurrection metadata off HOME, and ZELLIJ_SOCK_DIR and ZELLIJ_CACHE_DIR were
//! observed ignored. The client runs `--config /dev/null` and `--data-dir` into the
//! same tempdir, so nobody's config changes what a test observes and nothing lands
//! outside a directory that deletes itself. A machine without zellij returns early
//! rather than failing — the suite stays green for a contributor who never installed
//! it, and the capability code is what tells the user so.
//!
//! One test binary on purpose: slice 35.3's layout-import tests will share
//! [`TestSession`] as a module of this file rather than growing a second fixture.

use std::io::Read;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use session_manager::zellij::{run_with_env, Verb};
use tervin_core::binaries::Located;

/// How long a fresh session may take to answer its first verb, and how long a verb's
/// visible effect may take to appear in a read verb's answer.
///
/// Generous because a loaded machine schedules the server, the client, the panes'
/// shells and this test against each other; every wait ends at the first good answer,
/// so the ceiling is only ever paid by a genuine failure.
const SESSION_WAIT: Duration = Duration::from_secs(15);

/// One disposable zellij session: its own TMPDIR and HOME inside a tempdir, no config,
/// killed and deleted on drop. `None` only when there is no zellij to run.
struct TestSession {
    zellij: Located,
    binary: PathBuf,
    name: String,
    dir: tempfile::TempDir,
    client: Box<dyn portable_pty::Child + Send + Sync>,
    // Held for the client's lifetime: dropping the master is a hangup, and a client
    // that loses its terminal detaches — which would end the session under the test.
    _master: Box<dyn portable_pty::MasterPty + Send>,
}

impl TestSession {
    fn start() -> Option<Self> {
        let zellij = tervin_core::binaries::locate("zellij");
        let binary = zellij.path()?.to_path_buf();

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
        cmd.args([
            "--config",
            "/dev/null",
            "--data-dir",
            &dir_path,
            "--session",
            &name,
        ]);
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
        // the client, and a blocked client stops answering the server. The bytes
        // themselves prove nothing — the read verbs are the observations.
        let mut reader = pair
            .master
            .try_clone_reader()
            .expect("a reader on the client's PTY");
        std::thread::spawn(move || {
            let mut sink = [0u8; 4096];
            while matches!(reader.read(&mut sink), Ok(n) if n > 0) {}
        });

        let session = Self {
            zellij,
            binary,
            name,
            dir,
            client,
            _master: pair.master,
        };

        // Ready means the server answers a verb, not that the client painted: the
        // verbs are what is under test, and the first one doubles as the probe.
        let deadline = Instant::now() + SESSION_WAIT;
        loop {
            match session.run(&Verb::QueryTabNames) {
                Ok(_) => return Some(session),
                Err(said) if Instant::now() >= deadline => {
                    panic!("zellij is installed but the session never answered: {said}");
                }
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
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

    /// Re-ask a read verb until the claim holds or the wait runs out, returning the
    /// final answer either way so the assertion that follows fails with the real text
    /// rather than a timeout.
    fn eventually(&self, verb: &Verb, holds: impl Fn(&str) -> bool) -> String {
        let deadline = Instant::now() + SESSION_WAIT;
        loop {
            let answer = self
                .run(verb)
                .unwrap_or_else(|said| panic!("{verb:?} stopped answering: {said}"));
            if holds(&answer) || Instant::now() >= deadline {
                return answer;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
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
        let _ = self.client.kill();
        let _ = self.client.wait();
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
