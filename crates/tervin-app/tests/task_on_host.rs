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
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_runtime::profile::AgentProfile;
use agent_runtime::runtime::{LaunchChoice, LaunchOptions};
use session_manager::sshd_fixture::{SshdFixture, ALIAS};
use tervin_app::remote::{self, HostDraft, Ssh};
use tervin_app::work::{
    create_task, preview_launch, LaunchDraft, LaunchIsolation, LaunchPurpose, PreparedLaunch,
    TaskDraft,
};
use tervin_core::TaskId;

#[path = "support/other_tervin.rs"]
mod other_tervin;
use other_tervin::OtherTervin;

#[path = "support/host_board.rs"]
mod host_board;

/// What the host is given besides the repository.
#[derive(Clone, Copy)]
pub struct Options {
    /// `tmux` on the `PATH` a non-interactive `ssh` command sees there.
    pub tmux: bool,
    /// Record every command line and its standard input as they reach the host's shell.
    pub record: bool,
    /// `sh` on the host is dash, which runs the last command of `sh -c` in place of itself.
    pub dash: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            tmux: true,
            record: false,
            dash: false,
        }
    }
}

/// The stand-in agent CLI on the host: it says where it started and what it was given,
/// asks for a permission the way a CLI's own prompt does, echoes each line typed into its
/// pane, and exits with status 5 on `quit`.
const FAKE_AGENT: &str = "#!/bin/sh\n\
    echo \"agent started in $PWD\"\n\
    for a in \"$@\"; do echo \"arg: $a\"; done\n\
    echo 'allow this command? [y/n]'\n\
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
        if options.dash {
            if !Path::new("/bin/dash").exists() {
                return Err("no /bin/dash on this machine".into());
            }
            std::os::unix::fs::symlink("/bin/dash", bin.join("sh")).map_err(|e| e.to_string())?;
        }
        let tmux_tmpdir = work_path.join("tmux");
        std::fs::create_dir(&tmux_tmpdir).map_err(|e| e.to_string())?;
        // Not the person's own, where a launch looks for the CLI in `~/.local/bin`.
        let host_home = work_path.join("host-home");
        std::fs::create_dir(&host_home).map_err(|e| e.to_string())?;
        let mut path = vec![bin.display().to_string()];
        if options.tmux {
            path.push(tmux.parent().unwrap().display().to_string());
        }
        path.push(git.parent().unwrap().display().to_string());
        path.push("/usr/bin:/bin:/usr/sbin:/sbin".into());
        let mut extra = format!(
            "SetEnv PATH={} TMUX_TMPDIR={} HOME={}\n",
            path.join(":"),
            tmux_tmpdir.display(),
            host_home.display()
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
            ..Ssh::default()
        }
    }

    /// [`Self::conn`], waiting seconds and not minutes: long enough for this host to answer what
    /// it does answer.
    pub fn impatient(&self) -> Ssh {
        Ssh {
            wait: Some(Duration::from_secs(6)),
            ..self.conn()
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
        self.board_on(tervin_work::Store::open_in_memory().unwrap(), "")
    }

    /// [`Host::board`] on `store`, the Task's body opening with `body`.
    pub fn board_on(&self, store: tervin_work::Store, body: &str) -> Board {
        let board = Board {
            board: Arc::new(store),
            ledger: block_engine::Store::open_in_memory().unwrap(),
            task: TaskId::from_external(""),
            args: Vec::new(),
            disconnect: remote::Disconnect::default(),
            runtime: "fixture",
            mode: None,
        };
        let task = create_task(
            &board.board,
            self.local.to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Work on a host".into(),
                body: format!("{body}Do the work over there."),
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
        self.preview_draft(board, &self.draft(board))
    }

    fn draft(&self, board: &Board) -> LaunchDraft {
        LaunchDraft {
            task_id: board.task.to_string(),
            profile_id: Some("fixture".into()),
            host: Some(HostDraft {
                alias: ALIAS.into(),
                repo: self.repo.display().to_string(),
                disconnect: board.disconnect,
            }),
            ..Default::default()
        }
    }

    /// The preview for `draft`, with `board`'s profile.
    pub fn preview_draft(
        &self,
        board: &Board,
        draft: &LaunchDraft,
    ) -> Result<PreparedLaunch, String> {
        self.preview_routed(board, draft, None)
    }

    /// [`Host::preview_draft`], with the repository routing rules `consented` to.
    pub fn preview_routed(
        &self,
        board: &Board,
        draft: &LaunchDraft,
        consented: Option<String>,
    ) -> Result<PreparedLaunch, String> {
        let mut isolation = LaunchIsolation::default();
        isolation.routing.consented = consented;
        let profile: AgentProfile = serde_json::from_value(serde_json::json!({
            "id": "fixture", "name": "Fixture", "runtime_id": board.runtime,
            "binary": "fake-agent", "args": board.args, "model": "fixture-model",
            "permission_mode": board.mode,
        }))
        .unwrap();
        let options = HashMap::from([(
            board.runtime.to_string(),
            LaunchOptions {
                observed_termination: tervin_core::CapabilityLevel::Supported,
                models: vec![LaunchChoice::new("fixture-model", "Fixture model")
                    .with_efforts(vec![LaunchChoice::new("high", "High")])],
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
            draft,
            &isolation,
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
    pub board: Arc<tervin_work::Store>,
    pub ledger: block_engine::Store,
    pub task: TaskId,
    /// The profile's own arguments for the agent on the host.
    pub args: Vec<String>,
    /// What the run does while no one is attached, as the person's setting for this host says.
    pub disconnect: remote::Disconnect,
    /// The profile's runtime: the stand-in agent answers to any of them.
    pub runtime: &'static str,
    /// The profile's own permission mode.
    pub mode: Option<&'static str>,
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
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
        .map_err(|e| e.message)
}

#[test]
fn a_task_launched_on_a_host_runs_in_a_worktree_there_and_not_here() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &[]);
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.clone().expect("a host preview");
    let task = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).unwrap();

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
    // None and not an empty path, which every directory on this Mac is under.
    assert_eq!(task.worktree, None);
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
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).unwrap();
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
    let refused = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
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
        &["-y"],
        &["--approval-mode", "yolo"],
        &["--approval-mode=yolo"],
        &["-a", "never"],
        &["--ask-for-approval", "never"],
        &["--ask-for-approval=never"],
        &["-c", "approval_policy=never"],
        &["-c", "approval_policy=\"never\""],
        &["--config", "approval_policy=never"],
        &["--allow-all-tools"],
        &["--allow-all"],
        &["--allow-tool", "shell"],
        &["--approve-for-me"],
        &["-c", "profiles.fast={approval_policy=\"never\"}"],
        // A short flag's value attached to it, and a key inside a profile.
        &["-anever"],
        &["-a=never"],
        &["-capproval_policy=never"],
        &["-c=approval_policy=\"never\""],
        &["-c", "profiles.fast.approval_policy=never"],
        &["--config=profiles.fast.approval_policy=never"],
        // What the prompt would ask about, granted in words or in a file Tervin does not read.
        &["--settings", "/srv/settings.json"],
        &["--settings={}"],
        &["--allowedTools", "Bash"],
        &["--allowed-tools=Bash"],
    ] {
        let board = board_with(&host, flags);
        let prepared = host.preview(&board).unwrap();
        let unmet = prepared.view.launch_unmet.clone().unwrap_or_default();
        assert!(unmet.contains("permission prompts"), "{flags:?}: {unmet}");
        let refused = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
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

// ------------------------------------------------ US2 and US3: reach, and reconnect

use std::sync::Mutex;
use tervin_app::tmux_cc::{CcEvent, TmuxCc};

/// What a reconnect's connection told the window, in order.
#[derive(Clone, Default)]
struct Events(Arc<Mutex<Vec<CcEvent>>>);

impl Events {
    fn sink(&self) -> tervin_app::tmux_cc::CcEventSink {
        let seen = Arc::clone(&self.0);
        Arc::new(move |event| seen.lock().unwrap().push(event))
    }
    fn ended(&self) -> bool {
        self.0
            .lock()
            .unwrap()
            .iter()
            .any(|e| matches!(e, CcEvent::Ended { .. }))
    }
}

/// A launched Task on `host`, its board shared as the window shares it.
fn launched(host: &Host) -> (Arc<Board>, tervin_work::RemoteRun) {
    let board = Arc::new(board_with(host, &[]));
    launch(host, &board).unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    host.pane_shows(&run.session, "agent started in");
    (board, run)
}

fn reconnect(
    host: &Host,
    board: &Board,
    cc: &TmuxCc,
    events: &Events,
) -> Result<remote::Reconnected, String> {
    remote::reconnect(
        &board.board,
        cc,
        &board.task,
        &host.conn(),
        80,
        24,
        events.sink(),
    )
    .map_err(|e| e.message)
}

fn reach(board: &Board) -> String {
    let task = board.board.task(&board.task).unwrap().unwrap();
    remote::card(&board.board, &task).unwrap().unwrap().reach
}

fn wait_for(what: &str, mut done: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(15);
    while !done() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The words no card may use without a report from the host's tmux on this connection.
fn claims_no_process_state(text: &str) {
    let rest = text.replacen("last seen running", "", 1).to_lowercase();
    for word in [
        "exited",
        "exit status",
        "finished",
        "running",
        "ended",
        "live",
        "status",
    ] {
        assert!(!rest.contains(word), "{word:?} in {text:?}");
    }
}

#[test]
fn a_run_on_a_host_is_still_running_after_the_connection_is_killed() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let cc = TmuxCc::new();
    let events = Events::default();
    let back = reconnect(&host, &board, &cc, &events).unwrap();
    let attached = back.attached.expect("attached");
    // The ssh client goes, as a closed lid or a dropped network takes it.
    cc.cut(&attached.connection_id);
    wait_for("the stream's end", || events.ended());
    std::thread::sleep(Duration::from_secs(30));
    let listed = host.tmux(&[
        "list-panes",
        "-t",
        &format!("={}:", run.session),
        "-F",
        "#{pane_dead}",
    ]);
    assert_eq!(
        String::from_utf8_lossy(&listed.stdout).trim(),
        "0",
        "{listed:?}"
    );
    claims_no_process_state(&reach(&board));
}

#[test]
fn a_relaunched_window_contacts_no_host_until_reconnect() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let (board, run) = launched(&host);
    assert_eq!(host.recorded().len(), 1, "the launch's one connection");
    // A relaunched window reads the board and draws every card; none of it is a connection.
    for _ in 0..3 {
        let text = reach(&board);
        assert!(
            text.contains(&format!("last seen running on {}", run.alias)),
            "{text}"
        );
        assert!(text.contains("Tervin is not connected"), "{text}");
        claims_no_process_state(&text);
    }
    assert_eq!(host.recorded().len(), 1, "a card read contacted the host");
}

#[test]
fn a_dropped_connection_records_out_of_reach_with_this_machines_time_of_the_last_byte() {
    let host = host_or_return!(Options::default());
    let (board, _) = launched(&host);
    let cc = TmuxCc::new();
    let events = Events::default();
    let back = reconnect(&host, &board, &cc, &events).unwrap();
    let before_cut = tervin_core::now();
    let attached = back.attached.unwrap();
    assert!(reach(&board).contains("live on"), "{}", reach(&board));
    cc.cut(&attached.connection_id);
    wait_for("the stream's end", || events.ended());
    let seen = board
        .board
        .remote_run(&board.task)
        .unwrap()
        .unwrap()
        .last_seen_at
        .unwrap();
    assert!(
        seen <= tervin_core::now() && seen >= before_cut - jiff::SignedDuration::from_secs(5),
        "{seen:?}"
    );
    let text = reach(&board);
    assert!(text.contains("Tervin is not connected"), "{text}");
    claims_no_process_state(&text);
}

#[test]
fn a_reattached_run_is_called_live_only_when_the_hosts_supervisor_lists_it() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    assert!(!reach(&board).contains("live"), "{}", reach(&board));
    let cc = TmuxCc::new();
    let back = reconnect(&host, &board, &cc, &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Live);
    // Dated: the card keeps the sentence for as long as nothing else is heard.
    assert!(
        back.report
            .starts_with(&format!("live on {} when Tervin asked at 20", run.alias))
            && back.report.ends_with(" UTC (this machine's clock)"),
        "{}",
        back.report
    );
    assert_eq!(reach(&board), back.report);
}

#[test]
fn a_run_that_ended_while_away_reports_the_status_the_supervisor_recorded() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "quit",
        "Enter",
    ]);
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    assert_eq!(
        back.report,
        format!("ended on {} with status 5, as tmux recorded it", run.alias)
    );
    let task = board.board.task(&board.task).unwrap().unwrap();
    assert_eq!(task.status, tervin_work::status::TaskStatus::InReview);
}

#[test]
fn a_session_missing_from_the_host_is_reported_as_missing_and_not_as_an_exit() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Missing);
    assert!(back.attached.is_none());
    assert_eq!(
        back.report,
        format!(
            "the session is no longer on {}; no exit was observed",
            run.alias
        )
    );
    let task = board.board.task(&board.task).unwrap().unwrap();
    assert_eq!(task.status, tervin_work::status::TaskStatus::InProgress);
}

/// What this proves and what it does not: the reconnected pane is a control-mode pane,
/// routed by `TmuxCc`, whose bytes go to a `ByteSink` and nowhere else. A `BlockBuilder`
/// is made only for a pane `pty_spawn` registers in `AppState::panes`, which this pane
/// never is; the window's own registry is not stood up here.
#[test]
fn replayed_bytes_never_reach_a_block_builder() {
    let host = host_or_return!(Options::default());
    let (board, _) = launched(&host);
    let cc = TmuxCc::new();
    let back = reconnect(&host, &board, &cc, &Events::default()).unwrap();
    let pane = back.attached.unwrap().panes[0].pane_id.clone();
    assert!(
        cc.write(&pane, b"").is_some(),
        "a control-mode pane, routed by TmuxCc"
    );
    let got = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&got);
    assert!(cc
        .open_pane(
            &pane,
            Arc::new(move |b: &[u8]| sink.lock().unwrap().extend_from_slice(b))
        )
        .unwrap());
    wait_for("the replay", || {
        String::from_utf8_lossy(&got.lock().unwrap()).contains("live from here")
    });
}

#[test]
fn the_bytes_after_the_replay_marker_equal_what_the_process_wrote_after_reconnect() {
    let host = host_or_return!(Options::default());
    let (board, _) = launched(&host);
    let cc = TmuxCc::new();
    let back = reconnect(&host, &board, &cc, &Events::default()).unwrap();
    let pane = back.attached.unwrap().panes[0].pane_id.clone();
    let got = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&got);
    cc.open_pane(
        &pane,
        Arc::new(move |b: &[u8]| sink.lock().unwrap().extend_from_slice(b)),
    )
    .unwrap();
    let marker = "live from here";
    wait_for("the marker", || {
        String::from_utf8_lossy(&got.lock().unwrap()).contains(marker)
    });
    cc.write(&pane, b"after-reconnect\r").unwrap().unwrap();
    wait_for("the echo", || {
        String::from_utf8_lossy(&got.lock().unwrap()).contains("echo: after-reconnect")
    });
    let text = String::from_utf8_lossy(&got.lock().unwrap()).to_string();
    let (replayed, live) = text.split_once(marker).unwrap();
    assert!(replayed.contains("agent started in"), "{replayed}");
    // Nothing the replay carried arrives again after the marker.
    assert!(!live.contains("agent started in"), "{live}");
    assert_eq!(live.matches("echo: after-reconnect").count(), 1, "{live}");
}

#[test]
fn output_beyond_tmuxs_history_is_named_as_a_gap() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    host.tmux(&["set-option", "-t", &run.session, "history-limit", "5"]);
    // history-limit applies to panes made after it is set, so a new window holds the run
    // and the first one goes.
    let made = host.tmux(&[
        "new-window",
        "-P",
        "-F",
        "#{window_id}",
        "-t",
        &format!("{}:", run.session),
        "sh",
        "-c",
        "seq 1 200; exec cat",
    ]);
    let window = String::from_utf8_lossy(&made.stdout).trim().to_string();
    host.tmux(&["kill-window", "-a", "-t", &window]);
    let cc = TmuxCc::new();
    let back = reconnect(&host, &board, &cc, &Events::default()).unwrap();
    let pane = back.attached.unwrap().panes[0].pane_id.clone();
    let got = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&got);
    cc.open_pane(
        &pane,
        Arc::new(move |b: &[u8]| sink.lock().unwrap().extend_from_slice(b)),
    )
    .unwrap();
    wait_for("the marker", || {
        String::from_utf8_lossy(&got.lock().unwrap()).contains("live from here")
    });
    let text = String::from_utf8_lossy(&got.lock().unwrap()).to_string();
    assert!(text.contains("went past tmux's history"), "{text}");
}

#[test]
fn a_host_key_that_changed_since_launch_is_refused_and_named() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let (board, mut run) = launched(&host);
    run.host_key_fingerprint = Some("SHA256:not-the-key-the-host-has".into());
    board.board.set_task_remote(&board.task, &run).unwrap();
    let refused = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap_err();
    assert!(refused.contains("host key"), "{refused}");
    assert!(refused.contains(&run.alias), "{refused}");
    assert_eq!(
        host.recorded().len(),
        1,
        "a connection was made to a host whose key changed"
    );
}

#[test]
fn a_remote_worktree_deleted_by_hand_is_reported_missing_and_not_recreated() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    std::fs::remove_dir_all(&run.worktree).unwrap();
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert!(
        back.report.contains(&format!(
            "the worktree {} is no longer on {}",
            run.worktree, run.alias
        )),
        "{}",
        back.report
    );
    assert!(!Path::new(&run.worktree).exists(), "recreated");
}

// ------------------------------------------------ US4: the work comes back as a branch

/// The agent's work on the host: one committed file in its worktree, then `quit`.
fn work_and_end(host: &Host, run: &tervin_work::RemoteRun) -> String {
    let tree = Path::new(&run.worktree);
    std::fs::write(tree.join("made-on-host.txt"), "from the host\n").unwrap();
    host.git_in(tree, &["add", "made-on-host.txt"]);
    host.git_in(
        tree,
        &[
            "-c",
            "user.name=Agent",
            "-c",
            "user.email=agent@example.invalid",
            "commit",
            "-q",
            "-m",
            "work on the host",
        ],
    );
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "quit",
        "Enter",
    ]);
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    host.git_in(tree, &["rev-parse", "HEAD"])
}

fn fetch(host: &Host, board: &Board, trees: &Path) -> Result<tervin_work::Task, String> {
    fetched(host, board, trees).map(|fetched| fetched.task)
}

/// The removal an approval ends with, where what landed holds whatever the host is at.
fn remove(host: &Host, board: &Board) -> Result<(), tervin_app::commands::CommandError> {
    remote::remove_after_merge(&board.board, &board.task, &host.conn(), |_| true)
}

fn fetched(host: &Host, board: &Board, trees: &Path) -> Result<remote::Fetched, String> {
    remote::fetch(
        &board.board,
        &git_service::GitService::new(),
        &host.local,
        trees,
        &board.task,
        &host.conn(),
    )
    .map_err(|e| e.message)
}

#[test]
fn a_finished_remote_run_is_fetched_as_a_branch_and_reviewed_like_a_local_one() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let made = work_and_end(&host, &run);
    let trees = tempfile::tempdir().unwrap();
    // Not before tmux has said the run ended.
    let refused = fetch(&host, &board, trees.path()).unwrap_err();
    assert!(refused.contains("Reconnect"), "{refused}");
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    let task = fetch(&host, &board, trees.path()).unwrap();
    let branch = task.branch.clone().unwrap();
    // Here: the branch at the host's commit, in a worktree of its own, as a local launch leaves it.
    assert_eq!(
        host.git_in(&host.local, &["rev-parse", &format!("refs/heads/{branch}")]),
        made
    );
    let checkout = PathBuf::from(task.worktree.clone().unwrap());
    assert!(
        checkout.starts_with(trees.path().canonicalize().unwrap()),
        "{checkout:?}"
    );
    assert_eq!(
        host.git_in(&checkout, &["rev-parse", "--abbrev-ref", "HEAD"]),
        branch
    );
    let listed = git_service::GitService::new()
        .worktrees(&host.local)
        .unwrap();
    assert!(
        listed
            .iter()
            .any(|w| Path::new(&w.path) == checkout && w.branch.as_deref() == Some(&branch)),
        "{listed:?}"
    );
    let changed = host.git_in(
        &host.local,
        &["diff", "--name-only", &format!("main...{branch}")],
    );
    assert_eq!(changed, "made-on-host.txt");
}

#[test]
fn an_approve_removes_the_remote_worktree_only_after_the_merge_landed_and_never_with_force() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    // Before the merge landed: In review, not Done.
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let refused = remove(&host, &board).unwrap_err().message;
    assert!(refused.contains("merge"), "{refused}");
    assert!(Path::new(&run.worktree).exists());
    // The approval recorded and the Task Done, as `task_verdict` leaves it after the squash.
    approve(&board);
    remove(&host, &board).unwrap();
    assert!(!Path::new(&run.worktree).exists());
}

#[test]
fn uncommitted_work_on_the_host_is_named_and_left_there() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    std::fs::write(Path::new(&run.worktree).join("not-committed.txt"), "left\n").unwrap();
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    approve(&board);
    let refused = remove(&host, &board).unwrap_err().message;
    assert!(refused.contains("not-committed.txt"), "{refused}");
    assert!(refused.contains(&run.alias), "{refused}");
    assert!(
        Path::new(&run.worktree).join("not-committed.txt").exists(),
        "removed with force"
    );
}

/// The approval as `task_verdict` records it, the squash's place taken by nothing.
fn approve(board: &Board) {
    let task = board.board.task(&board.task).unwrap().unwrap();
    board
        .board
        .decide_verdict(
            &task,
            None,
            tervin_core::Verdict::Approve,
            None,
            false,
            tervin_core::now(),
            |_| Ok(()),
        )
        .unwrap();
}

// ------------------------------------------------ The disconnect setting (Phase 8)

use remote::Disconnect;

#[test]
fn the_disconnect_setting_is_per_host_and_defaults_to_wait() {
    let store = block_engine::Store::open_in_memory().unwrap();
    assert_eq!(remote::disconnect(&store, "build-box"), Disconnect::Wait);
    remote::save_disconnect(&store, "build-box", Disconnect::Pause).unwrap();
    assert_eq!(remote::disconnect(&store, "build-box"), Disconnect::Pause);
    assert_eq!(remote::disconnect(&store, "other-box"), Disconnect::Wait);
    assert_eq!(
        remote::disconnect_settings(&store),
        [("build-box".to_string(), Disconnect::Pause)].into()
    );
    remote::save_disconnect(&store, "build-box", Disconnect::Wait).unwrap();
    assert_eq!(remote::disconnect(&store, "build-box"), Disconnect::Wait);
    // An alias ssh would refuse is refused here too, so no row names a host no launch reaches.
    assert!(remote::save_disconnect(&store, "-oProxyCommand=x", Disconnect::Pause).is_err());

    // The preview says what the setting does, and a pause is in the script it shows.
    let host = host_or_return!(Options::default());
    let wait = host.preview(&host.board()).unwrap().view.host.unwrap();
    assert!(!wait.stdin.contains("client-detached"), "{}", wait.stdin);
    assert!(
        wait.crosses
            .iter()
            .any(|line| line.contains("waits in its pane")),
        "{:?}",
        wait.crosses
    );
    let paused = Board {
        disconnect: Disconnect::Pause,
        ..host.board()
    };
    let pause = host.preview(&paused).unwrap().view.host.unwrap();
    assert!(pause.stdin.contains("client-detached"), "{}", pause.stdin);
    assert!(
        pause
            .crosses
            .iter()
            .any(|line| line.contains("SIGSTOP") && line.contains("may be lost")),
        "{:?}",
        pause.crosses
    );
}

#[test]
fn the_deny_only_setting_cannot_be_chosen_and_says_why() {
    let store = block_engine::Store::open_in_memory().unwrap();
    let refused = remote::save_disconnect(&store, "build-box", Disconnect::DenyOnly).unwrap_err();
    assert!(
        refused
            .message
            .contains("not built: needs a reviewed design"),
        "{}",
        refused.message
    );
    assert_eq!(remote::disconnect(&store, "build-box"), Disconnect::Wait);
    assert!(remote::disconnect_note(Disconnect::DenyOnly)
        .contains("not built: needs a reviewed design"));

    let host = host_or_return!(Options::default());
    let board = Board {
        disconnect: Disconnect::DenyOnly,
        ..host.board()
    };
    let refused = host.preview(&board).err().expect("a refused preview");
    assert!(
        refused.contains("not built: needs a reviewed design"),
        "{refused}"
    );
}

/// One more client of the host's tmux on `session`, in control mode, as a person re-attaching
/// would be, waited for until `count` are attached. Closing its standard input detaches it.
fn attach_client(host: &Host, session: &str, count: u32) -> std::process::Child {
    let child = Command::new(&host.tmux)
        .env("TMUX_TMPDIR", &host.tmux_tmpdir)
        .env_remove("TMUX")
        .args(["-C", "attach-session", "-t", &format!("={session}")])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    wait_for("a client to attach", || attached(host, session) == count);
    child
}

/// Detach `client` and wait until `left` clients remain.
fn detach_client(host: &Host, session: &str, mut client: std::process::Child, left: u32) {
    drop(client.stdin.take());
    client.wait().unwrap();
    wait_for("a client to detach", || attached(host, session) == left);
}

fn attached(host: &Host, session: &str) -> u32 {
    let out = host.tmux(&[
        "display-message",
        "-p",
        "-t",
        &format!("={session}:"),
        "#{session_attached}",
    ]);
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse()
        .unwrap_or(u32::MAX)
}

/// The agent's process state as `ps` reports it, `T` while stopped. The agent is the child of
/// the pane's `sh`.
fn agent_state(host: &Host, session: &str) -> String {
    let out = host.tmux(&[
        "list-panes",
        "-t",
        &format!("={session}:"),
        "-F",
        "#{pane_pid}",
    ]);
    let pane = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let child = Command::new("pgrep").args(["-P", &pane]).output().unwrap();
    let pid = String::from_utf8_lossy(&child.stdout).trim().to_string();
    assert!(
        !pid.is_empty() && !pid.contains('\n'),
        "one agent under the pane: {pid:?}"
    );
    let ps = Command::new("ps")
        .args(["-o", "stat=", "-p", &pid])
        .output()
        .unwrap();
    String::from_utf8_lossy(&ps.stdout).trim().to_string()
}

#[test]
fn wait_leaves_the_hosts_permission_prompt_holding_in_the_pane() {
    let host = host_or_return!(Options::default());
    let board = host.board();
    let task = launch(&host, &board).unwrap();
    let run = board.board.remote_run(&task.id).unwrap().unwrap();
    host.pane_shows(&run.session, "allow this command? [y/n]");

    let client = attach_client(&host, &run.session, 1);
    detach_client(&host, &run.session, client, 0);
    std::thread::sleep(Duration::from_millis(500));

    // Nothing was set on the session, the agent was not stopped, and its prompt still holds.
    let hooks = host.tmux(&["show-hooks", "-t", &format!("={}:", run.session)]);
    assert!(
        !String::from_utf8_lossy(&hooks.stdout).contains("client-detached"),
        "{}",
        String::from_utf8_lossy(&hooks.stdout)
    );
    assert!(!agent_state(&host, &run.session).starts_with('T'));
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "y",
        "Enter",
    ]);
    host.pane_shows(&run.session, "echo: y");
}

#[test]
fn pause_stops_the_run_when_the_last_client_detaches_and_continues_it_on_reattach() {
    pause_case(Options::default());
}

#[test]
fn pause_stops_the_agent_where_the_hosts_sh_is_dash() {
    pause_case(Options {
        dash: true,
        ..Options::default()
    });
}

/// BusyBox's `pgrep`, as Alpine 3.23 has it: the hooks would run and stop nothing.
#[test]
fn a_pause_is_refused_where_the_hosts_pgrep_cannot_find_a_process_group() {
    let host = host_or_return!(Options::default());
    stand_in(
        &host,
        "pgrep",
        "#!/bin/sh\necho 'pgrep: unrecognized option: g' >&2\nexit 1\n",
    );
    let board = Board {
        disconnect: Disconnect::Pause,
        ..host.board()
    };
    let refused = launch(&host, &board).unwrap_err();
    assert!(refused.contains("has no pgrep -g"), "{refused}");
    assert!(board.board.remote_run(&board.task).unwrap().is_none());
}

#[test]
fn a_launch_is_refused_where_the_hosts_tmux_would_drop_what_is_typed() {
    let host = host_or_return!(Options::default());
    stand_in(&host, "tmux", "#!/bin/sh\necho 'tmux 2.6'\n");
    let board = host.board();
    let refused = launch(&host, &board).unwrap_err();
    assert!(refused.contains("has tmux 2.6"), "{refused}");
    assert!(board.board.remote_run(&board.task).unwrap().is_none());
    assert!(!host.repo.join(".git/tervin-worktrees").exists());
}

fn pause_case(options: Options) {
    let host = host_or_return!(options);
    let board = Board {
        disconnect: Disconnect::Pause,
        ..host.board()
    };
    let task = launch(&host, &board).unwrap();
    let run = board.board.remote_run(&task.id).unwrap().unwrap();
    host.pane_shows(&run.session, "allow this command? [y/n]");
    // No client has come and gone yet, so the run is running.
    assert!(!agent_state(&host, &run.session).starts_with('T'));

    let first = attach_client(&host, &run.session, 1);
    let second = attach_client(&host, &run.session, 2);
    detach_client(&host, &run.session, first, 1);
    // One client is still there: the run goes on.
    std::thread::sleep(Duration::from_millis(300));
    assert!(!agent_state(&host, &run.session).starts_with('T'));

    detach_client(&host, &run.session, second, 0);
    wait_for("the agent to be stopped", || {
        agent_state(&host, &run.session).starts_with('T')
    });

    let mut back = attach_client(&host, &run.session, 1);
    wait_for("the agent to continue", || {
        !agent_state(&host, &run.session).starts_with('T')
    });
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "y",
        "Enter",
    ]);
    host.pane_shows(&run.session, "echo: y");
    host.tmux(&["kill-server"]);
    back.wait().unwrap();
}

// ------------------------------------------------ US5: a resume, where the host's CLI can

/// What each adapter Tervin ships declares about `resume`.
fn resume_level(runtime: &str) -> Option<tervin_core::CapabilityLevel> {
    agent_runtime::RuntimeRegistry::new(None)
        .adapters()
        .iter()
        .find(|r| r.runtime_id() == runtime)
        .map(|r| r.capabilities().resume)
}

/// A run of `runtime`'s profile on `host` that tmux has listed as ended on a Reconnect.
fn ended_run(host: &Host, runtime: &'static str) -> Arc<Board> {
    ended_run_on(
        host,
        Board {
            runtime,
            ..host.board()
        },
    )
}

/// [`ended_run`] of `board`'s Task.
fn ended_run_on(host: &Host, board: Board) -> Arc<Board> {
    let board = Arc::new(board);
    launch(host, &board).unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    host.pane_shows(&run.session, "agent started in");
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "quit",
        "Enter",
    ]);
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    // Not offered before tmux has said anything on a connection.
    let refused =
        remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap_err();
    assert!(refused.message.contains("Reconnect"), "{}", refused.message);
    let back = reconnect(host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    board
}

/// The host as it was before `board`'s launch, so the next launch of the same Task key cuts
/// its branch again: the session, the worktree and the branch go.
fn clear(host: &Host, board: &Board) {
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let branch = board
        .board
        .task(&board.task)
        .unwrap()
        .unwrap()
        .branch
        .unwrap();
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    host.git_in(
        &host.repo,
        &["worktree", "remove", "--force", &run.worktree],
    );
    host.git_in(&host.repo, &["branch", "-D", &branch]);
}

fn card_task(board: &Board) -> tervin_work::Task {
    board.board.task(&board.task).unwrap().unwrap()
}

fn card_of(board: &Board) -> remote::RemoteCard {
    let task = board.board.task(&board.task).unwrap().unwrap();
    remote::card(&board.board, &task).unwrap().unwrap()
}

#[test]
fn a_resume_is_offered_only_for_a_runtime_whose_capability_says_it_can() {
    // What the adapters declare: Claude and Codex resume, an ACP agent only if it says so.
    use tervin_core::CapabilityLevel;
    assert_eq!(
        resume_level("claude-code"),
        Some(CapabilityLevel::Supported)
    );
    assert_eq!(resume_level("codex"), Some(CapabilityLevel::Supported));
    let acp = agent_runtime::RuntimeRegistry::new(None)
        .adapters()
        .iter()
        .find(|r| matches!(r.capabilities().resume, CapabilityLevel::Partial { .. }))
        .map(|r| r.runtime_id().to_string())
        .expect("an ACP adapter whose resume depends on the agent");

    let host = host_or_return!(Options::default());
    for (runtime, words, line) in [
        ("claude-code", "arg: --continue", "--continue"),
        ("codex", "arg: resume", "resume --last"),
    ] {
        let board = ended_run(&host, runtime);
        let offer = card_of(&board).resume.expect("a resume offer");
        assert_eq!(offer.label, format!("Resume on {ALIAS}"));
        assert!(offer.available, "{offer:?}");
        let run = board.board.remote_run(&board.task).unwrap().unwrap();
        remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap();
        // A new window in the same session, in the same worktree, running the CLI's own resume.
        let windows = host.tmux(&[
            "list-windows",
            "-t",
            &format!("={}", run.session),
            "-F",
            "#{window_index} #{pane_current_path}",
        ]);
        let windows = String::from_utf8_lossy(&windows.stdout).to_string();
        assert_eq!(windows.lines().count(), 2, "{windows}");
        // The ended pane has no process to ask a directory of; the new one is in the worktree.
        assert!(
            windows.lines().last().unwrap().ends_with(&run.worktree),
            "{windows}"
        );
        host.pane_shows(&run.session, words);
        assert_eq!(
            card_of(&board).reach,
            format!("started fake-agent {line} on {ALIAS}")
        );
        clear(&host, &board);
    }

    // A runtime Tervin does not know how to resume on a host: its note, and nothing offered as
    // working. An ACP agent, whose resume is Partial, is not launched on a host at all
    // (`a_profile_that_speaks_acp_is_not_launched_on_a_host`).
    assert!(!acp.is_empty());
    {
        let board = ended_run(&host, "fixture");
        let offer = card_of(&board)
            .resume
            .expect("an offer drawn as unavailable");
        assert!(!offer.available, "{offer:?}");
        assert!(!offer.note.as_deref().unwrap_or("").is_empty(), "{offer:?}");
        let refused =
            remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap_err();
        assert_eq!(Some(refused.message.as_str()), offer.note.as_deref());
        clear(&host, &board);
    }
}

#[test]
fn a_resume_claims_nothing_about_the_conversation() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let before = board.board.task(&board.task).unwrap().unwrap().status;
    remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap();

    let card = card_of(&board);
    assert_eq!(card.heard, Some(remote::Heard::Resumed));
    // Nothing about the conversation or the process: the CLI's word, and only that it started.
    claims_no_process_state(&card.reach);
    for word in ["complete", "unchanged", "restored", "continued"] {
        assert!(!card.reach.contains(word), "{word:?} in {}", card.reach);
    }
    assert!(card.resume.is_none(), "offered twice: {card:?}");
    // The Task stays where tmux's report put it.
    assert_eq!(
        board.board.task(&board.task).unwrap().unwrap().status,
        before
    );
    // A second press is refused until a Reconnect has heard the run again.
    let again = remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap_err();
    assert!(again.message.contains("Reconnect"), "{}", again.message);
    // One more Run in the Ledger, observed and not gated, naming the CLI.
    let rows = board.ledger.all_runs().unwrap();
    let resumed: Vec<_> = rows
        .iter()
        .map(|row| &row.run)
        .filter(|r| r.intent.contains("task_resume"))
        .collect();
    assert_eq!(resumed.len(), 1, "{} rows", rows.len());
    assert_eq!(resumed[0].gate, block_engine::run::Gate::Observed);
    assert!(
        resumed[0].intent.contains(remote::NOT_GATED),
        "{}",
        resumed[0].intent
    );
    assert!(
        resumed[0].intent.contains("fake-agent"),
        "{}",
        resumed[0].intent
    );
    assert_eq!(resumed[0].task_id.as_ref(), Some(&board.task));
    assert!(matches!(
        board.ledger.verify_ledger().unwrap(),
        block_engine::run::Verification::Intact { .. }
    ));
}

// ------------------------------------------------ Review of part 2 (review-gate.md)

#[test]
fn a_pause_launch_is_taken_with_the_windows_draft_which_never_carries_the_setting() {
    let host = host_or_return!(Options::default());
    let board = Board {
        disconnect: Disconnect::Pause,
        ..host.board()
    };
    let prepared = host.preview(&board).unwrap();
    let asked = LaunchDraft {
        task_id: board.task.to_string(),
        profile_id: Some("fixture".into()),
        host: Some(HostDraft {
            alias: ALIAS.into(),
            repo: host.repo.display().to_string(),
            ..Default::default()
        }),
        preview_id: Some(prepared.view.preview_id.clone()),
        ..Default::default()
    };
    let launches = tervin_app::work::Launches::default();
    launches.remember(prepared);
    let taken = launches
        .take(&asked, &host.local)
        .map_err(|e| e.message)
        .unwrap();
    assert!(taken.view.host.unwrap().stdin.contains("client-detached"));
}

#[test]
fn the_pause_hooks_never_signal_a_dead_pane() {
    let host = host_or_return!(Options::default());
    let board = Board {
        disconnect: Disconnect::Pause,
        ..host.board()
    };
    let task = launch(&host, &board).unwrap();
    let run = board.board.remote_run(&task.id).unwrap().unwrap();
    host.pane_shows(&run.session, "allow this command? [y/n]");
    let says = |condition: &str| {
        let out = host.tmux(&[
            "display-message",
            "-p",
            "-t",
            &format!("={}:", run.session),
            condition,
        ]);
        String::from_utf8_lossy(&out.stdout).trim().to_string()
    };
    assert_eq!(
        says(remote::STOP_WHEN),
        "1",
        "a live pane no one is attached to"
    );
    assert_eq!(says(remote::CONTINUE_WHEN), "1");
    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "quit",
        "Enter",
    ]);
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    // The pane's pid may now be another process group's: neither hook touches it.
    assert_eq!(says(remote::STOP_WHEN), "0");
    assert_eq!(says(remote::CONTINUE_WHEN), "0");
    let hooks = host.tmux(&["show-hooks", "-t", &format!("={}:", run.session)]);
    let hooks = String::from_utf8_lossy(&hooks.stdout).to_string();
    assert!(
        hooks.contains(remote::STOP_WHEN) && hooks.contains(remote::CONTINUE_WHEN),
        "{hooks}"
    );
}

#[test]
fn a_run_killed_by_a_signal_reports_the_signal_tmux_recorded() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let pane = host.tmux(&[
        "list-panes",
        "-t",
        &format!("={}:", run.session),
        "-F",
        "#{pane_pid}",
    ]);
    let pane = String::from_utf8_lossy(&pane.stdout).trim().to_string();
    Command::new("kill")
        .args(["-KILL", "--", &format!("-{pane}")])
        .status()
        .unwrap();
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    assert!(
        back.report
            .starts_with(&format!("ended on {ALIAS} by signal "))
            && back.report.ends_with(", as tmux recorded it"),
        "{}",
        back.report
    );
}

/// Seen on tmux 3.4 of Ubuntu 24.04, and on a tmux before 3.3 for a run a signal ended.
#[test]
fn a_run_tmux_calls_dead_without_saying_how_has_ended_and_can_be_fetched() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n[ \"$1\" = -C ] || exec '{tmux}' \"$@\"\n\
             '{tmux}' \"$@\" | /usr/bin/sed -l 's/^\\(1|[0-9]*|[0-9]*|\\)5|/\\1|/'\n",
            tmux = host.tmux.display()
        ),
    );
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    assert_eq!(
        back.report,
        format!("ended on {ALIAS}; tmux recorded neither a status nor a signal")
    );
    let task = board.board.task(&board.task).unwrap().unwrap();
    assert_eq!(task.status, tervin_work::status::TaskStatus::InReview);
    fetch(&host, &board, tempfile::tempdir().unwrap().path()).unwrap();
}

/// Every connection after a launch, each refused for the same changed key.
fn every_later_connection(host: &Host, board: &Board) -> Vec<String> {
    let trees = tempfile::tempdir().unwrap();
    vec![
        reconnect(host, board, &TmuxCc::new(), &Events::default()).unwrap_err(),
        fetch(host, board, trees.path()).unwrap_err(),
        remote::resume(&board.board, &board.ledger, &board.task, &host.conn())
            .unwrap_err()
            .message,
        remove(host, board).unwrap_err().message,
    ]
}

#[test]
fn fetch_resume_and_removal_refuse_a_host_key_that_changed_or_was_never_recorded() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let (board, mut run) = launched(&host);
    work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    approve(&board);
    let before = host.recorded().len();
    for key in [Some("SHA256:not-the-key-the-host-has".to_string()), None] {
        run.host_key_fingerprint = key.clone();
        board.board.set_task_remote(&board.task, &run).unwrap();
        for refused in every_later_connection(&host, &board) {
            assert!(refused.contains("host key"), "{key:?}: {refused}");
        }
    }
    assert_eq!(host.recorded().len(), before, "a connection was made");
}

#[test]
fn a_launch_is_refused_when_no_host_key_for_the_alias_can_be_read() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let known = host
        .sshd
        .client_config()
        .parent()
        .unwrap()
        .join("known_hosts");
    std::fs::write(&known, "").unwrap();
    let board = host.board();
    let refused = launch(&host, &board).unwrap_err();
    assert!(refused.contains("host key"), "{refused}");
    assert!(host.recorded().is_empty(), "a connection was made");
}

#[test]
fn a_repository_path_a_host_shell_could_read_two_ways_is_refused_at_preview() {
    let host = host_or_return!(Options::default());
    let board = host.board();
    for repo in ["/srv/it's", "/srv/back\\slash", "/srv/bang!"] {
        let draft = LaunchDraft {
            task_id: board.task.to_string(),
            profile_id: Some("fixture".into()),
            host: Some(HostDraft {
                alias: ALIAS.into(),
                repo: repo.into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let refused = host.preview_draft(&board, &draft).err().expect("refused");
        assert!(!refused.is_empty(), "{repo}");
    }
}

#[test]
fn a_profile_that_speaks_acp_is_not_launched_on_a_host() {
    let host = host_or_return!(Options::default());
    let acp = agent_runtime::known_acp_agents()
        .into_iter()
        .next()
        .unwrap()
        .runtime_id;
    let board = Board {
        runtime: Box::leak(acp.into_boxed_str()),
        ..host.board()
    };
    let unmet = host
        .preview(&board)
        .unwrap()
        .view
        .launch_unmet
        .unwrap_or_default();
    assert!(unmet.contains("ACP"), "{unmet}");
}

/// #98: registering Muse gave its profiles an adapter, which is what had kept them off a host.
#[test]
fn a_muse_profile_is_not_launched_on_a_host_where_an_ai_would_answer_for_the_person() {
    let host = host_or_return!(Options::default());
    let board = Board {
        runtime: agent_runtime::muse::RUNTIME_ID,
        ..host.board()
    };
    let view = host.preview(&board).unwrap().view;
    assert_eq!(
        view.launch_unmet.as_deref(),
        Some(remote::MUSE_ANSWERS_ITSELF)
    );
}

#[test]
fn removal_after_the_merge_leaves_ignored_files_and_a_live_pane_alone() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    // A resumed agent still working in the worktree.
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    board
        .board
        .move_task(
            &board.task,
            tervin_work::status::TaskStatus::InReview,
            &tervin_work::MoveActor::External {
                tool: "test".into(),
            },
            None,
            tervin_core::now(),
        )
        .unwrap();
    approve(&board);
    let refused = remove(&host, &board).unwrap_err().message;
    assert!(refused.contains("still running"), "{refused}");
    assert!(Path::new(&run.worktree).exists());

    host.tmux(&[
        "send-keys",
        "-t",
        &format!("={}:", run.session),
        "quit",
        "Enter",
    ]);
    wait_for("tmux to record the pane dead", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    let tree = Path::new(&run.worktree);
    std::fs::write(tree.join(".gitignore"), ".env\n").unwrap();
    host.git_in(tree, &["add", ".gitignore"]);
    host.git_in(
        tree,
        &[
            "-c",
            "user.name=A",
            "-c",
            "user.email=a@example.invalid",
            "commit",
            "-q",
            "-m",
            "ignore",
        ],
    );
    std::fs::write(tree.join(".env"), "SECRET=kept\n").unwrap();
    let refused = remove(&host, &board).unwrap_err().message;
    assert!(refused.contains(".env"), "{refused}");
    assert!(tree.join(".env").exists(), "an ignored file was deleted");
}

// ------------------------------------------------ What the board gained since this was built

#[test]
fn what_needs_a_thread_on_this_mac_is_refused_a_host_in_words() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let slice = Board {
        runtime: "claude-code",
        ..host.board_on(
            tervin_work::Store::open_in_memory().unwrap(),
            "From Unknot slice UK-0001 of CMP-1\n",
        )
    };
    let prepared = host.preview(&slice).unwrap();
    let why = prepared.view.launch_unmet.clone().unwrap_or_default();
    assert!(why.contains("Unknot") && why.contains("host"), "{why}");
    let refused = remote::launch(&slice.board, &slice.ledger, &prepared, &host.conn(), || ())
        .unwrap_err()
        .message;
    assert_eq!(refused, why);

    let board = host.board();
    let grill = LaunchDraft {
        purpose: LaunchPurpose::Grill,
        ..host.draft(&board)
    };
    let prepared = host.preview_draft(&board, &grill).unwrap();
    let why = prepared.view.launch_unmet.clone().unwrap_or_default();
    assert!(why.contains("Grill") && why.contains("host"), "{why}");
    assert_eq!(host.recorded(), Vec::new());
}

#[test]
fn a_task_whose_agent_ran_on_a_host_is_not_handed_on() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let handoff = LaunchDraft {
        purpose: LaunchPurpose::Handoff,
        host: None,
        ..host.draft(&board)
    };
    let refused = |when: &str| {
        let why = host.preview_draft(&board, &handoff).err().expect(when);
        assert!(why.contains(&run.alias) && why.contains("Review"), "{why}");
    };
    refused("before its branch is fetched");
    // Still In progress, now with a branch and a checkout here, which is all a handoff asks.
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let trees = tempfile::tempdir().unwrap();
    fetch(&host, &board, trees.path()).unwrap();
    refused("after it");
}

#[test]
fn a_launch_on_a_host_is_refused_when_what_it_was_shown_with_changed() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let board = host.board();
    let refused = |prepared: PreparedLaunch| {
        let e = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
            .unwrap_err();
        assert_eq!(e.code, "stale_preview", "{}", e.message);
    };
    // A repository's routing rules nobody consents to any more.
    refused(
        host.preview_routed(&board, &host.draft(&board), Some("digest".into()))
            .unwrap(),
    );
    // An answer given after the prompt was shown.
    let prepared = host.preview(&board).unwrap();
    board
        .board
        .record_decision(&tervin_work::Decision {
            id: tervin_work::mint_id("dec"),
            project_root: host.local.display().to_string(),
            source: tervin_work::DecisionSource::Orbit,
            question_ref: "run#q".into(),
            question: "Which cache?".into(),
            question_sha256: block_engine::run::spec_hash("Which cache?"),
            chosen_option: None,
            answer: "The disk one".into(),
            spec_id: None,
            task_id: Some(board.task.clone()),
            unblocks: Vec::new(),
            foreign_id: None,
            written_to_file_at: None,
            actor: tervin_work::MoveActor::Person,
            created_at: tervin_core::now(),
        })
        .unwrap();
    refused(prepared);
    assert_eq!(host.recorded(), Vec::new(), "a host was contacted");
    // Shown again, the answer is in the script and in what the preview says crosses.
    let shown = host.preview(&board).unwrap().view.host.unwrap();
    assert!(shown.stdin.contains("The disk one"), "{}", shown.stdin);
    assert!(shown.crosses[1].contains("answers"), "{:?}", shown.crosses);
}

#[test]
fn a_task_another_tervin_holds_is_not_launched_fetched_or_resumed_on_a_host() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let dir = tempfile::tempdir().unwrap();
    let board = host.board_on(
        tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap(),
        "",
    );
    let prepared = host.preview(&board).unwrap();
    let Some(other) = OtherTervin::holding(&board.board, &board.task) else {
        eprintln!("skipped: no python3 to be the other Tervin");
        return;
    };
    let conn = host.conn();
    let launch = || remote::launch(&board.board, &board.ledger, &prepared, &conn, || ());
    assert_eq!(launch().unwrap_err().code, "agent_elsewhere");
    drop(other);
    launch().unwrap();
    assert_eq!(host.recorded().len(), 1, "the one launch");

    let _other = OtherTervin::holding(&board.board, &board.task).unwrap();
    let trees = tempfile::tempdir().unwrap();
    let fetched = remote::fetch(
        &board.board,
        &git_service::GitService::new(),
        &host.local,
        trees.path(),
        &board.task,
        &conn,
    );
    assert_eq!(fetched.unwrap_err().code, "agent_elsewhere");
    let resumed = remote::resume(&board.board, &board.ledger, &board.task, &conn);
    assert_eq!(resumed.unwrap_err().code, "agent_elsewhere");
    assert_eq!(host.recorded().len(), 1, "a host was contacted");
}

// ------------------------------------------------------- What a host does not hold or hear

#[test]
fn what_was_heard_of_an_earlier_run_is_not_said_of_the_next_one() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    assert_eq!(card_of(&board).heard, Some(remote::Heard::Ended));
    // Sent back with nothing running here, which releases the claim for another launch.
    let task = board.board.task(&board.task).unwrap().unwrap();
    board
        .board
        .decide_verdict(
            &task,
            None,
            tervin_core::Verdict::SendBack,
            Some("Again"),
            false,
            tervin_core::now(),
            |_| Ok(()),
        )
        .unwrap();
    clear(&host, &board);
    launch(&host, &board).unwrap();

    let card = card_of(&board);
    assert_eq!(
        (card.heard, card.resume),
        (None, None),
        "the earlier run's end offers Fetch and Resume on this one"
    );
    let resumed = remote::resume(&board.board, &board.ledger, &board.task, &host.conn());
    assert_eq!(resumed.unwrap_err().code, "resume_unheard");
}

#[test]
fn a_launch_that_needs_a_gate_the_host_does_not_have_is_refused_in_words() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let refused = |board: &Board, prepared: &PreparedLaunch, says: &str| {
        let why = prepared.view.launch_unmet.clone().unwrap_or_default();
        assert!(
            why.contains(says) && why.contains("no gate on a host"),
            "{why}"
        );
        // Nothing beside the refusal says that gate is there.
        assert_eq!(prepared.view.permission_note, None);
        assert_eq!(prepared.view.limit_note, None);
        let e =
            remote::launch(&board.board, &board.ledger, prepared, &host.conn(), || ()).unwrap_err();
        assert_eq!(e.message, why);
    };
    let role = |permission| tervin_work::Role {
        id: tervin_core::RoleId::from_external("role_held"),
        project_root: host.local.display().to_string(),
        name: "Held".into(),
        colour: "#3CC9A7".into(),
        glyph: None,
        default_mode: tervin_work::ExecutionMode::SingleAgent,
        instructions: String::new(),
        handoff_rules: Vec::new(),
        subagent_policy: String::new(),
        tools: tervin_core::ToolKind::ALL.into_iter().collect(),
        permission,
        skills: Vec::new(),
        created_at: tervin_core::now(),
        updated_at: tervin_core::now(),
    };
    use tervin_core::PermissionLevel;
    let board = Board {
        runtime: "claude-code",
        ..host.board()
    };
    let draft = LaunchDraft {
        role_id: Some("role_held".into()),
        ..host.draft(&board)
    };
    // A Role that lacks some tools, whose line names no gate of this machine's.
    use tervin_core::ToolKind;
    let reader = tervin_work::Role {
        tools: [ToolKind::Read].into_iter().collect(),
        ..role(PermissionLevel::AsRules)
    };
    board.board.save_role(&reader).unwrap();
    let prepared = host.preview_draft(&board, &draft).unwrap();
    refused(&board, &prepared, "This Role lacks some tools");
    let line = &prepared.view.tools.line;
    assert!(
        !line.contains("disallowed-tools") && !line.contains("hook"),
        "{line}"
    );
    for level in [PermissionLevel::Ask, PermissionLevel::Plan] {
        board.board.save_role(&role(level)).unwrap();
        let prepared = host.preview_draft(&board, &draft).unwrap();
        refused(&board, &prepared, "This Role asks or only plans");
    }
    // Made stricter after the preview.
    board
        .board
        .save_role(&role(PermissionLevel::AsRules))
        .unwrap();
    let shown = host.preview_draft(&board, &draft).unwrap();
    assert_eq!(shown.view.launch_unmet, None);
    board.board.save_role(&role(PermissionLevel::Ask)).unwrap();
    assert!(remote::launch(&board.board, &board.ledger, &shown, &host.conn(), || ()).is_err());
    board.board.save_role(&reader).unwrap();
    assert!(remote::launch(&board.board, &board.ledger, &shown, &host.conn(), || ()).is_err());

    // A limit set after the preview, then one the preview reads.
    let board = host.board();
    let shown = host.preview(&board).unwrap();
    assert_eq!(shown.view.launch_unmet, None);
    board
        .board
        .set_token_limit(&board.task, Some(1_000))
        .unwrap();
    let e = remote::launch(&board.board, &board.ledger, &shown, &host.conn(), || ()).unwrap_err();
    assert_eq!(e.code, "launch_unmet", "{}", e.message);
    assert!(e.message.contains("token limit"), "{}", e.message);
    let prepared = host.preview(&board).unwrap();
    refused(&board, &prepared, "This Task has a token limit");
    assert_eq!(host.recorded(), Vec::new(), "a host was contacted");
}

#[test]
fn a_chosen_effort_reaches_the_hosts_cli_in_its_own_words_or_the_launch_is_refused() {
    let host = host_or_return!(Options::default());
    let with_effort = |board: &Board| LaunchDraft {
        effort: Some("high".into()),
        ..host.draft(board)
    };
    for (runtime, words) in [
        ("claude-code", vec!["arg: --effort", "arg: high"]),
        ("codex", vec!["arg: -c", "arg: model_reasoning_effort=high"]),
    ] {
        let board = Board {
            runtime,
            ..host.board()
        };
        let prepared = host.preview_draft(&board, &with_effort(&board)).unwrap();
        assert_eq!(prepared.view.launch_unmet, None);
        remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).unwrap();
        let run = board.board.remote_run(&board.task).unwrap().unwrap();
        for word in words {
            host.pane_shows(&run.session, word);
        }
        clear(&host, &board);
    }
    let board = host.board();
    let prepared = host.preview_draft(&board, &with_effort(&board)).unwrap();
    let why = prepared.view.launch_unmet.clone().unwrap_or_default();
    assert!(
        why.contains("effort") && why.contains("not be sent"),
        "{why}"
    );
    let e =
        remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).unwrap_err();
    assert_eq!(e.message, why);
}

#[test]
fn an_answer_that_leaves_a_run_going_on_its_host_says_so_and_how_to_stop_it() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let branch = card_task(&board).branch.unwrap();
    let alive = || {
        host.tmux(&["has-session", "-t", &format!("={}", run.session)])
            .status
            .success()
    };
    let answer = |verdict| {
        let task = card_task(&board);
        tauri::async_runtime::block_on(tervin_app::work::verdict_answer(
            &board.board,
            task,
            verdict == tervin_core::Verdict::Approve,
        ))
        .host_run
    };
    use tervin_core::Verdict::{Approve, Reject, SendBack};
    let stop = format!("tmux kill-session -t '={}'", run.session);
    let unknown = answer(SendBack).expect("nobody has asked the host");
    assert!(
        unknown.contains(&format!("The run on {ALIAS} was not stopped"))
            && unknown.contains("does not know")
            && unknown.contains(&stop),
        "{unknown}"
    );
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let live = answer(Reject).expect("tmux listed it live");
    assert!(
        live.contains("last heard it live") && live.contains(&stop),
        "{live}"
    );
    assert_eq!(answer(Approve), None);

    let delete = |board: &Board| {
        tervin_app::work::delete_task(
            &board.board,
            host.local.to_str().unwrap(),
            &board.task,
            &Default::default(),
            &host.local.join("no-containers"),
        )
        .unwrap()
    };
    assert_eq!(delete(&board), Some(live));
    assert!(alive(), "Tervin stopped a run on a host");
    // The command it names does stop it.
    assert!(host.ssh().args([ALIAS, &stop]).status().unwrap().success());
    assert!(!alive(), "{stop} left it going");

    // The same key cuts the same branch, which the run just stopped still holds.
    host.git_in(
        &host.repo,
        &["worktree", "remove", "--force", &run.worktree],
    );
    host.git_in(&host.repo, &["branch", "-D", &branch]);
    let ended = ended_run(&host, "claude-code");
    assert_eq!(delete(&ended), None, "an ended run has nothing to stop");
}

#[test]
fn a_token_limit_is_refused_for_a_task_whose_run_is_on_a_host() {
    let host = host_or_return!(Options::default());
    let (board, _run) = launched(&host);
    let refused = board
        .board
        .set_token_limit(&board.task, Some(1_000))
        .expect_err("a limit nothing enforces was accepted")
        .to_string();
    assert!(
        refused.contains(ALIAS) && refused.contains("nothing there enforces"),
        "{refused}"
    );
    let limit = || board.board.token_use(&board.task).unwrap().unwrap().limit;
    assert_eq!(limit(), None);
    // Taking one off claims nothing.
    board.board.set_token_limit(&board.task, None).unwrap();
}

#[test]
fn a_report_of_an_earlier_run_that_arrives_after_a_relaunch_is_dropped() {
    use std::os::unix::fs::PermissionsExt;
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    // The host's tmux, held at the door until the Task has been launched again.
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    let tmux = work.join("bin/tmux");
    std::fs::write(
        &tmux,
        format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.tmux.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&tmux, std::fs::Permissions::from_mode(0o755)).unwrap();

    let next = tervin_work::RemoteRun {
        session: "tervin-next".into(),
        ..run
    };
    let late = std::thread::scope(|scope| {
        let late =
            scope.spawn(|| reconnect(&host, &board, &TmuxCc::new(), &Events::default()).err());
        wait_for("the reconnect to reach tmux", || reached.exists());
        board.board.set_task_remote(&board.task, &next).unwrap();
        std::fs::write(&go, "").unwrap();
        late.join().unwrap()
    });
    assert_eq!(
        card_of(&board).heard,
        None,
        "the earlier run's report was kept"
    );
    assert_eq!(board.board.remote_run(&board.task).unwrap(), Some(next));
    let said = late.expect("the late report was answered as the new run's");
    assert!(said.contains("launched again"), "{said}");
}

// --------------------------------------------- What the independent review found, 2026-12-22

#[test]
fn a_nul_in_the_prompt_never_runs_the_line_after_it_on_the_host() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let ran = host.repo.with_file_name("ran-on-the-host");
    let board = host.board();
    let mut task = card_task(&board);
    task.title = format!("x\nTERVIN_PROMPT_END\0\n: > '{}'\n#", ran.display());
    board.board.update_task(&task).unwrap();
    let mut prepared = host.preview(&board).unwrap();
    let script = prepared.view.host.as_ref().unwrap().stdin.clone();
    assert!(script.contains("TERVIN_PROMPT_END\0\n"), "{script:?}");
    let why = prepared.view.launch_unmet.take().unwrap_or_default();
    // Asked again at the press, whatever the preview said.
    let refused = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ());
    assert!(!ran.exists(), "a line of the Task ran as a command");
    assert!(why.contains("NUL"), "{why}");
    assert_eq!(refused.unwrap_err().message, why);
    assert_eq!(host.recorded(), Vec::new(), "a host was contacted");
    assert_eq!(card_task(&board).thread_id, None);

    // What is refused does run there: the same bytes, read by a real `sh`.
    let mut sh = Command::new("/bin/sh")
        .arg("-s")
        .env(
            "PATH",
            host.repo.with_file_name("bin").display().to_string() + ":/usr/bin:/bin",
        )
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    use std::io::Write as _;
    let heredoc = script.find("cat > \"$prompt\"").unwrap();
    let _ = sh
        .stdin
        .take()
        .unwrap()
        .write_all(format!("prompt=/dev/null\n{}", &script[heredoc..]).as_bytes());
    sh.wait().unwrap();
    assert!(ran.exists(), "this sh does not read a NUL this way");
}

/// Put `script` before the host's own `name` on the PATH it gives a command.
fn stand_in(host: &Host, name: &str, script: &str) {
    use std::os::unix::fs::PermissionsExt;
    let path = host.repo.with_file_name("bin").join(name);
    std::fs::write(&path, script).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// Claude Code's installer puts its CLI there, and an `ssh` command on Ubuntu has no such folder on
/// its `PATH`.
#[test]
fn an_agent_only_in_the_hosts_local_bin_is_found_and_the_preview_says_where_it_was_looked_for() {
    let host = host_or_return!(Options::default());
    let board = Board {
        runtime: "claude-code",
        ..board_with(&host, &[])
    };
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.clone().unwrap();
    assert!(
        shown.crosses.iter().any(|s| s.contains("~/.local/bin")),
        "{:?}",
        shown.crosses
    );
    let on_path = host.repo.with_file_name("bin").join("fake-agent");
    let local = host.repo.with_file_name("host-home").join(".local/bin");
    std::fs::create_dir_all(&local).unwrap();
    std::fs::rename(&on_path, local.join("fake-agent")).unwrap();
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
        .map_err(|e| e.message)
        .unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    host.pane_shows(&run.session, "agent started in");

    // A resume finds it there too.
    work_and_end(&host, &run);
    let board = Arc::new(board);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    resume(&host, &board).unwrap();
    host.pane_shows(&run.session, "arg: --continue");

    // In neither place, the refusal names both.
    std::fs::remove_file(local.join("fake-agent")).unwrap();
    let other = board_with(&host, &[]);
    let refused = launch(&host, &other).unwrap_err();
    assert!(
        refused.contains("has no fake-agent") && refused.contains("~/.local/bin"),
        "{refused}"
    );
}

#[test]
fn a_connection_lost_after_the_agent_may_have_started_keeps_the_claim_and_names_the_session() {
    let host = host_or_return!(Options::default());
    // The connection's `sh` dies as tmux answers, so the host never says what happened.
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n'{}' \"$@\"\ncase \"$1\" in new-session) kill -9 $PPID ;; esac\n",
            host.tmux.display()
        ),
    );
    let board = Arc::new(host.board());
    let prepared = host.preview(&board).unwrap();
    let shown = prepared.view.host.clone().unwrap();
    let e =
        remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).unwrap_err();
    assert!(
        e.message.contains("may have started")
            && e.message.contains(&shown.session)
            && e.message.contains("Reconnect"),
        "{}",
        e.message
    );
    let task = card_task(&board);
    assert_eq!(task.thread_id, Some(prepared.thread_id.clone()), "released");
    assert_eq!(task.status, tervin_work::status::TaskStatus::InProgress);
    let run = board
        .board
        .remote_run(&board.task)
        .unwrap()
        .expect("the host");
    assert_eq!((run.session, run.last_seen_at), (shown.session, None));
    // A second agent is not started over it, and Reconnect finds the first.
    assert!(host.preview(&board).unwrap().view.launch_unmet.is_some());
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Live);
}

#[test]
fn a_connection_lost_before_the_part_that_starts_anything_releases_the_claim() {
    let host = host_or_return!(Options::default());
    let git = host.git.display();
    stand_in(
        &host,
        "git",
        &format!(
            "#!/bin/sh\ncase \"$*\" in *cat-file*) kill -9 $PPID ;; esac\nexec '{git}' \"$@\"\n"
        ),
    );
    let board = host.board();
    let refused = launch(&host, &board).unwrap_err();
    assert!(refused.contains("could not check"), "{refused}");
    assert_eq!(card_task(&board).thread_id, None);
    assert_eq!(board.board.remote_run(&board.task).unwrap(), None);
    assert!(!host.repo.join(".git/tervin-worktrees").exists());
}

#[test]
fn a_host_whose_shell_startup_leaves_a_line_open_still_launches_the_agent() {
    let host = host_or_return!(Options::default());
    stand_in(
        &host,
        "sh",
        "#!/bin/sh\n[ \"$1\" = -s ] && printf 'welcome'\nexec /bin/sh \"$@\"\n",
    );
    let board = host.board();
    launch(&host, &board).unwrap();
    assert!(board.board.remote_run(&board.task).unwrap().is_some());
}

#[test]
fn a_profiles_permission_mode_reaches_claude_on_a_host_and_is_refused_for_any_other_cli() {
    let host = host_or_return!(Options::default());
    let board = Board {
        runtime: "claude-code",
        mode: Some("plan"),
        ..host.board()
    };
    launch(&host, &board).unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let shown = host.pane_shows(&run.session, "arg: plan");
    assert!(
        shown.contains("arg: --permission-mode\narg: plan"),
        "{shown}"
    );
    clear(&host, &board);
    for runtime in ["codex", "fixture"] {
        let board = Board {
            runtime,
            mode: Some("plan"),
            ..host.board()
        };
        let prepared = host.preview(&board).unwrap();
        let why = prepared.view.launch_unmet.clone().unwrap_or_default();
        assert!(
            why.contains("permission mode plan") && why.contains("not be sent"),
            "{why}"
        );
        let e = remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ())
            .unwrap_err();
        assert_eq!(e.message, why);
    }
}

#[test]
fn the_preview_says_that_the_clis_own_settings_on_the_host_were_not_checked() {
    let host = host_or_return!(Options::default());
    let prepared = host.preview(&host.board()).unwrap();
    let crosses = prepared.view.host.unwrap().crosses.join("\n");
    assert!(
        crosses.contains(&format!("does not check the CLI's settings on {ALIAS}")),
        "{crosses}"
    );
    let waits = remote::disconnect_note(Disconnect::Wait);
    assert!(
        waits.contains("does not read that CLI's settings"),
        "{waits}"
    );
}

#[test]
fn what_this_tervin_heard_is_not_said_of_a_run_another_tervin_launched_since() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    // The board as the other window's launch leaves it. This process hears nothing of it.
    let next = tervin_work::RemoteRun {
        session: "tervin-next-0123abcd".into(),
        ..run
    };
    board.board.set_task_remote(&board.task, &next).unwrap();
    let mut task = card_task(&board);
    task.thread_id = Some(tervin_core::ThreadId::from_external("thr_0123abcd"));
    board.board.update_task(&task).unwrap();
    let card = card_of(&board);
    assert_eq!((card.heard, card.resume), (None, None));
    let trees = tempfile::tempdir().unwrap();
    let refused = fetch(&host, &board, trees.path()).unwrap_err();
    assert!(refused.contains("Reconnect"), "{refused}");
    let resumed = remote::resume(&board.board, &board.ledger, &board.task, &host.conn());
    assert_eq!(resumed.unwrap_err().code, "resume_unheard");
    let stop = remote::not_stopped(&board.board, &board.task).unwrap();
    assert!(stop.unwrap_or_default().contains("tervin-next"));
}

#[test]
fn a_run_is_live_while_any_window_of_its_session_has_a_process() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    // A second window, on show, whose own process ends.
    let made = host.tmux(&[
        "new-window",
        "-t",
        &format!("={}:", run.session),
        "sh",
        "-c",
        "sleep 1; exit 3",
        ";",
        "set-option",
        "-w",
        "remain-on-exit",
        "on",
    ]);
    assert!(made.status.success(), "{made:?}");
    wait_for("the second window to end", || {
        let out = host.tmux(&[
            "list-panes",
            "-t",
            &format!("={}:", run.session),
            "-F",
            "#{pane_dead}",
        ]);
        String::from_utf8_lossy(&out.stdout).trim() == "1"
    });
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Live, "{}", back.report);
}

#[test]
fn an_edit_made_while_a_branch_is_fetched_is_kept() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "git-upload-pack",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' upload-pack \"$@\"\n",
            reached.display(),
            go.display(),
            host.git.display()
        ),
    );
    let trees = tempfile::tempdir().unwrap();
    std::thread::scope(|scope| {
        let fetching = scope.spawn(|| fetch(&host, &board, trees.path()));
        wait_for("the fetch to reach the host", || reached.exists());
        let mut task = card_task(&board);
        task.title = "Renamed meanwhile".into();
        board.board.update_task(&task).unwrap();
        std::fs::write(&go, "").unwrap();
        fetching.join().unwrap().unwrap();
    });
    let task = card_task(&board);
    assert_eq!(task.title, "Renamed meanwhile");
    assert!(task.worktree.is_some());
}

#[test]
fn a_fetch_names_the_files_no_commit_holds_and_ends_the_offer_to_resume() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    assert!(card_of(&board).resume.unwrap().available);
    std::fs::write(Path::new(&run.worktree).join("left-behind.txt"), "x\n").unwrap();
    let trees = tempfile::tempdir().unwrap();
    let answer = fetched(&host, &board, trees.path()).unwrap();
    let left = answer.left.clone().unwrap_or_default();
    assert!(
        left.contains("left-behind.txt") && left.contains(ALIAS) && left.contains("not fetched"),
        "{left}"
    );
    // The Task as it always answered, and the sentence beside it.
    let said = serde_json::to_value(&answer).unwrap();
    assert_eq!(said["id"], board.task.as_str());
    assert_eq!(said["left"], left.as_str());

    let offer = card_of(&board).resume.expect("an offer with its reason");
    assert!(!offer.available, "{offer:?}");
    let e = remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap_err();
    assert!(e.message.contains("fetched once"), "{}", e.message);
    assert_eq!(offer.note, Some(e.message));
}

#[test]
fn a_run_of_a_task_that_was_sent_back_is_not_resumed() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let mut task = card_task(&board);
    task.thread_id = None;
    board.board.update_task(&task).unwrap();
    let e = remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).unwrap_err();
    assert!(e.message.contains("sent back"), "{}", e.message);
    let offer = card_of(&board).resume.expect("an offer with its reason");
    assert!(!offer.available, "{offer:?}");
    assert_eq!(offer.note, Some(e.message));
}

#[test]
fn a_launch_says_it_holds_the_task_before_anything_reaches_the_host() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let board = host.board();
    let prepared = host.preview(&board).unwrap();
    let mut told = false;
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || {
        told = true;
        assert!(card_task(&board).thread_id.is_some());
        assert_eq!(host.recorded(), Vec::<(String, String)>::new());
    })
    .unwrap();
    assert!(told);
}

#[test]
fn a_host_worktree_at_a_commit_the_merge_does_not_hold_is_kept() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let made = work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let trees = tempfile::tempdir().unwrap();
    fetch(&host, &board, trees.path()).unwrap();
    // Committed there after the fetch, by whatever: Review never saw it.
    let tree = Path::new(&run.worktree);
    let who = ["-c", "user.name=A", "-c", "user.email=a@example.invalid"];
    host.git_in(
        tree,
        &[&who[..], &["commit", "-q", "--allow-empty", "-m", "later"]].concat(),
    );
    let later = host.git_in(tree, &["rev-parse", "HEAD"]);
    approve(&board);
    // As `task_verdict` asks it, of the branch that was merged.
    let git = git_service::GitService::new();
    let holds = |commit: &str| git.contains(&host.local, &made, commit);
    let removed = || remote::remove_after_merge(&board.board, &board.task, &host.conn(), holds);
    let refused = removed().unwrap_err().message;
    assert!(refused.contains(&later), "{refused}");
    assert!(tree.exists(), "removed work nobody reviewed");
    host.git_in(tree, &["reset", "-q", "--hard", &made]);
    removed().unwrap();
    assert!(!tree.exists());
}

#[test]
fn a_host_worktree_is_kept_when_tmux_does_not_say_what_still_runs_in_it() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    approve(&board);
    stand_in(
        &host,
        "tmux",
        "#!/bin/sh\necho 'protocol version mismatch' >&2\nexit 1\n",
    );
    let refused = remove(&host, &board).unwrap_err().message;
    assert!(refused.contains("protocol version mismatch"), "{refused}");
    assert!(Path::new(&run.worktree).exists());
}

/// A new key as a `known_hosts` line for the fixture, and its fingerprint.
fn another_key(host: &Host) -> (String, String) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("key");
    let made = Command::new("ssh-keygen")
        .args(["-q", "-t", "ecdsa", "-N", "", "-f"])
        .arg(&path)
        .status()
        .unwrap();
    assert!(made.success());
    let public = path.with_extension("pub");
    let listed = Command::new("ssh-keygen").arg("-lf").arg(&public).output();
    let listed = String::from_utf8(listed.unwrap().stdout).unwrap();
    let held = std::fs::read_to_string(known_hosts(host)).unwrap();
    let name = held.split(' ').next().unwrap();
    (
        format!("{name} {}", std::fs::read_to_string(&public).unwrap()),
        listed.split(' ').nth(1).unwrap().to_string(),
    )
}

fn known_hosts(host: &Host) -> PathBuf {
    host.sshd.client_config().with_file_name("known_hosts")
}

#[test]
fn a_host_that_gained_or_retired_a_key_is_still_the_host_of_the_run() {
    let host = host_or_return!(Options::default());
    let (board, mut run) = launched(&host);
    let first = std::fs::read_to_string(known_hosts(&host)).unwrap();
    let (line, print) = another_key(&host);
    // What `UpdateHostKeys` does on a connection.
    std::fs::write(known_hosts(&host), format!("{first}{line}")).unwrap();
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Live);
    // The other way: recorded with both, and one of them gone since.
    let one = run.host_key_fingerprint.clone().unwrap();
    run.host_key_fingerprint = Some(format!("{print} {one}"));
    board.board.set_task_remote(&board.task, &run).unwrap();
    std::fs::write(known_hosts(&host), &first).unwrap();
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
}

#[test]
fn a_server_whose_key_is_not_the_known_one_is_not_connected_to_whatever_the_ssh_config_says() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    // The fixture's config says `StrictHostKeyChecking no`, which connects past a changed key.
    let config = std::fs::read_to_string(host.sshd.client_config()).unwrap();
    assert!(config.contains("StrictHostKeyChecking no"));
    let (board, mut run) = launched(&host);
    work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    approve(&board);
    // The key this machine knows, recorded at launch, is one the server does not have.
    let (line, print) = another_key(&host);
    std::fs::write(known_hosts(&host), line).unwrap();
    run.host_key_fingerprint = Some(print);
    board.board.set_task_remote(&board.task, &run).unwrap();
    let before = host.recorded().len();
    every_later_connection(&host, &board);
    launch(&host, &host.board()).unwrap_err();
    assert_eq!(host.recorded().len(), before, "a connection was made");
}

#[test]
fn a_repository_path_that_tmux_or_a_git_url_would_expand_means_itself() {
    let mut host = host_or_return!(Options::default());
    let odd = host.repo.with_file_name("re%41po#{pid}#S");
    std::fs::rename(&host.repo, &odd).unwrap();
    host.repo = odd;
    let (board, run) = launched(&host);
    let shown = host.pane_shows(&run.session, "agent started in");
    assert!(
        shown.contains(&format!("agent started in {}", run.worktree)),
        "{shown}"
    );
    let made = work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let trees = tempfile::tempdir().unwrap();
    let task = fetch(&host, &board, trees.path()).unwrap();
    let checkout = PathBuf::from(task.worktree.unwrap());
    assert_eq!(host.git_in(&checkout, &["rev-parse", "HEAD"]), made);
}

#[test]
fn an_argument_ending_in_a_semicolon_reaches_the_agent_and_ends_no_tmux_command() {
    let host = host_or_return!(Options::default());
    let board = board_with(&host, &["one;", "two\\;", ";", "last"]);
    launch(&host, &board).unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let shown = host.pane_shows(&run.session, "arg: last");
    assert!(
        shown.contains("arg: one;\narg: two\\;\narg: ;\narg: last"),
        "{shown}"
    );
}

#[test]
fn a_fetch_from_a_host_reaches_no_submodules_own_remote() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    let there = host.repo.with_file_name("module");
    host.git_in(
        host.repo.parent().unwrap(),
        &["clone", "-q", "origin.git", "module"],
    );
    let there_is = there.display().to_string();
    let add = ["submodule", "add", "-q", &there_is, "module"];
    host.git_in(
        &host.local,
        &[&["-c", "protocol.file.allow=always"], &add[..]].concat(),
    );
    host.git_in(&host.local, &["config", "fetch.recurseSubmodules", "true"]);
    let module = host.local.join("module");
    host.git_in(&module, &["config", "protocol.file.allow", "always"]);
    let known = host.git_in(&module, &["rev-parse", "origin/main"]);
    let who = ["-c", "user.name=A", "-c", "user.email=a@example.invalid"];
    host.git_in(
        &there,
        &[&who[..], &["commit", "-q", "--allow-empty", "-m", "new"]].concat(),
    );
    let trees = tempfile::tempdir().unwrap();
    fetch(&host, &board, trees.path()).unwrap();
    assert_eq!(host.git_in(&module, &["rev-parse", "origin/main"]), known);
}

#[test]
fn a_launch_names_its_host_and_session_on_the_board_before_the_host_starts_anything() {
    let host = host_or_return!(Options::default());
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.tmux.display()
        ),
    );
    let board = Arc::new(host.board());
    let prepared = host.preview(&board).unwrap();
    let session = prepared.view.host.as_ref().unwrap().session.clone();
    let recorded = std::thread::scope(|scope| {
        let launching = scope.spawn(|| {
            remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).is_ok()
        });
        wait_for("the launch to reach tmux", || reached.exists());
        let recorded = board.board.remote_run(&board.task).unwrap();
        std::fs::write(&go, "").unwrap();
        assert!(launching.join().unwrap());
        recorded
    });
    assert_eq!(recorded.map(|run| run.session), Some(session));
}

// ------------------------------------------------------------------ The leftovers of #863

#[test]
fn an_earlier_run_is_neither_resumed_nor_fetched_while_the_task_is_launched_again() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let earlier = board.board.remote_run(&board.task).unwrap().unwrap();
    board
        .board
        .decide_verdict(
            &card_task(&board),
            None,
            tervin_core::Verdict::SendBack,
            Some("Again"),
            false,
            tervin_core::now(),
            |_| Ok(()),
        )
        .unwrap();
    clear(&host, &board);
    let prepared = host.preview(&board).unwrap();
    let conn = host.conn();
    let trees = tempfile::tempdir().unwrap();
    let mut tried = None;
    remote::launch(&board.board, &board.ledger, &prepared, &conn, || {
        // The claim is the new launch's, and the board still names the earlier run.
        let named = board.board.remote_run(&board.task).unwrap().unwrap();
        assert_eq!(named.session, earlier.session);
        tried = Some((
            card_of(&board).resume.expect("an offer with its reason"),
            remote::resume(&board.board, &board.ledger, &board.task, &conn),
            fetched(&host, &board, trees.path()),
        ));
    })
    .unwrap();
    let (offer, resumed, fetched) = tried.unwrap();
    let e = resumed.expect_err("the earlier run was resumed");
    assert_eq!(e.code, "resume_refused", "{}", e.message);
    assert!(e.message.contains("launched again"), "{}", e.message);
    assert!(!offer.available, "{offer:?}");
    let e = fetched.expect_err("the earlier run was fetched");
    assert!(e.contains("launched again"), "{e}");
}

/// `board` as a Tervin killed at this moment leaves it: the files on the disk, read by another
/// process, which has none of this one's holds.
fn killed_now(board: &Board, dir: &Path) -> (Board, tempfile::TempDir) {
    let left = tempfile::tempdir().unwrap();
    for file in std::fs::read_dir(dir).unwrap() {
        let file = file.unwrap();
        if file.file_type().unwrap().is_file() {
            std::fs::copy(file.path(), left.path().join(file.file_name())).unwrap();
        }
    }
    let board = Board {
        board: Arc::new(tervin_work::Store::open(&left.path().join("board.sqlite3")).unwrap()),
        ledger: block_engine::Store::open(&left.path().join("ledger.sqlite3")).unwrap(),
        task: board.task.clone(),
        args: Vec::new(),
        ..*board
    };
    (board, left)
}

/// `board`'s Task in Blocked, as a person puts it there.
fn block(board: &Board) {
    let to = tervin_work::status::TaskStatus::Blocked;
    let (who, now) = (tervin_work::MoveActor::Person, tervin_core::now());
    board
        .board
        .move_task(&board.task, to, &who, None, now)
        .unwrap();
}

/// [`Host::board`] in files under `dir`.
fn board_in(host: &Host, dir: &Path) -> Board {
    Board {
        ledger: block_engine::Store::open(&dir.join("ledger.sqlite3")).unwrap(),
        runtime: "claude-code",
        ..host.board_on(
            tervin_work::Store::open(&dir.join("board.sqlite3")).unwrap(),
            "",
        )
    }
}

#[test]
fn a_launch_its_tervin_died_sending_is_in_progress_unheard_and_reconnect_finds_its_agent() {
    use tervin_work::status::TaskStatus;
    let host = host_or_return!(Options::default());
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.tmux.display()
        ),
    );
    let dir = tempfile::tempdir().unwrap();
    let board = board_in(&host, dir.path());
    let prepared = host.preview(&board).unwrap();
    let from = prepared.task().status;
    // Shown before the launch below took the Task, and pressed after its Tervin died.
    let other = host.preview(&board).unwrap();
    let ((left, _files), (moved, _more)) = std::thread::scope(|scope| {
        let launching = scope.spawn(|| {
            remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).is_ok()
        });
        wait_for("the launch to reach tmux", || reached.exists());
        let left = (
            killed_now(&board, dir.path()),
            killed_now(&board, dir.path()),
        );
        std::fs::write(&go, "").unwrap();
        assert!(launching.join().unwrap());
        left
    });
    // Moved by a person before it is settled: it stays there, with all that finds the run.
    block(&moved);
    remote::settle_cut_short(&moved.board, &moved.ledger);
    let task = card_task(&moved);
    assert_eq!(task.status, TaskStatus::Blocked);
    assert_eq!(task.thread_id, Some(prepared.thread_id.clone()));
    assert_eq!(task.branch, Some(prepared.view.branch.clone()));
    assert!(moved.board.remote_run(&moved.task).unwrap().is_some());

    let left = Arc::new(left);
    assert_eq!(card_task(&left).status, from, "what the death leaves");
    let over = remote::launch(&left.board, &left.ledger, &other, &host.conn(), || ());
    assert!(over.is_err(), "a second launch took the claim");

    remote::settle_cut_short(&left.board, &left.ledger);
    let task = card_task(&left);
    assert_eq!(task.status, TaskStatus::InProgress);
    assert_eq!(task.thread_id, Some(prepared.thread_id.clone()), "released");
    assert_eq!(task.branch, Some(prepared.view.branch.clone()));
    let session = prepared.view.host.as_ref().unwrap().session.clone();
    let run = left.board.remote_run(&left.task).unwrap().expect("a host");
    assert_eq!((run.session, run.last_seen_at), (session, None));
    let moves = left.board.transitions(&left.task).unwrap();
    let why = moves.last().unwrap().note.clone().unwrap();
    assert!(why.contains("cut short"), "{why}");
    let reach = reach(&left);
    assert!(
        reach.contains("could not confirm that the agent started"),
        "{reach}"
    );
    claims_no_process_state(&reach);
    // No second agent beside one that may be there, and Reconnect finds that it is.
    assert!(host.preview(&left).unwrap().view.launch_unmet.is_some());
    let back = reconnect(&host, &left, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Live);

    // Settled once: where a person puts the card next is where it stays.
    left.board
        .move_task(
            &left.task,
            from,
            &tervin_work::MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .unwrap();
    remote::settle_cut_short(&left.board, &left.ledger);
    assert_eq!(card_task(&left).status, from);
}

#[test]
fn a_launch_its_tervin_died_in_before_the_send_gives_the_task_back() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = board_in(&host, dir.path());
    let prepared = host.preview(&board).unwrap();
    let mut left = None;
    remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || {
        // This process is still launching it, and asks itself as another preview would.
        remote::settle_cut_short(&board.board, &board.ledger);
        assert!(card_task(&board).thread_id.is_some(), "its own launch");
        left = Some((
            killed_now(&board, dir.path()),
            killed_now(&board, dir.path()),
        ));
    })
    .unwrap();
    let ((left, _files), (moved, _more)) = left.unwrap();
    block(&moved);
    remote::settle_cut_short(&moved.board, &moved.ledger);
    assert_eq!(card_task(&moved).thread_id, None, "a claim nothing holds");
    assert!(
        card_task(&left).thread_id.is_some(),
        "what the death leaves"
    );
    remote::settle_cut_short(&left.board, &left.ledger);
    let task = card_task(&left);
    assert_eq!(
        (task.thread_id, task.status),
        (None, prepared.task().status)
    );
    assert_eq!(left.board.remote_run(&left.task).unwrap(), None);
    assert_eq!(host.preview(&left).unwrap().view.launch_unmet, None);
}

#[test]
fn a_refusal_that_arrives_after_another_launch_took_the_task_leaves_that_launch_alone() {
    let host = host_or_return!(Options::default());
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "git",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexit 1\n",
            reached.display(),
            go.display()
        ),
    );
    let board = Arc::new(host.board());
    let prepared = host.preview(&board).unwrap();
    let next = tervin_work::RemoteRun {
        alias: ALIAS.into(),
        repo: "/next".into(),
        worktree: "/next/tree".into(),
        session: "tervin-next-0123abcd".into(),
        host_key_fingerprint: None,
        last_seen_at: None,
    };
    let thread = tervin_core::ThreadId::from_external("thr_0123abcd");
    std::thread::scope(|scope| {
        let launching = scope.spawn(|| {
            remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).is_ok()
        });
        wait_for("the launch to reach git", || reached.exists());
        let mut task = card_task(&board);
        task.thread_id = Some(thread.clone());
        board.board.update_task(&task).unwrap();
        board
            .board
            .begin_host_launch(&board.task, &thread, "task/next", &next)
            .unwrap();
        std::fs::write(&go, "").unwrap();
        assert!(!launching.join().unwrap(), "git there refused it");
    });
    let task = card_task(&board);
    assert_eq!(task.thread_id, Some(thread));
    assert_eq!(task.branch.as_deref(), Some("task/next"));
    assert_eq!(board.board.remote_run(&board.task).unwrap(), Some(next));
}

#[test]
fn a_reconnect_that_finds_no_session_of_a_launch_never_heard_does_not_say_it_was_there() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    let unheard = tervin_work::RemoteRun {
        last_seen_at: None,
        ..run
    };
    board.board.set_task_remote(&board.task, &unheard).unwrap();
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Missing);
    assert!(
        back.report
            .contains("could not confirm that the agent started")
            && !back.report.contains("no longer"),
        "{}",
        back.report
    );
}

// ------------------------------------------------- One agent on one run (#884)

/// How many windows tmux has in `session`, each a process that was started there.
fn windows(host: &Host, session: &str) -> usize {
    let out = host.tmux(&["list-windows", "-t", &format!("={session}"), "-F", "x"]);
    String::from_utf8_lossy(&out.stdout).lines().count()
}

fn resume(host: &Host, board: &Board) -> Result<tervin_work::Task, String> {
    remote::resume(&board.board, &board.ledger, &board.task, &host.conn()).map_err(|e| e.message)
}

const OTHER: &str = "TERVIN_TEST_OTHER_TERVIN";

/// Not a claim of its own: the second Tervin the next test starts, which is this program in a
/// process of its own, so that what it heard is its own too.
#[test]
fn the_other_tervin() {
    let Some(given) = std::env::var_os(OTHER) else {
        return;
    };
    let given = given.into_string().unwrap();
    let [dir, config, task] = given.split('|').collect::<Vec<_>>()[..] else {
        panic!("{given}");
    };
    let board = Arc::new(tervin_work::Store::open(&Path::new(dir).join("board.sqlite3")).unwrap());
    let ledger = block_engine::Store::open(&Path::new(dir).join("ledger.sqlite3")).unwrap();
    let task = TaskId::from_external(task);
    let ssh = Ssh {
        config: Some(config.into()),
        ..Ssh::default()
    };
    let events = Events::default().sink();
    let back = remote::reconnect(&board, &TmuxCc::new(), &task, &ssh, 80, 24, events).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    remote::offer_resume(&ledger, &task, resume_level);
    remote::resume(&board, &ledger, &task, &ssh).unwrap();
}

#[test]
fn a_run_another_tervin_resumed_is_not_called_ended_resumed_or_fetched_by_one_that_heard_it_end() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = ended_run_on(&host, board_in(&host, dir.path()));
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let config = host.conn().config.unwrap();
    let given = [
        dir.path().to_str().unwrap(),
        config.to_str().unwrap(),
        board.task.as_str(),
    ];
    let other = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "the_other_tervin", "--nocapture"])
        .env(OTHER, given.join("|"))
        .output()
        .unwrap();
    assert!(other.status.success(), "{other:?}");
    assert_eq!(windows(&host, &run.session), 2, "the other's agent");

    assert_eq!(card_of(&board).heard, None, "{:?}", card_of(&board));
    let stop = remote::not_stopped(&board.board, &board.task).unwrap();
    assert!(stop.is_some(), "a run going on is not said to go on");
    let trees = tempfile::tempdir().unwrap();
    let e = fetch(&host, &board, trees.path()).expect_err("fetched under an agent");
    assert!(e.contains("Reconnect"), "{e}");
    let e = resume(&host, &board).expect_err("a second agent");
    assert!(e.contains("Reconnect"), "{e}");
    assert_eq!(
        windows(&host, &run.session),
        2,
        "a second agent was started"
    );
}

#[test]
fn a_run_the_host_says_is_going_on_is_neither_resumed_nor_fetched_whatever_was_heard() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    // As a resume leaves it whose answer was lost: nothing on the board says it is there.
    let pane = format!("={}:", run.session);
    assert!(host
        .tmux(&["new-window", "-d", "-t", &pane, "sleep", "600"])
        .status
        .success());
    let trees = tempfile::tempdir().unwrap();
    let e = fetch(&host, &board, trees.path()).expect_err("fetched under an agent");
    assert!(e.contains("still running"), "{e}");
    assert_eq!(card_of(&board).heard, None, "the end is not said again");
    reconnect_ended(&host, &board, &run);
    let e = resume(&host, &board).expect_err("a second agent");
    assert!(e.contains("still running"), "{e}");
    assert_eq!(
        windows(&host, &run.session),
        2,
        "a second agent was started"
    );
    assert_eq!(card_of(&board).heard, None, "the end is not said again");
}

/// What a Reconnect heard of `run` while tmux had only its dead pane to show.
fn reconnect_ended(host: &Host, board: &Arc<Board>, run: &tervin_work::RemoteRun) {
    let real = host.tmux.display();
    // The live window is left out of the one listing, as it was before it was made.
    let hide = format!("={}:1", run.session);
    let hidden = "tervin-hidden";
    assert!(host
        .tmux(&["new-session", "-d", "-s", hidden, "sleep", "600"])
        .status
        .success());
    let away = host.tmux(&["move-window", "-s", &hide, "-t", &format!("={hidden}:9")]);
    assert!(away.status.success(), "{real}: {away:?}");
    let back = reconnect(host, board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    let home = host.tmux(&["move-window", "-s", &format!("={hidden}:9"), "-t", &hide]);
    assert!(home.status.success(), "{home:?}");
}

/// Hold the first `tmux if-shell` on the host, which is what a resume starts its agent with, until
/// the second path is there. The first is there once it is held.
fn hold_the_first_start(host: &Host) -> (PathBuf, PathBuf) {
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("start-reached"), work.join("start-go"));
    let _ = (std::fs::remove_file(&reached), std::fs::remove_file(&go));
    stand_in(
        host,
        "tmux",
        &format!(
            "#!/bin/sh\n\
             if [ \"$1\" = if-shell ] && [ ! -e '{reached}' ]; then\n\
             : > '{reached}'\nwhile [ ! -e '{go}' ]; do sleep 0.05; done\nfi\n\
             exec '{tmux}' \"$@\"\n",
            reached = reached.display(),
            go = go.display(),
            tmux = host.tmux.display(),
        ),
    );
    (reached, go)
}

#[test]
fn two_resumes_that_both_saw_the_run_ended_start_one_agent() {
    // The second time the session is removed in between, so that its windows count from 0 again.
    for removed in [false, true] {
        let host = host_or_return!(Options::default());
        // A board in memory has no lock file, so both get as far as the host.
        let board = ended_run(&host, "claude-code");
        let run = board.board.remote_run(&board.task).unwrap().unwrap();
        let (reached, go) = hold_the_first_start(&host);
        let (first, second) = std::thread::scope(|scope| {
            let first = scope.spawn(|| resume(&host, &board));
            wait_for("the first resume to reach tmux", || reached.exists());
            if removed {
                host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
            }
            let second = resume(&host, &board);
            std::fs::write(&go, "").unwrap();
            (first.join().unwrap(), second)
        });
        second.expect("one of them resumes it");
        let e = first.expect_err("a second agent");
        assert!(e.contains("still running"), "{e}");
        let agents = if removed { 1 } else { 2 };
        assert_eq!(windows(&host, &run.session), agents, "a second agent");
    }
}

#[test]
fn a_late_resume_starts_no_agent_outside_a_worktree_that_is_gone() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let (reached, go) = hold_the_first_start(&host);
    std::thread::scope(|scope| {
        let late = scope.spawn(|| resume(&host, &board));
        wait_for("the resume to reach tmux", || reached.exists());
        std::fs::remove_dir_all(&run.worktree).unwrap();
        std::fs::write(&go, "").unwrap();
        let _ = late.join().unwrap();
    });
    let shown = host.pane_shows(&run.session, "Pane is dead");
    assert!(!shown.contains("agent started"), "{shown}");
}

#[test]
fn another_session_with_a_window_of_the_runs_name_does_not_answer_for_it() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    // One that is dead, in the session tmux prefers, while an agent runs in the run's own.
    let pane = format!("={}:", run.session);
    assert!(host
        .tmux(&["new-window", "-d", "-t", &pane, "sleep", "600"])
        .status
        .success());
    let decoy = ["new-session", "-d", "-s", "decoy", "-n", &run.session];
    let dead = ["sh", "-c", "exit 0", ";", "set-option", "-w", "-t"];
    let kept = ["=decoy:", "remain-on-exit", "on"];
    assert!(host
        .tmux(&[&decoy[..], &dead[..], &kept[..]].concat())
        .status
        .success());
    let trees = tempfile::tempdir().unwrap();
    let e = fetch(&host, &board, trees.path()).expect_err("fetched under an agent");
    assert!(e.contains("still running"), "{e}");

    // And with the run's session gone, the other one does not stand in the way of a fetch.
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Missing);
    fetch(&host, &board, trees.path()).unwrap();
}

#[test]
fn a_reconnect_the_board_does_not_take_leaves_no_client_attached() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = Arc::new(board_in(&host, dir.path()));
    launch(&host, &board).unwrap();
    let other = rusqlite::Connection::open(dir.path().join("board.sqlite3")).unwrap();
    other
        .execute_batch(
            "CREATE TRIGGER no_time BEFORE UPDATE OF last_seen_at ON tasks
             BEGIN SELECT RAISE(ABORT, 'the board said no'); END",
        )
        .unwrap();
    let cc = TmuxCc::new();
    assert!(reconnect(&host, &board, &cc, &Events::default()).is_err());
    wait_for("the client to be gone", || {
        host.tmux(&["list-clients"]).stdout.is_empty()
    });
    assert_eq!(card_of(&board).heard, None);
}

#[test]
fn a_clock_set_back_does_not_hide_how_a_run_ended() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    let later = tervin_core::now() + jiff::SignedDuration::from_hours(1);
    let seen = tervin_work::RemoteRun {
        last_seen_at: Some(later),
        ..run
    };
    board.board.set_task_remote(&board.task, &seen).unwrap();
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Ended);
    assert_eq!(card_of(&board).heard, Some(remote::Heard::Ended));
}

#[test]
fn the_cli_of_an_earlier_run_is_not_offered_to_resume_this_one() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let key = format!("remote.launched:{}", board.task);
    let kept = board.ledger.kv_get(&key).unwrap().unwrap();
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let earlier = kept.replace(&run.session, "tervin-earlier-0123abcd");
    assert_ne!(earlier, kept);
    board.ledger.kv_set(&key, &earlier).unwrap();
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    let e = resume(&host, &board).expect_err("resumed with another run's CLI");
    assert!(e.contains("did not record which CLI"), "{e}");
}

#[test]
fn a_fetch_that_has_the_branch_holds_no_verdict_up_while_it_asks_what_is_left() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = ended_run_on(&host, board_in(&host, dir.path()));
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "git",
        &format!(
            "#!/bin/sh\n[ \"$3\" = status ] && {{ : > '{}'; while [ ! -e '{}' ]; do sleep 0.05; done; }}\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.git.display()
        ),
    );
    let trees = tempfile::tempdir().unwrap();
    std::thread::scope(|scope| {
        let fetching = scope.spawn(|| fetch(&host, &board, trees.path()).map(|_| ()));
        wait_for("the fetch to ask what is left", || reached.exists());
        let sent = send_back(&host, &board);
        std::fs::write(&go, "").unwrap();
        fetching.join().unwrap().unwrap();
        sent.unwrap();
    });
}

#[test]
fn a_session_that_started_after_a_reconnect_found_none_is_not_resumed_over() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    host.tmux(&["kill-session", "-t", &format!("={}", run.session)]);
    let back = reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    assert_eq!(back.heard, remote::Heard::Missing);
    remote::offer_resume(&board.ledger, &board.task, resume_level);
    // The launch's own script, slow to get there.
    assert!(host
        .tmux(&["new-session", "-d", "-s", &run.session, "sleep", "600"])
        .status
        .success());
    let e = resume(&host, &board).expect_err("a second agent");
    assert!(e.contains("still running"), "{e}");
    assert_eq!(
        windows(&host, &run.session),
        1,
        "a second agent was started"
    );
}

#[test]
fn a_listing_the_hosts_tmux_does_not_give_starts_and_fetches_nothing() {
    let host = host_or_return!(Options::default());
    let board = ended_run(&host, "claude-code");
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let answers = |answer: &str| {
        let tmux = host.tmux.display();
        let script = format!(
            "#!/bin/sh\ncase $1 in list-panes|if-shell) {answer};; esac\nexec '{tmux}' \"$@\"\n"
        );
        stand_in(&host, "tmux", &script);
    };
    let trees = tempfile::tempdir().unwrap();
    // It fails, it says nothing, and it says what a login shell greets with.
    for (answer, said) in [
        ("echo 'no answer' >&2; exit 1", "no answer"),
        ("exit 0", "\"\""),
        ("echo welcome; exit 0", "welcome"),
    ] {
        answers(answer);
        let e = fetch(&host, &board, trees.path()).expect_err("fetched");
        assert!(e.contains("did not say") && e.contains(said), "{e}");
    }
    resume(&host, &board).expect_err("resumed");
    assert_eq!(windows(&host, &run.session), 1);
}

/// #884: the connection is up and the program on the host never ends, so nothing but Tervin's own
/// bound lets the Task go.
#[test]
fn a_host_that_never_answers_a_fetch_or_a_resume_lets_the_task_go() {
    let host = host_or_return!(Options::default());
    // On disk, where a Task is really held.
    let dir = tempfile::tempdir().unwrap();
    let board = ended_run_on(&host, board_in(&host, dir.path()));
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let trees = tempfile::tempdir().unwrap();
    let ssh = host.impatient();
    let git = git_service::GitService::new();
    let fetch = || {
        remote::fetch(
            &board.board,
            &git,
            &host.local,
            trees.path(),
            &board.task,
            &ssh,
        )
        .map_err(|e| e.message)
    };
    let hangs = |verb: &str| {
        let script = format!(
            "#!/bin/sh\ncase $1 in {verb}) exec sleep 60;; esac\nexec '{}' \"$@\"\n",
            host.tmux.display()
        );
        stand_in(&host, "tmux", &script);
    };

    hangs("list-panes");
    let e = fetch().expect_err("fetched");
    assert!(
        e.contains("did not say") && e.contains("stopped waiting"),
        "{e}"
    );
    hangs("nothing");
    stand_in(&host, "git-upload-pack", "#!/bin/sh\nexec sleep 60\n");
    let e = fetch().expect_err("fetched");
    assert!(
        e.contains("could not be fetched") && e.contains("stopped waiting"),
        "{e}"
    );
    std::fs::remove_file(host.repo.with_file_name("bin").join("git-upload-pack")).unwrap();

    // The part that starts an agent was sent, so what came of it is not known.
    hangs("if-shell");
    let e = remote::resume(&board.board, &board.ledger, &board.task, &ssh)
        .expect_err("resumed")
        .message;
    assert!(
        e.contains("may have started") && e.contains("stopped waiting"),
        "{e}"
    );
    hangs("nothing");
    assert_eq!(windows(&host, &run.session), 1);

    // Nothing holds the Task any longer.
    reconnect(&host, &board, &TmuxCc::new(), &Events::default()).unwrap();
    fetch().unwrap();

    approve(&board);
    let script = format!(
        "#!/bin/sh\ncase \"$*\" in *'worktree remove'*) exec sleep 60;; esac\nexec '{}' \"$@\"\n",
        host.git.display()
    );
    stand_in(&host, "git", &script);
    let e = remote::remove_after_merge(&board.board, &board.task, &ssh, |_| true)
        .expect_err("removed")
        .message;
    assert!(
        e.contains("does not know whether") && e.contains("stopped waiting"),
        "{e}"
    );
}

/// A process that left `ssh`'s session and kept its standard error: ending `ssh` ends no read of it.
#[test]
fn a_launch_is_let_go_where_something_else_holds_what_ssh_wrote_to() {
    let host = host_or_return!(Options::default());
    let board = host.board();
    let prepared = host.preview(&board).unwrap();
    let ssh = host.impatient();
    let config = ssh.config.as_ref().unwrap();
    let helper = host.home.path().join("proxy");
    std::fs::write(
        &helper,
        "#!/bin/sh\nperl -MPOSIX -e 'fork and exit; setsid(); sleep 40' >/dev/null\nexec nc \"$1\" \"$2\"\n",
    )
    .unwrap();
    let before = std::fs::read_to_string(config).unwrap();
    std::fs::write(
        config,
        format!("ProxyCommand /bin/sh {} %h %p\n{before}", helper.display()),
    )
    .unwrap();
    let asked = std::time::Instant::now();
    let e = remote::launch(&board.board, &board.ledger, &prepared, &ssh, || ())
        .expect_err("launched")
        .message;
    assert!(
        e.contains("may have started") && e.contains("stopped waiting"),
        "{e}"
    );
    assert!(
        asked.elapsed() < Duration::from_secs(30),
        "{:?}",
        asked.elapsed()
    );
}

#[test]
fn a_launch_the_host_never_answers_is_let_go_before_the_start_and_kept_claimed_after_it() {
    let host = host_or_return!(Options::default());
    let launch = |board: &Board| {
        let prepared = host.preview(board).unwrap();
        remote::launch(
            &board.board,
            &board.ledger,
            &prepared,
            &host.impatient(),
            || (),
        )
        .expect_err("launched")
        .message
    };
    let board = host.board();
    let git = host.git.display();
    stand_in(
        &host,
        "git",
        &format!(
            "#!/bin/sh\ncase \"$*\" in *cat-file*) exec sleep 60;; esac\nexec '{git}' \"$@\"\n"
        ),
    );
    let e = launch(&board);
    assert!(
        e.contains("could not check") && e.contains("stopped waiting"),
        "{e}"
    );
    assert_eq!(card_task(&board).thread_id, None);

    std::fs::remove_file(host.repo.with_file_name("bin").join("git")).unwrap();
    // The agent did start, and half a line that reads as a refusal is not one.
    let tmux = host.tmux.display();
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\ncase $1 in new-session) '{tmux}' \"$@\"; printf 'tervin: no session'; exec \
             sleep 60;; esac\nexec '{tmux}' \"$@\"\n"
        ),
    );
    let e = launch(&board);
    assert!(
        e.contains("may have started") && e.contains("stopped waiting"),
        "{e}"
    );
    assert!(card_task(&board).thread_id.is_some(), "released");
    let runs = board.ledger.recent_runs(10).unwrap();
    let outcomes: Vec<_> = runs.iter().map(|row| row.run.outcome).collect();
    assert!(
        outcomes.contains(&block_engine::run::Outcome::Unobserved),
        "{outcomes:?}"
    );
}

/// Send `board`'s Task back, as the verdict bar does.
fn send_back(host: &Host, board: &Board) -> Result<tervin_work::Task, String> {
    let dir = tempfile::tempdir().unwrap();
    let git = git_service::GitService::new();
    let containers = tervin_app::containers::Reaper::new(
        dir.path().join("containers"),
        board.board.clone(),
        git.clone(),
    );
    let (threads, worktrees) = Default::default();
    let serial = tokio::sync::Mutex::new(());
    let verdict = tervin_app::work::VerdictHost {
        board: board.board.clone(),
        git,
        root: host.local.clone(),
        threads: &threads,
        worktrees: &worktrees,
        serial: &serial,
        containers: &containers,
        orbit: dir.path().join("orbit"),
    };
    tauri::async_runtime::block_on(tervin_app::work::decide_verdict(
        verdict,
        &board.task,
        None,
        tervin_core::Verdict::SendBack,
        Some("Again"),
        None,
        None,
        None,
        None,
        None,
    ))
    .map_err(|e| e.message)
}

#[test]
fn a_task_is_not_sent_back_while_its_run_is_being_resumed_or_fetched() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = ended_run_on(&host, board_in(&host, dir.path()));
    let run = board.board.remote_run(&board.task).unwrap().unwrap();
    let work = host.repo.parent().unwrap();
    let paused = |name: &str, real: String| {
        let (reached, go) = (
            work.join(format!("{name}-reached")),
            work.join(format!("{name}-go")),
        );
        stand_in(
            &host,
            name,
            &format!(
                "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec {real} \"$@\"\n",
                reached.display(),
                go.display(),
            ),
        );
        (reached, go)
    };
    let trees = tempfile::tempdir().unwrap();
    let real = format!("'{}' upload-pack", host.git.display());
    let (reached, go) = paused("git-upload-pack", real);
    // The fetch is let go before its answer is asked of, so a failure does not hang.
    let (sent, second) = std::thread::scope(|scope| {
        let fetching = scope.spawn(|| fetch(&host, &board, trees.path()));
        wait_for("the fetch to reach the host", || reached.exists());
        let answers = (send_back(&host, &board), resume(&host, &board));
        std::fs::write(&go, "").unwrap();
        fetching.join().unwrap().unwrap();
        answers
    });
    let e = sent.expect_err("sent back under a fetch");
    assert!(e.contains("fetching"), "{e}");
    let e = second.expect_err("resumed under a fetch");
    assert!(e.contains("fetching"), "{e}");

    // As it was before the fetch, so it can be resumed.
    let mut task = card_task(&board);
    task.worktree = None;
    board.board.update_task(&task).unwrap();
    let (reached, go) = paused("tmux", format!("'{}'", host.tmux.display()));
    let (sent, resumed) = std::thread::scope(|scope| {
        let resuming = scope.spawn(|| resume(&host, &board));
        wait_for("the resume to reach tmux", || reached.exists());
        let sent = send_back(&host, &board);
        std::fs::write(&go, "").unwrap();
        (sent, resuming.join().unwrap())
    });
    let e = sent.expect_err("sent back under a resume");
    assert!(e.contains("resuming"), "{e}");
    resumed.unwrap();
    assert_eq!(windows(&host, &run.session), 2);
    // And afterwards it can be.
    assert_eq!(send_back(&host, &board).unwrap().thread_id, None);
}

#[test]
fn a_connection_that_ends_after_another_launch_says_nothing_of_the_new_run() {
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    let (cc, events) = (TmuxCc::new(), Events::default());
    let back = reconnect(&host, &board, &cc, &events).unwrap();
    assert_eq!(back.heard, remote::Heard::Live);
    // Another Tervin launched it again, and never heard whether its agent started.
    let next = tervin_work::RemoteRun {
        session: "tervin-next-0123abcd".into(),
        last_seen_at: None,
        ..run
    };
    board.board.set_task_remote(&board.task, &next).unwrap();
    assert!(cc.cut(&back.attached.unwrap().connection_id));
    wait_for("the connection to end", || events.ended());
    assert_eq!(board.board.remote_run(&board.task).unwrap(), Some(next));
}

#[test]
fn a_reconnect_overtaken_by_a_resume_elsewhere_does_not_say_the_run_ended() {
    use tervin_work::status::TaskStatus;
    let host = host_or_return!(Options::default());
    let (board, run) = launched(&host);
    work_and_end(&host, &run);
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.tmux.display()
        ),
    );
    let late = std::thread::scope(|scope| {
        let late = scope.spawn(|| {
            reconnect(&host, &board, &TmuxCc::new(), &Events::default()).map(|back| back.report)
        });
        wait_for("the reconnect to reach tmux", || reached.exists());
        // What another Tervin's resume writes.
        let seen = tervin_work::RemoteRun {
            last_seen_at: Some(tervin_core::now()),
            ..run.clone()
        };
        board.board.set_task_remote(&board.task, &seen).unwrap();
        std::fs::write(&go, "").unwrap();
        late.join().unwrap()
    });
    let e = late.expect_err("an answer older than the resume was kept");
    assert!(e.contains("Press Reconnect again"), "{e}");
    assert_eq!(card_of(&board).heard, None);
    assert_eq!(card_task(&board).status, TaskStatus::InProgress);
}

#[test]
fn a_fetch_of_a_task_nothing_holds_contacts_no_host() {
    let host = host_or_return!(Options {
        record: true,
        ..Options::default()
    });
    let board = ended_run(&host, "claude-code");
    let mut task = card_task(&board);
    task.thread_id = None;
    board.board.update_task(&task).unwrap();
    let before = host.recorded().len();
    let trees = tempfile::tempdir().unwrap();
    let e = fetch(&host, &board, trees.path()).unwrap_err();
    assert!(e.contains("no launch claim"), "{e}");
    assert_eq!(host.recorded().len(), before, "a host was contacted");
}

#[test]
fn a_launch_records_its_cli_before_the_board_says_it_is_in_progress() {
    let host = host_or_return!(Options::default());
    let dir = tempfile::tempdir().unwrap();
    let board = board_in(&host, dir.path());
    let prepared = host.preview(&board).unwrap();
    let work = host.repo.parent().unwrap();
    let (reached, go) = (work.join("reached"), work.join("go"));
    stand_in(
        &host,
        "tmux",
        &format!(
            "#!/bin/sh\n: > '{}'\nwhile [ ! -e '{}' ]; do sleep 0.05; done\nexec '{}' \"$@\"\n",
            reached.display(),
            go.display(),
            host.tmux.display()
        ),
    );
    let key = format!("remote.launched:{}", board.task);
    std::thread::scope(|scope| {
        let launching = scope.spawn(|| {
            remote::launch(&board.board, &board.ledger, &prepared, &host.conn(), || ()).is_ok()
        });
        wait_for("the launch to reach tmux", || reached.exists());
        assert_eq!(board.ledger.kv_get(&key).unwrap(), None);
        // Holds the finish at its write, which is as far as a Tervin that dies there got.
        let other = rusqlite::Connection::open(dir.path().join("board.sqlite3")).unwrap();
        other.execute_batch("BEGIN IMMEDIATE").unwrap();
        std::fs::write(&go, "").unwrap();
        let deadline = Instant::now() + Duration::from_secs(3);
        let mut recorded = None;
        while recorded.is_none() && Instant::now() < deadline {
            recorded = board.ledger.kv_get(&key).unwrap();
            std::thread::sleep(Duration::from_millis(20));
        }
        other.execute_batch("ROLLBACK").unwrap();
        assert!(launching.join().unwrap());
        assert!(recorded.expect("no CLI recorded").contains("claude-code"));
    });
}
