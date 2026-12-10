//! Review's git sections over real repositories, real worktrees and a real board file
//! (spec 013).

use std::path::{Path, PathBuf};
use std::process::Command;

use git_service::GitService;
use tervin_app::review_git::{self, Seen};
use tervin_app::work::{self, RoleDraft, TaskDraft};
use tervin_core::ThreadId;
use tervin_work::{MoveActor, Store, Task, TaskStatus};

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// A repository on `main`, a board, and a worktree per Task, as launches leave them.
struct Fixture {
    dir: tempfile::TempDir,
    board: Store,
    git: GitService,
    seen: Seen,
}

impl Fixture {
    fn new() -> Option<Self> {
        let service = GitService::new();
        if !service.is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        for (key, value) in [
            ("user.name", "Fixture"),
            ("user.email", "fixture@localhost"),
            ("commit.gpgsign", "false"),
            ("merge.conflictStyle", "merge"),
            ("rerere.enabled", "false"),
        ] {
            git(&root, &["config", key, value]);
        }
        std::fs::write(root.join("a.txt"), "one\ntwo\nthree\n").unwrap();
        git(&root, &["add", "."]);
        git(&root, &["commit", "-qm", "base"]);
        Some(Self {
            board: Store::open(&dir.path().join("board.sqlite3")).unwrap(),
            dir,
            git: service,
            seen: Seen::default(),
        })
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }

    /// A Task with a worktree of its own that this window holds.
    fn task(&mut self, title: &str, role: Option<&str>) -> (Task, PathBuf) {
        let role_id = role.map(|name| {
            work::save_role(
                &self.board,
                &self.root().display().to_string(),
                &serde_json::from_value::<RoleDraft>(serde_json::json!({
                    "name": name, "colour": "#4ade80", "glyph": "custom", "defaultMode": "single_agent", "tools": ["read"]
                }))
                .unwrap(),
                chrono::Utc::now(),
            )
            .unwrap()
            .role
            .id
            .to_string()
        });
        let mut task = work::create_task(
            &self.board,
            self.root().to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: title.into(),
                body: String::new(),
                role_id,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let thread = ThreadId::new();
        let path = self.dir.path().join(thread.as_str());
        let branch = format!("tervin/{}", task.key.to_lowercase());
        self.git
            .add_worktree_from(&self.root(), &path, &branch, "HEAD")
            .unwrap();
        let path = path.canonicalize().unwrap();
        task.thread_id = Some(thread.clone());
        task.branch = Some(branch);
        task.worktree = Some(path.display().to_string());
        self.board.update_task(&task).unwrap();
        self.seen.worktrees.push((thread, path.clone()));
        (task, path)
    }

    fn overlap(&self) -> review_git::OverlapReport {
        review_git::overlap(&self.git, &self.board, &self.root(), &self.seen).unwrap()
    }
}

#[test]
fn two_live_worktrees_changing_one_path_give_one_row_naming_both_tasks() {
    let Some(mut f) = Fixture::new() else { return };
    let (first, one) = f.task("First", Some("Builder"));
    let (second, two) = f.task("Second", None);
    // One committed through a shell nothing recorded, one not: git sees both.
    std::fs::write(one.join("a.txt"), "one\nFIRST\nthree\n").unwrap();
    git(&one, &["commit", "-qam", "first"]);
    std::fs::write(two.join("a.txt"), "one\nSECOND\nthree\n").unwrap();
    std::fs::write(two.join("only-here.txt"), "x\n").unwrap();
    f.seen.live.insert(first.thread_id.clone().unwrap());
    f.seen
        .runtimes
        .insert(first.thread_id.clone().unwrap(), "Codex".into());

    let report = f.overlap();
    assert_eq!(report.rows.len(), 1, "{:?}", report.rows);
    assert_eq!(report.rows[0].path, "a.txt");
    let who = &report.rows[0].changed_in;
    assert_eq!(
        who.iter().map(|c| c.task_key.clone()).collect::<Vec<_>>(),
        [Some(first.key), Some(second.key)]
    );
    assert_eq!(who[0].role_name.as_deref(), Some("Builder"));
    assert_eq!(who[0].runtime_name.as_deref(), Some("Codex"));
    assert!(who[0].live);
    // Held by no session here, which is not a claim that it stopped.
    assert_eq!((who[1].live, who[1].runtime_name.clone()), (false, None));
    assert!(report.unread.is_empty());
}

#[test]
fn the_projects_own_uncommitted_edit_overlaps_a_tasks() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, tree) = f.task("Only", None);
    std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
    std::fs::write(f.root().join("a.txt"), "person\n").unwrap();
    let rows = f.overlap().rows;
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].changed_in[0].root, None);
    assert_eq!(rows[0].changed_in[1].task_key, Some(task.key));
}

#[test]
fn a_worktree_the_registry_does_not_hold_or_that_is_another_repositorys_is_never_read() {
    let Some(mut f) = Fixture::new() else { return };
    let (_, held) = f.task("Held", None);
    std::fs::write(held.join("a.txt"), "held\n").unwrap();
    // On disk and in git's list, and in no registry.
    let loose = f.dir.path().join("loose");
    git(
        &f.root(),
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "loose",
            loose.to_str().unwrap(),
        ],
    );
    std::fs::write(loose.join("a.txt"), "loose\n").unwrap();
    // In the registry, with its `.git` file pointed at another repository.
    let (_, moved) = f.task("Moved", None);
    let other = f.dir.path().join("other");
    std::fs::create_dir(&other).unwrap();
    git(&other, &["init", "-q"]);
    std::fs::write(
        moved.join(".git"),
        format!("gitdir: {}\n", other.join(".git").display()),
    )
    .unwrap();

    let report = f.overlap();
    assert!(report.rows.is_empty(), "{:?}", report.rows);
    let shown = moved.display().to_string();
    assert!(
        review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, Some(&shown)).is_err(),
        "and no command takes it as a root"
    );
    let inside = held.join("sub");
    std::fs::create_dir(&inside).unwrap();
    for refused in [inside, loose] {
        assert!(review_git::checkout(
            &f.git,
            &f.board,
            &f.root(),
            &f.seen,
            Some(refused.to_str().unwrap())
        )
        .is_err());
    }
}

#[test]
fn a_task_that_ended_is_not_an_overlap_and_a_checkout_git_cannot_read_is_named() {
    let Some(mut f) = Fixture::new() else { return };
    let (done, one) = f.task("Done", None);
    let (_, two) = f.task("Live", None);
    std::fs::write(one.join("a.txt"), "done\n").unwrap();
    std::fs::write(two.join("a.txt"), "live\n").unwrap();
    f.board
        .move_task(
            &done.id,
            TaskStatus::Cancelled,
            &MoveActor::Person,
            None,
            chrono::Utc::now(),
        )
        .unwrap();
    assert!(f.overlap().rows.is_empty());

    let index = git(&two, &["rev-parse", "--absolute-git-dir"]);
    std::fs::write(Path::new(&index).join("index"), "not an index").unwrap();
    let report = f.overlap();
    assert_eq!(report.unread.len(), 1);
    assert!(!report.unread[0].why.is_empty());
}
