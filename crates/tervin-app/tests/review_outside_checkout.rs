//! Which checkouts outside the project Review reads (#857), over real repositories and a real board.

#[path = "support/shown.rs"]
mod shown;

use git_service::{DiffMode, GitService};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use tervin_app::commands::{review_diff, review_read_root, CommandError};
use tervin_app::work::{self, TaskDraft, VerdictHost};
use tervin_core::{TaskId, Verdict};
use tervin_work::{Store, TaskStatus};

const BRANCH: &str = "partner/codex/one";

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().into()
}

/// A repository with `docs/` in it, and a checkout of it elsewhere as `stack-partner` makes one.
struct Fixture {
    _dir: tempfile::TempDir,
    base: PathBuf,
    repo: PathBuf,
    /// The open project, which is the repository or a directory in it.
    project: PathBuf,
    tree: PathBuf,
    board: Arc<Store>,
    git: GitService,
}

impl Fixture {
    fn new(within: &str) -> Option<Self> {
        if !GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let (repo, tree) = (base.join("repo"), base.join("state/repo-one"));
        std::fs::create_dir_all(repo.join("docs")).unwrap();
        std::fs::create_dir(base.join("state")).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]);
        identify(&repo);
        std::fs::write(repo.join("source"), "one\n").unwrap();
        std::fs::write(repo.join("docs/a"), "one\n").unwrap();
        git(&repo, &["add", "."]);
        git(&repo, &["commit", "-qm", "base"]);
        Some(Self {
            project: repo.join(within).components().collect(),
            board: Arc::new(Store::open(&base.join("board.sqlite3")).unwrap()),
            git: GitService::new(),
            _dir: dir,
            base,
            repo,
            tree,
        })
    }

    /// `git worktree add`, as line 528 of the wrapper runs it, with a commit on its branch.
    fn cut(&self) {
        let tree = self.tree.to_str().unwrap();
        git(
            &self.repo,
            &["worktree", "add", "-q", "-b", BRANCH, tree, "HEAD"],
        );
        self.work();
    }

    fn work(&self) {
        std::fs::write(self.tree.join("source"), "two\n").unwrap();
        git(&self.tree, &["commit", "-qam", "the partner's"]);
    }

    /// A Task in Review of `project` that records `path` on `branch`.
    fn task(&self, project: &Path, path: &Path, branch: &str) -> TaskId {
        let project = project.to_str().unwrap();
        let draft = TaskDraft {
            spec_id: None,
            title: "A partner's".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        let id = work::create_task(&self.board, project, &draft)
            .unwrap()
            .task
            .id;
        let path = path.to_str().unwrap();
        self.board
            .set_task_checkout(&id, branch, path, tervin_core::now())
            .unwrap();
        for status in [TaskStatus::InProgress, TaskStatus::InReview] {
            work::move_task(&self.board, project, &id, status, None).unwrap();
        }
        id
    }

    fn root_of(&self, path: &Path) -> Result<PathBuf, CommandError> {
        let path = Some(path.display().to_string());
        review_read_root(&self.git, &self.board, path, &self.project, &[])
    }

    fn change(&self, task: &TaskId) -> Result<work::TaskChange, CommandError> {
        work::change_of(&self.git, &self.board, &self.project, &[], task, None)
    }
}

fn identify(repo: &Path) {
    for (key, value) in [
        ("user.name", "Fixture"),
        ("user.email", "fixture@localhost"),
        ("commit.gpgsign", "false"),
    ] {
        git(repo, &["config", key, value]);
    }
}

#[tokio::test]
async fn a_partners_worktree_is_read_and_what_was_read_can_be_approved() {
    let Some(f) = Fixture::new("") else { return };
    f.cut();
    let id = f.task(&f.project, &f.tree, BRANCH);
    let change = f.change(&id).unwrap();
    assert!(
        change.outside,
        "and the window is told Tervin did not cut it"
    );
    let paths: Vec<_> = change.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["source"]);

    std::fs::write(f.tree.join("left"), "uncommitted\n").unwrap();
    let dir = f.root_of(&f.tree).unwrap();
    let left = review_diff(&f.git, &dir, DiffMode::WorkingTree, None).unwrap();
    assert_eq!(left[0].path, "left");
    std::fs::remove_file(f.tree.join("left")).unwrap();

    let host = VerdictHost {
        board: f.board.clone(),
        git: f.git.clone(),
        root: f.project.clone(),
        threads: &Default::default(),
        worktrees: &Default::default(),
        serial: &Default::default(),
        containers: &tervin_app::containers::Reaper::new(
            f.base.join("records"),
            f.board.clone(),
            f.git.clone(),
        ),
        orbit: f.base.join("orbit"),
    };
    assert_eq!(shown::shown(&host, &id).as_ref(), Some(&change.shown));
    let approve = Verdict::Approve;
    let done = work::give_verdict_on(host, &id, None, approve, None, None, Some(&change.shown));
    assert_eq!(done.await.unwrap().status, TaskStatus::Done);
    let landed = std::fs::read_to_string(f.repo.join("source")).unwrap();
    assert_eq!(landed, "two\n");
}

#[test]
fn a_worktree_no_task_of_this_project_records_on_its_branch_is_not_read() {
    let Some(f) = Fixture::new("") else { return };
    f.cut();
    f.root_of(&f.tree).expect_err("git lists it, and no Task");
    let elsewhere = f.base.join("elsewhere");
    std::fs::create_dir(&elsewhere).unwrap();
    f.task(&elsewhere, &f.tree, BRANCH);
    f.root_of(&f.tree).expect_err("another project's Task");
    let id = f.task(&f.project, &f.tree, "partner/codex/two");
    let refused = f.change(&id).unwrap_err();
    assert!(
        refused.message.contains("on branch partner/codex/two"),
        "{}",
        refused.message
    );
    f.root_of(&f.tree).expect_err("on another branch");
}

#[test]
fn only_the_recorded_directory_is_read_and_not_what_is_beside_in_or_above_it() {
    let Some(f) = Fixture::new("") else { return };
    f.cut();
    f.task(&f.project, &f.tree, BRANCH);
    f.root_of(&f.tree).unwrap();
    for near in [f.tree.join("docs"), f.base.join("state"), f.base.clone()] {
        let refused = f.root_of(&near).unwrap_err();
        assert_eq!(refused.code, "outside_project", "{}", near.display());
    }
}

/// Git's list names a place. What stands in it now can be another directory altogether.
#[test]
fn another_repository_or_a_link_put_where_the_worktree_was_is_not_read() {
    let Some(f) = Fixture::new("") else { return };
    f.cut();
    f.task(&f.project, &f.tree, BRANCH);
    let away = f.base.join("away");
    std::fs::rename(&f.tree, &away).unwrap();
    std::os::unix::fs::symlink(&away, &f.tree).unwrap();
    f.root_of(&f.tree).expect_err("a link");
    std::fs::remove_file(&f.tree).unwrap();
    std::fs::create_dir(&f.tree).unwrap();
    git(&f.tree, &["init", "-q", "-b", BRANCH]);
    std::fs::write(f.tree.join("private"), "somebody's\n").unwrap();
    f.root_of(&f.tree).expect_err("another repository");
}

#[test]
fn a_separate_clone_is_not_read_and_the_sentence_says_how_to_bring_it_in() {
    let Some(f) = Fixture::new("") else { return };
    let (repo, tree) = (f.repo.to_str().unwrap(), f.tree.to_str().unwrap());
    git(&f.base, &["clone", "-q", repo, tree]);
    identify(&f.tree);
    git(&f.tree, &["switch", "-q", "-c", BRANCH]);
    f.work();
    let id = f.task(&f.project, &f.tree, BRANCH);
    let refused = f.change(&id).unwrap_err();
    assert_eq!(refused.code, "outside_project");
    let fetch = format!("{BRANCH}:{BRANCH}");
    for command in [
        format!("git fetch {tree} {fetch}"),
        format!("git worktree add {tree} {BRANCH}"),
    ] {
        assert!(refused.message.contains(&command), "{}", refused.message);
    }

    // And what it says works.
    git(&f.repo, &["fetch", "-q", tree, &fetch]);
    std::fs::rename(&f.tree, f.base.join("away")).unwrap();
    git(&f.repo, &["worktree", "add", "-q", tree, BRANCH]);
    assert_eq!(f.change(&id).unwrap().files[0].path, "source");
}

#[test]
fn a_project_inside_the_repository_is_read_in_its_own_place_in_the_worktree() {
    let Some(f) = Fixture::new("docs") else {
        return;
    };
    f.cut();
    f.task(&f.project, &f.tree, BRANCH);
    std::fs::write(f.tree.join("source"), "outside the project\n").unwrap();
    std::fs::write(f.tree.join("docs/a"), "two\n").unwrap();
    let dir = f.root_of(&f.tree).unwrap();
    assert_eq!(dir, f.tree.join("docs"));
    // A repository somebody made in that place is not the one git lists.
    git(&dir, &["init", "-q"]);
    f.root_of(&f.tree).expect_err("another repository");
    std::fs::remove_dir_all(dir.join(".git")).unwrap();
    let drawn = review_diff(&f.git, &dir, DiffMode::WorkingTree, None).unwrap();
    let paths: Vec<_> = drawn.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["docs/a"]);
}
