//! Review's diff is the open project's, when the project is a directory inside a larger
//! repository (#270), over real repositories.

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;

use git_service::{DiffMode, GitService};
use tervin_app::commands::{review_diff, review_dir};
use tervin_app::state::ThreadWorktree;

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

/// `outer/` is the repository and `outer/docs` the open project, each with a changed file
/// and an untracked one. `None` where this machine has no git.
fn outer() -> Option<(tempfile::TempDir, std::path::PathBuf)> {
    if !GitService::new().is_available() {
        return None;
    }
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("outer");
    std::fs::create_dir_all(repo.join("docs")).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    for (key, value) in [
        ("user.name", "Fixture"),
        ("user.email", "fixture@localhost"),
        ("commit.gpgsign", "false"),
    ] {
        git(&repo, &["config", key, value]);
    }
    std::fs::write(repo.join("private.txt"), "one\n").unwrap();
    std::fs::write(repo.join("docs/a.txt"), "one\n").unwrap();
    git(&repo, &["add", "."]);
    git(&repo, &["commit", "-qm", "base"]);
    std::fs::write(repo.join("private.txt"), "secret\n").unwrap();
    std::fs::write(repo.join("docs/a.txt"), "two\n").unwrap();
    std::fs::write(repo.join("outside.txt"), "untracked secret\n").unwrap();
    std::fs::write(repo.join("docs/new.txt"), "new\n").unwrap();
    let project = repo.join("docs").canonicalize().unwrap();
    Some((dir, project))
}

#[test]
fn a_project_inside_a_repository_is_diffed_alone() {
    let Some((_dir, project)) = outer() else {
        return;
    };
    let git = GitService::new();
    for mode in [DiffMode::WorkingTree, DiffMode::Unstaged] {
        let paths: BTreeSet<String> = review_diff(&git, &project, mode.clone(), None)
            .expect("a diff")
            .into_iter()
            .map(|file| file.path)
            .collect();
        assert_eq!(
            paths,
            BTreeSet::from(["docs/a.txt".to_string(), "docs/new.txt".to_string()]),
            "{mode:?}"
        );
    }
}

#[test]
fn a_path_outside_the_project_is_refused_and_one_inside_is_answered() {
    let Some((_dir, project)) = outer() else {
        return;
    };
    let git = GitService::new();
    for outside in [
        "private.txt",
        "outside.txt",
        "docs/../private.txt",
        "./private.txt",
        "/etc/hosts",
        "docs/./a.txt",
    ] {
        let answer = review_diff(&git, &project, DiffMode::WorkingTree, Some(outside.into()));
        assert!(answer.is_err(), "{outside} was read: {answer:?}");
    }
    for inside in ["docs/a.txt", "docs/new.txt"] {
        let answer = review_diff(&git, &project, DiffMode::WorkingTree, Some(inside.into()))
            .expect("a diff");
        assert_eq!(answer.len(), 1, "{inside}");
    }
}

#[test]
fn a_repository_opened_at_its_top_is_diffed_whole() {
    let Some((_dir, project)) = outer() else {
        return;
    };
    let git = GitService::new();
    let top = project.parent().unwrap();
    let paths: BTreeSet<String> = review_diff(&git, top, DiffMode::WorkingTree, None)
        .expect("a diff")
        .into_iter()
        .map(|file| file.path)
        .collect();
    assert_eq!(paths.len(), 4, "{paths:?}");
}

/// An isolated Thread of a project opened at `outer/docs` works in `<worktree>/docs`, and
/// Review of its worktree is that directory's, not the worktree's top (#672).
#[test]
fn a_thread_worktree_of_a_subdirectory_project_is_diffed_as_the_project() {
    let Some((dir, project)) = outer() else {
        return;
    };
    let repo = project.parent().unwrap().to_path_buf();
    let tree = dir.path().join("wt");
    git(
        &repo,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "tervin/t",
            tree.to_str().unwrap(),
        ],
    );
    let tree = tree.canonicalize().unwrap();
    std::fs::write(tree.join("private.txt"), "secret\n").unwrap();
    std::fs::write(tree.join("docs/a.txt"), "two\n").unwrap();
    // Started below the project: the project's place still decides, not the Thread's.
    std::fs::create_dir(tree.join("docs/api")).unwrap();
    let thread = ThreadWorktree {
        path: tree.clone(),
        cwd: tree.join("docs/api"),
        repo,
        branch: "tervin/t".into(),
    };
    let git = GitService::new();
    let root =
        review_dir(tree.clone(), &project, std::slice::from_ref(&thread)).expect("the thread's");
    let paths: BTreeSet<String> = review_diff(&git, &root, DiffMode::WorkingTree, None)
        .expect("a diff")
        .into_iter()
        .map(|file| file.path)
        .collect();
    assert_eq!(paths, BTreeSet::from(["docs/a.txt".to_string()]));
    let answer = review_diff(
        &git,
        &root,
        DiffMode::WorkingTree,
        Some("private.txt".into()),
    );
    assert!(answer.is_err(), "private.txt was read: {answer:?}");
    // A directory of the worktree beside the Thread's is not the project either.
    std::fs::create_dir(tree.join("other")).unwrap();
    assert!(review_dir(tree.join("other"), &project, std::slice::from_ref(&thread)).is_err());
    // With the project's directory gone from the checkout, the top is not read instead.
    std::fs::remove_dir_all(tree.join("docs")).unwrap();
    assert!(review_dir(tree.clone(), &project, std::slice::from_ref(&thread)).is_err());
    // Nor what a link the agent put in its place leads to.
    let elsewhere = tempfile::tempdir().unwrap();
    std::os::unix::fs::symlink(elsewhere.path(), tree.join("docs")).unwrap();
    assert!(review_dir(tree.clone(), &project, &[thread]).is_err());
}

/// `docs/shared` links to a sibling of the project: the untracked fallback must not read
/// through it (#672).
#[cfg(unix)]
#[test]
fn an_untracked_path_through_a_linked_directory_is_refused() {
    let Some((_dir, project)) = outer() else {
        return;
    };
    let repo = project.parent().unwrap();
    std::fs::create_dir(repo.join("shared")).unwrap();
    std::fs::write(repo.join("shared/notes.txt"), "sibling\n").unwrap();
    std::os::unix::fs::symlink(repo.join("shared"), project.join("shared")).unwrap();
    let git = GitService::new();
    let answer = review_diff(
        &git,
        &project,
        DiffMode::WorkingTree,
        Some("docs/shared/notes.txt".into()),
    );
    assert!(
        !matches!(&answer, Ok(files) if !files.is_empty()),
        "read through the link: {answer:?}"
    );
}
