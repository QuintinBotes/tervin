//! A worktree per Thread, against real `git` and real repositories.
//!
//! Nothing here is stubbed. Every repository is one `git init` made in a temporary
//! directory, every worktree is one `git worktree add` that really checked something
//! out, and every refusal is git's own — which matters more here than in most places,
//! because the cleanup policy this slice implements *is* a git refusal. Tervin never
//! passes `--force`, so "a dirty worktree survives" is not a rule Tervin enforces on
//! top of git; it is git declining, and a mock would have proved only that a fake
//! agreed with the code that wrote it.
//!
//! The claims, in the order the spec makes them:
//!
//! - two Threads modify the same file and neither sees the other's change;
//! - a Thread that ends clean leaves nothing behind;
//! - a Thread that ends dirty leaves everything behind, and says what is in there;
//! - a path outside the project that is not a registered worktree is still refused.

use agent_runtime::runtime::{Attachment, LaunchConfig};
use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::commands::{
    kept_worktrees, place_thread, rebase_attachments, retire_worktree, status_of, thread_project,
    ThreadPlacement, WorktreeOutcome,
};
use tervin_core::ThreadId;

/// A real git repository that deletes itself.
struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    fn new() -> Self {
        let repo = Self {
            dir: tempfile::tempdir().expect("no temporary directory"),
        };
        repo.git(&["init", "--initial-branch=main"]);
        // Repository-local, so nothing the contributor owns is read or written. A
        // machine with `commit.gpgsign = true` set globally would otherwise fail every
        // commit below on a signing key this test has no business asking for.
        repo.git(&["config", "user.email", "test@tervin.local"]);
        repo.git(&["config", "user.name", "Tervin Test"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        repo
    }

    /// The repository root, canonicalised.
    ///
    /// On macOS a temporary directory is handed out under `/var`, which is a symlink
    /// to `/private/var`. git answers with the resolved form, so a test comparing
    /// against the unresolved one compares two spellings of the same directory and
    /// fails on the difference.
    fn path(&self) -> PathBuf {
        self.dir
            .path()
            .canonicalize()
            .unwrap_or_else(|_| self.dir.path().to_path_buf())
    }

    fn write(&self, name: &str, content: &str) -> PathBuf {
        let path = self.path().join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("could not create a directory");
        }
        std::fs::write(&path, content).expect("could not write a file");
        path
    }

    fn commit(&self, name: &str, content: &str, message: &str) {
        self.write(name, content);
        self.git(&["add", "."]);
        self.git(&["commit", "-m", message]);
    }

    fn git(&self, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(self.dir.path())
            // The contributor's own git configuration is not part of any claim here,
            // and reading it would make these tests pass or fail on someone's aliases.
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .expect("could not run git");
        assert!(
            out.status.success(),
            "git {args:?} failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
}

fn git() -> git_service::GitService {
    git_service::GitService::new()
}

/// A contributor without git installed should not see a red suite.
fn have_git() -> bool {
    git().is_available()
}

/// The directory Thread worktrees are checked out under, for one test.
///
/// A parameter rather than `paths::worktrees_dir()` precisely so that running the
/// suite does not put checkouts in the user's data directory.
fn worktrees_root(dir: &tempfile::TempDir) -> PathBuf {
    dir.path()
        .canonicalize()
        .unwrap_or_else(|_| dir.path().to_path_buf())
}

/// Place a Thread and insist it got a worktree, so a test about isolation cannot pass
/// by quietly falling back to sharing.
fn isolated(repo: &Repo, root: &Path, cwd: Option<&Path>) -> tervin_app::state::ThreadWorktree {
    let placement = place_thread(
        &git(),
        &ThreadId::new(),
        cwd.unwrap_or(&repo.path()),
        root,
        false,
    );
    match placement {
        ThreadPlacement::Isolated { worktree, .. } => worktree,
        ThreadPlacement::Shared { path, reason } => {
            panic!("no worktree was created for {}: {reason}", path.display())
        }
    }
}

/// What each attachment becomes in the prompt the agent is handed.
fn prompt_lines(attachments: &[Attachment]) -> Vec<String> {
    attachments
        .iter()
        .filter_map(Attachment::to_prompt_text)
        .collect()
}

/// Paths git reports as changed in `dir`, through the command the UI actually calls.
fn changed_paths(
    dir: &Path,
    project_root: &Path,
    registered: &[PathBuf],
) -> Result<Vec<String>, tervin_app::commands::CommandError> {
    let status = status_of(
        &git(),
        Some(dir.display().to_string()),
        project_root,
        registered,
    )?
    .unwrap_or_else(|| panic!("{} reported no git status at all", dir.display()));
    let mut paths: Vec<String> = status.files.into_iter().map(|f| f.path).collect();
    paths.sort();
    Ok(paths)
}

#[test]
fn two_threads_editing_one_file_each_see_only_their_own_change() {
    // The spec's own exit criterion for this slice: "two Threads modify the same file
    // without conflict". Both worktrees are cut from one repository, both write to
    // `shared.txt`, and neither write reaches the other or the main tree.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);

    let a = isolated(&repo, &root, None);
    let b = isolated(&repo, &root, None);
    assert_ne!(a.path, b.path, "two Threads were given one worktree");
    assert_ne!(a.branch, b.branch, "two Threads were given one branch");

    std::fs::write(a.path.join("shared.txt"), "thread a\n").expect("write failed");
    std::fs::write(b.path.join("shared.txt"), "thread b\n").expect("write failed");

    // Registered, which is the only reason a directory outside the project can be
    // asked about at all — see the refusal test below.
    let registered = vec![a.path.clone(), b.path.clone()];

    assert_eq!(
        changed_paths(&a.path, &repo.path(), &registered).expect("status refused"),
        vec!["shared.txt".to_string()],
        "the first Thread's worktree reported something other than its own edit"
    );
    assert_eq!(
        changed_paths(&b.path, &repo.path(), &registered).expect("status refused"),
        vec!["shared.txt".to_string()],
        "the second Thread's worktree reported something other than its own edit"
    );

    // The edits themselves, because two statuses that both say "shared.txt" would
    // also be what a single shared directory produced.
    assert_eq!(
        std::fs::read_to_string(a.path.join("shared.txt")).expect("read failed"),
        "thread a\n"
    );
    assert_eq!(
        std::fs::read_to_string(b.path.join("shared.txt")).expect("read failed"),
        "thread b\n"
    );

    // And the tree the user is looking at, which neither agent was pointed at.
    assert_eq!(
        std::fs::read_to_string(repo.path().join("shared.txt")).expect("read failed"),
        "committed\n"
    );
    let main = git()
        .status(&repo.path())
        .expect("the main tree reported no status");
    assert!(
        main.files.is_empty(),
        "an agent's edit reached the project's own working tree: {:?}",
        main.files
    );
}

#[test]
fn a_thread_stopped_with_nothing_uncommitted_leaves_no_worktree_and_no_branch() {
    // Half of the cleanup decision. The other half is the test below, and the two are
    // the whole policy: git's willingness to let go is what separates them.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let worktree = isolated(&repo, &worktrees_root(&root_dir), None);
    assert!(worktree.path.is_dir(), "nothing was checked out");

    let outcome = retire_worktree(&git(), &worktree);
    assert_eq!(
        outcome,
        WorktreeOutcome::Removed {
            path: worktree.path.display().to_string(),
            branch: worktree.branch.clone(),
        },
        "a clean worktree was not removed"
    );

    assert!(
        !worktree.path.exists(),
        "{} is still on disk after a clean Thread ended",
        worktree.path.display()
    );
    let listed = git().worktrees(&repo.path()).expect("worktree list failed");
    assert_eq!(
        listed.len(),
        1,
        "git still lists the Thread's worktree: {listed:?}"
    );
    let branches = git().branches(&repo.path()).expect("branch list failed");
    assert!(
        !branches.iter().any(|b| b.name == worktree.branch),
        "{} survived a clean Thread: {:?}",
        worktree.branch,
        branches.iter().map(|b| &b.name).collect::<Vec<_>>()
    );
}

#[test]
fn a_thread_stopped_with_uncommitted_work_keeps_its_worktree_and_names_what_is_in_it() {
    // The decision this slice had to make and state. Deleting an agent's uncommitted
    // work at the end of a Thread is not Tervin's to do, so it does not: git refuses a
    // worktree with anything in it, Tervin never answers that refusal with `--force`,
    // and what is left is named rather than left to be found.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let worktree = isolated(&repo, &worktrees_root(&root_dir), None);

    // One tracked file changed and one file that was never added: both are work, and
    // git refuses on either.
    std::fs::write(worktree.path.join("shared.txt"), "half a change\n").expect("write failed");
    std::fs::write(worktree.path.join("notes.txt"), "scratch\n").expect("write failed");

    match retire_worktree(&git(), &worktree) {
        WorktreeOutcome::Kept {
            path,
            branch,
            uncommitted,
            reason,
        } => {
            assert_eq!(
                path,
                worktree.path.display().to_string(),
                "the outcome does not say where the work was left"
            );
            assert_eq!(branch, worktree.branch);
            assert_eq!(
                uncommitted,
                Some(2),
                "the outcome does not say how much work is in there"
            );
            assert!(
                !reason.trim().is_empty(),
                "the worktree was kept without git's reason for keeping it"
            );
        }
        other => panic!("a worktree with uncommitted work in it was removed: {other:?}"),
    }

    assert!(
        worktree.path.is_dir(),
        "{} was deleted with work in it",
        worktree.path.display()
    );
    assert_eq!(
        std::fs::read_to_string(worktree.path.join("shared.txt")).expect("read failed"),
        "half a change\n",
        "the agent's edit did not survive the Thread ending"
    );
    assert_eq!(
        git()
            .worktrees(&repo.path())
            .expect("worktree list failed")
            .len(),
        2,
        "git stopped listing a worktree that is still there"
    );
    let branches = git().branches(&repo.path()).expect("branch list failed");
    assert!(
        branches.iter().any(|b| b.name == worktree.branch),
        "the branch the work is on was deleted: {:?}",
        branches.iter().map(|b| &b.name).collect::<Vec<_>>()
    );
}

#[test]
fn a_thread_that_committed_its_work_keeps_the_branch_those_commits_are_on() {
    // The case between the two above: the checkout is clean, so git hands it back —
    // and the branch is not merged anywhere, so `git branch -d` refuses. Deleting it
    // would destroy commits that exist nowhere else, which is the same decision as the
    // dirty case arriving through a different door.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let worktree = isolated(&repo, &worktrees_root(&root_dir), None);

    std::fs::write(worktree.path.join("shared.txt"), "the agent's work\n").expect("write failed");
    for args in [
        vec!["add", "."],
        vec!["commit", "-m", "work the agent finished"],
    ] {
        let out = Command::new("git")
            .current_dir(&worktree.path)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(&args)
            .output()
            .expect("could not run git");
        assert!(
            out.status.success(),
            "git {args:?} failed in the worktree: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    }

    match retire_worktree(&git(), &worktree) {
        WorktreeOutcome::BranchKept { branch, reason, .. } => {
            assert_eq!(branch, worktree.branch);
            assert!(!reason.trim().is_empty(), "no reason was given");
        }
        other => panic!("a branch holding unmerged commits was not kept: {other:?}"),
    }

    assert!(
        !worktree.path.exists(),
        "the checkout was clean and was not removed"
    );
    let branches = git().branches(&repo.path()).expect("branch list failed");
    assert!(
        branches.iter().any(|b| b.name == worktree.branch),
        "the agent's commits were thrown away with the branch: {:?}",
        branches.iter().map(|b| &b.name).collect::<Vec<_>>()
    );
}

#[test]
fn a_worktree_kept_because_it_holds_work_is_listed_rather_than_left_to_be_found() {
    // The other half of "never force a removal". Kept worktrees accumulate, so the
    // accumulation is reported: where each one is, how much is in it, and whether a
    // Thread is still using it. Read from git and not from memory, which is what makes
    // it survive the Tervin that created the worktree.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);

    let running = isolated(&repo, &root, None);
    let abandoned = isolated(&repo, &root, None);
    std::fs::write(abandoned.path.join("shared.txt"), "half a change\n").expect("write failed");
    assert!(
        matches!(
            retire_worktree(&git(), &abandoned),
            WorktreeOutcome::Kept { .. }
        ),
        "the dirty worktree was not kept, so there is nothing to list"
    );

    // Only the still-running Thread is registered; the kept one is reported all the
    // same, which is the case a list built from live Threads would miss.
    let listed = kept_worktrees(&git(), &repo.path(), std::slice::from_ref(&running.path))
        .expect("the worktree listing failed");
    let mut paths: Vec<&str> = listed.iter().map(|w| w.path.as_str()).collect();
    paths.sort();
    let mut expected = vec![
        running.path.display().to_string(),
        abandoned.path.display().to_string(),
    ];
    expected.sort();
    assert_eq!(paths, expected, "a Thread worktree was not reported");

    let kept = listed
        .iter()
        .find(|w| w.path == abandoned.path.display().to_string())
        .expect("the kept worktree is missing from the listing");
    assert!(
        !kept.in_use,
        "a worktree with no Thread was reported in use"
    );
    assert_eq!(
        kept.uncommitted,
        Some(1),
        "the listing does not say how much work is in there"
    );
    assert!(
        listed
            .iter()
            .any(|w| w.path == running.path.display().to_string() && w.in_use),
        "the worktree of a running Thread was not marked in use"
    );

    // The main worktree is the user's, not Tervin's, and is not reported as leftovers.
    assert!(
        !listed
            .iter()
            .any(|w| w.path == repo.path().display().to_string()),
        "the project's own working tree was listed as a Thread's"
    );
}

#[test]
fn a_path_outside_the_project_that_is_no_threads_worktree_is_still_refused() {
    // The security-relevant half of this slice. Thread worktrees live outside the open
    // project, so the confinement had to be widened — and it is widened by the
    // *registry*, not by the shape of a path. A directory sitting beside a real
    // worktree, in the same parent, is refused exactly like a repository on the other
    // side of the disk.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let elsewhere = Repo::new();
    elsewhere.commit("secret.txt", "not the open project\n", "first");

    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);
    let worktree = isolated(&repo, &root, None);
    let registered = vec![worktree.path.clone()];

    // A sibling in the very directory Tervin checks worktrees out into, which nothing
    // registered. This is the case a check on the path's shape would wave through.
    let impostor = root.join("thr_not_one_of_ours");
    std::fs::create_dir_all(&impostor).expect("could not create a directory");

    for outside in [elsewhere.path(), impostor] {
        let error = status_of(
            &git(),
            Some(outside.display().to_string()),
            &repo.path(),
            &registered,
        )
        .expect_err(&format!(
            "{} was reported on although no Thread has it",
            outside.display()
        ));
        assert_eq!(error.code, "outside_project");
    }

    // The other half of the claim: a widening that refused everything would pass the
    // assertions above and break the feature.
    assert_eq!(
        changed_paths(&worktree.path, &repo.path(), &registered).expect("status refused"),
        Vec::<String>::new(),
        "a registered worktree could not be asked about"
    );
    // And the registry is what does it — the same path, with nothing registered, is
    // outside the project like anything else.
    assert_eq!(
        status_of(
            &git(),
            Some(worktree.path.display().to_string()),
            &repo.path(),
            &[],
        )
        .expect_err("an unregistered worktree was reported on")
        .code,
        "outside_project"
    );
}

#[test]
fn a_directory_that_is_not_a_repository_gets_no_worktree_and_the_thread_runs_where_it_was_sent() {
    // A stated absence rather than a silent one. There is no worktree to cut, so the
    // Thread edits the directory it was given and the reason says which of the two
    // situations the user is in.
    if !have_git() {
        return;
    }
    let plain = tempfile::tempdir().expect("no temporary directory");
    let cwd = plain.path().canonicalize().unwrap_or_default();
    let root_dir = tempfile::tempdir().expect("no temporary directory");

    match place_thread(
        &git(),
        &ThreadId::new(),
        &cwd,
        &worktrees_root(&root_dir),
        false,
    ) {
        ThreadPlacement::Shared { path, reason } => {
            assert_eq!(
                path, cwd,
                "the Thread was moved somewhere it did not ask for"
            );
            assert!(
                reason.contains("not inside a git repository"),
                "the reason does not say why there is no worktree: {reason}"
            );
        }
        other => panic!("a worktree was invented outside a repository: {other:?}"),
    }
}

#[test]
fn a_repository_with_no_commits_gets_no_worktree_and_says_that_is_why() {
    // `git worktree add -b` does *not* fail in a repository with no commits: git
    // infers `--orphan`, prints so, and hands back an empty directory holding none of
    // the project. An agent started in that directory would find nothing at all, which
    // is why this is a refusal with a reason rather than a checkout.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.write("uncommitted.txt", "nothing has been committed yet\n");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);

    match place_thread(&git(), &ThreadId::new(), &repo.path(), &root, false) {
        ThreadPlacement::Shared { path, reason } => {
            assert_eq!(path, repo.path());
            assert!(
                reason.contains("no commits yet"),
                "the reason does not name the empty repository: {reason}"
            );
        }
        other => panic!("an orphan checkout was handed to a Thread as the project: {other:?}"),
    }
    // Nothing was left behind by the attempt.
    assert!(
        std::fs::read_dir(&root)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(true),
        "a worktree directory was created for a repository that has none of the project"
    );
}

#[test]
fn sharing_the_projects_working_tree_is_per_thread_and_says_it_was_chosen() {
    // §4.1's requirement is isolation by default; this is the escape from it, and the
    // reason it gives is the one the interface has to be able to show — an agent
    // editing the files the user is looking at is a different situation from an agent
    // editing a checkout of its own.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");

    match place_thread(
        &git(),
        &ThreadId::new(),
        &repo.path(),
        &worktrees_root(&root_dir),
        true,
    ) {
        ThreadPlacement::Shared { path, reason } => {
            assert_eq!(path, repo.path());
            assert!(
                reason.contains("shared"),
                "the reason does not say the working tree is shared: {reason}"
            );
        }
        other => panic!("a Thread asked to share the working tree got a worktree: {other:?}"),
    }
}

#[test]
fn a_thread_started_in_a_directory_that_is_in_no_commit_gets_no_worktree_and_leaves_none() {
    // The subdirectory case that cannot be honoured. `scratch/` exists in the main
    // tree and in no commit, so a worktree cut from HEAD does not contain it. Starting
    // the agent at the top of the repository instead would change what it was asked to
    // work on, silently, as a side effect of isolating it — so the checkout is undone
    // and the Thread edits the directory it named.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let never_committed = repo.path().join("scratch");
    std::fs::create_dir_all(&never_committed).expect("could not create a directory");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);

    match place_thread(&git(), &ThreadId::new(), &never_committed, &root, false) {
        ThreadPlacement::Shared { path, reason } => {
            assert_eq!(
                path, never_committed,
                "the Thread was moved out of the directory it was started in"
            );
            assert!(
                reason.contains("not in the last commit"),
                "the reason does not say why there is no worktree: {reason}"
            );
        }
        other => panic!("a Thread was started in a directory the worktree lacks: {other:?}"),
    }

    // The undo, both halves. A checkout abandoned here would be a directory nothing
    // ever looks at, and a branch left behind would take the name a later Thread with
    // the same short id needs.
    assert!(
        std::fs::read_dir(&root)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(true),
        "the abandoned checkout was left in {}",
        root.display()
    );
    assert_eq!(
        git()
            .worktrees(&repo.path())
            .expect("worktree list failed")
            .len(),
        1,
        "git still lists a worktree that was abandoned"
    );
    assert!(
        git()
            .branches(&repo.path())
            .expect("branch list failed")
            .iter()
            .all(|b| !b.name.starts_with(git_service::THREAD_BRANCH_PREFIX)),
        "a branch was left behind by a worktree that was undone"
    );
}

#[test]
fn a_thread_started_below_the_repository_root_keeps_that_position_in_its_worktree() {
    // A project opened at `repo/crates` has to stay at `<worktree>/crates`. Moving the
    // agent to the top of a repository it was not pointed at would change what it is
    // working on, silently, as a side effect of isolating it.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("crates/app/main.rs", "fn main() {}\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");

    let worktree = isolated(
        &repo,
        &worktrees_root(&root_dir),
        Some(&repo.path().join("crates")),
    );
    assert_eq!(
        worktree.cwd,
        worktree.path.join("crates"),
        "the Thread was moved out of the directory it was started in"
    );
    assert!(
        worktree.cwd.join("app/main.rs").is_file(),
        "the worktree does not contain the project"
    );
    assert_eq!(
        worktree.repo,
        repo.path(),
        "the worktree does not know which repository to be removed from"
    );

    // The root case, spelled exactly once. `Path::join("")` appends a separator, and
    // `cwd` is a string by the time it reaches `LaunchConfig` and the persisted
    // Thread — where a trailing slash is a second name for the same directory.
    let at_root = isolated(&repo, &worktrees_root(&root_dir), None);
    assert_eq!(
        at_root.cwd.display().to_string(),
        at_root.path.display().to_string(),
        "a Thread started at the repository root was given a differently spelled path"
    );
}

#[test]
fn an_attached_file_is_pointed_at_the_threads_own_copy_of_it() {
    // An `Attachment::File` becomes "Relevant file: <path>" and the agent opens it
    // itself. A Thread rooted in a worktree is confined to that worktree, so a path in
    // the main tree arrives as a file the agent is not allowed to read — which the
    // user sees as Tervin having attached nothing.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let worktree = isolated(&repo, &worktrees_root(&root_dir), None);

    let (rebased, notices) = rebase_attachments(
        vec![Attachment::File {
            path: repo.path().join("shared.txt").display().to_string(),
        }],
        Some(&worktree),
    );
    // The prompt line rather than the field, because that line is the whole of what
    // the agent is given and the path inside it is the only part that has to be right.
    assert_eq!(
        prompt_lines(&rebased),
        vec![format!(
            "Relevant file: {}",
            worktree.path.join("shared.txt").display()
        )],
        "the attachment still points into the main working tree"
    );
    assert!(
        notices.is_empty(),
        "a path that was rewritten was also complained about: {notices:?}"
    );
}

#[test]
fn an_attached_file_the_worktree_does_not_have_is_left_alone_and_said_out_loud() {
    // The other half, and the one the honesty rule decides. A file that was never
    // committed is not in any worktree, so there is nothing to point at. Rewriting it
    // would name a path that does not exist; leaving it silently would look like it
    // worked. It is left, and it is named.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let worktree = isolated(&repo, &worktrees_root(&root_dir), None);
    let never_committed = repo.write("scratch.txt", "only in the main tree\n");

    let (rebased, notices) = rebase_attachments(
        vec![Attachment::File {
            path: never_committed.display().to_string(),
        }],
        Some(&worktree),
    );
    assert_eq!(
        prompt_lines(&rebased),
        vec![format!("Relevant file: {}", never_committed.display())],
        "an attachment was rewritten to a path that does not exist"
    );
    assert_eq!(
        notices.len(),
        1,
        "leaving the attachment alone was reported as {notices:?}"
    );
    assert!(
        notices[0].contains("scratch.txt")
            && notices[0].contains(&worktree.path.display().to_string()),
        "the notice names neither the file nor where it is missing from: {}",
        notices[0]
    );
}

#[test]
fn a_thread_in_its_own_worktree_records_the_project_it_was_started_from() {
    // The isolation this file is about has a cost nothing else here measures: the
    // directory a Thread runs in stops being the project it belongs to. Every adapter
    // names a Thread's project by taking the last component of its working directory,
    // and once `place_thread` has moved the Thread into `<worktrees_dir>/<thread-id>`
    // that component is the Thread's own id — so every prompt and every agent Block was
    // filed under a uuid. "This project" in universal search then matched none of them
    // and said "no prompt or reply matches", blaming an exclusion that had nothing to do
    // with it.
    //
    // The composition is what is asserted, against a real repository and a real
    // worktree, because each half is fine on its own and only the pair is wrong.
    //
    // **What this does not reach:** `thread_start` is a `#[tauri::command]` taking a
    // `State<Arc<AppState>>`, so nothing here calls it. This asserts the two functions it
    // composes — `thread_project` and `project_name` — against a placement git really
    // made. Deleting the assignment in `thread_start` would put the defect back and this
    // test would still pass; the guard against that is that `thread_project` exists for
    // no other caller, and its doc comment says what it is for.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("committed.txt", "one\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let thread_id = ThreadId::new();
    let placement = place_thread(
        &git(),
        &thread_id,
        &repo.path(),
        &worktrees_root(&root_dir),
        false,
    );
    let ThreadPlacement::Isolated { worktree, .. } = &placement else {
        panic!("no worktree was cut, so this test proves nothing: {placement:?}");
    };
    let project = repo
        .path()
        .file_name()
        .and_then(|s| s.to_str())
        .expect("the repository has no directory name")
        .to_string();

    // Built the way `thread_start` builds it: the placement decides `cwd`, and the
    // project is named from the directory that was asked for.
    let mut config = LaunchConfig::new(thread_id.clone(), placement.cwd().display().to_string());
    config.project = thread_project(&repo.path());

    assert_eq!(
        config.cwd,
        worktree.path.display().to_string(),
        "the Thread was not placed in its worktree, so the rest of this proves nothing"
    );
    assert_eq!(
        config.project_name(),
        Some(project.clone()),
        "a Thread in its own worktree is filed under something other than its project"
    );

    // And the half that shows the defect was real rather than hypothetical: with nobody
    // naming the project, the directory answers, and the answer is the Thread's id.
    let unnamed = LaunchConfig::new(thread_id.clone(), placement.cwd().display().to_string());
    assert_eq!(
        unnamed.project_name().as_deref(),
        Some(thread_id.as_str()),
        "the worktree is no longer named after the Thread; rewrite this test"
    );
    assert_ne!(unnamed.project_name(), Some(project));
}

#[test]
fn removing_a_worktree_deletes_its_checkpoint_refs_and_a_kept_worktree_keeps_them() {
    // `retire_worktree` is what `thread_stop` and `thread_start`'s failure reach.
    if !have_git() {
        return;
    }
    let repo = Repo::new();
    repo.commit("shared.txt", "committed\n", "first");
    let root_dir = tempfile::tempdir().expect("no temporary directory");
    let root = worktrees_root(&root_dir);
    let placed = |thread: &ThreadId| match place_thread(&git(), thread, &repo.path(), &root, false)
    {
        ThreadPlacement::Isolated { worktree, .. } => worktree,
        ThreadPlacement::Shared { reason, .. } => panic!("no worktree: {reason}"),
    };
    let budget = std::time::Duration::from_secs(30);
    let refs = |thread: &ThreadId| {
        git()
            .checkpoints(&repo.path(), thread.as_str())
            .expect("for-each-ref failed")
            .len()
    };

    let clean_thread = ThreadId::new();
    let clean = placed(&clean_thread);
    let dirty_thread = ThreadId::new();
    let dirty = placed(&dirty_thread);
    std::fs::write(dirty.path.join("shared.txt"), "uncommitted\n").expect("write failed");
    for (thread, worktree) in [(&clean_thread, &clean), (&dirty_thread, &dirty)] {
        for block in ["blk_1", "blk_2"] {
            git()
                .write_checkpoint(&worktree.path, thread.as_str(), block, budget)
                .expect("checkpoint failed");
        }
        assert_eq!(refs(thread), 2);
    }

    assert!(matches!(
        retire_worktree(&git(), &clean),
        WorktreeOutcome::Removed { .. }
    ));
    assert_eq!(refs(&clean_thread), 0, "the removed worktree's refs remain");

    assert!(matches!(
        retire_worktree(&git(), &dirty),
        WorktreeOutcome::Kept { .. }
    ));
    assert_eq!(refs(&dirty_thread), 2, "a kept worktree lost its refs");
}
