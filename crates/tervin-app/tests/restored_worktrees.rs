//! What a restarted Tervin may read outside the open project (#851): the checkouts it recorded
//! cutting for this project, and nothing that only looks like one. Real git, a real `AppState`
//! on a home directory of the test's own, and a second one over the same files as the restart.

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};

use tervin_app::commands::{
    evaluate_line, held_worktrees, launched_thread, open_project, place_thread, read_project_text,
    Asker, ThreadPlacement,
};
use tervin_app::state::{AppState, ThreadWorktree};
use tervin_core::ThreadId;

/// One test at a time: `HOME` is process-wide, and `AppState::new` reads it.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn git(dir: &Path, args: &[&str]) {
    let out = Command::new("git")
        .current_dir(dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .expect("could not run git");
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {said}");
}

fn repo(home: &Path, name: &str) -> PathBuf {
    let root = home.join(name);
    std::fs::create_dir_all(root.join("sub")).unwrap();
    std::fs::create_dir_all(root.join("beside")).unwrap();
    for args in [
        &["init", "-q", "-b", "main"][..],
        &["config", "user.name", "Fixture"],
        &["config", "user.email", "fixture@localhost"],
        &["config", "commit.gpgsign", "false"],
    ] {
        git(&root, args);
    }
    std::fs::write(root.join("sub/file"), "first\n").unwrap();
    std::fs::write(root.join("beside/file"), "first\n").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "first"]);
    root.canonicalize().unwrap()
}

/// A checkout cut for a new Thread, holding uncommitted work. In no registry and no record yet.
fn cut(state: &AppState, cwd: &Path) -> (ThreadId, ThreadWorktree) {
    let id = ThreadId::new();
    let root = tervin_core::paths::worktrees_dir();
    match place_thread(&state.git, &id, cwd, &root, false) {
        ThreadPlacement::Isolated { worktree, .. } => {
            std::fs::write(worktree.path.join("sub/file"), "the agent's\n").unwrap();
            (id, worktree)
        }
        ThreadPlacement::Shared { reason, .. } => panic!("no worktree was cut: {reason}"),
    }
}

/// The Thread's row as registering it writes it.
fn record(state: &AppState, id: &ThreadId, at: &ThreadWorktree) {
    let agent =
        tervin_core::AgentIdentity::new("fixture", "Fixture", tervin_core::Tier::GenericTerminal);
    let cwd = at.cwd.display().to_string();
    let mut thread = launched_thread(agent, id.clone(), cwd, "Fixture".into(), None);
    thread.worktree = Some(at.path.display().to_string());
    thread.git_branch = Some(at.branch.clone());
    let launch = serde_json::json!({ "profile_id": "fixture", "repo": at.repo });
    thread.launch = Some(serde_json::from_value(launch).unwrap());
    state.store.upsert_thread(&thread).unwrap();
}

/// A Task of `project` in review, holding the checkout of the Thread `id`.
fn in_review(state: &AppState, project: &Path, id: &ThreadId, at: &ThreadWorktree) {
    let mut task = tervin_app::work::create_task(
        &state.work,
        project.to_str().unwrap(),
        &tervin_app::work::TaskDraft {
            spec_id: None,
            title: "In review".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    task.status = tervin_work::TaskStatus::InReview;
    task.thread_id = Some(id.clone());
    task.worktree = Some(at.path.display().to_string());
    task.branch = Some(at.branch.clone());
    state.work.update_task(&task).unwrap();
}

/// What a relaunch is: a new state over the same files, with `project` open.
///
/// The old state is left alive, as `thread_resume.rs` leaves it: dropped, a background thread
/// closes its database during this open, and the unlocked version check in
/// `tervin_core::schema_stamp` can then read a half-checkpointed file as malformed.
fn restarted(project: &Path) -> Arc<AppState> {
    let state = AppState::new().expect("could not build application state");
    open_project(&state, project);
    state
}

/// The file the agent changed, read as the file panel reads it, or the code of the refusal.
fn read(state: &AppState, checkout: &Path) -> Result<String, String> {
    held_worktrees(state).expect("the listing failed");
    let file = checkout.join("sub/file").display().to_string();
    read_project_text(file, &state.project_root(), &state.worktree_roots())
        .map(|file| file.text)
        .map_err(|e| e.code)
}

fn outside() -> Result<String, String> {
    Err("outside_project".into())
}

fn home() -> throwaway_home::ThrowawayHome {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    home
}

#[test]
fn a_checkout_tervin_recorded_is_readable_again_after_a_restart() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let state = restarted(&project);
    let (id, at) = cut(&state, &project);
    record(&state, &id, &at);

    let state = restarted(&project);
    assert_eq!(read(&state, &at.path), Ok("the agent's\n".into()));
    let held = state.thread_worktree(&id).expect("held for its Thread");
    assert_eq!((held.cwd, held.branch), (at.cwd, at.branch));
    let listed = held_worktrees(&state).unwrap();
    assert_eq!(listed.len(), 1, "{listed:?}");
    assert!(listed[0].in_use, "Review would call it a leftover");
}

/// A Task's branch is not named as a Thread's is, so what lists its checkout is that Tervin
/// holds it (#944). One of the same shape that Tervin does not hold is somebody else's.
#[test]
fn what_a_task_in_progress_has_not_committed_is_listed_for_review() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let state = restarted(&project);
    let cut_for_task = |branch: &str| {
        let id = ThreadId::new();
        let at = tervin_core::paths::worktrees_dir().join(id.as_str());
        let made = state.git.add_worktree_from(&project, &at, branch, "HEAD");
        let path = PathBuf::from(made.unwrap().path);
        std::fs::write(path.join("sub/file"), "the agent's\n").unwrap();
        let at = ThreadWorktree {
            cwd: path.clone(),
            path,
            repo: project.clone(),
            branch: branch.into(),
        };
        (id, at)
    };
    let (id, at) = cut_for_task("task/t-1");
    cut_for_task("task/somebody-elses");
    state.worktrees.write().insert(id, at.clone());

    let listed = held_worktrees(&state).unwrap();
    assert_eq!(listed.len(), 1, "{listed:?}");
    assert_eq!(Path::new(&listed[0].path), at.path);
    assert_eq!(listed[0].branch, "task/t-1");
    assert_eq!((listed[0].in_use, listed[0].uncommitted), (true, Some(1)));
}

#[test]
fn a_task_keeps_its_checkout_readable_after_the_agent_history_is_deleted() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let state = restarted(&project);
    let (id, at) = cut(&state, &project);
    record(&state, &id, &at);
    in_review(&state, &project, &id, &at);
    state.store.forget_all_threads().unwrap();
    assert!(state.store.get_thread(&id).unwrap().is_none());

    let state = restarted(&project);
    assert_eq!(read(&state, &at.path), Ok("the agent's\n".into()));
}

/// A line in a kept checkout meets the rules of the project it was cut from as soon as Tervin is
/// back, before Review has asked for the checkouts, and whichever project is open (#922).
#[test]
fn a_line_in_a_recorded_checkout_meets_its_projects_rules_right_after_a_restart() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let another = repo(home.path(), "another");
    let state = restarted(&project);
    let (id, at) = cut(&state, &project);
    let (_, unrecorded) = cut(&state, &project);
    // Uncommitted, so only the project holds it.
    std::fs::create_dir(project.join(".tervin")).unwrap();
    std::fs::write(
        project.join(".tervin/policy.yaml"),
        "rules:\n  - name: No markers\n    match: exact\n    command: touch marker\n    effect: deny\n",
    )
    .unwrap();
    let refused = |state: &AppState, checkout: &Path| {
        let answer = evaluate_line(
            state,
            &shell_integration::ShellAliases::default(),
            "touch marker",
            Some(checkout.join("sub").display().to_string()),
            None,
            Asker::Step,
        );
        matches!(
            answer.unwrap().decision,
            rules_engine::Decision::Deny { .. }
        )
    };

    record(&state, &id, &at);
    for open in [&project, &another] {
        let state = restarted(open);
        assert!(refused(&state, &at.path), "{}", open.display());
        // Held back by the record and given nothing by it: naming a worktree is what lets a
        // project's allows speak in it, and a write there go unasked.
        let ground = state.ground_at(&at.path.display().to_string());
        assert_eq!((ground.worktree_root, ground.repository), (None, None));
    }
    // Nothing is read on the word of a directory Tervin did not record, and nothing is opened.
    let state = restarted(&another);
    assert!(!refused(&state, &unrecorded.path));
    assert!(state.worktree_roots().is_empty());

    // The Task's own record is what is left once the agent's history is deleted. Its project is a
    // second worktree here, and only that one holds the deny.
    let second = home.path().join("second");
    git(
        &project,
        &["worktree", "add", "-q", second.to_str().unwrap()],
    );
    let second = second.canonicalize().unwrap();
    std::fs::rename(project.join(".tervin"), second.join(".tervin")).unwrap();
    let (id, at) = cut(&state, &second);
    in_review(&state, &second, &id, &at);
    // Another Task, of a build that knows more isolations than this one.
    in_review(&state, &another, &ThreadId::new(), &unrecorded);
    let changed = rusqlite::Connection::open(tervin_core::paths::board_db())
        .unwrap()
        .execute(
            "UPDATE tasks SET isolation = 'later' WHERE worktree = ?1",
            [unrecorded.path.display().to_string()],
        )
        .unwrap();
    assert_eq!(changed, 1);
    state.store.forget_all_threads().unwrap();
    assert!(refused(&restarted(&another), &at.path));
}

#[test]
fn a_worktree_in_tervins_own_directory_that_tervin_never_recorded_stays_unreadable() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let state = restarted(&project);
    // Everything an agent could copy: the place, the name, the branch and git's own list.
    let (_, never_recorded) = cut(&state, &project);
    // And a record that names another path than the one its Thread would have.
    let (id, elsewhere) = cut(&state, &project);
    let mut moved = elsewhere.clone();
    moved.path = never_recorded.path.clone();
    record(&state, &id, &moved);

    let state = restarted(&project);
    assert_eq!(read(&state, &never_recorded.path), outside());
    assert_eq!(read(&state, &elsewhere.path), outside());
}

#[test]
fn a_recorded_path_that_is_no_longer_this_projects_worktree_stays_unreadable() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let other = repo(home.path(), "other");
    let state = restarted(&project);

    // Of another project.
    let (id, foreign) = cut(&state, &other);
    record(&state, &id, &foreign);
    // Replaced by a link to another repository, while git still lists the path.
    let (id, linked) = cut(&state, &project);
    record(&state, &id, &linked);
    std::fs::remove_dir_all(&linked.path).unwrap();
    std::os::unix::fs::symlink(&other, &linked.path).unwrap();
    // Replaced by a link to another checkout of this same repository.
    let (_, beside) = cut(&state, &project);
    let (id, relinked) = cut(&state, &project);
    record(&state, &id, &relinked);
    std::fs::remove_dir_all(&relinked.path).unwrap();
    std::os::unix::fs::symlink(&beside.path, &relinked.path).unwrap();
    // Replaced by another repository.
    let (id, swapped) = cut(&state, &project);
    record(&state, &id, &swapped);
    std::fs::remove_dir_all(&swapped.path).unwrap();
    std::fs::rename(repo(home.path(), "third"), &swapped.path).unwrap();

    let state = restarted(&project);
    for (why, at) in [
        ("another project's", &foreign),
        ("a link", &linked),
        ("a link in the repository", &relinked),
        ("another repository", &swapped),
    ] {
        assert_eq!(read(&state, &at.path), outside(), "{why}");
    }
    assert!(state.worktree_roots().is_empty());
}

#[test]
fn a_thread_started_beside_the_open_project_in_its_repository_is_not_taken_back_for_it() {
    let _serial = one_at_a_time();
    let home = home();
    let whole = repo(home.path(), "project");
    let state = restarted(&whole.join("sub"));
    let (id, beside) = cut(&state, &whole.join("beside"));
    record(&state, &id, &beside);
    let (id, inside) = cut(&state, &whole.join("sub"));
    record(&state, &id, &inside);

    let state = restarted(&whole.join("sub"));
    assert_eq!(read(&state, &beside.path), outside());
    assert_eq!(read(&state, &inside.path), Ok("the agent's\n".into()));
}

#[test]
fn a_thread_started_from_another_checkout_of_the_repository_is_not_taken_back_for_this_one() {
    let _serial = one_at_a_time();
    let home = home();
    let first = repo(home.path(), "project");
    let second = home.path().canonicalize().unwrap().join("second");
    let to = second.to_str().unwrap();
    git(&first, &["worktree", "add", "-q", "-b", "second", to]);
    let state = restarted(&first);
    let (id, at) = cut(&state, &first);
    record(&state, &id, &at);

    let state = restarted(&second);
    assert_eq!(read(&state, &at.path), outside());
    let state = restarted(&first);
    assert_eq!(read(&state, &at.path), Ok("the agent's\n".into()));
}

#[test]
fn a_link_put_in_the_place_of_a_checkout_already_taken_back_grants_nothing() {
    let _serial = one_at_a_time();
    let home = home();
    let project = repo(home.path(), "project");
    let other = repo(home.path(), "other");
    let state = restarted(&project);
    let (id, at) = cut(&state, &project);
    record(&state, &id, &at);

    let state = restarted(&project);
    assert_eq!(read(&state, &at.path), Ok("the agent's\n".into()));
    std::fs::remove_dir_all(&at.path).unwrap();
    std::os::unix::fs::symlink(&other, &at.path).unwrap();
    assert_eq!(read(&state, &at.path), outside());
    assert_eq!(read(&state, &other), outside());
}
