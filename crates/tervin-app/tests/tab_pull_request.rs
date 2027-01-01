//! A side tab's pull request (#974), against a recording stand-in for `gh`.
//!
//! **No test here runs the real `gh`**: what these hold is what Tervin asks and when it asks
//! nothing, not what GitHub answers.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use tervin_app::project_extras::{folder, PREFIX};
use tervin_app::pull_request::{read_for_tab, Gh, TabPull, TabPullRequest, TAB_PULLS_KEY};
use tervin_app::state::ThreadWorktree;
use tervin_core::binaries::Located;
use tervin_work::PullRequestState;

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
    store: Arc<block_engine::Store>,
    project: PathBuf,
}

impl Fixture {
    /// A project on `feat/tabs` with `origin`, and a `gh` that writes down what it is asked.
    fn new(origin: &str, answer: &str) -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("project");
        std::fs::create_dir(&project).unwrap();
        git(&project, &["init", "-q", "-b", "feat/tabs"]);
        git(&project, &["remote", "add", "origin", origin]);
        std::fs::write(dir.path().join("answer"), answer).unwrap();
        let here = dir.path().display();
        let gh = dir.path().join("gh");
        std::fs::write(
            &gh,
            format!("#!/bin/sh\nprintf '%s\\n' \"$@\" >> '{here}/asked'\ncat '{here}/answer'\n"),
        )
        .unwrap();
        std::fs::set_permissions(&gh, std::fs::Permissions::from_mode(0o755)).unwrap();
        let store = block_engine::Store::open_in_memory().unwrap();
        let key = format!("{PREFIX}{}", folder(&project).unwrap());
        store.kv_set(&key, GITHUB_ON).unwrap();
        Some(Self {
            store: Arc::new(store),
            project,
            dir,
        })
    }

    fn switch(&self, row: &str) {
        self.store.kv_set(TAB_PULLS_KEY, row).unwrap();
    }

    async fn read(&self, path: &Path) -> Result<TabPullRequest, String> {
        self.read_with(path, Vec::new(), || {}).await
    }

    /// `meanwhile` runs while `gh` is being looked for.
    async fn read_with(
        &self,
        path: &Path,
        worktrees: Vec<ThreadWorktree>,
        meanwhile: impl FnOnce() + Send + 'static,
    ) -> Result<TabPullRequest, String> {
        let (gh, looked) = (self.dir.path().join("gh"), self.dir.path().join("looked"));
        read_for_tab(
            self.store.clone(),
            git_service::GitService::new(),
            path.display().to_string(),
            self.project.clone(),
            worktrees,
            move || {
                meanwhile();
                std::fs::write(looked, "").unwrap();
                Gh::of(&Located::OnPath(gh))
            },
        )
        .await
        .map_err(|e| e.code)
    }

    fn asked(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.path().join("asked")).ok()
    }

    fn looked_for_gh(&self) -> bool {
        self.dir.path().join("looked").exists()
    }
}

/// The project's own row (#1070).
const GITHUB_ON: &str = r#"{"v":1,"base":"all","except":[]}"#;
const ON: &str = "true";
const ORIGIN: &str = "git@github.com:owner/repo.git";
const LISTED: &str = r#"[
 {"number":3,"url":"u","title":"old","state":"CLOSED","isDraft":false,"headRefOid":"a","baseRefName":"main","isCrossRepository":false},
 {"number":7,"url":"u","title":"mine","state":"OPEN","isDraft":true,"headRefOid":"a","baseRefName":"main","isCrossRepository":false},
 {"number":9,"url":"u","title":"a fork's","state":"OPEN","isDraft":false,"headRefOid":"a","baseRefName":"main","isCrossRepository":true}]"#;

#[tokio::test]
async fn nothing_is_asked_of_gh_while_the_switch_is_off() {
    let Some(f) = Fixture::new(ORIGIN, LISTED) else {
        return;
    };
    assert_eq!(f.read(&f.project).await.unwrap_err(), "switched_off");
    for row in ["false", "", "1", "\"true\"", r#"{"on":true}"#] {
        f.switch(row);
        assert_eq!(
            f.read(&f.project).await.unwrap_err(),
            "switched_off",
            "{row}"
        );
    }
    assert_eq!(f.asked(), None);
    assert!(!f.looked_for_gh(), "a login shell may have been started");
}

#[tokio::test]
async fn a_side_tab_reads_only_the_branch_git_reports_for_a_folder_in_the_project() {
    let Some(f) = Fixture::new(ORIGIN, LISTED) else {
        return;
    };
    f.switch(ON);
    let read = f.read(&f.project).await.unwrap();
    assert_eq!(
        read,
        TabPullRequest {
            root: read.root.clone(),
            branch: Some("feat/tabs".into()),
            pull_request: Some(TabPull {
                number: 7,
                state: PullRequestState::Open,
                draft: true,
            }),
        }
    );
    let asked = f.asked().unwrap();
    let asked: Vec<&str> = asked.lines().collect();
    assert_eq!(
        asked[..8],
        [
            "pr",
            "list",
            "--repo",
            "github.com/owner/repo",
            "--head",
            "feat/tabs",
            "--state",
            "all"
        ]
    );
    // A folder outside the project is refused before `gh` hears of it.
    let elsewhere = tempfile::tempdir().unwrap();
    git(elsewhere.path(), &["init", "-q", "-b", "secret"]);
    git(elsewhere.path(), &["remote", "add", "origin", ORIGIN]);
    assert_eq!(
        f.read(elsewhere.path()).await.unwrap_err(),
        "outside_project"
    );
    assert!(!f.asked().unwrap().contains("secret"));
}

#[tokio::test]
async fn an_origin_that_is_not_on_github_is_not_asked_about() {
    let Some(f) = Fixture::new("https://gitlab.com/owner/repo.git", LISTED) else {
        return;
    };
    f.switch(ON);
    let read = f.read(&f.project).await.unwrap();
    assert_eq!(read.pull_request, None);
    assert_eq!(f.asked(), None);
    assert!(!f.looked_for_gh());
}

#[tokio::test]
async fn switched_off_while_gh_is_looked_for_it_is_not_run() {
    let Some(f) = Fixture::new(ORIGIN, LISTED) else {
        return;
    };
    f.switch(ON);
    let store = f.store.clone();
    let off = move || store.kv_set(TAB_PULLS_KEY, "false").unwrap();
    let read = f.read_with(&f.project, Vec::new(), off).await;
    assert_eq!(read.unwrap_err(), "switched_off");
    assert!(f.looked_for_gh());
    assert_eq!(f.asked(), None);
}

/// Tervin keeps the worktrees of every project it cut one for, whichever project is open now.
#[tokio::test]
async fn a_worktree_is_asked_about_only_while_its_own_project_is_open() {
    let Some(f) = Fixture::new(ORIGIN, LISTED) else {
        return;
    };
    f.switch(ON);
    let cut = |repo: &Path, name: &str| {
        let path = f.dir.path().join(name);
        git(
            repo,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "x",
            ],
        );
        git(
            repo,
            &["worktree", "add", "-q", "-b", name, path.to_str().unwrap()],
        );
        ThreadWorktree {
            cwd: path.clone(),
            path,
            repo: repo.to_path_buf(),
            branch: name.into(),
        }
    };
    let other = f.dir.path().join("other");
    std::fs::create_dir(&other).unwrap();
    git(&other, &["init", "-q", "-b", "main"]);
    git(&other, &["remote", "add", "origin", ORIGIN]);
    let (ours, theirs) = (cut(&f.project, "ours"), cut(&other, "theirs"));
    let both = vec![ours.clone(), theirs.clone()];

    let read = f.read_with(&theirs.path, both.clone(), || {}).await;
    assert_eq!(read.unwrap_err(), "outside_project");
    assert_eq!(f.asked(), None);

    let read = f.read_with(&ours.path, both, || {}).await.unwrap();
    assert_eq!(read.branch.as_deref(), Some("ours"));
    assert_eq!(read.pull_request.map(|p| p.number), Some(7));
}

#[tokio::test]
async fn gh_is_not_asked_for_a_project_github_is_off_for() {
    let Some(f) = Fixture::new(ORIGIN, LISTED) else {
        return;
    };
    f.switch(ON);
    let key = format!("{PREFIX}{}", folder(&f.project).unwrap());
    let off = r#"{"v":1,"base":"all","except":["service:github"]}"#;
    // Switched off while `gh` was being looked for: it is found, and not run.
    let (store, late) = (f.store.clone(), key.clone());
    let switched = move || store.kv_set(&late, off).unwrap();
    let why = f.read_with(&f.project, Vec::new(), switched).await;
    assert_eq!(why.unwrap_err(), "tab_pull_request");
    assert!(f.looked_for_gh());
    assert_eq!(f.asked(), None);

    // Off before, or a row that cannot be read: it is not even looked for.
    std::fs::remove_file(f.dir.path().join("looked")).unwrap();
    for row in [off, "{"] {
        f.store.kv_set(&key, row).unwrap();
        assert!(f.read(&f.project).await.is_err(), "{row}");
        assert!(!f.looked_for_gh() && f.asked().is_none(), "{row}");
    }
    f.store.kv_set(&key, GITHUB_ON).unwrap();
    assert!(f.read(&f.project).await.is_ok());
    assert!(f.asked().is_some());
}
