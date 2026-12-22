//! Review's git sections over real repositories, real worktrees and a real board file
//! (spec 013).

use std::path::{Path, PathBuf};
use std::process::Command;

use block_engine::run::{Actor, Gate, Outcome, Run};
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
                    "name": name, "colour": "#4ade80", "glyph": "custom", "defaultMode": "single_agent", "tools": ["read"], "skills": [], "permission": "as_rules"
                }))
                .unwrap(),
                tervin_core::now(),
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
    let unread: Vec<_> = report
        .unread
        .iter()
        .map(|u| u.checkout.path.clone())
        .collect();
    assert_eq!(
        unread,
        std::slice::from_ref(&moved),
        "a copy left out is named"
    );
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

    // The project's own configuration, pointed at another directory.
    git(
        &f.root(),
        &["config", "core.worktree", other.to_str().unwrap()],
    );
    assert!(review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, None).is_err());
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
            tervin_core::now(),
        )
        .unwrap();
    assert!(f.overlap().rows.is_empty());

    let index = git(&two, &["rev-parse", "--absolute-git-dir"]);
    std::fs::write(Path::new(&index).join("index"), "not an index").unwrap();
    let report = f.overlap();
    assert_eq!(report.unread.len(), 1);
    assert!(!report.unread[0].why.is_empty());
}

/// Two Tasks that both changed line two of `a.txt`: the first is merged into the project,
/// and the second, merging the project into its own copy, has conflicted.
fn conflicted(f: &mut Fixture) -> (Task, PathBuf) {
    let (first, one) = f.task("First", None);
    let (second, two) = f.task("Second", None);
    for (tree, text) in [
        (&one, "one\nFIRST\nthree\n"),
        (&two, "one\nSECOND\nthree\n"),
    ] {
        std::fs::write(tree.join("a.txt"), text).unwrap();
        git(tree, &["commit", "-qam", "agent work"]);
    }
    git(
        &f.root(),
        &["merge", "-q", first.branch.as_deref().unwrap()],
    );
    let merged = Command::new("git")
        .current_dir(&two)
        .args(["merge", "-q", "main"])
        .output()
        .unwrap();
    assert!(!merged.status.success(), "{merged:?}");
    (second, two)
}

#[test]
fn a_conflict_made_by_two_agents_is_resolved_and_the_bytes_equal_the_chosen_sides() {
    let Some(mut f) = Fixture::new() else { return };
    let (second, two) = conflicted(&mut f);
    let root = two.display().to_string();

    let report = review_git::conflicts(&f.git, &f.board, &f.root(), &f.seen).unwrap();
    assert_eq!(report.checkouts.len(), 1, "the project and First have none");
    let row = &report.checkouts[0];
    assert_eq!(row.checkout.task_key, Some(second.key));
    let file = &row.conflicts.files[0];
    let (ours, theirs) = (&file.blocks[0].ours, &file.blocks[0].theirs);
    assert_eq!((ours.as_str(), theirs.as_str()), ("SECOND\n", "FIRST\n"));

    // The shape the window sends.
    let resolution =
        serde_json::from_str(r#"{"kind":"block","index":0,"choice":{"kind":"both"}}"#).unwrap();
    let there = review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, Some(&root)).unwrap();
    assert!(f
        .git
        .resolve(&there.path, "a.txt", &file.snapshot, &resolution)
        .unwrap());
    assert_eq!(
        std::fs::read_to_string(two.join("a.txt")).unwrap(),
        format!("one\n{ours}{theirs}three\n")
    );
    let report = review_git::conflicts(&f.git, &f.board, &f.root(), &f.seen).unwrap();
    let left = &report.checkouts[0].conflicts;
    assert!(left.files.is_empty());
    let token = left.operation.clone().unwrap().token.unwrap();
    f.git.operation_continue(&there.path, &token).unwrap();
    assert!(review_git::conflicts(&f.git, &f.board, &f.root(), &f.seen)
        .unwrap()
        .checkouts
        .is_empty());
}

#[test]
fn continue_with_a_block_unresolved_is_refused_in_gits_words() {
    let Some(mut f) = Fixture::new() else { return };
    let (_, two) = conflicted(&mut f);
    let report = review_git::conflicts(&f.git, &f.board, &f.root(), &f.seen).unwrap();
    let token = report.checkouts[0]
        .conflicts
        .operation
        .clone()
        .unwrap()
        .token;
    let err = f.git.operation_continue(&two, &token.unwrap()).unwrap_err();
    assert!(err.to_string().contains("unmerged files"), "{err}");
}

/// A Run of `task`, as the runtime records one.
fn run_of(store: &block_engine::Store, task: &Task, root: &Path) -> String {
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::Agent {
            runtime_id: "codex".into(),
        },
        intent: task.title.clone(),
        cwd: root.display().to_string(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: tervin_core::now(),
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome: Outcome::Ok,
        gate: Gate::Observed,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: Some(task.id.clone()),
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    let sealed = store.append_run(&run).unwrap();
    sealed.run.id.to_string()
}

#[test]
fn a_lane_per_live_task_branch_is_labelled_key_role_on_runtime() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, tree) = f.task("Lane", Some("Builder"));
    let (done, _) = f.task("Done", None);
    f.board
        .move_task(
            &done.id,
            TaskStatus::Cancelled,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .unwrap();
    f.seen
        .runtimes
        .insert(task.thread_id.clone().unwrap(), "Codex".into());
    std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
    git(&tree, &["commit", "-qam", "agent work"]);
    let runs = block_engine::Store::open_in_memory().unwrap();

    let report = review_git::graph(&f.git, &f.board, &runs, &f.root(), &f.seen).unwrap();
    assert_eq!(
        report.tips.len(),
        2,
        "the project's, and the one live Task's"
    );
    let lane = &report.tips[1];
    assert_eq!(lane.sha, git(&tree, &["rev-parse", "HEAD"]));
    assert_eq!(lane.checkout.task_key, Some(task.key));
    assert_eq!(lane.checkout.role_name.as_deref(), Some("Builder"));
    assert_eq!(lane.checkout.runtime_name.as_deref(), Some("Codex"));
    let subjects: Vec<&str> = report
        .rows
        .iter()
        .map(|r| r.commit.subject.as_str())
        .collect();
    assert_eq!(subjects, ["agent work", "base"]);
    assert_eq!(
        report.rows[0].record, None,
        "a message nothing of Tervin's wrote"
    );
}

#[test]
fn blame_on_a_squashed_file_names_the_task_and_a_run_id() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, tree) = f.task("Squash me", Some("Builder"));
    std::fs::write(tree.join("a.txt"), "one\nAGENT\nthree\n").unwrap();
    git(&tree, &["commit", "-qam", "agent work"]);
    f.git
        .merge_squash(
            &f.root(),
            task.branch.as_deref().unwrap(),
            &git_service::SquashMessage {
                task_key: &task.key,
                task_title: &task.title,
                spec_slug: None,
                runtime_id: "codex",
            },
        )
        .unwrap();
    let runs = block_engine::Store::open_in_memory().unwrap();
    let run = run_of(&runs, &task, &f.root());

    let here = review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, None).unwrap();
    let report = review_git::blame(&f.git, &f.board, &runs, &f.root(), &here, "a.txt").unwrap();
    assert_eq!(report.rows.len(), 3);
    assert_eq!(report.rows[1].lines, ["AGENT"]);
    assert_eq!(
        report.rows[1].record,
        Some(review_git::CommitRecord {
            task_key: task.key,
            role_name: Some("Builder".into()),
            runtime_id: "codex".into(),
            run_id: Some(run),
        })
    );
}

#[test]
fn a_line_from_an_external_commit_reads_no_tervin_record_for_this_commit() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, _) = f.task("Named, and not its doing", None);
    let runs = block_engine::Store::open_in_memory().unwrap();
    // A Task's key alone, and a trailer with a key no Task here has: neither is a record.
    for message in [
        format!("{}: by hand", task.key),
        "NOPE-9: x\n\nCo-Authored-By: codex <codex@tervin.invalid>".to_string(),
    ] {
        std::fs::write(f.root().join("a.txt"), format!("{message}\n")).unwrap();
        git(&f.root(), &["commit", "-qam", &message]);
        let here = review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, None).unwrap();
        let report = review_git::blame(&f.git, &f.board, &runs, &f.root(), &here, "a.txt").unwrap();
        assert!(report.rows.iter().all(|row| row.record.is_none()));
    }
}

#[test]
fn a_rebase_plan_outside_a_confined_root_is_refused() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, tree) = f.task("Rebase me", None);
    std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
    git(&tree, &["commit", "-qam", "agent work"]);
    let held = |f: &Fixture, root: Option<&str>| {
        review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, root)
    };
    // Not the project's own checkout, nor a worktree git lists and Tervin does not hold.
    let project = held(&f, None).unwrap();
    assert!(review_git::rebase_plan(&f.git, &f.root(), &project, None).is_err());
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
    assert!(held(&f, loose.to_str()).is_err());

    let root = tree.display().to_string();
    let there = held(&f, Some(&root)).unwrap();
    let plan = review_git::rebase_plan(&f.git, &f.root(), &there, None).unwrap();
    assert_eq!(plan.rows.len(), 1);
    assert_eq!(plan.target_sha, git(&f.root(), &["rev-parse", "main"]));

    // Nor while its agent says it is working.
    f.seen.busy.insert(task.thread_id.unwrap());
    let there = held(&f, Some(&root)).unwrap();
    assert!(review_git::rebase_plan(&f.git, &f.root(), &there, None).is_err());
    let line = plan.command_line.unwrap();
    assert!(review_git::rebase_run(&f.git, &f.root(), &there, &[], &line).is_err());
}

/// One change in the project, stashed.
fn stashed(f: &Fixture) -> String {
    std::fs::write(f.root().join("a.txt"), "stashed\n").unwrap();
    git(&f.root(), &["stash", "push", "-q", "-m", "one change"]);
    let list = f.git.stash_list(&f.root()).unwrap();
    assert!(list[0].subject.contains("one change"));
    list[0].sha.clone()
}

#[test]
fn a_stash_of_one_change_is_listed_shown_popped_and_gone() {
    let Some(mut f) = Fixture::new() else { return };
    let (_, tree) = f.task("Stash", None);
    let sha = stashed(&f);
    let shown = f.git.stash_show(&f.root(), &sha).unwrap();
    assert_eq!((shown.len(), shown[0].path.as_str()), (1, "a.txt"));
    // Into the checkout it was pointed at, which is not the one it was made in.
    let root = tree.display().to_string();
    let there = review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, Some(&root)).unwrap();
    review_git::stash_apply(&f.git, &there, &sha, true).unwrap();
    assert_eq!(
        std::fs::read_to_string(tree.join("a.txt")).unwrap(),
        "stashed\n"
    );
    assert_eq!(
        std::fs::read_to_string(f.root().join("a.txt")).unwrap(),
        "one\ntwo\nthree\n"
    );
    assert!(f.git.stash_list(&f.root()).unwrap().is_empty());
}

#[test]
fn drop_without_the_confirm_flag_drops_nothing() {
    let Some(f) = Fixture::new() else { return };
    let sha = stashed(&f);
    let here = review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, None).unwrap();
    assert!(review_git::stash_drop(&f.git, &here, &sha, false).is_err());
    assert_eq!(f.git.stash_list(&f.root()).unwrap().len(), 1);
    review_git::stash_drop(&f.git, &here, &sha, true).unwrap();
    assert!(f.git.stash_list(&f.root()).unwrap().is_empty());
}

#[test]
fn checkpoints_are_kept_only_for_an_agents_copy_and_never_restored_while_an_agent_runs() {
    let Some(mut f) = Fixture::new() else { return };
    let (task, tree) = f.task("Rewind me", None);
    let held = |f: &Fixture, root: Option<&str>| {
        review_git::checkout(&f.git, &f.board, &f.root(), &f.seen, root)
    };
    let zeros = "0".repeat(40);
    let idle = |_: &ThreadId| false;
    let project = held(&f, None).unwrap();
    let refused = review_git::checkpoints(&f.git, &project).unwrap_err();
    assert_eq!(refused.code, "outside_project");
    let refused = review_git::checkpoint_restore(&f.git, &project, &f.root(), &zeros, idle);
    assert_eq!(refused.unwrap_err().code, "outside_project");

    // A copy nothing has checkpointed lists none.
    let root = tree.display().to_string();
    let there = held(&f, Some(&root)).unwrap();
    assert_eq!(review_git::checkpoints(&f.git, &there).unwrap(), []);
    std::fs::write(tree.join("a.txt"), "agent\n").unwrap();

    // Review round 1, finding 3: the same directory open as the project is the person's.
    let refused = review_git::checkpoint_restore(&f.git, &there, &tree, &zeros, idle);
    assert_eq!(refused.unwrap_err().code, "outside_project");
    // And a project opened below it, whose files a restore would write too.
    std::fs::create_dir(tree.join("inner")).unwrap();
    let below = tree.join("inner");
    let refused = review_git::checkpoint_restore(&f.git, &there, &below, &zeros, idle);
    assert_eq!(refused.unwrap_err().code, "outside_project");
    // Finding 4: a running agent that reports no turn (Claude) still refuses it.
    let refused = review_git::checkpoint_restore(&f.git, &there, &f.root(), &zeros, |_| true);
    assert_eq!(refused.unwrap_err().code, "thread_busy");

    f.seen.busy.insert(task.thread_id.unwrap());
    let there = held(&f, Some(&root)).unwrap();
    let refused = review_git::checkpoint_restore(&f.git, &there, &f.root(), &zeros, idle);
    assert_eq!(refused.unwrap_err().code, "thread_busy");
    assert_eq!(
        std::fs::read_to_string(tree.join("a.txt")).unwrap(),
        "agent\n"
    );
}
