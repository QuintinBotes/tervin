//! A checkpoint: a worktree's files as a commit, under a ref nothing else reads.
//!
//! The commit is built through a copy of the worktree's index, so the person's
//! own index, `HEAD`, branches, stash and working files are never written. What
//! is written is objects and one ref under [`CHECKPOINT_PREFIX`], which is
//! outside `refs/heads` and `refs/tags`: `git branch`, `git log` and a default
//! `git push` neither show nor send it.

use crate::{path_arg, run_bounded, Deadline, GitError, GitService};
use std::path::{Path, PathBuf};
use std::process::Output;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

/// Every checkpoint ref is `<prefix><thread>/<block>`.
pub const CHECKPOINT_PREFIX: &str = "refs/tervin/checkpoints/";

/// The `.invalid` rule `merge_squash` follows: an address that cannot be
/// anybody's mailbox, set through the environment so a repository with no
/// identity of its own still gets a checkpoint.
const AUTHOR_NAME: &str = "Tervin";
const AUTHOR_EMAIL: &str = "checkpoint@tervin.invalid";

/// What a finished write recorded.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Checkpoint {
    pub reference: String,
    pub commit: String,
    pub tree: String,
    /// The worktree's HEAD when the checkpoint was written.
    pub parent: String,
    /// The tree is HEAD's: nothing in the worktree differs from its commit.
    pub clean: bool,
    /// The commit reused because the Block changed nothing since it.
    pub unchanged_since: Option<String>,
}

/// One ref under a Thread's prefix, as `for-each-ref` read it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CheckpointRef {
    pub block_id: String,
    pub commit: String,
    pub tree: String,
}

/// Why no ref was written. `Display` is the sentence a person reads.
#[derive(Debug, thiserror::Error)]
pub enum CheckpointRefusal {
    #[error("No checkpoint: the write exceeded {}", spoken(*.0))]
    Budget(Duration),
    #[error("No checkpoint: `git` was not found on PATH.")]
    GitMissing,
    #[error("No checkpoint: {0:?} cannot be part of a ref name.")]
    BadName(String),
    #[error("No checkpoint: {0}")]
    Failed(GitError),
}

impl From<GitError> for CheckpointRefusal {
    fn from(err: GitError) -> Self {
        match err {
            GitError::DeadlineExceeded { budget, .. } => Self::Budget(budget),
            GitError::GitMissing => Self::GitMissing,
            other => Self::Failed(other),
        }
    }
}

/// "1 ms" and "5 s", the way the refusal sentence is written.
fn spoken(budget: Duration) -> String {
    let secs = budget.as_secs();
    if secs > 0 && Duration::from_secs(secs) == budget {
        format!("{secs} s")
    } else {
        format!("{} ms", budget.as_millis())
    }
}

/// Ids arrive from Tervin's own generators; this is the guard that keeps one
/// that does not from becoming a path or a pattern inside `refs/`.
fn ref_component(name: &str) -> Result<&str, CheckpointRefusal> {
    if !name.is_empty()
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        Ok(name)
    } else {
        Err(CheckpointRefusal::BadName(name.to_string()))
    }
}

impl GitService {
    /// Record `worktree`'s tracked and untracked (not ignored) files as a
    /// commit named `refs/tervin/checkpoints/<thread>/<block>`, within `budget`.
    pub fn write_checkpoint(
        &self,
        worktree: &Path,
        thread: &str,
        block: &str,
        budget: Duration,
    ) -> Result<Checkpoint, CheckpointRefusal> {
        write(
            "git",
            &std::env::temp_dir(),
            worktree,
            thread,
            block,
            budget,
        )
    }

    /// Every checkpoint of `thread` in `repo`, in refname order.
    pub fn checkpoints(&self, repo: &Path, thread: &str) -> Result<Vec<CheckpointRef>, GitError> {
        let Ok(thread) = ref_component(thread) else {
            return Ok(Vec::new());
        };
        let prefix = format!("{CHECKPOINT_PREFIX}{thread}/");
        let raw = self.run(
            repo,
            &[
                "for-each-ref",
                "--format=%(refname) %(objectname) %(tree)",
                "--",
                &prefix,
            ],
        )?;
        Ok(raw
            .lines()
            .filter_map(|line| {
                let mut fields = line.split(' ');
                Some(CheckpointRef {
                    block_id: fields.next()?.strip_prefix(&prefix)?.to_string(),
                    commit: fields.next()?.to_string(),
                    tree: fields.next()?.to_string(),
                })
            })
            .collect())
    }

    /// Delete every ref under `thread`'s prefix. Objects stay until git's own
    /// garbage collection finds nothing reaching them.
    pub fn delete_checkpoints(&self, repo: &Path, thread: &str) -> Result<(), GitError> {
        for cp in self.checkpoints(repo, thread)? {
            let name = format!("{CHECKPOINT_PREFIX}{thread}/{}", cp.block_id);
            // `--no-deref`: a symbolic ref under the prefix is deleted as itself, never
            // followed to the branch it names; the listed value leaves a ref that moved since.
            let args = ["update-ref", "--no-deref", "-d", &name, &cp.commit];
            crate::check_write(&args, self.run_write(repo, &args)?)?;
        }
        Ok(())
    }
}

/// Deleted on drop, with the `.lock` git makes beside it, so a refusal, a kill
/// or an early return leaves nothing in the temporary directory.
struct TempIndex(PathBuf);

impl Drop for TempIndex {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
        let mut lock = self.0.clone().into_os_string();
        lock.push(".lock");
        let _ = std::fs::remove_file(lock);
    }
}

fn write(
    git: &str,
    scratch: &Path,
    worktree: &Path,
    thread: &str,
    block: &str,
    budget: Duration,
) -> Result<Checkpoint, CheckpointRefusal> {
    // Distinct per write in this process, so two worktrees written at once
    // never share an index; the pid keeps two processes apart.
    static NEXT: AtomicU64 = AtomicU64::new(0);

    let deadline = Deadline::after(budget);
    let prefix = format!("{CHECKPOINT_PREFIX}{}/", ref_component(thread)?);
    let reference = format!("{prefix}{}", ref_component(block)?);
    let read = |args: &[&str]| -> Result<String, CheckpointRefusal> {
        let out = run_bounded(
            git,
            worktree,
            args,
            &[("GIT_OPTIONAL_LOCKS", "0")],
            deadline,
        )?;
        Ok(String::from_utf8_lossy(&ok(args, out)?.stdout).into_owned())
    };

    let heads = read(&["rev-parse", "--git-path", "index", "HEAD", "HEAD^{tree}"])?;
    let mut heads = heads.lines();
    let (Some(index), Some(head), Some(head_tree)) = (heads.next(), heads.next(), heads.next())
    else {
        return Err(CheckpointRefusal::Failed(GitError::CommandFailed {
            args: vec!["rev-parse".into()],
            stderr: "git answered fewer lines than it was asked for".into(),
            stdout: String::new(),
        }));
    };
    let previous = latest(&read(&[
        "for-each-ref",
        "--format=%(committerdate:unix) %(objectname) %(tree) %(parent)",
        "--",
        &prefix,
    ])?);

    let tmp = TempIndex(scratch.join(format!(
        "tervin-checkpoint-{}-{}.index",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )));
    // A copy, so files whose stat data still matches are not read again; the
    // worktree's own index is only ever read.
    let index = worktree.join(index);
    if index.exists() {
        std::fs::copy(&index, &tmp.0).map_err(GitError::Io)?;
    }
    let tmp_path = path_arg(&tmp.0)?;
    let staged = [("GIT_INDEX_FILE", tmp_path)];
    let add = ["add", "-A"];
    ok(&add, run_bounded(git, worktree, &add, &staged, deadline)?)?;
    let write_tree = ["write-tree"];
    let out = ok(
        &write_tree,
        run_bounded(git, worktree, &write_tree, &staged, deadline)?,
    )?;
    let tree = String::from_utf8_lossy(&out.stdout).trim().to_string();

    let reused = previous.filter(|p| p.tree == tree && p.parent == head);
    let commit = match &reused {
        Some(p) => p.commit.clone(),
        None => {
            let message = format!("tervin checkpoint\n\nBlock: {block}\nThread: {thread}\n");
            let args = [
                "commit-tree",
                &tree,
                "-p",
                head,
                "--no-gpg-sign",
                "-m",
                &message,
            ];
            let identity = [
                ("GIT_AUTHOR_NAME", AUTHOR_NAME),
                ("GIT_AUTHOR_EMAIL", AUTHOR_EMAIL),
                ("GIT_COMMITTER_NAME", AUTHOR_NAME),
                ("GIT_COMMITTER_EMAIL", AUTHOR_EMAIL),
            ];
            let out = ok(
                &args,
                run_bounded(git, worktree, &args, &identity, deadline)?,
            )?;
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        }
    };
    // Create only (the empty old value) and never through a symbolic ref: a name that is
    // already taken, by anything, refuses rather than moving what it points at.
    let update = ["update-ref", "--no-deref", &reference, &commit, ""];
    ok(&update, run_bounded(git, worktree, &update, &[], deadline)?)?;

    Ok(Checkpoint {
        reference,
        clean: tree == head_tree,
        tree,
        parent: head.to_string(),
        unchanged_since: reused.map(|p| p.commit),
        commit,
    })
}

fn ok(args: &[&str], out: Output) -> Result<Output, GitError> {
    if out.status.success() {
        Ok(out)
    } else {
        Err(GitError::CommandFailed {
            args: args.iter().map(|s| s.to_string()).collect(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        })
    }
}

struct Previous {
    commit: String,
    tree: String,
    parent: String,
}

/// The Thread's most recent checkpoint, or none when that cannot be told.
///
/// Block ids are random, so the order is the commit's own date. A reused commit
/// keeps its date, which is right: it is the newest state there is. git dates
/// are whole seconds, so two different commits in the newest second are a tie
/// nobody can break, and a tie reuses nothing rather than claiming a Block left
/// the worktree unchanged since the wrong one.
fn latest(listing: &str) -> Option<Previous> {
    let rows: Vec<(u64, Previous)> = listing
        .lines()
        .filter_map(|line| {
            let mut f = line.split(' ');
            let date = f.next()?.parse().ok()?;
            let commit = f.next()?.to_string();
            let tree = f.next()?.to_string();
            let parent = f.next()?.to_string();
            Some((
                date,
                Previous {
                    commit,
                    tree,
                    parent,
                },
            ))
        })
        .collect();
    let newest = rows.iter().map(|(date, _)| *date).max()?;
    let mut tied = rows.into_iter().filter(|(date, _)| *date == newest);
    let (_, first) = tied.next()?;
    tied.all(|(_, p)| p.commit == first.commit).then_some(first)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{git_in, have_git, scratch, snapshot, svc, TempRepo};

    const THREAD: &str = "thr_1";

    /// A repository with one commit, a worktree for `THREAD`, and an ignore rule.
    fn fixture() -> (TempRepo, tempfile::TempDir, PathBuf) {
        let repo = TempRepo::new();
        repo.write(".gitignore", "big.bin\n");
        repo.write("a.rs", "fn a() {}\n");
        repo.commit_file("old.rs", "fn old() {}\n", "initial");
        let (dir, worktree) = repo.with_worktree(THREAD);
        (repo, dir, worktree)
    }

    fn read_in(dir: &Path, args: &[&str]) -> String {
        let out = std::process::Command::new("git")
            .current_dir(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
        String::from_utf8(out.stdout).unwrap().trim().to_string()
    }

    fn refs(repo: &TempRepo) -> String {
        repo.read_git(&["for-each-ref", "--format=%(refname)", CHECKPOINT_PREFIX])
    }

    const BUDGET: Duration = Duration::from_secs(30);

    #[test]
    fn a_checkpoint_holds_the_tracked_and_untracked_files_and_touches_nothing_git_status_can_see() {
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        // A stash on the repository, which a checkpoint must not become or move.
        repo.write("a.rs", "fn stashed() {}\n");
        repo.git(&["stash"]);
        std::fs::write(wt.join("a.rs"), "fn edited() {}\n").unwrap();
        std::fs::write(wt.join("new.txt"), "untracked\n").unwrap();
        std::fs::write(wt.join("big.bin"), "ignored\n").unwrap();
        std::fs::remove_file(wt.join("old.rs")).unwrap();
        let (main_before, wt_before) = (snapshot(repo.path()), snapshot(&wt));

        let cp = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap();

        assert_eq!(
            snapshot(repo.path()),
            main_before,
            "the project checkout moved"
        );
        assert_eq!(snapshot(&wt), wt_before, "the worktree noticed");
        assert_eq!(cp.reference, "refs/tervin/checkpoints/thr_1/blk_1");
        assert_eq!(read_in(&wt, &["rev-parse", &cp.reference]), cp.commit);
        let files = read_in(&wt, &["ls-tree", "-r", "--name-only", &cp.commit]);
        let files: Vec<&str> = files.lines().collect();
        assert_eq!(files, [".gitignore", "a.rs", "new.txt"]);
        assert_eq!(
            read_in(&wt, &["show", &format!("{}:a.rs", cp.commit)]),
            "fn edited() {}"
        );
        let head = read_in(&wt, &["rev-parse", "HEAD"]);
        assert_eq!(
            read_in(&wt, &["rev-parse", &format!("{}^", cp.commit)]),
            head
        );
        assert_eq!(cp.parent, head);
        assert!(!cp.clean);
        assert_eq!(cp.unchanged_since, None);
        assert_eq!(refs(&repo), "refs/tervin/checkpoints/thr_1/blk_1");
    }

    #[test]
    fn a_block_that_changed_nothing_reuses_the_previous_commit_and_says_unchanged_since() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, wt) = fixture();
        std::fs::write(wt.join("a.rs"), "fn first() {}\n").unwrap();
        let first = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap();

        let second = svc()
            .write_checkpoint(&wt, THREAD, "blk_2", BUDGET)
            .unwrap();
        assert_eq!(
            second.commit, first.commit,
            "an unchanged Block made a new commit"
        );
        assert_eq!(
            second.unchanged_since.as_deref(),
            Some(first.commit.as_str())
        );
        assert_eq!(
            read_in(&wt, &["rev-parse", "refs/tervin/checkpoints/thr_1/blk_2"]),
            first.commit
        );

        std::fs::write(wt.join("a.rs"), "fn third() {}\n").unwrap();
        let third = svc()
            .write_checkpoint(&wt, THREAD, "blk_3", BUDGET)
            .unwrap();
        assert_ne!(third.commit, first.commit);
        assert_eq!(third.unchanged_since, None);
    }

    #[test]
    fn a_tree_equal_to_heads_is_reported_clean() {
        if !have_git() {
            return;
        }
        let (_repo, _dir, wt) = fixture();
        let untouched = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap();
        assert!(untouched.clean);
        assert_eq!(untouched.tree, read_in(&wt, &["rev-parse", "HEAD^{tree}"]));

        std::fs::write(wt.join("new.txt"), "x\n").unwrap();
        let changed = svc()
            .write_checkpoint(&wt, THREAD, "blk_2", BUDGET)
            .unwrap();
        assert!(
            !changed.clean,
            "a tree that differs from HEAD's was called clean"
        );
    }

    #[test]
    fn a_repository_with_no_identity_still_checkpoints() {
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        // Local config outranks the developer's global identity, so this is a
        // repository in which `git commit` cannot sign anything.
        repo.git(&["config", "user.name", ""]);
        repo.git(&["config", "user.email", ""]);
        repo.git(&["config", "user.useConfigOnly", "true"]);
        let refused = std::process::Command::new("git")
            .current_dir(&wt)
            .args(["commit", "--allow-empty", "-m", "probe"])
            .output()
            .unwrap();
        assert!(
            !refused.status.success(),
            "the fixture still has an identity"
        );

        let cp = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap();

        assert_eq!(
            read_in(
                &wt,
                &["log", "-1", "--format=%an <%ae>|%cn <%ce>", &cp.commit]
            ),
            "Tervin <checkpoint@tervin.invalid>|Tervin <checkpoint@tervin.invalid>"
        );
    }

    #[test]
    fn the_temporary_index_is_gone_on_every_exit_including_a_failure() {
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        std::fs::write(wt.join("new.txt"), "x\n").unwrap();
        let tmp = scratch();
        let empty = |tmp: &tempfile::TempDir| std::fs::read_dir(tmp.path()).unwrap().count() == 0;

        write("git", tmp.path(), &wt, THREAD, "blk_1", BUDGET).unwrap();
        assert!(empty(&tmp), "a successful write left its index behind");

        // A ref below `blk_2` makes `blk_2` itself unwritable, so the write
        // fails at its last step, after the index has been used.
        repo.git(&[
            "update-ref",
            "refs/tervin/checkpoints/thr_1/blk_2/x",
            "HEAD",
        ]);
        let err = write("git", tmp.path(), &wt, THREAD, "blk_2", BUDGET).unwrap_err();
        assert!(matches!(err, CheckpointRefusal::Failed(_)), "got {err:?}");
        assert!(empty(&tmp), "a failed write left its index behind");
    }

    #[test]
    fn a_missing_git_refuses_with_its_own_sentence() {
        let tmp = scratch();
        let wt = tmp.path();
        let err = write(
            "/nonexistent/tervin-test/git",
            tmp.path(),
            wt,
            THREAD,
            "blk_1",
            BUDGET,
        )
        .unwrap_err();
        assert!(matches!(err, CheckpointRefusal::GitMissing), "got {err:?}");
        assert_eq!(
            err.to_string(),
            "No checkpoint: `git` was not found on PATH."
        );
    }

    #[test]
    fn a_write_past_its_budget_is_killed_writes_no_ref_and_names_the_budget() {
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        // 64 MiB of untracked bytes `git add` would have to hash.
        std::fs::write(wt.join("huge.dat"), vec![7u8; 64 << 20]).unwrap();
        let tmp = scratch();

        let err = write(
            "git",
            tmp.path(),
            &wt,
            THREAD,
            "blk_1",
            Duration::from_millis(1),
        )
        .unwrap_err();

        assert_eq!(err.to_string(), "No checkpoint: the write exceeded 1 ms");
        assert_eq!(refs(&repo), "", "a refused write left a ref");
        assert_eq!(std::fs::read_dir(tmp.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_symbolic_ref_planted_under_the_prefix_moves_and_deletes_no_branch() {
        // Review round 1, finding 1 (P1): publishing and deleting followed a symbolic ref,
        // so one planted under a Thread's prefix could advance `main`, or delete it when
        // the Thread's worktree was removed.
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        let main = repo.read_git(&["rev-parse", "refs/heads/main"]);
        repo.git(&[
            "symbolic-ref",
            "refs/tervin/checkpoints/thr_1/blk_1",
            "refs/heads/main",
        ]);
        std::fs::write(wt.join("a.rs"), "fn edited() {}\n").unwrap();

        let err = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap_err();
        assert!(matches!(err, CheckpointRefusal::Failed(_)), "got {err:?}");
        assert_eq!(
            repo.read_git(&["rev-parse", "refs/heads/main"]),
            main,
            "the write moved main"
        );

        svc().delete_checkpoints(repo.path(), THREAD).unwrap();
        assert_eq!(
            repo.read_git(&["rev-parse", "--verify", "refs/heads/main"]),
            main,
            "the deletion moved or deleted main"
        );
        assert_eq!(refs(&repo), "");
    }

    #[test]
    fn checkpoints_lists_one_threads_refs_and_delete_removes_only_those() {
        if !have_git() {
            return;
        }
        let (repo, _dir, wt) = fixture();
        let a = svc()
            .write_checkpoint(&wt, THREAD, "blk_1", BUDGET)
            .unwrap();
        svc()
            .write_checkpoint(&wt, "thr_2", "blk_9", BUDGET)
            .unwrap();

        let listed = svc().checkpoints(repo.path(), THREAD).unwrap();
        assert_eq!(
            listed,
            [CheckpointRef {
                block_id: "blk_1".into(),
                commit: a.commit.clone(),
                tree: a.tree.clone(),
            }]
        );

        svc().delete_checkpoints(repo.path(), THREAD).unwrap();
        assert_eq!(refs(&repo), "refs/tervin/checkpoints/thr_2/blk_9");
        assert_eq!(svc().checkpoints(repo.path(), THREAD).unwrap(), []);
        git_in(repo.path(), &["cat-file", "-e", &a.commit]);
    }
}
