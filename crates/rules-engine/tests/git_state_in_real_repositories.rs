//! What git 2.54.0 does with state a line does not show, observed in real repositories.
//!
//! These call nothing in the crate. They are the premises spec 054's git rules rest on
//! (tasks.md T008; research R17, R19, R20, R21 and R23), run against the real `git` in
//! temporary repositories, so a git that stops behaving this way fails here before a rule
//! built on the old behaviour is trusted. Each test reads the outcome as object types and
//! ids through `rev-parse`, `cat-file` and `for-each-ref`, never from git's printed lines,
//! which are prose and change between releases.
//!
//! Every git run starts from an empty environment with `GIT_CONFIG_GLOBAL=/dev/null`,
//! `GIT_CONFIG_NOSYSTEM=1` and a fixed identity, so neither the person's configuration nor
//! a `GIT_DIR` inherited from a hook that happens to be running `cargo test` can change
//! what is observed.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

/// A directory under the system's temporary directory, removed on drop, so a failing
/// run leaves nothing behind either.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-054-git-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("could not make a scratch directory");
        Self(dir)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// Every observation here was made with 2.54.0, the version spec 054 pins (research R2).
/// Another version may agree, but nobody has looked, so the test says so and stops.
fn git_is_2_54_0() -> bool {
    match Command::new("git").arg("--version").output() {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout);
            if text.split_whitespace().nth(2) == Some("2.54.0") {
                true
            } else {
                eprintln!("skipped: this observes git 2.54.0, and `git --version` said {text:?}");
                false
            }
        }
        Err(error) => {
            eprintln!("skipped: git is not on this PATH ({error})");
            false
        }
    }
}

fn git_with(dir: &Path, args: &[&str], path: &str) -> Output {
    Command::new("git")
        .args(args)
        .current_dir(dir)
        .env_clear()
        .env("PATH", path)
        .env("HOME", dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_AUTHOR_NAME", "Tervin Test")
        .env("GIT_AUTHOR_EMAIL", "test@tervin.invalid")
        .env("GIT_COMMITTER_NAME", "Tervin Test")
        .env("GIT_COMMITTER_EMAIL", "test@tervin.invalid")
        .env("GIT_AUTHOR_DATE", "2026-01-01T00:00:00Z")
        .env("GIT_COMMITTER_DATE", "2026-01-01T00:00:00Z")
        .output()
        .expect("could not run git")
}

fn parent_path() -> String {
    std::env::var("PATH").unwrap_or_default()
}

fn git(dir: &Path, args: &[&str]) -> Output {
    git_with(dir, args, &parent_path())
}

/// A step that sets a case up: its failure means the case was never reached.
fn ok(dir: &Path, args: &[&str]) -> String {
    let out = git(dir, args);
    assert!(
        out.status.success(),
        "setup step `git {}` failed in {}: {}",
        args.join(" "),
        dir.display(),
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

/// The object a name resolves to, or `None` when it resolves to nothing.
fn object(dir: &Path, name: &str) -> Option<String> {
    let out = git(dir, &["rev-parse", "--verify", "--quiet", name]);
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn kind(dir: &Path, name: &str) -> String {
    ok(dir, &["cat-file", "-t", name])
}

fn has_reflog(dir: &Path, name: &str) -> bool {
    git(dir, &["reflog", "exists", name]).status.success()
}

/// Whether any ref, the root refs such as `AUTO_MERGE` among them, or any reflog entry
/// holds `id` or reaches it. `--all` leaves the root refs out, which is why both are read.
fn held_anywhere(dir: &Path, id: &str) -> bool {
    let refs = ok(
        dir,
        &[
            "for-each-ref",
            "--include-root-refs",
            "--format=%(objectname)",
        ],
    );
    let reachable = ok(dir, &["rev-list", "--all", "--reflog"]);
    refs.lines().chain(reachable.lines()).any(|line| line == id)
}

/// A bare "remote" `R.git` and a repository `L` with one commit C on `main` and an
/// annotated tag T of C, whose ref is already deleted when this returns, so only T's
/// object stays local, as in R21 and R23. Returns (L, R.git, C, T).
fn remote_and_tagged_commit(root: &Path) -> (PathBuf, PathBuf, String, String) {
    std::fs::create_dir_all(root).unwrap();
    let remote = root.join("R.git");
    let local = root.join("L");
    ok(root, &["init", "-q", "--bare", "-b", "main", "R.git"]);
    ok(root, &["init", "-q", "-b", "main", "L"]);
    std::fs::write(local.join("f"), "c\n").unwrap();
    ok(&local, &["add", "f"]);
    ok(&local, &["commit", "-q", "-m", "c"]);
    ok(&local, &["tag", "-a", "T", "-m", "t"]);
    let c = ok(&local, &["rev-parse", "HEAD"]);
    let t = ok(&local, &["rev-parse", "T"]);
    assert_eq!(kind(&local, &t), "tag");
    (local, remote, c, t)
}

/// Puts T on the remote under `dst` and deletes the local tag, keeping its object.
fn place_tag_on_remote(local: &Path, remote: &Path, dst: &str) {
    let refspec = format!("refs/tags/T:{dst}");
    ok(local, &["push", "-q", remote.to_str().unwrap(), &refspec]);
    ok(local, &["tag", "-d", "T"]);
}

/// D38's evidence: what a push changes on the remote is decided by refs on both sides,
/// and the remote's are ones no reading of the local repository sees. In every case below
/// the line holds no force, no `+` and no `:`-less deletion, and an annotated tag on the
/// remote is still replaced by a commit.
#[test]
fn a_push_s_destination_is_not_settled_by_its_line() {
    if !git_is_2_54_0() {
        return;
    }
    let scratch = Scratch::new();

    // (a) Round 4 finding 6: an annotated tag outside refs/heads/ and refs/tags/ is
    // replaced by its own commit, because the push rules peel it and call that a
    // fast-forward (research R19, corrected; R21).
    let (local, remote, c, t) = remote_and_tagged_commit(&scratch.path().join("a"));
    let remote_arg = remote.to_str().unwrap();
    place_tag_on_remote(&local, &remote, "refs/archive/release");
    assert_eq!(kind(&remote, "refs/archive/release"), "tag");
    assert_eq!(
        object(&remote, "refs/archive/release").as_deref(),
        Some(&*t)
    );

    let pushed = git(&local, &["push", remote_arg, "HEAD:refs/archive/release"]);
    assert!(pushed.status.success(), "{pushed:?}");
    assert_eq!(kind(&remote, "refs/archive/release"), "commit");
    assert_eq!(
        object(&remote, "refs/archive/release").as_deref(),
        Some(&*c)
    );

    // A plain name that is no local branch is pushed to the ref it resolves to.
    ok(&remote, &["update-ref", "refs/archive/release", &t]);
    assert_eq!(kind(&remote, "refs/archive/release"), "tag");
    ok(&local, &["update-ref", "refs/archive/release", &c]);
    assert_eq!(object(&local, "refs/heads/archive/release"), None);
    let pushed = git(&local, &["push", remote_arg, "archive/release"]);
    assert!(pushed.status.success(), "{pushed:?}");
    assert_eq!(kind(&remote, "refs/archive/release"), "commit");
    assert_eq!(
        object(&remote, "refs/archive/release").as_deref(),
        Some(&*c)
    );

    // (b) Round 5 finding 1: a direct local refs/remotes/HEAD makes `HEAD` a match for
    // the remote's ref of that name, so `git push origin HEAD` with HEAD on main does not
    // reach main at all (research R23).
    let (local, remote, c, _) = remote_and_tagged_commit(&scratch.path().join("b"));
    ok(
        &local,
        &["remote", "add", "origin", remote.to_str().unwrap()],
    );
    place_tag_on_remote(&local, &remote, "refs/remotes/HEAD");
    ok(&local, &["update-ref", "refs/remotes/HEAD", &c]);
    assert!(
        !git(&local, &["symbolic-ref", "-q", "refs/remotes/HEAD"])
            .status
            .success(),
        "the case needs a direct ref, not a symbolic one"
    );
    assert_eq!(ok(&local, &["symbolic-ref", "HEAD"]), "refs/heads/main");
    assert_eq!(kind(&remote, "refs/remotes/HEAD"), "tag");

    let pushed = git(&local, &["push", "origin", "HEAD"]);
    assert!(pushed.status.success(), "{pushed:?}");
    assert_eq!(kind(&remote, "refs/remotes/HEAD"), "commit");
    assert_eq!(object(&remote, "refs/remotes/HEAD").as_deref(), Some(&*c));
    assert_eq!(object(&remote, "refs/heads/main"), None);

    // (c) Round 5 finding 2: the remote's branch is a symbolic ref to a tag, written on the
    // remote, and a push to the branch writes through it into the tag (research R23). Once
    // with `HEAD` and once with no refspec, each in a fresh copy of the state.
    for (case, refspec) in [("c-head", Some("HEAD")), ("c-bare", None)] {
        let (local, remote, c, t) = remote_and_tagged_commit(&scratch.path().join(case));
        place_tag_on_remote(&local, &remote, "refs/tags/release");
        ok(
            &remote,
            &["symbolic-ref", "refs/heads/main", "refs/tags/release"],
        );
        ok(
            &local,
            &["remote", "add", "origin", remote.to_str().unwrap()],
        );
        ok(&local, &["fetch", "-q", "origin"]);
        ok(
            &local,
            &["branch", "-q", "--set-upstream-to=origin/main", "main"],
        );
        assert_eq!(object(&remote, "refs/tags/release").as_deref(), Some(&*t));
        assert_eq!(kind(&remote, "refs/tags/release"), "tag");

        let mut args = vec!["push", "origin"];
        args.extend(refspec);
        let pushed = git(&local, &args);
        assert!(pushed.status.success(), "{case}: {pushed:?}");
        assert_eq!(kind(&remote, "refs/tags/release"), "commit", "{case}");
        assert_eq!(
            object(&remote, "refs/tags/release").as_deref(),
            Some(&*c),
            "{case}"
        );
        assert_eq!(
            ok(&remote, &["symbolic-ref", "refs/heads/main"]),
            "refs/tags/release",
            "{case}: the remote's branch still points into the tag"
        );
    }
}

/// The premise of `continuing_a_cherry_pick_or_revert_asks_because_its_saved_options_were_not_read`
/// (research R17): `--continue` reloads the strategy the sequence began with from
/// `sequencer/opts`, and a strategy git does not have built in is a program
/// `git-merge-<name>` found on PATH. So a continuation runs a program the line never names.
#[test]
fn a_saved_strategy_runs_again_when_a_cherry_pick_continues() {
    if !git_is_2_54_0() {
        return;
    }
    let scratch = Scratch::new();
    let bin = scratch.path().join("bin");
    let log = scratch.path().join("calls.log");
    std::fs::create_dir_all(&bin).unwrap();
    let strategy = bin.join("git-merge-review");
    // Fails its first call so the pick stops there, as a conflict would; a strategy's
    // arguments are `<base> -- <head> <commit being picked>`.
    std::fs::write(
        &strategy,
        format!(
            "#!/bin/sh\necho \"$*\" >> '{log}'\ntest \"$(wc -l < '{log}')\" -gt 1\n",
            log = log.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&strategy, std::fs::Permissions::from_mode(0o755)).unwrap();
    let path = format!("{}:{}", bin.display(), parent_path());
    let calls = || -> Vec<String> {
        std::fs::read_to_string(&log)
            .unwrap_or_default()
            .lines()
            .map(str::to_string)
            .collect()
    };

    let repo = scratch.path().join("repo");
    ok(scratch.path(), &["init", "-q", "-b", "main", "repo"]);
    std::fs::write(repo.join("f"), "base\n").unwrap();
    ok(&repo, &["add", "f"]);
    ok(&repo, &["commit", "-q", "-m", "base"]);
    ok(&repo, &["switch", "-q", "-c", "side"]);
    for name in ["one", "two"] {
        std::fs::write(repo.join(name), format!("{name}\n")).unwrap();
        ok(&repo, &["add", name]);
        ok(&repo, &["commit", "-q", "-m", name]);
    }
    ok(&repo, &["switch", "-q", "main"]);
    let first = ok(&repo, &["rev-parse", "side~1"]);
    let second = ok(&repo, &["rev-parse", "side"]);

    let picked = git_with(
        &repo,
        &["cherry-pick", "--strategy=review", "side~1", "side"],
        &path,
    );
    assert!(
        !picked.status.success(),
        "the first call fails, so the pick pauses"
    );
    let after_one = calls();
    assert_eq!(after_one.len(), 1, "{after_one:?}");
    assert!(after_one[0].ends_with(&first), "{after_one:?}");
    assert_eq!(object(&repo, "CHERRY_PICK_HEAD").as_deref(), Some(&*first));

    std::fs::write(repo.join("one"), "one\n").unwrap();
    ok(&repo, &["add", "one"]);
    // Its exit status is not the claim: the stand-in strategy merges nothing, so git finds
    // the second pick empty and stops again, after having called it.
    git_with(&repo, &["cherry-pick", "--continue"], &path);
    let after_continue = calls();
    assert_eq!(after_continue.len(), 2, "{after_continue:?}");
    assert!(after_continue[1].ends_with(&second), "{after_continue:?}");
}

/// The premise of `every_form_of_stash_that_saves_asks` (round 3 finding 4, D27): a
/// saving stash deletes a `refs/stash` that has no reflog before it saves, whatever its
/// form, and the stash that ref held is then in nothing.
#[test]
fn a_saving_stash_deletes_a_stash_that_has_no_reflog() {
    if !git_is_2_54_0() {
        return;
    }
    let scratch = Scratch::new();
    let repo = scratch.path().join("repo");
    ok(scratch.path(), &["init", "-q", "-b", "main", "repo"]);
    std::fs::write(repo.join("a"), "a\n").unwrap();
    ok(&repo, &["add", "a"]);
    ok(&repo, &["commit", "-q", "-m", "a"]);

    std::fs::write(repo.join("a"), "changed\n").unwrap();
    let w = ok(&repo, &["stash", "create"]);
    ok(&repo, &["update-ref", "refs/stash", &w]);
    ok(&repo, &["checkout", "-q", "--", "a"]);
    assert!(!has_reflog(&repo, "refs/stash"), "the case needs no reflog");
    assert!(held_anywhere(&repo, &w), "refs/stash holds W before");

    std::fs::write(repo.join("b"), "b\n").unwrap();
    ok(&repo, &["add", "b"]);
    let stashed = git(&repo, &["stash", "push", "--staged"]);
    assert!(stashed.status.success(), "{stashed:?}");

    let saved = object(&repo, "refs/stash").expect("the new stash is saved");
    assert_ne!(saved, w);
    assert_eq!(object(&repo, "refs/stash@{1}"), None);
    assert!(!held_anywhere(&repo, &w), "no ref or reflog holds W after");
}

/// D32's evidence (round 4 finding 5): a pathless reset and a commit each delete
/// `AUTO_MERGE`, and a commit only it held is then in nothing.
#[test]
fn a_pathless_reset_and_a_commit_delete_auto_merge() {
    if !git_is_2_54_0() {
        return;
    }
    let scratch = Scratch::new();
    let repo = scratch.path().join("repo");
    ok(scratch.path(), &["init", "-q", "-b", "main", "repo"]);
    std::fs::write(repo.join("a"), "a\n").unwrap();
    ok(&repo, &["add", "a"]);
    ok(&repo, &["commit", "-q", "-m", "a"]);
    let c = ok(&repo, &["commit-tree", "HEAD^{tree}", "-m", "auto merge"]);

    for ending in [
        &["reset"][..],
        &["commit", "-q", "--allow-empty", "-m", "x"][..],
    ] {
        ok(&repo, &["update-ref", "AUTO_MERGE", &c]);
        assert_eq!(object(&repo, "AUTO_MERGE").as_deref(), Some(&*c));
        assert!(held_anywhere(&repo, &c), "AUTO_MERGE holds C before");

        let ended = git(&repo, ending);
        assert!(ended.status.success(), "{ending:?}: {ended:?}");
        assert_eq!(object(&repo, "AUTO_MERGE"), None, "{ending:?}");
        assert!(!has_reflog(&repo, "AUTO_MERGE"), "{ending:?}");
        assert!(
            !held_anywhere(&repo, &c),
            "{ending:?}: C is in nothing after"
        );
    }
}

/// R17's observation, the evidence for `a_fetch_refspec_with_a_destination_asks` and for
/// FR-027's bare-repository sentence: a fetch replaces a ref with a value that is not a
/// commit with no check, and the commit it held survives only where that ref keeps a
/// reflog, which is `refs/remotes/` in a repository with a work tree and nowhere else.
#[test]
fn a_fetch_that_replaces_a_ref_keeps_the_old_commit_only_where_a_reflog_does() {
    if !git_is_2_54_0() {
        return;
    }
    let scratch = Scratch::new();
    let root = scratch.path();
    ok(root, &["init", "-q", "--bare", "-b", "main", "U.git"]);
    let upstream = root.join("U.git");
    let payload = root.join("payload");
    std::fs::write(&payload, "payload\n").unwrap();
    let blob = ok(&upstream, &["hash-object", "-w", payload.to_str().unwrap()]);
    ok(&upstream, &["tag", "payload", &blob]);
    assert_eq!(kind(&upstream, "refs/tags/payload"), "blob");

    ok(root, &["init", "-q", "-b", "main", "worktree"]);
    ok(root, &["init", "-q", "--bare", "-b", "main", "bare.git"]);
    for (repo, kept_by) in [
        ("worktree", Some("refs/remotes/origin/only")),
        ("bare.git", None),
    ] {
        let repo = root.join(repo);
        let empty_tree = ok(&repo, &["hash-object", "-t", "tree", "-w", "/dev/null"]);
        let c = ok(&repo, &["commit-tree", &empty_tree, "-m", "only here"]);
        for name in ["refs/archive/only", "refs/remotes/origin/only"] {
            ok(&repo, &["update-ref", name, &c]);
        }

        let fetched = git(
            &repo,
            &[
                "fetch",
                upstream.to_str().unwrap(),
                "refs/tags/payload:refs/archive/only",
                "refs/tags/payload:refs/remotes/origin/only",
            ],
        );
        assert!(fetched.status.success(), "{}: {fetched:?}", repo.display());

        for name in ["refs/archive/only", "refs/remotes/origin/only"] {
            assert_eq!(object(&repo, name).as_deref(), Some(&*blob), "{name}");
            assert_eq!(kind(&repo, name), "blob", "{name}");
            // `reflog show` does not walk an entry whose value is a blob, so the reflog is
            // read by selector (research R17).
            let before = object(&repo, &format!("{name}@{{1}}"));
            if Some(name) == kept_by {
                assert_eq!(before.as_deref(), Some(&*c), "{}: {name}", repo.display());
                assert_eq!(kind(&repo, &c), "commit");
            } else {
                assert_eq!(before, None, "{}: {name}", repo.display());
                assert!(!has_reflog(&repo, name), "{}: {name}", repo.display());
            }
        }
    }
}
