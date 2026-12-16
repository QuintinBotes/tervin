//! Review's diff is the open project's, when the project is a directory inside a larger
//! repository (#270), over real repositories.

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;

use git_service::{DiffMode, GitService};
use tervin_app::commands::review_diff;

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
        let paths: BTreeSet<String> = review_diff(&git, &project, mode, None)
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
