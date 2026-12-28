//! A person's commit and push from Review, the comparison with any commit, and an edited run of
//! lines (#988, #1016).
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

use std::hash::{BuildHasher as _, RandomState};
use std::io::{Read as _, Write as _};
use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::sync::{mpsc, Arc, LazyLock, Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tervin_core::binaries;
use tervin_core::requests::{asked, Feature, To};

use crate::conflict::HeldIndex;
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
    /// `None` where git ran and what it made could not be read back.
    pub commit: Option<String>,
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
    /// The addresses as they are, credentials and all, as a hash only this process can make: two
    /// that are drawn alike are still two.
    pub address: String,
    /// The remote is fetched from another address than it is pushed to, so what this clone last
    /// saw says nothing about where this goes.
    pub apart: bool,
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
    /// What goes and where. The commit goes by its id, so a branch that moves meanwhile sends
    /// nothing that was not shown. `^0` is that commit, and is no name a branch can have: git
    /// looks for a branch called by the bare id first.
    fn refspec(&self) -> String {
        format!("{}^0:refs/heads/{}", self.head, self.branch)
    }

    /// The one command a press runs, after `git`.
    pub fn args(&self) -> Vec<String> {
        let refspec = self.refspec();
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
fn press(
    root: &Path,
    args: &[&str],
    input: &[u8],
    index: Option<&Path>,
    limit: Duration,
) -> Result<Ran> {
    let started = Instant::now();
    let (mut from, to) = std::io::pipe()?;
    let mut command = git(root);
    // A hook finds its programs on the person's own PATH, which a Tervin opened from the Dock
    // does not have.
    if let Ok(path) = std::env::join_paths(binaries::search_dirs()) {
        command.env("PATH", path);
    }
    if let Some(index) = index {
        command.env("GIT_INDEX_FILE", index);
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
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if started.elapsed() < limit => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => break None,
        }
    };
    if status.is_none() {
        // SIGTERM first, on which git removes its lock files.
        // SAFETY: the child has not been reaped, so the group it leads is still its own.
        unsafe { libc::killpg(child.id() as libc::pid_t, libc::SIGTERM) };
        // Until git and everything it started have closed the pipe. Then the whole group, whether
        // or not git itself is gone: a hook's own child can ignore the first signal.
        let _ = ended.recv_timeout(STOPPING);
        binaries::end_whole(&mut child);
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

/// See [`PushOffer::address`]. Keyed anew in each process, so it tells nobody what it was made of.
fn address(urls: &[String]) -> String {
    static KEY: LazyLock<RandomState> = LazyLock::new(RandomState::new);
    format!("{:016x}", KEY.hash_one(urls))
}

/// `url` as it can be shown: no password, no user where that is the token, and no query.
fn without_credentials(url: &str) -> String {
    let shown = without_user(url);
    match shown.split_once('?') {
        Some((address, _)) if shown.contains("://") => format!("{address}?(hidden)"),
        _ => shown,
    }
}

/// `output` with none of `urls` in it as it is: a hook is handed the address, and git prints it.
fn without_addresses(mut output: String, urls: &[String]) -> String {
    for url in urls {
        output = output.replace(url, &without_credentials(url));
        if let Some(at) = url.find('?').filter(|_| url.contains("://")) {
            output = output.replace(&url[at..], "?(hidden)");
        }
    }
    output
}

fn without_user(url: &str) -> String {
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
    pub(crate) fn head_branch(&self, root: &Path) -> Option<String> {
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

    /// The first commit on `shown`'s branch since `shown`, and where that branch is now. `None`
    /// where it has not moved; an error where what is there does not follow from what was shown.
    /// It reads the branch and not HEAD, which a hook can have moved to another one.
    fn made_since(&self, root: &Path, shown: &StagedId) -> Result<Option<(String, String)>> {
        let tip = match &shown.branch {
            // An empty answer for a branch with no commit, and an error only for a failed read.
            Some(branch) => {
                let own = format!("refs/heads/{branch}");
                self.run(
                    root,
                    &["for-each-ref", "--format=%(objectname)", "--", &own],
                )?
                .trim()
                .to_string()
            }
            None => self.resolve_commit(root, "HEAD")?,
        };
        if tip.is_empty() && shown.head.is_none() || Some(&tip) == shown.head.as_ref() {
            return Ok(None);
        }
        let unknown = || refused("the branch is not on the commit that was shown");
        let before = shown.head.as_ref().map(|head| format!("^{head}"));
        let mut args = vec!["rev-list", "--first-parent", "--reverse", &tip];
        args.extend(before.as_deref());
        let first = self.run(root, &args)?;
        let first = first.lines().next().ok_or_else(unknown)?.to_string();
        if let Some(head) = &shown.head {
            if self.resolve_commit(root, &format!("{first}^"))? != *head {
                return Err(unknown());
            }
        }
        Ok(Some((first, tip)))
    }

    /// Commit what is staged, where it is still what was `shown`.
    ///
    /// Under git's own index lock, on a copy of the index that is the shown tree, so nothing
    /// another git stages meanwhile is in it: that git is refused until this ends. Hooks are told
    /// which index is meant, as git tells them for every commit.
    pub fn commit_staged(
        &self,
        root: &Path,
        shown: &StagedId,
        message: &str,
        limit: Duration,
    ) -> Result<Committed> {
        self.commit_as_shown(root, shown, message)?;
        let message = message.trim();
        let mut ended = None;
        let installed = HeldIndex::take(self, root)?.with_copy(|index| {
            let tree = self.run_on_index(root, &["write-tree"], index)?;
            let now = StagedId {
                branch: self.head_branch(root),
                head: self.head_commit(root),
                tree: String::from_utf8_lossy(&tree).trim().to_string(),
            };
            if now != *shown || self.operation(root).is_some() {
                return Err(refused(format!("What is staged here {MOVED}")));
            }
            let args = ["commit", "-F", "-"];
            let ran = press(root, &args, message.as_bytes(), Some(index), limit)?;
            ended = Some((ran, self.made_since(root, shown)));
            Ok(())
        });
        let Some((ran, made)) = ended else {
            installed?;
            return Err(refused("git was not run, so nothing was committed."));
        };
        let mut notes = Vec::new();
        if let Err(e) = installed {
            notes.push(format!(
                "What is staged here could not be brought up to date afterwards: {e}"
            ));
        }
        // Read whatever git answered: a commit is made before its post-commit hook runs.
        let (commit, tip) = match made {
            Ok(Some(made)) => made,
            Ok(None) if !ran.ok() => {
                return Err(refused(format!(
                    "git {} and made no commit. It said:\n{}",
                    ran.ending(limit),
                    ran.output
                )))
            }
            unread => {
                notes.push(format!(
                    "git {}, and Tervin could not tell which commit it made{}. Read the branch's history before you commit again.",
                    ran.ending(limit),
                    unread.err().map(|e| format!(": {e}")).unwrap_or_default()
                ));
                return Ok(Committed {
                    commit: None,
                    output: ran.output,
                    note: none_if_empty(&notes.join(" ")),
                });
            }
        };
        if !ran.ok() {
            notes.push(format!(
                "git {} after the commit was made. Read what it said.",
                ran.ending(limit)
            ));
        }
        match self.resolve_tree(root, &commit) {
            Ok(tree) if tree == shown.tree => {}
            Ok(tree) => notes.push(format!(
                "The commit is not exactly what was shown: a hook changed {}.{}",
                self.named_changes(root, &shown.tree, &tree),
                match &shown.head {
                    Some(head) => format!(
                        " git reset --soft {} takes the commit back and keeps the files.",
                        short(head)
                    ),
                    None => String::new(),
                }
            )),
            Err(e) => notes.push(format!("What is in the commit could not be read back: {e}")),
        }
        if tip != commit {
            notes.push(format!("The branch went on to {} after it.", short(&tip)));
        }
        if self.head_branch(root) != shown.branch {
            notes.push("This copy of the repo is on another branch now.".into());
        }
        Ok(Committed {
            commit: Some(commit),
            output: ran.output,
            note: none_if_empty(&notes.join(" ")),
        })
    }

    /// Every address `remote` is pushed to, as git uses them.
    pub(crate) fn push_urls(&self, root: &Path, remote: &str) -> Result<Vec<String>> {
        let args = ["remote", "get-url", "--push", "--all", "--", remote];
        Ok(self.run(root, &args)?.lines().map(String::from).collect())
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
        // Last, so what a press is held to is read as late as it can be.
        let fetched = self.run(root, &["remote", "get-url", "--", &remote])?;
        let urls = self.push_urls(root, &remote)?;
        let apart = urls.iter().any(|url| url != fetched.trim_end_matches('\n'));
        let refused = refused.filter(|_| !apart);
        Ok(PushOffer {
            branch,
            head,
            remote,
            address: address(&urls),
            urls: urls.iter().map(|url| without_credentials(url)).collect(),
            apart,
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
        let urls = self.push_urls(root, &shown.remote)?;
        if address(&urls) != shown.address {
            return Err(refused(format!("Where this push would go {MOVED}")));
        }
        for url in &urls {
            asked(Feature::GitPush, "git", To::Url(url));
        }
        let mut ran = press(root, &args, b"", None, limit)?;
        ran.output = without_addresses(ran.output, &urls);
        // `--porcelain`'s own line for this one ref, in no language. `!` alone is not a rejection:
        // it also starts `[remote failure]`, where the remote may have taken it and not said so.
        // With two addresses the other may have taken it.
        let record = format!("!\t{}\t", shown.refspec());
        let rejected = ran.output.lines().any(|line| {
            line.strip_prefix(&record).is_some_and(|said| {
                said.starts_with("[rejected]") || said.starts_with("[remote rejected]")
            })
        });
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

    /// Put `new` in the place of `count` lines of `path` from line `first`, where the file is still
    /// the blob `drawn` that the diff ended at. No line outside that run changes, but
    /// that a file with no newline after its last line has none after the one that becomes the last.
    pub fn edit_lines(
        &self,
        root: &Path,
        path: &str,
        drawn: &str,
        (first, count): (usize, usize),
        new: &[String],
    ) -> Result<()> {
        if new.iter().any(|line| line.contains(['\n', '\r', '\0'])) {
            return Err(refused(
                "Each line is sent on its own, with no line break in it.",
            ));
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
            let lines: Vec<&[u8]> = bytes.split_inclusive(|b| *b == b'\n').collect();
            let from = first.checked_sub(1).ok_or_else(crate::changed_since)?;
            let run = from
                .checked_add(count)
                .filter(|_| count > 0)
                .and_then(|to| lines.get(from..to))
                .ok_or_else(crate::changed_since)?;
            let before = from.checked_sub(1).map(|at| lines[at]);
            let run = run
                .iter()
                .map(|line| parted(line))
                .collect::<Result<Vec<_>>>()?;
            let usual = usual_ending(&run, before);
            let open = run.last().is_some_and(|line| line.1.is_empty());
            let run = replaced(&run, new, usual, open);
            let mut above = lines[..from].concat();
            if open && new.is_empty() {
                // The line above is the last one now, and the file has no newline after its last.
                above.truncate(above.len() - before.map_or(0, |line| ending_of(line).len()));
            }
            Ok([above, run, lines[from + count..].concat()].concat())
        })
    }
}

fn ending_of(line: &[u8]) -> &'static str {
    match line {
        _ if line.ends_with(b"\r\n") => "\r\n",
        _ if line.ends_with(b"\n") => "\n",
        _ => "",
    }
}

/// One line as what it says and how it ends.
fn parted(line: &[u8]) -> Result<(&str, &str)> {
    let line = std::str::from_utf8(line).map_err(|_| {
        refused(
            "A line here is not UTF-8, so what is drawn is not what it holds. Edit it in your editor.",
        )
    })?;
    let (body, ending) = line.split_at(line.len() - ending_of(line.as_bytes()).len());
    if body.contains('\r') {
        return Err(refused(
            "A line here holds a carriage return of its own, which a text box would turn into a line break. Edit it in your editor.",
        ));
    }
    Ok((body, ending))
}

/// How a line ends where nothing nearer says: as the last of the `old` ones that has an ending.
fn usual_ending<'a>(old: &[(&str, &'a str)], before: Option<&[u8]>) -> &'a str {
    match old.iter().rev().find(|line| !line.1.is_empty()) {
        Some(line) => line.1,
        None if before.is_some_and(|line| line.ends_with(b"\r\n")) => "\r\n",
        None => "\n",
    }
}

/// The lines both have in the same order, as places in `old` and in `new`.
///
/// shortcut: it holds one number per pair of lines, so a run of some ten thousand with mixed endings
/// takes hundreds of megabytes; walk it as git does (Myers) if anybody edits one.
fn in_both(old: &[(&str, &str)], new: &[String]) -> Vec<(usize, usize)> {
    let wide = new.len() + 1;
    let mut most = vec![0u32; (old.len() + 1) * wide];
    for i in (0..old.len()).rev() {
        for j in (0..new.len()).rev() {
            most[i * wide + j] = if old[i].0 == new[j] {
                most[(i + 1) * wide + j + 1] + 1
            } else {
                most[(i + 1) * wide + j].max(most[i * wide + j + 1])
            };
        }
    }
    let (mut i, mut j, mut both) = (0, 0, Vec::new());
    while i < old.len() && j < new.len() {
        if old[i].0 == new[j] {
            both.push((i, j));
            (i, j) = (i + 1, j + 1);
        } else if most[(i + 1) * wide + j] >= most[i * wide + j + 1] {
            i += 1;
        } else {
            j += 1;
        }
    }
    both
}

/// `new` with line endings: a line that is as it was keeps its own, and any other takes the one of
/// the line in its place, else the `usual` one. `open` is a run that ends the file without a final
/// newline, which stays so.
fn replaced(old: &[(&str, &str)], new: &[String], usual: &str, open: bool) -> Vec<u8> {
    let mut endings = vec![usual; new.len()];
    // Which line kept which only matters where they do not all end alike.
    if old.iter().any(|line| !matches!(line.1, "" | "\n")) && old.iter().any(|line| line.1 == "\n")
    {
        let (mut i, mut j) = (0, 0);
        for (at, to) in in_both(old, new)
            .into_iter()
            .chain([(old.len(), new.len())])
        {
            for (ending, line) in endings[j..to].iter_mut().zip(&old[i..at]) {
                *ending = line.1;
            }
            if let (Some(ending), Some(line)) = (endings.get_mut(to), old.get(at)) {
                *ending = line.1;
            }
            (i, j) = (at + 1, to + 1);
        }
    }
    let mut out = String::new();
    for (i, (body, ending)) in new.iter().zip(endings).enumerate() {
        out.push_str(body);
        out.push_str(match ending {
            _ if open && i + 1 == new.len() => "",
            "" => usual,
            ending => ending,
        });
    }
    out.into_bytes()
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
        assert_eq!(Some(repo.read_git(&["rev-parse", "HEAD"])), made.commit);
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
        assert_eq!(Some(repo.read_git(&["rev-parse", "HEAD"])), made.commit);
        assert!(made.note.unwrap().contains("Tervin stopped it"));
    }

    /// The hook stands for a pane's `git add` at the worst moment: it names the checkout's own index.
    #[test]
    fn what_another_git_stages_during_a_commit_is_refused_and_not_in_it() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        repo.write("b.txt", "not shown\n");
        hook(
            &repo,
            "pre-commit",
            "GIT_INDEX_FILE=.git/index git add b.txt || echo refused",
        );
        let made = commit(&repo, "x").unwrap();
        assert!(made.output.contains("refused"), "{made:?}");
        assert_eq!(made.note, None, "{made:?}");
        assert_eq!(repo.read_git(&["ls-tree", "--name-only", "HEAD"]), "a.txt");
        // The index is the checkout's again: nothing staged, nothing locked.
        assert_eq!(repo.read_git(&["status", "--porcelain"]), "?? b.txt");
        repo.git(&["add", "b.txt"]);
    }

    #[test]
    fn a_hook_that_leaves_the_branch_does_not_change_which_commit_was_made() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.git(&["branch", "other"]);
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        hook(&repo, "post-commit", "git switch -q other");
        let made = commit(&repo, "x").unwrap();
        assert_eq!(made.commit, Some(repo.read_git(&["rev-parse", "main"])));
        assert_ne!(made.commit, Some(repo.read_git(&["rev-parse", "HEAD"])));
        assert!(made.note.unwrap().contains("another branch now"));

        // Taken back by the hook: git said it made one, and there is none to name.
        repo.git(&["switch", "-q", "main"]);
        repo.write("a.txt", "three\n");
        repo.git(&["add", "a.txt"]);
        hook(&repo, "post-commit", "git reset -q --soft HEAD^");
        let made = commit(&repo, "x").unwrap();
        assert_eq!(made.commit, None);
        assert!(made.note.unwrap().contains("could not tell"));
    }

    /// What a hook started can ignore the signal that ends git and the hook.
    #[test]
    fn nothing_a_hook_started_outlives_the_limit() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        hook(
            &repo,
            "pre-commit",
            "(trap '' TERM; echo > started; sleep 8; echo > outlived) >/dev/null 2>&1 & wait",
        );
        let shown = svc().staged(repo.path()).unwrap().id;
        let limit = Duration::from_secs(3);
        assert!(svc()
            .commit_staged(repo.path(), &shown, "x", limit)
            .is_err());
        assert!(repo.path().join("started").exists());
        std::thread::sleep(Duration::from_secs(7));
        assert!(!repo.path().join("outlived").exists());
    }

    /// `write-tree` writes the index, and an index that is written runs a hook.
    #[test]
    fn reading_what_is_staged_runs_no_hook_the_configuration_names() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        let mark = repo.path().join(".git/ran");
        let command = format!("touch '{}'", mark.display());
        repo.git(&["config", "hook.mark.command", &command]);
        repo.git(&["config", "hook.mark.event", "post-index-change"]);
        svc().staged(repo.path()).unwrap();
        assert!(!mark.exists());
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
    fn a_branch_named_like_the_commit_is_not_pushed_in_its_place() {
        if !have_git() {
            return;
        }
        let (repo, _bare) = with_remote();
        repo.commit_file("a.txt", "two\n", "second");
        let offer = svc().push_offer(repo.path()).unwrap();
        repo.git(&["switch", "-q", "-c", "later"]);
        repo.commit_file("a.txt", "three\n", "not shown");
        let later = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["switch", "-q", "main"]);
        repo.git(&["update-ref", &format!("refs/heads/{}", offer.head), &later]);
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_eq!(pushed.landed, Some(true), "{pushed:?}");
        assert_eq!(remote_at(&repo, "main"), offer.head);
    }

    /// A hook's own `!` is not the remote's, and a push it stops never reached one.
    #[test]
    fn a_push_with_no_answer_from_the_remote_is_not_called_rejected() {
        if !have_git() {
            return;
        }
        let (repo, _bare) = with_remote();
        repo.commit_file("a.txt", "two\n", "second");
        // It is handed the address, and prints it.
        let at = repo.read_git(&["remote", "get-url", "origin"]);
        hook(
            &repo,
            "pre-push",
            "printf '!\\tno: %s\\t[rejected]\\n' \"$2\"; exit 1",
        );
        let offer = svc().push_offer(repo.path()).unwrap();
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert!(pushed.output.contains(&format!("no: {at}")), "{pushed:?}");
        assert_eq!(pushed.landed, None, "{pushed:?}");
    }

    #[test]
    fn a_remote_pushed_to_elsewhere_is_not_described_by_what_was_fetched() {
        if !have_git() {
            return;
        }
        let (repo, _bare) = with_remote();
        let offer = svc().push_offer(repo.path()).unwrap();
        assert!(!offer.apart && offer.refused.is_some());
        let other = tempfile::tempdir().unwrap();
        let at = other.path().to_str().unwrap();
        repo.git(&["init", "--bare", at]);
        repo.git(&["remote", "set-url", "--push", "origin", at]);
        let offer = svc().push_offer(repo.path()).unwrap();
        assert!(offer.apart && offer.refused.is_none(), "{offer:?}");
        let pushed = svc().push(repo.path(), &offer, PRESS_LIMIT).unwrap();
        assert_eq!(pushed.landed, Some(true), "{pushed:?}");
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
            (
                "https://example.com/r?key=abc",
                "https://example.com/r?(hidden)",
            ),
        ] {
            assert_eq!(without_credentials(url), shown);
        }
        let urls = ["https://example.com/r?key=abc".to_string()];
        let said = without_addresses(format!("hook: {}\nTo r?key=abc", urls[0]), &urls);
        assert_eq!(said, "hook: https://example.com/r?(hidden)\nTo r?(hidden)");
        // Drawn alike, and still two.
        let other = ["https://example.com/r?key=def".to_string()];
        assert_ne!(address(&urls), address(&other));
    }

    #[test]
    fn a_name_that_ends_in_a_space_is_edited_and_not_the_one_without() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.write("note", "same\n");
        repo.commit_file("note ", "old\n", "first");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-q", "--amend", "--no-edit"]);
        repo.write("note ", "same\n");
        let files = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        assert_eq!(files[0].path, "note ");
        let id = repo.read_git(&["hash-object", "note "]);
        svc()
            .edit_lines(
                repo.path(),
                &files[0].path,
                &id,
                (1, 1),
                &["mine".to_string()],
            )
            .unwrap();
        let read = |name| std::fs::read_to_string(repo.path().join(name)).unwrap();
        assert_eq!(
            (read("note"), read("note ")),
            ("same\n".into(), "mine\n".into())
        );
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
        let edit = |id: &str, line, text: &str| {
            svc().edit_lines(repo.path(), "a.txt", id, (line, 1), &[text.to_string()])
        };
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
    fn a_run_of_lines_grows_shrinks_or_goes_and_every_line_that_stays_keeps_its_ending() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "x\n", "first");
        let at = repo.path().join("a.txt");
        let edit = |before: &str, run: (usize, usize), new: &[&str]| {
            std::fs::write(&at, before).unwrap();
            let id = repo.read_git(&["hash-object", "--no-filters", "a.txt"]);
            let new: Vec<String> = new.iter().map(|line| line.to_string()).collect();
            svc()
                .edit_lines(repo.path(), "a.txt", &id, run, &new)
                .map(|()| std::fs::read_to_string(&at).unwrap())
                .map_err(|e| (e.to_string(), std::fs::read_to_string(&at).unwrap()))
        };
        let mixed = "a\r\nb\nc\r\nd\r\n";
        for (before, run, new, after) in [
            // One put in above two that stay, whose own endings are not each other's.
            (
                mixed,
                (2, 2),
                &["new", "b", "c"][..],
                "a\r\nnew\r\nb\nc\r\nd\r\n",
            ),
            (mixed, (1, 3), &["a", "c"], "a\r\nc\r\nd\r\n"),
            (mixed, (2, 2), &["B", "C"], "a\r\nB\nC\r\nd\r\n"),
            (mixed, (2, 2), &[], "a\r\nd\r\n"),
            // Two that stay between two that do not.
            (
                "a\r\nb\nc\r\n",
                (1, 3),
                &["x", "a", "b", "C"],
                "x\r\na\r\nb\nC\r\n",
            ),
            (mixed, (2, 1), &[""], "a\r\n\nc\r\nd\r\n"),
            // No final newline: it stays so, and what is no longer last gets the file's own ending.
            ("a\r\nb", (2, 1), &["b", "c"], "a\r\nb\r\nc"),
            ("a\nb", (1, 2), &["a"], "a"),
            ("b", (1, 1), &["b", "c"], "b\nc"),
            // Lines are what is between newlines: an empty last one is not the same as none.
            ("a\nb", (2, 1), &[""], "a\n"),
            ("a\r\nb", (2, 1), &[], "a"),
            ("b", (1, 1), &[], ""),
        ] {
            assert_eq!(
                edit(before, run, new).unwrap(),
                after,
                "{before:?} {run:?} {new:?}"
            );
        }
        for (before, run, new) in [
            (mixed, (4, 2), &["x"][..]),
            (mixed, (0, 1), &["x"]),
            (mixed, (2, 0), &["x"]),
            (mixed, (2, usize::MAX), &["x"]),
            (mixed, (1, 1), &["x\ny"]),
            ("a\rb\nc\n", (1, 2), &["x"]),
        ] {
            let (_, now) = edit(before, run, new).unwrap_err();
            assert_eq!(now, before, "{run:?} {new:?}");
        }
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
            .edit_lines(
                repo.path(),
                "dir/new.txt",
                id,
                (1, 1),
                &["edited".to_string()],
            )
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
                svc()
                    .edit_lines(repo.path(), path, &id, (1, 1), &["x".to_string()])
                    .is_err(),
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
                svc()
                    .edit_lines(repo.path(), path, &id, (1, 1), &["x".to_string()])
                    .is_err(),
                "{path}"
            );
        }
    }
}
