//! Spec 022: what Tervin depends on in circuit-breaker's `cb`, against the real one.
//!
//! `cb` is `TERVIN_CB` (its `bin/cb`), else the owner's checkout, else the one on PATH; each test
//! that needs it returns early and says so where there is none. Every session is opened in a
//! temporary repository, which is where circuit-breaker keeps its state.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use rules_engine::ActionKind;
use tervin_app::circuit_breaker::{check_args, Answer, Breaker};

/// Past any answer on a loaded machine; the arbiter's own bound is tested in `state.rs`.
const PLENTY: Duration = Duration::from_secs(20);

/// A report in circuit-breaker's format whose result says nothing was verified.
const HONEST: &str = "STATE: VERIFY\nOBSERVATIONS: a\nHYPOTHESES: none\nDISCONFIRMING TEST: a\n\
                      RESULT: not verified, no suite here\nNEXT ACTION: none\nBLOCKED BY: nothing";

fn cb() -> Option<PathBuf> {
    let found = std::env::var_os("TERVIN_CB")
        .map(PathBuf::from)
        .or_else(|| {
            let home = std::env::var_os("HOME")?;
            Some(Path::new(&home).join("projects/circuit-breaker/bin/cb"))
        })
        .filter(|cb| cb.is_file())
        .or_else(|| tervin_core::binaries::which("cb").map(PathBuf::from))
        .filter(|cb| Breaker::at(cb).is_ok());
    if found.is_none() {
        eprintln!("circuit-breaker's `cb` was not found, so this test did not run");
    }
    found
}

/// A program run by hand in `dir`: its exit and what it printed.
fn by_hand(dir: &Path, program: &Path, args: &[&str]) -> (i32, String) {
    let out = Command::new(program)
        .args(args)
        .current_dir(dir)
        .env_remove("CLAUDE_PROJECT_DIR")
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.code().unwrap(), said)
}

/// A repository with one commit.
fn repository() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    std::fs::write(root.join("a.txt"), "a\n").unwrap();
    for args in [
        &["init", "-q"][..],
        &["add", "a.txt"],
        &[
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            "-c",
            "core.hooksPath=/dev/null",
            "commit",
            "-qm",
            "one",
        ],
    ] {
        assert_eq!(by_hand(&root, Path::new("git"), args).0, 0, "{args:?}");
    }
    (dir, root)
}

/// A repository with a session open in OBSERVE, and the `cb` that opened it.
fn session() -> Option<(tempfile::TempDir, PathBuf, PathBuf)> {
    let cb = cb()?;
    let (dir, root) = repository();
    assert_eq!(by_hand(&root, &cb, &["init"]).0, 0);
    Some((dir, root, cb))
}

fn edit(root: &Path) -> Vec<String> {
    let file = root.join("a.txt");
    check_args(
        "claude-code",
        ActionKind::FileWrite,
        "Edit",
        "",
        Some(&file),
    )
}

#[test]
fn the_cb_contract_tervin_depends_on_still_holds() {
    let Some((_dir, root, cb)) = session() else {
        return;
    };
    let run = |args: &[&str]| by_hand(&root, &cb, args);
    assert_eq!(run(&["check", "--tool", "Edit"]).0, 2);
    assert_eq!(run(&["check", "--tool", "Read"]).0, 0);
    // A name it has not heard of passes, which is why no host's own word may reach it.
    assert_eq!(run(&["check", "--tool", "fileAccess"]).0, 0);

    // Nothing changed and nothing claimed is not a verification, and does not say it is one.
    let (exit, said) = run(&["check-stop"]);
    assert_eq!(
        (exit, said.as_str()),
        (0, "no change was made in this session")
    );
    std::fs::write(root.join("a.txt"), "b\n").unwrap();
    let (exit, said) = run(&["check-stop"]);
    assert_eq!(exit, 2);
    assert!(
        said.starts_with("verification is incomplete:\n  - no verification"),
        "{said}"
    );

    assert_eq!(run(&["transition", "verify"]).0, 0);
    for gate in ["unit", "reproduction"] {
        let recorded = run(&[
            "gate",
            gate,
            "--result",
            "unknown",
            "--evidence",
            "no suite",
        ]);
        assert_eq!(recorded.0, 0);
    }
    assert_eq!(run(&["check-stop"]).0, 3);
    let (exit, said) = run(&["check-stop", "--message", HONEST]);
    assert_eq!(
        (exit, said.as_str()),
        (0, "unverified, and the report says so")
    );

    let (exit, said) = run(&["status", "--json"]);
    assert_eq!(exit, 0);
    let status: serde_json::Value = serde_json::from_str(&said).unwrap();
    assert_eq!(status["state"], "VERIFY");
    for field in ["since", "treeNow"] {
        assert!(status[field].is_string(), "{field}: {status}");
    }
    for field in ["hypotheses", "experiments", "log"] {
        assert!(status[field].is_array(), "{field}: {status}");
    }
    let gate = &status["verification"]["gates"]["unit"];
    assert_eq!(gate["result"], "unknown");
    assert_eq!(gate["evidence"], "no suite");
    assert!(status["verification"]["diffHash"].is_string());

    assert_eq!(run(&["end"]).0, 0);
    assert!(!root.join(".claude/circuit-breaker/state.json").exists());
    assert_eq!(
        run(&["check", "--tool", "Edit"]).0,
        0,
        "no session holds nothing"
    );
}

#[test]
fn cb_is_asked_about_the_directory_and_never_through_claude_project_dir() {
    let Some((_dir, held, cb)) = session() else {
        return;
    };
    let (_free_dir, free) = repository();
    // Only this test sets it, and every other here takes it out of the child's environment.
    std::env::set_var("CLAUDE_PROJECT_DIR", &free);
    let breaker = Breaker::at(&cb).unwrap();
    let answer = breaker.check(&held, &edit(&held), PLENTY);
    assert!(matches!(answer, Answer::Refused(_)), "{answer:?}");
}
