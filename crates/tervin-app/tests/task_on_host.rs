//! A Task on a host the person brings (spec 045), against a real `sshd` on loopback.
//!
//! The far side is this machine wearing the fixture's port, so the host's `tmux` and `git`
//! are this machine's, and a path made here is the same path on the "host". The person's
//! own `~/.ssh` is never read or written: [`Host::start`] puts a config in a temporary
//! `HOME` that includes the fixture's stanza, and every `ssh` a test runs is given it.

// Not every test uses every field of the fixture, and a test crate warns on anything unused.
#![allow(dead_code)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchOptions};
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::remote::{self, HostDraft, Ssh};
use tervin_app::work::{create_task, preview_launch, LaunchDraft, PreparedLaunch, TaskDraft};
use tervin_core::TaskId;

/// What the host is given besides the repository.
#[derive(Clone, Copy)]
pub struct Options {
    /// `tmux` on the `PATH` a non-interactive `ssh` command sees there.
    pub tmux: bool,
    /// Record every command line and its standard input as they reach the host's shell.
    pub record: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            tmux: true,
            record: false,
        }
    }
}

/// The stand-in agent CLI on the host: it says where it started and what it was given,
/// echoes each line typed into its pane, and exits with status 5 on `quit`.
const FAKE_AGENT: &str = "#!/bin/sh\n\
    echo \"agent started in $PWD\"\n\
    for a in \"$@\"; do echo \"arg: $a\"; done\n\
    while IFS= read -r line; do\n\
    echo \"echo: $line\"\n\
    [ \"$line\" = quit ] && exit 5\n\
    done\n";

/// A fixture host with a repository on it, or the reason this machine cannot stand one up.
pub struct Host {
    pub sshd: SshdFixture,
    /// The temporary `HOME` holding `.ssh/config`.
    pub home: tempfile::TempDir,
    /// The repository on the host, a clone of [`Host::origin`].
    pub repo: PathBuf,
    /// A bare repository both sides can fetch from.
    pub origin: PathBuf,
    pub tmux: PathBuf,
    pub git: PathBuf,
    /// The commit `main` points at in both.
    pub head: String,
    /// This machine's project: a clone of [`Host::origin`], where Tervin previews from.
    pub local: PathBuf,
    /// Where the host's tmux keeps its socket (`TMUX_TMPDIR`), so no test touches the
    /// person's own tmux server.
    pub tmux_tmpdir: PathBuf,
    /// Where the host's shell recorded what reached it, when [`Options::record`].
    pub recorded: Option<PathBuf>,
    _work: tempfile::TempDir,
}

impl Host {
    pub const ALIAS: &'static str = ALIAS;

    /// Stand the host up, or name what is absent so the caller can return early.
    pub fn start() -> Result<Self, String> {
        Self::start_with(Options::default())
    }

    pub fn start_with(options: Options) -> Result<Self, String> {
        let found = |name: &str| {
            tervin_core::binaries::locate(name)
                .path()
                .map(Path::to_path_buf)
                .ok_or_else(|| format!("no {name} on this machine"))
        };
        let tmux = found("tmux")?;
        let git = found("git")?;
        let work = tempfile::tempdir().map_err(|e| e.to_string())?;
        let work_path = work.path().canonicalize().map_err(|e| e.to_string())?;
        let bin = work_path.join("bin");
        std::fs::create_dir(&bin).map_err(|e| e.to_string())?;
        let agent = bin.join("fake-agent");
        std::fs::write(&agent, FAKE_AGENT).map_err(|e| e.to_string())?;
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&agent, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| e.to_string())?;
        let tmux_tmpdir = work_path.join("tmux");
        std::fs::create_dir(&tmux_tmpdir).map_err(|e| e.to_string())?;
        let mut path = vec![bin.display().to_string()];
        if options.tmux {
            path.push(tmux.parent().unwrap().display().to_string());
        }
        path.push(git.parent().unwrap().display().to_string());
        path.push("/usr/bin:/bin:/usr/sbin:/sbin".into());
        let mut extra = format!(
            "SetEnv PATH={} TMUX_TMPDIR={}\n",
            path.join(":"),
            tmux_tmpdir.display()
        );
        let recorded = options.record.then(|| work_path.join("recorded"));
        if let Some(dir) = &recorded {
            std::fs::create_dir(dir).map_err(|e| e.to_string())?;
            let script = work_path.join("record.sh");
            std::fs::write(
                &script,
                format!(
                    "#!/bin/sh\n\
                     printf '%s' \"$SSH_ORIGINAL_COMMAND\" > '{dir}'/$$.cmd\n\
                     tee '{dir}'/$$.stdin | /bin/sh -c \"$SSH_ORIGINAL_COMMAND\"\n",
                    dir = dir.display()
                ),
            )
            .map_err(|e| e.to_string())?;
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755))
                .map_err(|e| e.to_string())?;
            extra.push_str(&format!("ForceCommand {}\n", script.display()));
        }
        let sshd = SshdFixture::start_with(&extra)?;

        let home = tempfile::tempdir().map_err(|e| e.to_string())?;
        let ssh_dir = home.path().join(".ssh");
        std::fs::create_dir(&ssh_dir).map_err(|e| e.to_string())?;
        std::fs::write(
            ssh_dir.join("config"),
            format!("Include \"{}\"\n", sshd.client_config().display()),
        )
        .map_err(|e| e.to_string())?;

        let origin = work_path.join("origin.git");
        let repo = work_path.join("host-repo");
        let local = work_path.join("local");
        let run = |args: &[&str], dir: &Path| -> Result<String, String> {
            let out = Command::new(&git)
                .args(args)
                .current_dir(dir)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(format!(
                    "git {args:?}: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
            Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
        };
        run(
            &["init", "-q", "--bare", "-b", "main", "origin.git"],
            work.path(),
        )?;
        run(&["clone", "-q", "origin.git", "host-repo"], work.path())?;
        run(
            &[
                "-c",
                "user.name=Fixture",
                "-c",
                "user.email=fixture@example.invalid",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "first",
            ],
            &repo,
        )?;
        run(&["push", "-q", "origin", "HEAD:main"], &repo)?;
        let head = run(&["rev-parse", "HEAD"], &repo)?;
        run(&["clone", "-q", "origin.git", "local"], &work_path)?;

        Ok(Self {
            sshd,
            home,
            repo,
            origin,
            tmux,
            git,
            head,
            local,
            tmux_tmpdir,
            recorded,
            _work: work,
        })
    }

    /// The host's tmux, asked directly on its own server and not through Tervin.
    pub fn tmux(&self, args: &[&str]) -> std::process::Output {
        Command::new(&self.tmux)
            .env("TMUX_TMPDIR", &self.tmux_tmpdir)
            .env_remove("TMUX")
            .args(args)
            .output()
            .unwrap()
    }

    /// git in `dir`, with neither the person's config nor the machine's.
    pub fn git_in(&self, dir: &Path, args: &[&str]) -> String {
        let out = Command::new(&self.git)
            .args(args)
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    }

    /// The ssh a launch is given: the temporary `HOME`'s config, never the person's.
    pub fn conn(&self) -> Ssh {
        Ssh {
            config: Some(self.home.path().join(".ssh/config")),
        }
    }

    /// Each (command line, standard input) that reached the host's shell, oldest first.
    pub fn recorded(&self) -> Vec<(String, String)> {
        let dir = self.recorded.as_ref().expect("a recording host");
        let mut runs: Vec<(u64, String, String)> = std::fs::read_dir(dir)
            .unwrap()
            .filter_map(|e| {
                let path = e.ok()?.path();
                (path.extension()? == "cmd").then_some(path)
            })
            .map(|cmd| {
                let pid = cmd.file_stem().unwrap().to_str().unwrap().parse().unwrap();
                let stdin =
                    std::fs::read_to_string(cmd.with_extension("stdin")).unwrap_or_default();
                (pid, std::fs::read_to_string(&cmd).unwrap(), stdin)
            })
            .collect();
        runs.sort();
        runs.into_iter().map(|(_, c, s)| (c, s)).collect()
    }

    /// Wait until the host's pane for `session` shows `text`, or panic with what it shows.
    pub fn pane_shows(&self, session: &str, text: &str) -> String {
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            let out = self.tmux(&["capture-pane", "-p", "-J", "-t", &format!("={session}:")]);
            let shown = String::from_utf8_lossy(&out.stdout).to_string();
            if shown.contains(text) {
                return shown;
            }
            assert!(
                Instant::now() < deadline,
                "{text:?} never appeared in {session}: {shown}{}",
                String::from_utf8_lossy(&out.stderr)
            );
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    /// A Task on this host's board, in [`Host::local`], ready to preview on the host.
    pub fn board(&self) -> Board {
        let board = Board {
            board: tervin_work::Store::open_in_memory().unwrap(),
            ledger: block_engine::Store::open_in_memory().unwrap(),
            task: TaskId::from_external(""),
            args: Vec::new(),
        };
        let task = create_task(
            &board.board,
            self.local.to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Work on a host".into(),
                body: "Do the work over there.".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        Board {
            task: task.id,
            ..board
        }
    }

    /// The launch preview for `board`'s Task on this host, as the modal would ask for it.
    pub fn preview(&self, board: &Board) -> Result<PreparedLaunch, String> {
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "fixture", "name": "Fixture", "runtime_id": "fixture",
            "binary": "fake-agent", "args": board.args, "model": "fixture-model",
        }))
        .unwrap();
        let options = HashMap::from([(
            "fixture".to_string(),
            LaunchOptions {
                observed_termination: tervin_core::CapabilityLevel::Supported,
                models: vec![LaunchChoice::new("fixture-model", "Fixture model")],
                ..Default::default()
            },
        )]);
        preview_launch(
            &board.board,
            &git_service::GitService::new(),
            &self.local,
            &self.local.join("trees"),
            &[profile],
            &options,
            &LaunchDraft {
                task_id: board.task.to_string(),
                profile_id: Some("fixture".into()),
                host: Some(HostDraft {
                    alias: ALIAS.into(),
                    repo: self.repo.display().to_string(),
                }),
                ..Default::default()
            },
            &Default::default(),
        )
        .map_err(|e| e.message)
    }

    /// `ssh` as the product runs it, pointed at the temporary `HOME`'s config.
    pub fn ssh(&self) -> Command {
        let mut ssh = Command::new("ssh");
        ssh.env("HOME", self.home.path())
            .arg("-F")
            .arg(self.home.path().join(".ssh/config"));
        ssh
    }
}

impl Drop for Host {
    fn drop(&mut self) {
        // The host's tmux server outlives every ssh connection by design; this one is the
        // test's, on its own socket, and goes with it.
        let _ = self.tmux(&["kill-server"]);
    }
}

/// A board and a ledger of the test's own, with one Task on them.
pub struct Board {
    pub board: tervin_work::Store,
    pub ledger: block_engine::Store,
    pub task: TaskId,
    /// The profile's own arguments for the agent on the host.
    pub args: Vec<String>,
}

macro_rules! host_or_return {
    ($options:expr) => {
        match Host::start_with($options) {
            Ok(host) => host,
            Err(why) => {
                eprintln!("skipped: {why}");
                return;
            }
        }
    };
}

/// Launch `board`'s Task on `host` from a fresh preview.
fn launch(host: &Host, board: &Board) -> Result<tervin_work::Task, String> {
    let prepared = host.preview(board)?;
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn()).map_err(|e| e.message)
}

#[test]
fn a_task_launched_on_a_host_runs_in_a_worktree_there_and_not_here() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &[]);
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.clone().expect("a host preview");
    let task = remote::launch(&board.board, &board.ledger, &prepared, &host.conn()).unwrap();

    assert_eq!(task.status, tervin_work::status::TaskStatus::InProgress);
    let run = board
        .board
        .remote_run(&task.id)
        .unwrap()
        .expect("a remote run");
    assert_eq!(run.alias, ALIAS);
    assert_eq!(run.repo, host.repo.display().to_string());
    assert_eq!(run.worktree, shown.worktree);
    assert_eq!(run.session, shown.session);
    assert!(run.host_key_fingerprint.is_some(), "{run:?}");
    assert!(run.last_seen_at.is_some(), "{run:?}");

    // There: a worktree at the pinned commit, and the agent in a pane of the host's tmux.
    let worktree = Path::new(&run.worktree);
    assert_eq!(
        host.git_in(worktree, &["rev-parse", "HEAD"]),
        prepared.view.base_sha
    );
    assert_eq!(
        host.git_in(worktree, &["rev-parse", "--abbrev-ref", "HEAD"]),
        prepared.view.branch
    );
    let shown_in_pane = host.pane_shows(&run.session, "agent started in");
    assert!(shown_in_pane.contains(&run.worktree), "{shown_in_pane}");
    // The prompt reaches the agent as its last argument.
    assert!(shown_in_pane.contains("Work on a host"), "{shown_in_pane}");
    let remain = host.tmux(&[
        "show-options",
        "-w",
        "-v",
        "-t",
        &format!("={}:", run.session),
        "remain-on-exit",
    ]);
    assert_eq!(String::from_utf8_lossy(&remain.stdout).trim(), "on");

    // Not here: no checkout under this machine's worktrees, and the local Task names none.
    assert!(!host.local.join("trees").exists());
    assert_eq!(task.worktree.as_deref().unwrap_or(""), "");
}

#[test]
fn a_launch_is_refused_when_the_pinned_commit_is_not_on_the_host() {
    let host = host_or_return!(Options::default());
    // A commit made here and never pushed.
    host.git_in(
        &host.local,
        &[
            "-c",
            "user.name=F",
            "-c",
            "user.email=f@example.invalid",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "here only",
        ],
    );
    // So the base is this branch's own tip and not what it last fetched from origin.
    host.git_in(&host.local, &["branch", "--unset-upstream", "main"]);
    let refs_before = host.git_in(&host.origin, &["for-each-ref"]);
    let board = board_with(&host, &[]);
    let refused = launch(&host, &board).unwrap_err();
    assert!(
        refused.contains(&format!(
            "that commit is not on {ALIAS}; push the branch or fetch it there"
        )),
        "{refused}"
    );
    // Nothing was pushed for the person, and the Task holds no claim.
    assert_eq!(host.git_in(&host.origin, &["for-each-ref"]), refs_before);
    let task = board.board.task(&board.task).unwrap().unwrap();
    assert!(task.thread_id.is_none());
    assert!(board.board.remote_run(&board.task).unwrap().is_none());
}

#[test]
fn the_launch_preview_lists_every_byte_that_will_cross_to_the_host() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &[]);
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.expect("a host preview");
    assert_eq!(shown.alias, ALIAS);
    assert_eq!(shown.repo, host.repo.display().to_string());
    assert!(
        shown.worktree.starts_with(&shown.repo),
        "{}",
        shown.worktree
    );
    // The line the host's login shell reads, and the script its sh reads, are drawn whole.
    assert_eq!(shown.command_line, "'sh' '-s'");
    assert!(
        shown.stdin.contains(&prepared.view.prompt),
        "{}",
        shown.stdin
    );
    assert!(shown.stdin.contains(&prepared.view.base_sha));
    assert!(shown.stdin.contains("fake-agent"));
    assert!(
        shown.crosses.iter().any(|line| line.contains("prompt")),
        "{:?}",
        shown.crosses
    );
    // The body the Task holds crosses only as the prompt carries it.
    assert!(prepared.view.prompt.contains("Work on a host"));
}

#[test]
fn the_bytes_sent_to_the_host_equal_the_preview() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let board = board_with(&host, &[]);
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.clone().unwrap();
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn()).unwrap();
    assert_eq!(host.recorded(), vec![(shown.command_line, shown.stdin)]);
}

#[test]
fn no_host_is_contacted_before_the_press() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let board = board_with(&host, &[]);
    host.preview(&board).unwrap();
    host.preview(&board).unwrap();
    assert_eq!(host.recorded(), Vec::<(String, String)>::new());
    assert!(!host.sshd.log().contains("Accepted"), "{}", host.sshd.log());
}

#[test]
fn a_host_without_tmux_is_refused_naming_what_to_install() {
    let host = host_or_return!(Options {
        tmux: false,
        ..Options::default()
    });
    let board = board_with(&host, &[]);
    let refused = launch(&host, &board).unwrap_err();
    assert!(refused.contains("tmux"), "{refused}");
    assert!(refused.to_lowercase().contains("install"), "{refused}");
    assert!(!refused.contains("could not check"), "{refused}");
    // No fallback to a bare ssh child, and no worktree cut for a run that cannot be held.
    assert!(board.board.remote_run(&board.task).unwrap().is_none());
    assert!(!host.repo.join(".git/tervin-worktrees").exists());
}

#[test]
fn a_host_where_the_check_could_not_run_says_could_not_check_and_never_not_installed() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &[]);
    let prepared = host.preview(&board).unwrap();
    // The alias stops answering between the preview and the press.
    std::fs::write(
        host.home.path().join(".ssh/config"),
        format!(
            "Host {ALIAS}\n  HostName 127.0.0.1\n  Port 1\n  BatchMode yes\n  ConnectTimeout 3\n"
        ),
    )
    .unwrap();
    let refused = remote::launch(&board.board, &board.ledger, &prepared, &host.conn())
        .unwrap_err()
        .message;
    assert!(refused.contains("could not check"), "{refused}");
    assert!(!refused.contains("install"), "{refused}");
    assert!(!refused.contains("not installed"), "{refused}");
}

#[test]
fn a_launch_with_a_flag_that_disables_the_hosts_permission_prompts_is_refused() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    for flags in [
        &["--dangerously-skip-permissions"][..],
        &["--dangerously-bypass-approvals-and-sandbox"],
        &["--permission-mode", "bypassPermissions"],
        &["--permission-mode=bypassPermissions"],
        &["--yolo"],
    ] {
        let board = board_with(&host, flags);
        let prepared = host.preview(&board).unwrap();
        let unmet = prepared.view.launch_unmet.clone().unwrap_or_default();
        assert!(unmet.contains("permission prompts"), "{flags:?}: {unmet}");
        let refused = remote::launch(&board.board, &board.ledger, &prepared, &host.conn())
            .unwrap_err()
            .message;
        assert_eq!(refused, unmet);
    }
    assert_eq!(host.recorded(), Vec::<(String, String)>::new());
}

#[test]
fn a_remote_run_is_one_ledger_run_marked_not_gated_and_claims_no_decision() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &[]);
    launch(&host, &board).unwrap();
    let rows = board.ledger.all_runs().unwrap();
    assert_eq!(rows.len(), 1, "one Run for one launch");
    let run = &rows[0].run;
    assert_eq!(run.gate, block_engine::run::Gate::Observed);
    assert!(run.intent.contains(ALIAS), "{}", run.intent);
    assert!(run.intent.contains("not gated by Tervin"), "{}", run.intent);
    assert_eq!(run.task_id.as_ref(), Some(&board.task));
    assert!(matches!(
        board.ledger.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { .. }
    ));
}

fn board_with(host: &Host, args: &[&str]) -> Board {
    Board {
        args: args.iter().map(|a| a.to_string()).collect(),
        ..host.board()
    }
}
