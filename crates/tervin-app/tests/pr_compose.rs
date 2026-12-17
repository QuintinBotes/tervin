//! A pull-request draft is composed from this machine's own records and sent nowhere
//! (spec 013 US5). Real repositories, a real board file and a real ledger.

use block_engine::run::{Actor, Gate, Outcome, Run};
use std::net::TcpListener;
use std::path::Path;
use std::process::Command;
use tervin_app::work::{self, PrDestination, TaskDraft};

fn git(root: &Path, args: &[&str]) {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
}

struct Fixture {
    dir: tempfile::TempDir,
    board: tervin_work::Store,
    store: block_engine::Store,
}

impl Fixture {
    fn new() -> Option<Self> {
        let git_service = git_service::GitService::new();
        if !git_service.is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir_all(root.join(".tervin/specs")).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        std::fs::write(
            root.join(".tervin/specs/parser.md"),
            "---\nid: spec_parser\ntitle: A parser that keeps every line\n---\n\n## Requirements\n\nKeep them.\n",
        )
        .unwrap();
        let board = tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap();
        Some(Self {
            dir,
            board,
            store: block_engine::Store::open_in_memory().unwrap(),
        })
    }

    fn root(&self) -> std::path::PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }

    /// A Task under the Spec, with one launch Run in the ledger.
    fn task(&self) -> tervin_work::Task {
        let spec = work::list_specs(&self.board, &self.root())
            .unwrap()
            .remove(0);
        let task = work::create_task(
            &self.board,
            self.root().to_str().unwrap(),
            &TaskDraft {
                spec_id: Some(spec.id.to_string()),
                title: "Keep unparsed lines".into(),
                body: "Every line the parser cannot classify is shown raw.".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        self.store
            .append_run(&Run {
                id: tervin_core::RunId::new(),
                parent_id: None,
                actor: Actor::Agent {
                    runtime_id: "codex".into(),
                },
                intent: "launch".into(),
                cwd: self.root().display().to_string(),
                repo_root: None,
                worktree: None,
                branch: None,
                started_at: tervin_core::now(),
                ended_at: tervin_core::now(),
                exit_code: Some(0),
                outcome: Outcome::Ok,
                gate: Gate::Observed,
                thread_id: None,
                block_id: None,
                cost_json: None,
                task_id: Some(task.id.clone()),
                spec_hash: None,
                role_id: None,
                role_name: None,
            })
            .unwrap();
        task
    }

    fn compose(&self, task: &tervin_work::Task) -> work::PrDraft {
        work::compose_pr(
            &self.board,
            &self.store,
            &git_service::GitService::new(),
            &self.root(),
            &task.id,
        )
        .unwrap()
    }
}

#[test]
fn offline_pr_compose_holds_the_specs_title_and_the_traces_first_row() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task();
    let draft = f.compose(&task);
    assert_eq!(draft.title, format!("{}: Keep unparsed lines", task.key));
    assert!(draft
        .body
        .starts_with("Every line the parser cannot classify is shown raw."));
    assert!(
        draft
            .body
            .contains("Spec: A parser that keeps every line (`.tervin/specs/parser.md`)"),
        "{}",
        draft.body
    );
    assert!(draft.body.contains("# Run trace"), "{}", draft.body);
    assert_eq!(draft.destination, PrDestination::None, "no origin remote");
}

#[test]
fn the_destination_is_parsed_from_the_remote_and_a_file_remote_is_named_as_such() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task();
    let elsewhere = f.dir.path().join("elsewhere.git");
    let url = format!("file://{}", elsewhere.display());
    git(&f.root(), &["remote", "add", "origin", &url]);
    assert_eq!(
        f.compose(&task).destination,
        PrDestination::Local {
            path: elsewhere.display().to_string()
        }
    );

    let cases = [
        (
            "git@github.com:owner/repo.git",
            PrDestination::Github {
                repo: "owner/repo".into(),
            },
        ),
        (
            "https://github.com/owner/repo",
            PrDestination::Github {
                repo: "owner/repo".into(),
            },
        ),
        (
            "ssh://git@github.com/owner/repo.git",
            PrDestination::Github {
                repo: "owner/repo".into(),
            },
        ),
        (
            "/srv/git/repo.git",
            PrDestination::Local {
                path: "/srv/git/repo.git".into(),
            },
        ),
        (
            "github.com/team/repo",
            PrDestination::Other {
                url: "github.com/team/repo".into(),
            },
        ),
        (
            "https://user:<password>@git.example.com/team/repo.git",
            PrDestination::Other {
                url: "https://git.example.com/team/repo.git".into(),
            },
        ),
    ];
    for (url, expected) in cases {
        assert_eq!(work::pr_destination(Some(url)), expected, "{url}");
    }
}

#[test]
fn pr_compose_makes_no_network_call() {
    let Some(f) = Fixture::new() else {
        return;
    };
    let task = f.task();
    // Any HTTPS fetch from this repository would go through this proxy, and any SSH one
    // through this command; neither is reached by composing a draft.
    let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
    proxy.set_nonblocking(true).unwrap();
    let marker = f.dir.path().join("ssh-was-run");
    git(
        &f.root(),
        &[
            "config",
            "http.proxy",
            &format!("http://{}", proxy.local_addr().unwrap()),
        ],
    );
    git(
        &f.root(),
        &[
            "config",
            "core.sshCommand",
            &format!("touch '{}'; false", marker.display()),
        ],
    );
    git(
        &f.root(),
        &[
            "remote",
            "add",
            "origin",
            "https://github.com/owner/repo.git",
        ],
    );
    let draft = f.compose(&task);
    assert_eq!(
        draft.destination,
        PrDestination::Github {
            repo: "owner/repo".into()
        }
    );
    git(
        &f.root(),
        &[
            "remote",
            "set-url",
            "origin",
            "git@github.com:owner/repo.git",
        ],
    );
    f.compose(&task);
    assert!(
        matches!(proxy.accept(), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock),
        "something connected to the proxy"
    );
    assert!(!marker.exists(), "an SSH transport was started");
}
