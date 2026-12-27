//! A person's commit and push from Review, the comparison with any commit, and one edited line
//! (#988).
//!
//! **What was shown is what is done, or nothing is.** A commit is held to the branch, the HEAD and
//! the tree of the index that were drawn; a push to the exact commit, remote and branch; an edit to
//! the file's own blob id. Each is read again and compared before git runs.
//!
//! **A press runs git with everything in force**: the person's hooks, filters and signing, unlike
//! the reads around it, which stay `contained`. It is bounded, its session is stopped whole, and
//! what it printed goes back to the person.
//!
//! **A push never forces.** Its one refspec has no `+`, and no form of the flag is in this file.

use std::io::{Read as _, Write as _};
use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::sync::{mpsc, Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tervin_core::binaries;

use crate::{
    git, none_if_empty, refuse_linked, spawn_failed, DiffMode, FileDiff, GitError, GitService,
    Result, DIFF, REVIEW_DIFF,
};

/// How long a commit or a push may take. Both can run the project's whole test suite from a hook,
/// so this is well past a slow one and short of a hook that waits for a terminal it does not have.
pub const PRESS_LIMIT: Duration = Duration::from_secs(10 * 60);

/// How long git has to remove its lock files once it is told to stop.
const STOPPING: Duration = Duration::from_secs(5);

/// How much of what git and the hooks printed is kept: its end, where a failure says why.
const OUTPUT_KEPT: usize = 32 * 1024;

/// The commits a push names. Past this a person reads the graph, and the count is still whole.
const COMMITS_NAMED: &str = "-20";

const MOVED: &str = "changed since it was shown, so nothing was done. Refresh and read it again.";

fn refused(why: impl Into<String>) -> GitError {
    GitError::Refused(why.into())
}

/// What a commit would be made from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StagedId {
    /// `None` with HEAD detached.
    pub branch: Option<String>,
    /// `None` before the first commit.
    pub head: Option<String>,
    /// The tree `git write-tree` makes of the index.
    pub tree: String,
}

/// What is staged, as [`StagedId::tree`] holds it.
#[derive(Debug, Clone, Serialize)]
pub struct Staged {
    #[serde(flatten)]
    pub id: StagedId,
    pub files: Vec<FileDiff>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Committed {
    pub commit: String,
    /// What git and the hooks printed.
    pub output: String,
    /// How the commit differs from what was shown, where it does.
    pub note: Option<String>,
}

/// Where a push would go, and what it would take there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PushOffer {
    /// The branch, which has the same name on the remote.
    pub branch: String,
    /// The one commit the push is of.
    pub head: String,
    pub remote: String,
    /// Every address the remote is pushed to, with no credential in it.
    pub urls: Vec<String>,
    /// Where this clone last saw the remote's branch. `None` is a branch the push would create.
    pub known: Option<String>,
    /// The upstream the branch has now; `None` is one the push would set.
    pub upstream: Option<String>,
    /// How many commits would go, and the newest of them.
    pub count: u64,
    pub commits: Vec<String>,
    /// Why there is nothing to press.
    pub refused: Option<String>,
}

impl PushOffer {
    /// The one command a press runs, after `git`. The commit goes by its id, so a branch that
    /// moves meanwhile sends nothing that was not shown.
    pub fn args(&self) -> Vec<String> {
        let refspec = format!("{}:refs/heads/{}", self.head, self.branch);
        [
            "push",
            "--porcelain",
            // Neither a tag nor a submodule's repository was shown, whatever the configuration adds.
            "--no-follow-tags",
            "--recurse-submodules=no",
            "--",
            &self.remote,
            &refspec,
        ]
        .map(str::to_string)
        .to_vec()
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Pushed {
    /// `Some(false)` is the remote's own rejection. `None` is a run that ended without either
    /// answer, after which nobody here knows what the remote holds.
    pub landed: Option<bool>,
    pub output: String,
    pub note: Option<String>,
}

/// What a checkout committed since it forked from another commit.
#[derive(Debug, Clone, Serialize)]
pub struct Compared {
    /// The commit the typed name is now.
    pub with: String,
    /// The commit both last shared, which the change is drawn from.
    pub base: String,
    pub head: String,
    pub files: Vec<FileDiff>,
}

/// How a press on git ended, with the end of what it printed.
struct Ran {
    /// `None` where it was stopped at its limit.
    status: Option<ExitStatus>,
    output: String,
}

impl Ran {
    fn ok(&self) -> bool {
        self.status.is_some_and(|s| s.success())
    }

    fn ending(&self, limit: Duration) -> String {
        match self.status {
            None => format!(
                "had not finished after {} s, so Tervin stopped it",
                limit.as_secs()
            ),
            Some(status) => match status.code() {
                Some(code) => format!("ended with exit {code}"),
                None => "was ended by a signal".into(),
            },
        }
    }
}

/// `git args` as the person's own terminal runs it, but with nothing to ask at: no terminal, and
/// credentials only from their helper or agent.
fn press(root: &Path, args: &[&str], input: &[u8], limit: Duration) -> Result<Ran> {
    let started = Instant::now();
    let (mut from, to) = std::io::pipe()?;
    let mut command = git(root);
    // A hook finds its programs on the person's own PATH, which a Tervin opened from the Dock
    // does not have.
    if let Ok(path) = std::env::join_paths(binaries::search_dirs()) {
        command.env("PATH", path);
    }
    command
        .args(args)
        .stdin(Stdio::piped())
        .stdout(to.try_clone()?)
        .stderr(to);
    let mut child = match binaries::spawn_whole(&mut command, limit) {
        Some(child) => child.map_err(|e| spawn_failed(root, e))?,
        None => {
            return Err(GitError::TimedOut {
                args: args.iter().map(|a| a.to_string()).collect(),
                limit,
            })
        }
    };
    // It holds the pipe's writing end, and the read below ends when the last one closes.
    drop(command);
    if let Some(mut stdin) = child.stdin.take() {
        let input = input.to_vec();
        // git that refuses before reading has closed this, and its status says so.
        std::thread::spawn(move || stdin.write_all(&input));
    }
    let kept = Arc::new(Mutex::new(Vec::new()));
    let (done, ended) = mpsc::channel();
    let into = kept.clone();
    std::thread::spawn(move || {
        let mut chunk = [0u8; 8192];
        while let Ok(n @ 1..) = from.read(&mut chunk) {
            let mut kept = into.lock().unwrap_or_else(PoisonError::into_inner);
            kept.extend_from_slice(&chunk[..n]);
            let past = kept.len().saturating_sub(OUTPUT_KEPT);
            kept.drain(..past);
        }
        let _ = done.send(());
    });
    let ends_by = |child: &mut std::process::Child, deadline: Instant| loop {
        match child.try_wait() {
            Ok(Some(status)) => return Some(status),
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => return None,
        }
    };
    let status = ends_by(&mut child, started + limit);
    if status.is_none() {
        // SIGTERM first, on which git removes its lock files.
        // SAFETY: the child has not been reaped, so the group it leads is still its own.
        unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGTERM) };
        if ends_by(&mut child, Instant::now() + STOPPING).is_none() {
            binaries::end_whole(&mut child);
        }
    }
    // Something a hook left running can hold the pipe after git is gone.
    let _ = ended.recv_timeout(Duration::from_secs(1));
    let kept = kept.lock().unwrap_or_else(PoisonError::into_inner);
    let output = String::from_utf8_lossy(&kept)
        .chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .collect::<String>();
    Ok(Ran {
        status,
        output: output.trim().to_string(),
    })
}

/// `url` as it can be shown: no password, and no user where that is the token.
fn without_credentials(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return url.to_string();
    };
    let end = rest.find('/').unwrap_or(rest.len());
    let Some(at) = rest[..end].rfind('@') else {
        return url.to_string();
    };
    let user = rest[..at].split(':').next().unwrap_or_default();
    match scheme {
        "ssh" | "git+ssh" | "ssh+git" => format!("{scheme}://{user}@{}", &rest[at + 1..]),
        _ => format!("{scheme}://{}", &rest[at + 1..]),
    }
}

impl GitService {
    fn head_branch(&self, root: &Path) -> Option<String> {
        let full = self.run(root, &["symbolic-ref", "-q", "HEAD"]).ok()?;
        Some(full.trim().strip_prefix("refs/heads/")?.to_string())
    }

    fn staged_id(&self, root: &Path) -> Result<StagedId> {
        if let Some((_, label)) = self.operation(root) {
            return Err(refused(format!(
                "{label} in this copy of the repo. Finish it or stop it first, under Conflicts in Review or in a pane."
            )));
        }
        if !self.run_exact(root, &["ls-files", "-u", "-z"])?.is_empty() {
            return Err(refused(
                "A conflict here is not settled, so there is nothing to commit yet. Settle it under Conflicts in Review.",
            ));
        }
        Ok(StagedId {
            branch: self.head_branch(root),
            head: self.head_commit(root),
            tree: self.run(root, &["write-tree"])?.trim().to_string(),
        })
    }

    /// The tree a commit on `head` starts from: its own, or the empty one before the first commit.
    fn tree_before(&self, root: &Path, head: Option<&str>) -> Result<String> {
        match head {
            Some(head) => self.resolve_tree(root, head),
            None => {
                let empty = self.run_input(root, &["hash-object", "-t", "tree", "--stdin"], b"")?;
                Ok(String::from_utf8_lossy(&empty).trim().to_string())
            }
        }
    }

    /// What is staged in `root`: the whole index, wherever in the repository, because that is what
    /// a commit takes.
    pub fn staged(&self, root: &Path) -> Result<Staged> {
        let id = self.staged_id(root)?;
        let before = self.tree_before(root, id.head.as_deref())?;
        let mut args = DIFF.to_vec();
        args.push("--find-renames");
        args.extend(REVIEW_DIFF);
        args.extend(["--submodule=short", "--ignore-submodules=none"]);
        args.extend([before.as_str(), &id.tree, "--"]);
        let files = crate::parse_unified_diff(&self.run_exact(root, &args)?)?;
        Ok(Staged { id, files })
    }

    /// Whether what is staged can be committed and is still what was `shown`, or a refusal.
    pub fn commit_as_shown(&self, root: &Path, shown: &StagedId, message: &str) -> Result<()> {
        if message.trim().is_empty() || message.contains('\0') {
            return Err(refused("A commit needs a message."));
        }
        if self.staged_id(root)? != *shown {
            return Err(refused(format!("What is staged here {MOVED}")));
        }
        if self.tree_before(root, shown.head.as_deref())? == shown.tree {
            return Err(refused(
                "Nothing is staged here, so there is nothing to commit.",
            ));
        }
        Ok(())
    }

    /// Commit what is staged, where it is still what was `shown`.
    pub fn commit_staged(
        &self,
        root: &Path,
        shown: &StagedId,
        message: &str,
        limit: Duration,
    ) -> Result<Committed> {
        self.commit_as_shown(root, shown, message)?;
        let message = message.trim();
        let ran = press(root, &["commit", "-F", "-"], message.as_bytes(), limit)?;
        // Read whatever git answered: a commit is made before its post-commit hook runs.
        let Some(commit) = self
            .head_commit(root)
            .filter(|now| Some(now) != shown.head.as_ref())
        else {
            return Err(refused(format!(
                "git {} and made no commit. It said:\n{}",
                ran.ending(limit),
                ran.output
            )));
        };
        let mut notes = Vec::new();
        if !ran.ok() {
            notes.push(format!(
                "git {}, and the branch is at {} now. Read what it said.",
                ran.ending(limit),
                short(&commit)
            ));
        }
        let tree = self.resolve_tree(root, &commit)?;
        if tree != shown.tree {
            notes.push(format!(
                "The commit is not exactly what was shown: a hook, or another git, changed {}.{}",
                self.named_changes(root, &shown.tree, &tree),
                match &shown.head {
                    Some(head) => format!(
                        " git reset --soft {} takes the commit back and keeps the files.",
                        short(head)
                    ),
                    None => String::new(),
                }
            ));
        }
        let parent = self.resolve_commit(root, &format!("{commit}^")).ok();
        if parent != shown.head {
            notes.push("It is not on the commit that was shown: something else committed here at the same moment.".into());
        }
        if self.head_branch(root) != shown.branch {
            notes.push("This copy of the repo is on another branch now.".into());
        }
        Ok(Committed {
            commit,
            output: ran.output,
            note: none_if_empty(&notes.join(" ")),
        })
    }

    /// Where `root`'s branch would be pushed. It reads what this clone already has and asks no
    /// remote anything.
    pub fn push_offer(&self, root: &Path) -> Result<PushOffer> {
        let branch = self.head_branch(root).ok_or_else(|| {
            refused("This copy of the repo is on no branch, so there is none to push.")
        })?;
        let head = self.head_commit(root).ok_or_else(|| {
            refused(format!(
                "{branch} has no commit yet, so there is nothing to push."
            ))
        })?;
        let remotes = self.run(root, &["remote"])?;
        let remotes: Vec<&str> = remotes.lines().collect();
        let own = format!("refs/heads/{branch}");
        let configured = self.run(
            root,
            &[
                "for-each-ref",
                "--format=%(push:remotename)%0a%(upstream:short)",
                "--",
                &own,
            ],
        )?;
        let mut configured = configured.lines();
        // `.` is a branch that follows another local one, and names no remote.
        let named = configured.next().filter(|name| !matches!(*name, "" | "."));
        let upstream = configured.next().and_then(none_if_empty);
        let remote = match (named, remotes.as_slice()) {
            (Some(named), all) if all.contains(&named) => named,
            (Some(named), _) => {
                return Err(refused(format!(
                    "{branch} is set to push to {}, which is not the name of a remote here. Push it in a pane.",
                    without_credentials(named)
                )))
            }
            (None, []) => {
                return Err(refused(
                    "This repository has no remote, so there is nowhere to push.",
                ))
            }
            (None, all) if all.contains(&"origin") => "origin",
            (None, [only]) => only,
            (None, all) => {
                return Err(refused(format!(
                    "This repository has {} remotes and {branch} is set to push to none of them. Push it once in a pane, with git push -u.",
                    all.len()
                )))
            }
        }
        .to_string();
        let urls = self
            .run(
                root,
                &["remote", "get-url", "--push", "--all", "--", &remote],
            )?
            .lines()
            .map(without_credentials)
            .collect();
        let known = self
            .resolve_commit(root, &format!("refs/remotes/{remote}/{branch}"))
            .ok();
        let counted = |range: &[&str]| -> Result<u64> {
            self.run(root, &[&["rev-list", "--count"], range].concat())?
                .trim()
                .parse()
                .map_err(|_| std::io::Error::other("git did not answer with a count").into())
        };
        // A branch the remote has not got: what no branch of that remote holds.
        let seen = match &known {
            Some(known) => format!("^{known}"),
            None => format!("--remotes={remote}"),
        };
        let going: Vec<&str> = match known {
            Some(_) => vec![&head, &seen],
            None => vec![&head, "--not", &seen],
        };
        let count = counted(&going)?;
        let commits = self.run_lossy(
            root,
            &[
                &[
                    "log",
                    "--no-show-signature",
                    "--format=%h %s",
                    COMMITS_NAMED,
                ],
                &going[..],
            ]
            .concat(),
        )?;
        let refused = match &known {
            Some(known) if *known == head => Some(format!(
                "{remote} has every commit of {branch}, as this clone last saw it."
            )),
            Some(known) => match counted(&[known, &format!("^{head}")])? {
                0 => None,
                theirs => Some(format!(
                    "{remote} has {theirs} {} that {branch} does not, as this clone last saw it, so it would reject this. Tervin never forces a push. Bring them in first, in a pane.",
                    if theirs == 1 { "commit" } else { "commits" }
                )),
            },
            None => None,
        };
        Ok(PushOffer {
            branch,
            head,
            remote,
            urls,
            known,
            upstream,
            count,
            commits: commits.lines().map(str::to_string).collect(),
            refused,
        })
    }

    /// The push that was `shown`, or a refusal where it would be another one now.
    pub fn push_as_shown(&self, root: &Path, shown: &PushOffer) -> Result<()> {
        if self.push_offer(root)? != *shown {
            return Err(refused(format!("What this push would do {MOVED}")));
        }
        match &shown.refused {
            Some(why) => Err(refused(why.clone())),
            None => Ok(()),
        }
    }

    /// Push what was `shown`, once.
    pub fn push(&self, root: &Path, shown: &PushOffer, limit: Duration) -> Result<Pushed> {
        self.push_as_shown(root, shown)?;
        let args = shown.args();
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let ran = press(root, &args, b"", limit)?;
        // `--porcelain` starts a ref the remote did not take with `!`, in no language. With two
        // addresses the other may have taken it.
        let rejected = ran.output.lines().any(|line| line.starts_with("!\t"));
        let landed = match (ran.ok(), rejected && shown.urls.len() == 1) {
            (true, _) => Some(true),
            (false, true) => Some(false),
            (false, false) => None,
        };
        let note = match landed {
            Some(true) if shown.upstream.is_none() => {
                let to = format!("--set-upstream-to={}/{}", shown.remote, shown.branch);
                self.run(root, &["branch", &to, "--", &shown.branch])
                    .err()
                    .map(|e| format!("It was pushed, and the branch's upstream could not be set: {e}"))
            }
            Some(true) => None,
            Some(false) => Some(format!(
                "{} rejected it. Nothing was forced, and the branch there is as it was. If it has commits this copy does not, bring them in first, in a pane.",
                shown.remote
            )),
            None => Some(format!(
                "git {} and did not say that {} took it, so Tervin does not know. git fetch in a pane shows what it has.",
                ran.ending(limit),
                shown.remote
            )),
        };
        Ok(Pushed {
            landed,
            output: ran.output,
            note,
        })
    }

    /// What `root` committed since it forked from `with`, a branch, tag or commit somebody typed.
    pub fn compare(&self, root: &Path, with: &str) -> Result<Compared> {
        let with = with.trim();
        let unknown = || {
            refused(format!(
                "git knows no branch, tag or commit called {with} here."
            ))
        };
        if with.is_empty() || with.contains(char::is_control) {
            return Err(refused("Type a branch, a tag or a commit to compare with."));
        }
        // The typed text is only ever read by `rev-parse`, as one value; ids go on from here.
        let commit = self.resolve_commit(root, with).map_err(|_| unknown())?;
        if !crate::is_object_id(&commit) {
            return Err(unknown());
        }
        let head = self.resolve_commit(root, "HEAD")?;
        let base = self.merge_base(root, &commit, &head).map_err(|_| {
            refused(format!(
                "{with} and this copy of the repo share no commit, so there is no change between them to draw."
            ))
        })?;
        let range = DiffMode::Range {
            base: base.clone(),
            candidate: head.clone(),
        };
        Ok(Compared {
            files: self.diff(root, range, "")?,
            with: commit,
            base,
            head,
        })
    }

    /// Write `text` over line `line` of `path`, where the file is still the blob `drawn` that the
    /// diff ended at. The line keeps its own ending.
    pub fn edit_line(
        &self,
        root: &Path,
        path: &str,
        drawn: &str,
        line: usize,
        text: &str,
    ) -> Result<()> {
        if text.contains(['\n', '\r', '\0']) {
            return Err(refused("One line is edited at a time."));
        }
        if !crate::is_object_id(drawn) {
            return Err(refused("This diff does not say which file it ends at."));
        }
        // git never lists its own directory, and what is in it can name a program to run.
        if Path::new(path)
            .components()
            .any(|part| part.as_os_str().eq_ignore_ascii_case(".git"))
        {
            return Err(refused("That path is git's own."));
        }
        refuse_linked(root, path)?;
        if !std::fs::symlink_metadata(root.join(path)).is_ok_and(|m| m.is_file()) {
            return Err(crate::changed_since());
        }
        self.replace_drawn(root, path, drawn, |bytes| {
            let mut lines: Vec<&[u8]> = bytes.split_inclusive(|b| *b == b'\n').collect();
            let old = line
                .checked_sub(1)
                .and_then(|at| lines.get_mut(at))
                .ok_or_else(crate::changed_since)?;
            if std::str::from_utf8(old).is_err() {
                return Err(refused(
                    "This line is not UTF-8, so what is drawn is not what it holds. Edit it in your editor.",
                ));
            }
            let body = old.strip_suffix(b"\n").unwrap_or(old);
            let body = body.strip_suffix(b"\r").unwrap_or(body);
            let new = [text.as_bytes(), &old[body.len()..]].concat();
            *old = &new;
            Ok(lines.concat())
        })
    }
}

fn short(sha: &str) -> &str {
    sha.get(..8).unwrap_or(sha)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{have_git, svc, TempRepo};
    use std::os::unix::fs::PermissionsExt as _;

    /// A repository with one commit, and a bare one beside it as `origin` that has it.
    fn with_remote() -> (TempRepo, tempfile::TempDir) {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\nthree\n", "first");
        let bare = tempfile::tempdir().unwrap();
        let at = bare.path().to_str().unwrap();
        repo.git(&["init", "--bare", "--initial-branch=main", at]);
        repo.git(&["remote", "add", "origin", at]);
        repo.git(&["push", "-u", "origin", "main"]);
        (repo, bare)
    }

    fn hook(repo: &TempRepo, name: &str, body: &str) {
        let at = repo.path().join(".git/hooks").join(name);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(&at, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn remote_at(repo: &TempRepo, branch: &str) -> String {
        repo.read_git(&["ls-remote", "origin", &format!("refs/heads/{branch}")])
            .split_whitespace()
            .next()
            .unwrap_or_default()
            .to_string()
    }

    fn commit(repo: &TempRepo, message: &str) -> Result<Committed> {
        let shown = svc().staged(repo.path())?.id;
        svc().commit_staged(repo.path(), &shown, message, PRESS_LIMIT)
    }

    #[test]
    fn a_commit_takes_what_is_staged_and_nothing_else() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        // The first commit of a repository too.
        repo.write("a.txt", "one\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", "one\nnot staged\n");
        repo.write("new.txt", "not tracked\n");
        let staged = svc().staged(repo.path()).unwrap();
        assert_eq!(staged.files.len(), 1);
        assert_eq!(staged.files[0].added_lines, 1);

        let message = "--amend is only text\n\nand so is this";
        let made = commit(&repo, message).unwrap();
        assert_eq!(made.note, None, "{made:?}");
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), made.commit);
        assert_eq!(repo.read_git(&["log", "-1", "--format=%B"]), message);
        assert_eq!(repo.read_git(&["show", "HEAD:a.txt"]), "one");
        assert_eq!(repo.read_git(&["ls-tree", "--name-only", "HEAD"]), "a.txt");

        let none = commit(&repo, "again").unwrap_err().to_string();
        assert!(none.contains("Nothing is staged"), "{none}");
        let blank = commit(&repo, " \n ").unwrap_err().to_string();
        assert!(blank.contains("needs a message"), "{blank}");
    }

    #[test]
    fn a_staged_set_a_head_or_a_branch_that_moved_since_it_was_shown_is_not_committed() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        let shown = svc().staged(repo.path()).unwrap().id;
        let refuses = |why: &str| {
            let head = repo.read_git(&["rev-parse", "HEAD"]);
            let said = svc()
                .commit_staged(repo.path(), &shown, "x", PRESS_LIMIT)
                .unwrap_err()
                .to_string();
            assert!(said.contains("changed since it was shown"), "{why}: {said}");
            assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), head, "{why}");
        };
        repo.write("b.txt", "an agent staged this\n");
        repo.git(&["add", "b.txt"]);
        refuses("another file staged");
        repo.git(&["rm", "--cached", "-q", "b.txt"]);
        repo.git(&["switch", "-q", "-c", "other"]);
        refuses("another branch");
        repo.git(&["switch", "-q", "main"]);
        repo.git(&["commit", "-q", "--allow-empty", "-m", "an agent committed"]);
        refuses("another commit");
    }

    #[test]
    fn a_hook_runs_is_shown_and_what_it_changed_in_the_commit_is_named() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);

        hook(&repo, "pre-commit", "echo the linter says no; exit 1");
        let said = commit(&repo, "x").unwrap_err().to_string();
        assert!(said.contains("the linter says no"), "{said}");
        assert!(said.contains("made no commit"), "{said}");
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), before);

        hook(
            &repo,
            "pre-commit",
            "echo formatted > a.txt; git add a.txt; echo formatting",
        );
        let made = commit(&repo, "x").unwrap();
        assert!(made.output.contains("formatting"), "{made:?}");
        let note = made.note.unwrap();
        assert!(note.contains("changed a.txt"), "{note}");
        assert!(
            note.contains(&format!("git reset --soft {}", &before[..8])),
            "{note}"
        );
    }

    /// The commit is there before a post-commit hook starts, so a stopped one is not "no commit".
    #[test]
    fn a_hook_past_the_limit_is_stopped_and_a_commit_already_made_is_reported() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        let limit = Duration::from_secs(3);
        let stage = |text: &str| {
            repo.write("a.txt", text);
            repo.git(&["add", "a.txt"]);
            svc().staged(repo.path()).unwrap().id
        };
        hook(&repo, "pre-commit", "echo waiting; sleep 60");
        let shown = stage("two\n");
        let started = Instant::now();
        let said = svc()
            .commit_staged(repo.path(), &shown, "x", limit)
            .unwrap_err()
            .to_string();
        assert!(started.elapsed() < Duration::from_secs(30));
        assert!(
            said.contains("Tervin stopped it") && said.contains("waiting"),
            "{said}"
        );
        assert!(!repo.path().join(".git/index.lock").exists());

        std::fs::remove_file(repo.path().join(".git/hooks/pre-commit")).unwrap();
        hook(&repo, "post-commit", "sleep 60");
        let made = svc()
            .commit_staged(repo.path(), &shown, "x", limit)
            .unwrap();
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), made.commit);
        assert!(made.note.unwrap().contains("Tervin stopped it"));
    }

    #[test]
    fn a_new_branch_is_shown_as_created_and_pushed_under_its_own_name() {
        if !have_git() {
            return;
        }
        let (repo, _bare) = with_remote();
        // As a Task's branch is cut: its upstream is the branch it came from.
        repo.git(&["switch", "-q", "-c", "work", "--track", "origin/main"]);
        repo.commit_file("a.txt", "two\n", "second");
        let main = remote_at(&repo, "main");
        let offer = svc().push_offer(repo.path()).unwrap();
        assert_eq!(
            (offer.remote.as_str(), offer.branch.as_str()),
            ("origin", "work")
        );
        assert_eq!((offer.known.as_deref(), offer.count), (None, 1));
        assert!(offer.commits[0].ends_with("second"), "{offer:?}");
        assert_eq!(offer.refused, None);
        // A tag nobody was shown, which the person's configuration would send along.
        repo.git(&["config", "push.followTags", "true"]);
        repo.git(&["tag", "-a", "-m", "t", "v1"]);
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_eq!(pushed.landed, Some(true), "{pushed:?}");
        assert_eq!(remote_at(&repo, "work"), offer.head);
        assert_eq!(
            remote_at(&repo, "main"),
            main,
            "its upstream is not pushed to"
        );
        assert_eq!(repo.read_git(&["ls-remote", "--tags", "origin"]), "");

        // One with no upstream gets one.
        repo.git(&["switch", "-q", "--no-track", "-c", "alone"]);
        let offer = svc().push_offer(repo.path()).unwrap();
        assert_eq!(offer.upstream, None);
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_eq!((pushed.landed, pushed.note), (Some(true), None));
        let now = svc().push_offer(repo.path()).unwrap();
        assert_eq!(now.upstream.as_deref(), Some("origin/alone"));
        assert!(now.refused.unwrap().contains("has every commit"));
    }

    /// The remote moved and this clone has not heard, under a configuration that forces.
    #[test]
    fn a_push_the_remote_rejects_says_so_and_leaves_the_remote_as_it_was() {
        if !have_git() {
            return;
        }
        let (repo, bare) = with_remote();
        let other = tempfile::tempdir().unwrap();
        let clone = other.path().join("clone");
        repo.git(&[
            "clone",
            "-q",
            bare.path().to_str().unwrap(),
            clone.to_str().unwrap(),
        ]);
        let clone = clone.to_str().unwrap();
        let who = [
            "-c",
            "user.name=o",
            "-c",
            "user.email=o@o",
            "-c",
            "commit.gpgsign=false",
        ];
        repo.git(
            &[
                &["-C", clone],
                &who[..],
                &["commit", "-q", "--allow-empty", "-m", "theirs"],
            ]
            .concat(),
        );
        repo.git(&["-C", clone, "push", "-q", "origin", "main"]);
        let theirs = remote_at(&repo, "main");

        repo.commit_file("a.txt", "mine\n", "mine");
        repo.git(&["config", "remote.origin.push", "+refs/heads/*:refs/heads/*"]);
        let offer = svc().push_offer(repo.path()).unwrap();
        assert_eq!(offer.refused, None, "this clone has not heard of it");
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_eq!(pushed.landed, Some(false), "{pushed:?}");
        let note = pushed.note.unwrap();
        assert!(
            note.contains("rejected it") && note.contains("Nothing was forced"),
            "{note}"
        );
        assert_eq!(remote_at(&repo, "main"), theirs);

        // A mirror forces every ref; git will not take one refspec with it.
        repo.git(&["config", "remote.origin.mirror", "true"]);
        let offer = svc().push_offer(repo.path()).unwrap();
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_ne!(pushed.landed, Some(true), "{pushed:?}");
        assert_eq!(remote_at(&repo, "main"), theirs);

        // Once it has heard, there is a reason and nothing to press.
        repo.git(&["config", "--unset", "remote.origin.mirror"]);
        repo.git(&["fetch", "-q", "origin"]);
        let offer = svc().push_offer(repo.path()).unwrap();
        assert!(
            offer.refused.as_deref().unwrap().contains("never forces"),
            "{offer:?}"
        );
        assert!(svc().push(repo.path(), &offer, PRESS_LIMIT).is_err());
        assert_eq!(remote_at(&repo, "main"), theirs);
    }

    #[test]
    fn a_push_that_is_not_the_one_shown_sends_nothing() {
        if !have_git() {
            return;
        }
        let (repo, _bare) = with_remote();
        repo.commit_file("a.txt", "two\n", "second");
        let offer = svc().push_offer(repo.path()).unwrap();
        let before = remote_at(&repo, "main");
        repo.commit_file("a.txt", "three\n", "an agent's");
        let said = svc()
            .push(repo.path(), &offer, PRESS_LIMIT)
            .unwrap_err()
            .to_string();
        assert!(said.contains("changed since it was shown"), "{said}");
        // The same commit, to somewhere else.
        let offer = svc().push_offer(repo.path()).unwrap();
        repo.git(&["remote", "set-url", "--push", "origin", "/nowhere"]);
        assert!(svc().push(repo.path(), &offer, PRESS_LIMIT).is_err());
        repo.git(&["config", "--unset", "remote.origin.pushurl"]);
        assert_eq!(remote_at(&repo, "main"), before);
    }

    #[test]
    fn a_branch_with_nowhere_to_go_says_why() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        let why = |repo: &TempRepo| svc().push_offer(repo.path()).unwrap_err().to_string();
        assert!(why(&repo).contains("no remote"));
        repo.git(&["remote", "add", "one", "/nowhere"]);
        assert_eq!(svc().push_offer(repo.path()).unwrap().remote, "one");
        repo.git(&["remote", "add", "two", "/nowhere"]);
        assert!(why(&repo).contains("2 remotes"));
        repo.git(&[
            "config",
            "branch.main.remote",
            "https://secret@example.com/r",
        ]);
        let said = why(&repo);
        assert!(
            said.contains("not the name of a remote") && !said.contains("secret"),
            "{said}"
        );
        repo.git(&["switch", "-q", "--detach"]);
        assert!(why(&repo).contains("no branch"));
    }

    #[test]
    fn an_address_is_shown_without_its_credentials() {
        for (url, shown) in [
            (
                "https://tok@example.com/a@b.git",
                "https://example.com/a@b.git",
            ),
            ("https://tok@example.com", "https://example.com"),
            ("ssh://git@example.com/x", "ssh://git@example.com/x"),
            ("git@example.com:o/r.git", "git@example.com:o/r.git"),
            ("https://example.com/o/r", "https://example.com/o/r"),
        ] {
            assert_eq!(without_credentials(url), shown);
        }
    }

    #[test]
    fn a_typed_name_is_compared_from_where_it_forked_and_is_never_an_option() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        let base = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["switch", "-q", "-c", "work"]);
        repo.commit_file("b.txt", "mine\n", "mine");
        repo.git(&["switch", "-q", "main"]);
        repo.commit_file("c.txt", "theirs\n", "theirs");
        repo.git(&["switch", "-q", "work"]);
        for with in ["main", " main ", &base, &base[..10], "HEAD~1"] {
            let found = svc().compare(repo.path(), with).unwrap();
            assert_eq!(found.base, base, "{with}");
            let paths: Vec<_> = found.files.iter().map(|f| f.path.as_str()).collect();
            assert_eq!(paths, ["b.txt"], "{with}");
        }
        let out = repo.path().join("written");
        let option = format!("--output={}", out.display());
        for with in [
            &option,
            "--all",
            "-h",
            "",
            "nope",
            "main..work",
            "a\nb",
            "HEAD:a.txt",
        ] {
            assert!(svc().compare(repo.path(), with).is_err(), "{with}");
        }
        assert!(!out.exists());
        repo.git(&["switch", "-q", "--orphan", "apart"]);
        repo.commit_file("z.txt", "z\n", "apart");
        let said = svc().compare(repo.path(), "main").unwrap_err().to_string();
        assert!(said.contains("share no commit"), "{said}");
    }

    #[test]
    fn an_edited_line_is_written_only_over_the_file_that_was_drawn() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\r\ntwo\r\nlast", "first");
        repo.write("a.txt", "one\r\nTWO\r\nlast");
        let at = repo.path().join("a.txt");
        std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o700)).unwrap();
        let drawn = |mode: DiffMode| {
            let file = svc()
                .diff_file(repo.path(), mode, "a.txt")
                .unwrap()
                .unwrap();
            file.postimage_id().unwrap().to_string()
        };
        let edit =
            |id: &str, line, text: &str| svc().edit_line(repo.path(), "a.txt", id, line, text);
        let read = || std::fs::read_to_string(&at).unwrap();

        let first = drawn(DiffMode::Unstaged);
        edit(&first, 2, "\tedited").unwrap();
        assert_eq!(read(), "one\r\n\tedited\r\nlast");
        assert_eq!(
            std::fs::metadata(&at).unwrap().permissions().mode() & 0o777,
            0o700
        );
        // Drawn before the edit above, so it is not the file any more.
        let said = edit(&first, 1, "x").unwrap_err().to_string();
        assert!(
            said.contains("changed since") || said.contains("not byte for byte"),
            "{said}"
        );
        // A file with everything staged is drawn against HEAD, and ends at the same file.
        repo.git(&["add", "a.txt"]);
        let now = drawn(DiffMode::WorkingTree);
        edit(&now, 3, "end").unwrap();
        assert_eq!(read(), "one\r\n\tedited\r\nend", "no line ending is added");

        let now = drawn(DiffMode::WorkingTree);
        for (line, text) in [(0, "x"), (4, "x"), (1, "a\nb"), (1, "a\r")] {
            assert!(edit(&now, line, text).is_err(), "{line} {text:?}");
        }
        assert_eq!(read(), "one\r\n\tedited\r\nend");
    }

    #[test]
    fn a_new_files_line_can_be_edited_and_a_link_or_gits_own_file_cannot() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.write("dir/new.txt", "fresh\n");
        let file = svc()
            .diff_untracked(repo.path(), "dir/new.txt")
            .unwrap()
            .unwrap();
        let id = file.postimage_id().unwrap();
        svc()
            .edit_line(repo.path(), "dir/new.txt", id, 1, "edited")
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("dir/new.txt")).unwrap(),
            "edited\n"
        );

        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("x"), "edited\n").unwrap();
        let id = repo.read_git(&["hash-object", "dir/new.txt"]);
        std::os::unix::fs::symlink(outside.path(), repo.path().join("link")).unwrap();
        std::os::unix::fs::symlink(outside.path().join("x"), repo.path().join("one")).unwrap();
        for path in ["link/x", "one"] {
            assert!(
                svc().edit_line(repo.path(), path, &id, 1, "x").is_err(),
                "{path}"
            );
        }
        assert_eq!(
            std::fs::read_to_string(outside.path().join("x")).unwrap(),
            "edited\n"
        );
        let id = repo.read_git(&["hash-object", ".git/config"]);
        for path in [".git/config", ".GIT/config"] {
            assert!(
                svc().edit_line(repo.path(), path, &id, 1, "x").is_err(),
                "{path}"
            );
        }
    }
}
