//! A commit and a push pressed in Review: what each goes past, and what it leaves in the Ledger
//! (#988). What git itself is held to is tested in `git_service::publish`. Every push here is to a
//! bare repository in the test's own temporary directory.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome};
use git_service::GitService;
use rules_engine::{ActionContext, ActionKind, Decision, RulesEngine};
use tervin_app::commands::CommandError;
use tervin_app::publish_guard::Guard;
use tervin_app::review_commit::{edit_lines, still_at, Presses};
use tervin_app::review_git::{self, Checkout, Seen};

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

/// A project with a bare `origin` beside it, one change staged, and what Rules was asked.
struct Fixture {
    dir: tempfile::TempDir,
    presses: Presses,
    checkout: Checkout,
    asked: Arc<Mutex<Vec<String>>>,
}

fn fixture(guard: Option<&'static str>, denied: bool) -> Option<Fixture> {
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
        ("core.hooksPath", ".git/hooks"),
    ] {
        git(&root, &["config", key, value]);
    }
    std::fs::write(root.join("a.txt"), "one\n").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-qm", "base"]);
    git(&root, &["init", "-q", "--bare", "../origin"]);
    git(&root, &["remote", "add", "origin", "../origin"]);
    std::fs::write(root.join("a.txt"), "two\n").unwrap();
    git(&root, &["add", "a.txt"]);

    let board = tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap();
    let checkout = review_git::checkout(&service, &board, &root, &Seen::default(), None).unwrap();
    let asked: Arc<Mutex<Vec<String>>> = Arc::default();
    let (rules, heard) = (RulesEngine::new(), asked.clone());
    let script = dir.path().join("guard");
    if let Some(body) = guard {
        std::fs::write(&script, body).unwrap();
    }
    let presses = Presses {
        git: service,
        store: Arc::new(block_engine::Store::open_in_memory().unwrap()),
        project: root,
        // The rules Tervin ships, answered as a press answers them.
        permit: Box::new(move |command, checkout| {
            heard.lock().unwrap().push(command.to_string());
            let context = ActionContext::user(checkout.path.display().to_string());
            match rules.evaluate(command, ActionKind::Command, &context) {
                _ if denied => Err(CommandError {
                    code: "rules".into(),
                    message: "Tervin Rules stopped it: a rule".into(),
                }),
                Decision::Allow { .. } => Ok(Gate::Ungated),
                Decision::RequireApproval { .. } => Ok(Gate::EnforcedAllow),
                Decision::Deny { reason, .. } => {
                    panic!("a shipped rule denies {command}: {reason}")
                }
            }
        }),
        publish_guard: Box::new(move || {
            guard.map(|_| Guard {
                node: PathBuf::from("/bin/sh"),
                script: script.clone(),
                env: Vec::new(),
            })
        }),
        limit: Duration::from_secs(60),
    };
    Some(Fixture {
        dir,
        presses,
        checkout,
        asked,
    })
}

impl Fixture {
    fn root(&self) -> &Path {
        &self.presses.project
    }

    fn head(&self) -> String {
        git(self.root(), &["rev-parse", "HEAD"])
    }

    fn remote(&self) -> String {
        git(&self.dir.path().join("origin"), &["for-each-ref"])
    }

    fn commit(&self, message: &str) -> Result<git_service::Committed, CommandError> {
        let shown = self.presses.git.staged(self.root()).unwrap().id;
        self.presses.commit(&self.checkout, &shown, message)
    }

    fn push(&self) -> Result<git_service::Pushed, CommandError> {
        let shown = self.presses.git.push_offer(self.root()).unwrap();
        self.presses.push(&self.checkout, &shown)
    }
}

#[test]
fn a_commit_and_a_push_each_pass_rules_and_are_the_persons_own_run() {
    let Some(f) = fixture(None, false) else {
        return;
    };
    let made = f.commit("a secret plan").unwrap();
    let made = made.commit.unwrap();
    assert_eq!(f.head(), made);
    assert_eq!(f.remote(), "", "a commit pushes nothing");
    let pushed = f.push().unwrap();
    assert_eq!(pushed.landed, Some(true), "{pushed:?}");
    assert!(f.remote().starts_with(&made), "{}", f.remote());

    let asked = f.asked.lock().unwrap();
    assert_eq!(asked[0], "git commit -F -", "the message is no argument");
    assert_eq!(
        asked[1],
        format!(
            "git push --porcelain --no-follow-tags --recurse-submodules=no -- origin '{made}^0:refs/heads/main'"
        )
    );
    let runs = f.presses.store.all_runs().unwrap();
    assert_eq!(runs.len(), 2);
    for sealed in &runs {
        assert_eq!(sealed.run.actor, Actor::Human);
        assert_eq!(sealed.run.outcome, Outcome::Ok);
        assert!(
            !sealed.run.intent.contains("secret plan"),
            "{:?}",
            sealed.run
        );
    }
    assert!(runs.iter().any(|r| r.run.gate == Gate::EnforcedAllow
        && r.run.intent == format!("Push main at {made} to origin")));
}

#[test]
fn a_rule_that_denies_stops_the_commit_and_the_push_and_records_no_run() {
    let Some(f) = fixture(None, true) else { return };
    let before = f.head();
    assert_eq!(f.commit("x").unwrap_err().code, "rules");
    assert_eq!(f.push().unwrap_err().code, "rules");
    assert_eq!((f.head(), f.remote()), (before, String::new()));
    assert!(f.presses.store.all_runs().unwrap().is_empty());
}

/// It is handed the message, which goes to git on standard input and is on no command line.
#[test]
fn publish_guard_reads_the_message_and_its_refusal_comes_before_rules() {
    let Some(f) = fixture(
        Some(
            "if grep -q 'a private term'; then echo '{\"hookSpecificOutput\":{\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"private\"}}'; fi\n",
        ),
        false,
    ) else {
        return;
    };
    let before = f.head();
    let refused = f.commit("a private term").unwrap_err();
    assert_eq!(refused.code, "publish_guard");
    assert_eq!(f.head(), before);
    assert!(f.asked.lock().unwrap().is_empty());
    f.commit("nothing of the kind").unwrap();
}

#[test]
fn a_commit_waits_for_an_agents_turn_to_end() {
    let Some(mut f) = fixture(None, false) else {
        return;
    };
    f.checkout.busy = true;
    assert_eq!(f.commit("x").unwrap_err().code, "thread_busy");
    assert!(f.asked.lock().unwrap().is_empty());
}

#[test]
fn a_line_outside_the_open_project_is_not_edited() {
    let Some(f) = fixture(None, false) else {
        return;
    };
    let inside = f.root().join("inside");
    std::fs::create_dir(&inside).unwrap();
    let id = git(f.root(), &["hash-object", "a.txt"]);
    for path in ["a.txt", "inside/../a.txt"] {
        let refused = edit_lines(
            &f.presses.git,
            &inside,
            path,
            &id,
            (1, 1),
            &["x".into()],
            &[],
        )
        .unwrap_err();
        assert_eq!(refused.code, "outside_project", "{path}");
    }
    assert_eq!(
        std::fs::read_to_string(f.root().join("a.txt")).unwrap(),
        "two\n"
    );
    edit_lines(
        &f.presses.git,
        f.root(),
        "a.txt",
        &id,
        (1, 1),
        &["x".into()],
        &[],
    )
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(f.root().join("a.txt")).unwrap(),
        "x\n"
    );
}

#[test]
fn a_file_with_an_unsaved_edit_in_the_file_panel_is_not_written() {
    let Some(f) = fixture(None, false) else {
        return;
    };
    let id = git(f.root(), &["hash-object", "a.txt"]);
    let link = f.dir.path().join("link");
    std::os::unix::fs::symlink(f.root(), &link).unwrap();
    let write = |unsaved: &Path| {
        let new = ["x".to_string()];
        edit_lines(
            &f.presses.git,
            f.root(),
            "a.txt",
            &id,
            (1, 1),
            &new,
            &[unsaved.into()],
        )
    };
    for held in [f.root().join("a.txt"), link.join("a.txt")] {
        assert_eq!(write(&held).unwrap_err().code, "unsaved_edit");
    }
    assert_eq!(
        std::fs::read_to_string(f.root().join("a.txt")).unwrap(),
        "two\n"
    );
    write(&f.root().join("project/a.txt")).unwrap();
}

/// Two clones on one commit with one tree make the same offer.
#[test]
fn an_offer_drawn_in_another_copy_of_the_repo_is_refused() {
    let Some(f) = fixture(None, false) else {
        return;
    };
    still_at(&f.checkout, &f.checkout.path).unwrap();
    let refused = still_at(&f.checkout, &f.dir.path().join("clone")).unwrap_err();
    assert_eq!(refused.code, "another_project");
}

/// A command only the window can call is a person's press only while nothing else in the process
/// calls what is behind it.
#[test]
fn a_commit_and_a_push_are_reached_only_from_the_window() {
    fn files(dir: &Path, found: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                files(&path, found);
            } else if path
                .extension()
                .is_some_and(|e| e == "rs" || e == "ts" || e == "tsx")
                && !path.to_string_lossy().contains(".test.")
            {
                found.push(path);
            }
        }
    }
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .unwrap();
    let mut sources = Vec::new();
    for entry in std::fs::read_dir(root.join("crates")).unwrap() {
        let src = entry.unwrap().path().join("src");
        if src.is_dir() {
            files(&src, &mut sources);
        }
    }
    files(&root.join("ui/src"), &mut sources);
    let mut reaching: Vec<String> = sources
        .iter()
        .filter(|path| {
            let text = std::fs::read_to_string(path).unwrap_or_default();
            [
                "review_commit::",
                "Presses::",
                "Presses {",
                "\"git_commit\"",
                "\"git_push\"",
                "commit_staged",
                "push_as_shown",
                "PushOffer",
                "gitCommit(",
                "gitCommit =",
                "gitPush(",
                "gitPush =",
            ]
            .iter()
            .any(|word| text.contains(word))
        })
        .map(|path| path.strip_prefix(root).unwrap().display().to_string())
        .collect();
    reaching.sort();
    assert_eq!(
        reaching,
        [
            "crates/git-service/src/lib.rs",
            "crates/git-service/src/publish.rs",
            "crates/tervin-app/src/lib.rs",
            "crates/tervin-app/src/review_commit.rs",
            "ui/src/lib/api.ts",
            "ui/src/surfaces/review/useCommit.ts",
        ],
        "a commit and a push are a person's press in Review, and nothing else's"
    );
}

/// The two forms of the flag, and the `+` that is one without its name.
#[test]
fn no_form_of_force_is_in_what_pushes() {
    let source = include_str!("../../git-service/src/publish.rs");
    let product = source.split("#[cfg(test)]").next().unwrap();
    for flag in [
        "--force",
        "\"-f\"",
        "\"+",
        "--mirror",
        "--delete",
        "--no-verify",
    ] {
        assert!(!product.contains(flag), "{flag} is in publish.rs");
    }
}
