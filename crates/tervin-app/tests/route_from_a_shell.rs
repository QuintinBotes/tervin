//! `tervin route` from a shell, driven through the real binary (spec 002, SC-003).
//!
//! The agents are fake `claude` and `codex` scripts on a temporary `PATH` that write their argv,
//! one element per line after a count, and their working directory to a log: the real agent CLIs
//! are never run here. `HOME` is a temporary directory, so `agents.toml`, the workspace database
//! and the board are this test's own.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tervin_app::cli;

const AGENTS: &str = r#"default_profile = "claude"

[[profile]]
id = "claude"
name = "Claude Code"
runtime_id = "claude-code"
binary = "claude"

[[profile]]
id = "codex"
name = "Codex"
runtime_id = "codex"
binary = "codex"

[[profile]]
id = "muse"
name = "Muse"
runtime_id = "muse"
binary = "tervin-route-absent-muse"

[[routing.rule]]
id = "debugging"
keywords = ["failing", "bug"]
agent = "codex"

[[routing.rule]]
id = "docs"
categories = ["docs"]
agent = "claude-code"
"#;

/// A fake agent: records its argv and directory, or, with `TERVIN_FAKE_MODE=trap`, says it is
/// ready and waits for an interrupt, records it, and dies of it. With `TERVIN_FAKE_MODE=fd` it
/// records what it can read from descriptor `TERVIN_FAKE_FD`, or that it could read nothing.
const FAKE: &str = r#"#!/bin/sh
log="$TERVIN_FAKE_LOG"
if [ "$TERVIN_FAKE_MODE" = fd ]; then
  if read -r line 2>/dev/null <&"$TERVIN_FAKE_FD"; then echo "open $line" > "$log"; else echo closed > "$log"; fi
  exit 0
fi
if [ "$TERVIN_FAKE_MODE" = say ]; then
  sleep 0.2; echo AGENT-SAYS >&2
fi
if [ "$TERVIN_FAKE_MODE" = term ]; then
  kill -TERM $$
fi
if [ "$TERVIN_FAKE_MODE" = trap ]; then
  trap 'echo INT >> "$log"; trap - INT; kill -INT $$' INT
  echo ready >> "$log"
  while :; do sleep 0.1; done
fi
{ echo "$(basename "$0")"; echo "$#"; for a in "$@"; do echo "$a"; done; pwd -P; } > "$log"
"#;

struct Shell {
    home: tempfile::TempDir,
    bin: PathBuf,
    work: tempfile::TempDir,
}

impl Shell {
    fn new() -> Self {
        let home = tempfile::tempdir().unwrap();
        let config = home.path().join("Library/Application Support/tervin");
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(config.join("agents.toml"), AGENTS).unwrap();
        let bin = home.path().join("bin");
        std::fs::create_dir_all(&bin).unwrap();
        for name in ["claude", "codex"] {
            let path = bin.join(name);
            std::fs::write(&path, FAKE).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        Self {
            home,
            bin,
            work: tempfile::tempdir().unwrap(),
        }
    }

    fn board(&self) -> PathBuf {
        self.home
            .path()
            .join("Library/Application Support/tervin/board.sqlite3")
    }

    /// The board the app would have made, so a run has somewhere to record.
    fn with_board(self) -> Self {
        drop(tervin_work::Store::open(&self.board()).unwrap());
        self
    }

    fn routes(&self) -> Vec<tervin_work::RouteRecord> {
        tervin_work::Store::open_current(&self.board())
            .unwrap()
            .routes()
            .unwrap()
    }

    fn log(&self) -> PathBuf {
        self.home.path().join("fake.log")
    }

    fn work(&self) -> PathBuf {
        self.work.path().canonicalize().unwrap()
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_tervin"));
        command
            .args(args)
            .current_dir(self.work.path())
            .env_clear()
            .env("HOME", self.home.path())
            .env("PATH", format!("{}:/usr/bin:/bin", self.bin.display()))
            .env("SHELL", "/bin/sh")
            .env("TERVIN_FAKE_LOG", self.log())
            .stdin(Stdio::null());
        command
    }

    fn run(&self, args: &[&str]) -> (i32, String, String) {
        self.run_with(args, &[])
    }

    fn run_with(&self, args: &[&str], env: &[(&str, &str)]) -> (i32, String, String) {
        let mut command = self.command(args);
        command.envs(env.iter().copied());
        let out = command.output().unwrap();
        (
            out.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&out.stdout).into_owned(),
            String::from_utf8_lossy(&out.stderr).into_owned(),
        )
    }

    /// The fake's record: its name, its argument count, each argument, its directory.
    fn launched(&self) -> Option<Vec<String>> {
        std::fs::read_to_string(self.log())
            .ok()
            .map(|text| text.lines().map(str::to_string).collect())
    }

    fn git(&self, args: &[&str]) {
        let status = Command::new("git")
            .args(args)
            .current_dir(self.work.path())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_AUTHOR_NAME", "t")
            .env("GIT_AUTHOR_EMAIL", "t@example.invalid")
            .env("GIT_COMMITTER_NAME", "t")
            .env("GIT_COMMITTER_EMAIL", "t@example.invalid")
            .output()
            .unwrap()
            .status;
        assert!(status.success(), "git {args:?}");
    }
}

fn git_present() -> bool {
    Command::new("git").arg("--version").output().is_ok()
}

#[test]
fn an_empty_or_blank_task_exits_usage_and_launches_nothing() {
    let shell = Shell::new();
    for verb in [cli::VERB_ROUTE_PREVIEW, cli::VERB_ROUTE_RUN] {
        for task in ["", "   "] {
            let (code, _, stderr) = shell.run(&["route", verb, task]);
            assert_eq!(code, cli::EXIT_USAGE, "{verb} {task:?}: {stderr}");
            assert!(stderr.contains("no task"), "{stderr}");
        }
        let (code, ..) = shell.run(&["route", verb]);
        assert_eq!(code, cli::EXIT_USAGE);
    }
    assert_eq!(shell.launched(), None);
}

#[test]
fn a_preview_prints_the_agent_rule_directory_binary_and_warnings_and_starts_nothing() {
    if !git_present() {
        return;
    }
    let shell = Shell::new();
    shell.git(&["init", "-q"]);
    let (code, stdout, stderr) = shell.run(&["route", "preview", "Fix the failing auth tests"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert!(
        stdout.contains("agent      Codex (codex, profile codex)"),
        "{stdout}"
    );
    assert!(
        stdout.contains("why        `Codex`, by rule `debugging` (keyword \"failing\")."),
        "{stdout}"
    );
    assert!(
        stdout.contains(&format!("directory  {}", shell.work().display())),
        "{stdout}"
    );
    assert!(
        stdout.contains(&format!("binary     {}", shell.bin.join("codex").display())),
        "{stdout}"
    );
    assert!(
        !stdout.contains("warning"),
        "a clean repository warns of nothing: {stdout}"
    );
    assert_eq!(shell.launched(), None, "a preview starts nothing");
}

#[test]
fn a_preview_of_an_agent_not_on_the_path_does_not_start_the_login_shell() {
    let shell = Shell::new();
    let mark = shell.home.path().join("login-shell-ran");
    let login = shell.bin.join("marking-shell");
    std::fs::write(
        &login,
        format!("#!/bin/sh\necho ran > '{}'\n", mark.display()),
    )
    .unwrap();
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&login, std::fs::Permissions::from_mode(0o755)).unwrap();
    let run = |verb: &str| {
        shell
            .command(&["route", verb, "--agent", "muse", "Fix the failing tests"])
            .env("SHELL", &login)
            .output()
            .unwrap()
    };

    let preview = run("preview");
    assert_eq!(preview.status.code(), Some(cli::EXIT_FAILED));
    let said = String::from_utf8_lossy(&preview.stdout);
    assert!(
        said.contains("cannot tell whether it is installed"),
        "{said}"
    );
    assert!(!mark.exists(), "a preview started the login shell");

    // The control: the same lookup on the way to a start does ask it.
    run("run");
    assert!(
        mark.exists(),
        "this $SHELL is not the login shell Tervin asks"
    );
}

#[test]
fn a_dirty_tree_is_named_with_its_count_of_changed_files() {
    if !git_present() {
        return;
    }
    let shell = Shell::new();
    shell.git(&["init", "-q"]);
    for name in ["a", "b", "c"] {
        std::fs::write(shell.work.path().join(name), "one").unwrap();
    }
    shell.git(&["add", "."]);
    shell.git(&["commit", "-qm", "one"]);
    std::fs::write(shell.work.path().join("a"), "two").unwrap();
    std::fs::write(shell.work.path().join("b"), "two").unwrap();
    // Untracked alone is not a change to the tree a launch starts from.
    std::fs::write(shell.work.path().join("new"), "untracked").unwrap();
    let (_, stdout, _) = shell.run(&["route", "preview", "Implement pagination"]);
    assert!(
        stdout.contains("warning    2 changed files in the working tree"),
        "{stdout}"
    );
}

#[test]
fn outside_a_repository_the_warning_says_not_a_git_repository_and_the_route_still_prints() {
    let shell = Shell::new();
    let (code, stdout, stderr) = shell.run(&["route", "preview", "Implement pagination"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert!(
        stdout.contains("why        `Claude Code`, the default: no rule applied."),
        "{stdout}"
    );
    assert!(
        stdout.contains("warning    not a Git repository"),
        "{stdout}"
    );
}

#[test]
fn an_explicit_agent_that_is_not_on_either_path_exits_failed_with_its_located_sentence() {
    let shell = Shell::new();
    let (code, _, stderr) =
        shell.run(&["route", "run", "--agent", "muse", "Fix the failing tests"]);
    assert_eq!(code, cli::EXIT_FAILED, "{stderr}");
    // NotInstalled or Unproven, whichever the login shell answered: either is that binary's
    // own sentence, and neither is another agent started in its place.
    assert!(stderr.contains("`tervin-route-absent-muse`"), "{stderr}");
    assert_eq!(shell.launched(), None, "nothing else was started");
    let (code, _, stderr) = shell.run(&["route", "preview", "--agent", "gemini-acp", "x"]);
    assert_eq!(code, cli::EXIT_FAILED);
    assert!(
        stderr.contains("no profile in agents.toml runs `gemini-acp`"),
        "{stderr}"
    );
}

#[test]
fn run_hands_the_task_to_claude_as_one_argv_element_and_never_through_a_shell() {
    let shell = Shell::new();
    let task = "Implement pagination; echo pwned $(id) > /tmp/x";
    let (code, _, stderr) = shell.run(&["route", "run", task]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let launched = shell.launched().expect("claude was started");
    assert_eq!(launched[0], "claude");
    assert_eq!(launched[1], "1", "the task is one argument: {launched:?}");
    assert_eq!(
        launched[2], task,
        "the task arrives byte for byte, unexpanded"
    );
    assert_eq!(launched[3], shell.work().display().to_string());
    assert!(
        stderr.contains("`Claude Code`, the default: no rule applied."),
        "the route is said before the agent starts: {stderr}"
    );
}

#[test]
fn run_hands_the_task_to_codex_in_its_documented_form() {
    let shell = Shell::new();
    let (code, _, stderr) = shell.run(&["route", "run", "Fix the failing auth tests"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let launched = shell.launched().expect("codex was started");
    assert_eq!(launched[..3], ["codex", "1", "Fix the failing auth tests"]);
}

#[test]
fn a_category_override_routes_by_category() {
    let shell = Shell::new();
    let (_, stdout, _) = shell.run(&[
        "route",
        "preview",
        "--category",
        "docs",
        "Write the pagination guide",
    ]);
    assert!(
        stdout.contains("`Claude Code`, by rule `docs` (category \"docs\")."),
        "{stdout}"
    );
    let (_, stdout, _) = shell.run(&[
        "route",
        "preview",
        "--agent",
        "claude-code",
        "Fix the failing tests",
    ]);
    assert!(
        stdout.contains("`Claude Code`, your choice. Rule `debugging` would have picked `Codex`."),
        "{stdout}"
    );
}

#[test]
fn a_task_beginning_with_a_dash_is_refused_rather_than_read_as_an_option() {
    let shell = Shell::new();
    let (code, _, stderr) = shell.run(&["route", "run", "-p hello"]);
    assert_eq!(code, cli::EXIT_USAGE, "{stderr}");
    assert_eq!(shell.launched(), None);
}

#[test]
fn ctrl_c_reaches_the_child_and_tervin_waits_for_it() {
    use std::os::unix::process::CommandExt;
    let shell = Shell::new();
    let mut child = shell
        .command(&["route", "run", "Fix the failing auth tests"])
        .env("TERVIN_FAKE_MODE", "trap")
        .process_group(0)
        .spawn()
        .unwrap();
    let ready = |log: &Path| std::fs::read_to_string(log).is_ok_and(|t| t.contains("ready"));
    let started = std::time::Instant::now();
    while !ready(&shell.log()) {
        assert!(started.elapsed().as_secs() < 20, "the fake never started");
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    // What a terminal does on Ctrl-C: SIGINT to the whole foreground group.
    // SAFETY: a signal to a process group this test created and still owns.
    let sent = unsafe { libc::kill(-(child.id() as i32), libc::SIGINT) };
    assert_eq!(sent, 0);
    let status = child.wait().unwrap();
    assert_eq!(
        status.code(),
        Some(128 + libc::SIGINT),
        "tervin outlived the interrupt and reported the agent's signal: {status:?}"
    );
    let log = std::fs::read_to_string(shell.log()).unwrap();
    assert!(
        log.contains("INT"),
        "the agent received the interrupt: {log}"
    );
}

#[test]
fn a_descriptor_tervin_inherited_without_close_on_exec_does_not_reach_the_agent_it_starts() {
    use std::os::fd::AsRawFd;
    use std::os::unix::process::CommandExt;
    let shell = Shell::new();
    let marker = shell.home.path().join("inherited");
    std::fs::write(&marker, "left-open-by-a-launcher\n").unwrap();
    // std opens it close-on-exec; the `pre_exec` below clears that in the child only, so the
    // process it execs holds it the way a launcher leaves fd 3 open. Opened once per run: two
    // runs reading one descriptor share its offset, and the second would read end-of-file.
    let inheritable = |command: &mut Command, fd: std::os::fd::RawFd| {
        // SAFETY: `fcntl` is async-signal-safe, and this one only clears a flag on a descriptor
        // this test owns.
        unsafe {
            command.pre_exec(move || match libc::fcntl(fd, libc::F_SETFD, 0) {
                -1 => Err(std::io::Error::last_os_error()),
                _ => Ok(()),
            });
        }
    };

    // The control: a program started straight from here does read it, so the setup works and
    // anything the agent cannot read below is Tervin's doing.
    let control = std::fs::File::open(&marker).unwrap();
    let mut direct = Command::new(shell.bin.join("claude"));
    direct
        .env_clear()
        .env("TERVIN_FAKE_MODE", "fd")
        .env("TERVIN_FAKE_FD", control.as_raw_fd().to_string())
        .env("TERVIN_FAKE_LOG", shell.log());
    inheritable(&mut direct, control.as_raw_fd());
    assert!(direct.status().unwrap().success());
    assert_eq!(
        shell.launched(),
        Some(vec!["open left-open-by-a-launcher".to_string()])
    );

    let file = std::fs::File::open(&marker).unwrap();
    let fd = file.as_raw_fd();
    let mut routed = shell.command(&["route", "run", "Write the pagination guide"]);
    routed
        .env("TERVIN_FAKE_MODE", "fd")
        .env("TERVIN_FAKE_FD", fd.to_string());
    inheritable(&mut routed, fd);
    let out = routed.output().unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    assert_eq!(
        shell.launched(),
        Some(vec!["closed".to_string()]),
        "the agent Tervin started could read descriptor {fd}, which Tervin inherited"
    );
    drop((control, file));
}

#[test]
fn a_repository_routing_file_decides_nothing_from_a_shell() {
    // `.tervin/routing.toml` is deferred with its review's open findings (plan.md, "After round
    // 3"); until it is built, a file a clone brought must not pick an agent here.
    let shell = Shell::new();
    let tervin = shell.work.path().join(".tervin");
    std::fs::create_dir_all(&tervin).unwrap();
    std::fs::write(
        tervin.join("routing.toml"),
        "[[rule]]\nid = \"pages\"\nkeywords = [\"pagination\"]\nagent = \"codex\"\n",
    )
    .unwrap();
    let (_, stdout, _) = shell.run(&["route", "preview", "Implement pagination"]);
    assert!(
        stdout.contains("`Claude Code`, the default: no rule applied."),
        "{stdout}"
    );
}

// Spec 002 US4 from a shell: each run is a route row with its exit, and history, show, rate
// and delete read and write the board file directly, with no running Tervin.

#[test]
fn a_run_from_the_shell_records_source_shell_its_exit_and_its_signal() {
    let shell = Shell::new().with_board();
    let (code, _, stderr) = shell.run(&["route", "run", "Fix the failing auth tests"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let routes = shell.routes();
    assert_eq!(routes.len(), 1, "{stderr}");
    let row = &routes[0];
    assert_eq!(row.source, tervin_work::RouteSource::Shell);
    assert_eq!(row.runtime_id, "codex");
    assert_eq!(row.profile_id, "codex");
    assert_eq!(row.rule, "rule:debugging");
    assert_eq!(row.cwd, shell.work().display().to_string());
    assert_eq!(row.thread_id, None);
    assert_eq!(row.exit_code, Some(0));
    assert_eq!(row.signal, None);
    assert!(row.ended_at.is_some());

    let (code, _, stderr) = shell.run_with(
        &["route", "run", "Fix the failing auth tests"],
        &[("TERVIN_FAKE_MODE", "term")],
    );
    assert_eq!(code, 128 + libc::SIGTERM, "{stderr}");
    let routes = shell.routes();
    assert_eq!(routes.len(), 2);
    let killed = routes
        .iter()
        .find(|r| r.signal.is_some())
        .expect("the killed run");
    assert_eq!(killed.signal, Some(libc::SIGTERM));
    assert_eq!(killed.exit_code, None);
}

#[test]
fn a_run_with_no_board_still_starts_and_says_the_route_was_not_recorded() {
    let shell = Shell::new();
    let (code, _, stderr) = shell.run(&["route", "run", "Fix the failing auth tests"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert!(shell.launched().is_some(), "the agent was not started");
    assert!(stderr.contains("the route was not recorded"), "{stderr}");
    assert!(!shell.board().exists(), "a board was created from a shell");
    let (code, _, stderr) = shell.run(&["route", "history"]);
    assert_eq!(code, cli::EXIT_FAILED, "{stderr}");
    assert!(!shell.board().exists(), "a board was created from a shell");
}

#[test]
fn a_route_that_cannot_be_written_is_said_after_the_agent_and_not_over_it() {
    let shell = Shell::new().with_board();
    let db = rusqlite::Connection::open(shell.board()).unwrap();
    db.execute_batch(
        "CREATE TRIGGER refuse BEFORE INSERT ON routes BEGIN SELECT RAISE(FAIL, 'refused'); END;",
    )
    .unwrap();
    drop(db);
    let (code, _, stderr) = shell.run_with(
        &["route", "run", "Fix the failing auth tests"],
        &[("TERVIN_FAKE_MODE", "say")],
    );
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let agent = stderr.find("AGENT-SAYS").expect(&stderr);
    let said = stderr.find("the route was not recorded").expect(&stderr);
    assert!(agent < said, "said over the agent's screen: {stderr}");
}

#[test]
fn history_clear_without_yes_asks_and_deletes_nothing() {
    let shell = Shell::new().with_board();
    shell.run(&["route", "run", "Fix the failing auth tests"]);
    shell.run(&["route", "run", "Implement pagination"]);
    let (code, stdout, _) = shell.run(&["route", "history"]);
    assert_eq!(code, cli::EXIT_OK);
    for row in shell.routes() {
        assert!(stdout.contains(&row.id), "{stdout}");
    }
    assert!(
        !stdout.contains("pagination"),
        "a word of the task was kept: {stdout}"
    );
    let (code, _, stderr) = shell.run(&["route", "history", "--clear"]);
    assert_eq!(code, cli::EXIT_FAILED, "{stderr}");
    assert!(stderr.contains("--yes"), "{stderr}");
    assert_eq!(shell.routes().len(), 2, "deleted without --yes");
    let (code, _, stderr) = shell.run(&["route", "history", "--clear", "--yes"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert!(shell.routes().is_empty());
}

#[test]
fn show_says_exit_not_observed_when_none_was() {
    let shell = Shell::new().with_board();
    let store = tervin_work::Store::open_current(&shell.board()).unwrap();
    let id = tervin_work::mint_id("route");
    store
        .record_route(&tervin_work::RouteRecord {
            id: id.clone(),
            project_root: "/proj".into(),
            source: tervin_work::RouteSource::Window,
            thread_id: Some("thread-1".into()),
            task_id: None,
            runtime_id: "codex".into(),
            profile_id: "codex".into(),
            rule: "default".into(),
            overridden_rule: None,
            cwd: "/proj".into(),
            dirty_at_start: None,
            started_at: tervin_core::now(),
            ended_at: None,
            exit_code: None,
            signal: None,
            rating: None,
            rated_at: None,
        })
        .unwrap();
    drop(store);
    let (code, stdout, stderr) = shell.run(&["route", "show", &id]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert!(stdout.contains("exit not observed"), "{stdout}");
    assert!(stdout.contains("codex"), "{stdout}");
    let (code, _, _) = shell.run(&["route", "show", "route-none"]);
    assert_eq!(code, cli::EXIT_FAILED);
}

#[test]
fn a_directory_with_a_tab_or_newline_in_its_name_stays_one_history_line_of_eight_fields() {
    let shell = Shell::new().with_board();
    let store = tervin_work::Store::open_current(&shell.board()).unwrap();
    store
        .record_route(&tervin_work::RouteRecord {
            id: "route-odd".into(),
            project_root: "/proj".into(),
            source: tervin_work::RouteSource::Shell,
            thread_id: None,
            task_id: None,
            runtime_id: "codex".into(),
            profile_id: "codex".into(),
            rule: "default".into(),
            overridden_rule: None,
            cwd: "/proj/a\tb\nc\u{1b}[31m".into(),
            dirty_at_start: None,
            started_at: tervin_core::now(),
            ended_at: None,
            exit_code: None,
            signal: None,
            rating: None,
            rated_at: None,
        })
        .unwrap();
    drop(store);
    let (code, stdout, stderr) = shell.run(&["route", "history"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let lines: Vec<&str> = stdout.lines().collect();
    assert_eq!(lines.len(), 1, "{stdout:?}");
    assert_eq!(lines[0].split('\t').count(), 8, "{stdout:?}");
    assert!(!stdout.contains('\u{1b}'), "{stdout:?}");
    let (_, stdout, _) = shell.run(&["route", "show", "route-odd"]);
    assert!(!stdout.contains('\u{1b}'), "{stdout:?}");
}

#[test]
fn rate_from_the_shell_changes_only_that_row() {
    let shell = Shell::new().with_board();
    shell.run(&["route", "run", "Fix the failing auth tests"]);
    shell.run(&["route", "run", "Implement pagination"]);
    let agents = shell
        .home
        .path()
        .join("Library/Application Support/tervin/agents.toml");
    let before = std::fs::read(&agents).unwrap();
    let routes = shell.routes();
    let (code, _, stderr) = shell.run(&["route", "rate", &routes[0].id, "wrong-agent"]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    let after = shell.routes();
    let rated = after.iter().find(|r| r.id == routes[0].id).unwrap();
    assert_eq!(rated.rating, Some(tervin_work::RouteRating::WrongAgent));
    let other = after.iter().find(|r| r.id == routes[1].id).unwrap();
    assert_eq!(other, &routes[1]);
    assert_eq!(
        std::fs::read(&agents).unwrap(),
        before,
        "a rating changed agents.toml"
    );
    let (code, _, _) = shell.run(&["route", "rate", &routes[0].id, "better"]);
    assert_eq!(code, cli::EXIT_USAGE);
    let (code, _, _) = shell.run(&["route", "rate", "route-none", "good"]);
    assert_eq!(code, cli::EXIT_FAILED);
    let (code, _, stderr) = shell.run(&["route", "delete", &routes[1].id]);
    assert_eq!(code, cli::EXIT_OK, "{stderr}");
    assert_eq!(shell.routes().len(), 1);
}
