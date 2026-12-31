//! Spec 026 T010: publish-guard's scan of what a push, a pull request or a commit would carry.
//!
//! Against the real plugin where it is checked out (`TERVIN_PUBLISH_GUARD` naming its
//! `bin/publish-guard`, or `~/Projects/claude-plugins/plugins/publish-guard`), each test
//! returning early and saying so where it is not. A temp config protects `tervin-test-owner`
//! with one term; the repository's `origin` is on GitHub and nothing contacts it.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use tervin_app::publish_guard::{self, Guard, BUDGET, PAST_BUDGET};

const TERM: &str = "SECRETWORD";

fn plugin() -> Option<PathBuf> {
    let script = std::env::var_os("TERVIN_PUBLISH_GUARD")
        .map(PathBuf::from)
        .or_else(|| {
            let home = std::env::var_os("HOME")?;
            Some(
                Path::new(&home)
                    .join("Projects/claude-plugins/plugins/publish-guard/bin/publish-guard"),
            )
        })
        .filter(|p| p.is_file());
    if script.is_none() {
        eprintln!("publish-guard is not checked out, so the real plugin's arm did not run");
    }
    script
}

/// A protected repository with one clean commit, and the real plugin configured for it.
fn protected() -> Option<(Guard, tempfile::TempDir)> {
    let script = plugin()?;
    let Some(node) = tervin_core::binaries::locate("node")
        .path()
        .map(Path::to_path_buf)
    else {
        eprintln!("node is not installed, so the real plugin's arm did not run");
        return None;
    };
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("home");
    std::fs::create_dir_all(&home).unwrap();
    let terms = home.join("terms.txt");
    std::fs::write(&terms, format!("{TERM}\n")).unwrap();
    let config = home.join("config.json");
    std::fs::write(
        &config,
        serde_json::json!({
            "protected_owners": ["tervin-test-owner"],
            "allowed_emails": ["dev@example.com"],
            "terms_file": terms,
        })
        .to_string(),
    )
    .unwrap();
    std::fs::write(
        home.join(".gitconfig"),
        "[user]\n\tname = Dev\n\temail = dev@example.com\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n",
    )
    .unwrap();
    let env = vec![
        (
            "PUBLISH_GUARD_CONFIG".to_string(),
            config.display().to_string(),
        ),
        ("HOME".to_string(), home.display().to_string()),
        ("GIT_CONFIG_NOSYSTEM".to_string(), "1".to_string()),
    ];
    let repo = dir.path().join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let git = |args: &[&str]| {
        let out = Command::new("git")
            .args(args)
            .current_dir(&repo)
            .envs(env.iter().map(|(k, v)| (k, v)))
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
    };
    git(&["init", "-q"]);
    git(&[
        "remote",
        "add",
        "origin",
        "https://github.com/tervin-test-owner/x.git",
    ]);
    std::fs::write(repo.join("a.txt"), "hello\n").unwrap();
    git(&["add", "a.txt"]);
    git(&["commit", "-qm", "first"]);
    let guard = Guard { node, script, env };
    Some((guard, dir))
}

fn repo(dir: &tempfile::TempDir) -> String {
    dir.path().join("repo").display().to_string()
}

fn bash(command: &str) -> serde_json::Value {
    serde_json::json!({ "command": command })
}

fn git_in(guard: &Guard, dir: &tempfile::TempDir, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir.path().join("repo"))
        .envs(guard.env.iter().map(|(k, v)| (k, v)))
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
}

#[test]
fn a_push_carrying_a_protected_term_is_denied_before_any_sheet_and_the_reason_holds_no_term() {
    let Some((guard, dir)) = protected() else {
        return;
    };
    let cwd = repo(&dir);
    let line = "git push origin main";
    assert!(publish_guard::scans(line));
    assert_eq!(
        guard.check("Bash", &bash(line), &cwd, BUDGET),
        Ok(None),
        "a clean history"
    );

    git_in(
        &guard,
        &dir,
        &[
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            &format!("about {TERM}"),
        ],
    );
    let refused = guard
        .check("Bash", &bash(line), &cwd, BUDGET)
        .expect_err("the push is refused");
    let reason = refused.reason;
    assert!(
        !reason.to_lowercase().contains(&TERM.to_lowercase()),
        "{reason}"
    );
    assert!(
        reason.contains('\u{2588}'),
        "the match is blacked out: {reason}"
    );
    assert!(
        refused.authority.starts_with("publish-guard "),
        "{}",
        refused.authority
    );
}

#[test]
fn a_pr_body_file_holding_the_term_is_denied() {
    let Some((guard, dir)) = protected() else {
        return;
    };
    let cwd = repo(&dir);
    std::fs::write(
        dir.path().join("repo/body.md"),
        format!("Fixes the {TERM} bug\n"),
    )
    .unwrap();
    let line = "gh pr create --title t --body-file body.md";
    assert!(publish_guard::scans(line));
    let reason = guard
        .check("Bash", &bash(line), &cwd, BUDGET)
        .expect_err("refused")
        .reason;
    assert!(!reason.contains(TERM), "{reason}");
}

#[test]
fn a_commit_carrying_the_term_is_denied() {
    // The owner, 2026-12-10 (026 D5): at commit as well as at push.
    let Some((guard, dir)) = protected() else {
        return;
    };
    let cwd = repo(&dir);
    std::fs::write(dir.path().join("repo/a.txt"), format!("hello {TERM}\n")).unwrap();
    git_in(&guard, &dir, &["add", "a.txt"]);
    let line = "git commit -m 'a change'";
    assert!(publish_guard::scans(line));
    let reason = guard
        .check("Bash", &bash(line), &cwd, BUDGET)
        .expect_err("refused")
        .reason;
    assert!(!reason.contains(TERM), "{reason}");
}

#[test]
fn text_that_only_mentions_git_push_is_not_a_publish_and_is_not_scanned() {
    for line in [
        "grep -rn 'git push' docs",
        "sed -n 1p x | grep 'git push'",
        "echo gh pr create",
    ] {
        assert!(!publish_guard::scans(line), "`{line}`");
    }
}

#[test]
fn with_no_config_the_decision_is_unchanged_and_the_sheet_says_nothing_is_protected() {
    let Some((mut guard, dir)) = protected() else {
        return;
    };
    let cwd = repo(&dir);
    git_in(
        &guard,
        &dir,
        &[
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            &format!("about {TERM}"),
        ],
    );
    let missing = dir.path().join("no-config.json").display().to_string();
    guard.env[0].1 = missing.clone();
    // T013: the plugin's own sentence is what the approval draws.
    let said = guard
        .check("Bash", &bash("git push origin main"), &cwd, BUDGET)
        .expect("nothing is refused")
        .expect("the plugin says that it has no config");
    assert!(said.contains("has no config at"), "{said}");
    assert!(said.contains(&missing), "{said}");
    assert!(!said.contains(TERM), "{said}");
}

#[test]
fn an_owner_the_plugin_does_not_protect_is_as_silent_as_a_clean_scan() {
    let Some((guard, dir)) = protected() else {
        return;
    };
    let cwd = repo(&dir);
    let push = bash("git push origin main");
    let clean = guard.check("Bash", &push, &cwd, BUDGET);
    let elsewhere = "https://github.com/somebody-else/x.git";
    git_in(&guard, &dir, &["remote", "set-url", "origin", elsewhere]);
    let unprotected = guard.check("Bash", &push, &cwd, BUDGET);
    // So Tervin may say neither "checked and clean" nor "not protected".
    assert_eq!((clean, unprotected), (Ok(None), Ok(None)));
}

#[test]
fn a_scan_past_its_budget_denies_with_the_terminal_sentence() {
    let dir = tempfile::tempdir().unwrap();
    let stand_in = |name: &str, body: &str| {
        let script = dir.path().join(name);
        std::fs::write(&script, body).unwrap();
        Guard {
            node: PathBuf::from("/bin/sh"),
            script,
            env: Vec::new(),
        }
    };
    let check = |guard: &Guard, budget| {
        let started = std::time::Instant::now();
        let refused = guard.check("Bash", &bash("git push"), "/tmp", budget);
        (refused, started.elapsed())
    };
    let slow = stand_in("slow", "cat >/dev/null; sleep 5\n");
    let (refused, took) = check(&slow, Duration::from_millis(1500));
    let refused = refused.expect_err("refused");
    assert_eq!(refused.reason, PAST_BUDGET);
    assert_eq!(
        refused.authority, "tervin",
        "Tervin stopped it, not the plugin"
    );
    assert!(took < Duration::from_millis(1500), "{took:?}");
    // A descendant left holding the output pipe does not hold the check past its budget either.
    let leaves = stand_in("leaves", "cat >/dev/null; (sleep 5 &); exit 0\n");
    let (_, took) = check(&leaves, Duration::from_secs(2));
    assert!(took < Duration::from_millis(2200), "{took:?}");
    // With too little of the hold left for the plugin to answer, nothing is started; a second
    // is too little.
    for budget in [Duration::from_millis(900), Duration::from_secs(1)] {
        let (refused, took) = check(&slow, budget);
        assert_eq!(refused.expect_err("refused").reason, PAST_BUDGET);
        assert!(took < Duration::from_millis(100), "{took:?}");
    }
    assert!(PAST_BUDGET.contains("Push from a terminal instead"));
}
