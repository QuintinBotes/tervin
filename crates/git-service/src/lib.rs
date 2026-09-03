//! Git status, diffs, branches, and worktrees.
//!
//! Implemented over the `git` CLI rather than a linked library. That is a
//! deliberate trade: it inherits the user's own git configuration, credential
//! helpers, hooks, aliases, signing setup, and `includeIf` rules exactly, so what
//! Tervin reports always matches what the user's own `git` reports. A linked
//! library would diverge from that in ways that are hard to see and worse to
//! debug.
//!
//! Machine-readable formats (`--porcelain=v2 -z`) are used everywhere so paths
//! containing spaces, quotes, or newlines parse exactly.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod diff;
pub mod identity;
pub mod model;

pub use diff::parse_unified_diff;
pub use identity::Identity;
pub use model::{
    Branch, ChangeKind, Commit, DiffLine, DiffLineKind, DiffMode, FileDiff, FileStatus, Hunk,
    RepoStatus, StageState, Worktree,
};

use model::{change_kind_from_code, is_null_oid};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("`git` was not found on PATH")]
    GitMissing,
    #[error("not a git repository: {0}")]
    NotARepository(String),
    #[error("git {args:?} failed: {stderr}")]
    CommandFailed { args: Vec<String>, stderr: String },
    /// A path that cannot be spelled as UTF-8 cannot be handed to `git` through
    /// this crate's `&str` argument lists. Refusing is the only honest option:
    /// lossy conversion would send git a *different* path and report success for
    /// work done somewhere else.
    #[error("path is not valid UTF-8: {0}")]
    NonUtf8Path(String),
    /// `git worktree add` reported success and `git worktree list` does not show
    /// the result. Nothing in this crate can reconcile that, and inventing a
    /// `Worktree` to return would be reporting a checkout nobody has seen.
    #[error("git created a worktree on branch {branch} but did not list it")]
    WorktreeNotListed { branch: String },
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
}

/// Branch names Tervin creates for Thread worktrees all start here.
///
/// The prefix is what lets a user reading `git branch` tell which refs an agent
/// made without keeping a list of them, and delete the set with one glob. `/`
/// rather than `-` because git namespaces refs by `/`: `git branch --list
/// 'tervin/*'` is then a whole-set query rather than a substring guess, and
/// shell and git completion group the names together.
pub const THREAD_BRANCH_PREFIX: &str = "tervin/";

/// A git-legal branch name under [`THREAD_BRANCH_PREFIX`].
///
/// Thread labels are written by users and by agents, so they arrive with spaces,
/// quotes, `~`, and `..` in them — all of which `git check-ref-format` rejects,
/// and `worktree add` would fail on the name rather than on anything real.
///
/// Uniqueness is the caller's problem, not this function's: two labels can
/// sanitise to the same string, and `worktree add -b` fails with "a branch named
/// … already exists" when they do. Callers that need a branch per Thread put the
/// Thread id in `label`.
pub fn thread_branch_name(label: &str) -> String {
    // A ref component's real ceiling is the length of `.git/refs/heads/<name>` on
    // disk, so 200 characters leaves a repository several directories deep still
    // clear of a 255-byte filename limit. Nothing legible is that long anyway.
    const MAX_LABEL: usize = 200;

    // The conservative subset of what `git check-ref-format` permits. `/` is left
    // out although refs allow it: a component may not be empty, so a label with a
    // trailing or doubled slash would produce an illegal name, and the prefix
    // already supplies the one level of hierarchy wanted here.
    let mut out = String::with_capacity(label.len());
    for c in label.chars().take(MAX_LABEL) {
        // `..` is rejected anywhere in a ref name, not only at the ends, and the trim
        // below only ever sees the ends. A label reading `fix..the bug` therefore came
        // through as `tervin/fix..the-bug`, which `git worktree add -b` refuses — the
        // one sequence this function's own documentation promises to handle.
        if c == '.' && out.ends_with('.') {
            continue;
        }
        if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }

    // A component may not begin with `.` or end with `.` or `.lock`; trailing and
    // leading `-` is just noise from the collapse above. Truncation can also land
    // on a separator, which is why this runs after `take`.
    let trimmed = out.trim_matches(['-', '.']);
    if trimmed.is_empty() {
        // Every character was rejected — a CJK-only label reaches here. Failing
        // would be failing on the name rather than on the work, so the prefix
        // alone stands in and the caller's id makes it unique.
        format!("{THREAD_BRANCH_PREFIX}thread")
    } else if let Some(stem) = trimmed.strip_suffix(".lock") {
        format!("{THREAD_BRANCH_PREFIX}{stem}")
    } else {
        format!("{THREAD_BRANCH_PREFIX}{trimmed}")
    }
}

/// git argument lists in this crate are `&str`; a path has to survive that.
fn path_arg(path: &Path) -> Result<&str> {
    path.to_str()
        .ok_or_else(|| GitError::NonUtf8Path(path.display().to_string()))
}

type Result<T> = std::result::Result<T, GitError>;

/// Runs git commands against a repository.
///
/// Every method is blocking. Callers on a UI path must move these onto a
/// blocking thread — a `git status` on a cold, large repository is slow enough to
/// drop frames.
#[derive(Debug, Clone, Default)]
pub struct GitService;

impl GitService {
    pub fn new() -> Self {
        Self
    }

    /// Whether a usable `git` exists, for capability reporting.
    pub fn is_available(&self) -> bool {
        Command::new("git")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    fn run(&self, cwd: &Path, args: &[&str]) -> Result<String> {
        let output = Command::new("git")
            // Never prompt: a hung credential prompt inside a background status
            // refresh would silently wedge the panel.
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .current_dir(cwd)
            .args(args)
            .output()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    GitError::GitMissing
                } else {
                    GitError::Io(e)
                }
            })?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            if stderr.contains("not a git repository") {
                return Err(GitError::NotARepository(cwd.display().to_string()));
            }
            return Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr,
            });
        }

        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }

    /// The repository root containing `path`, if any.
    pub fn repo_root(&self, path: &Path) -> Option<PathBuf> {
        let out = self
            .run(path, &["rev-parse", "--show-toplevel"])
            .ok()?
            .trim()
            .to_string();
        if out.is_empty() {
            None
        } else {
            Some(PathBuf::from(out))
        }
    }

    /// Full repository status.
    pub fn status(&self, root: &Path) -> Result<RepoStatus> {
        let raw = self.run(
            root,
            &[
                "status",
                "--porcelain=v2",
                "--branch",
                "--untracked-files=normal",
                "-z",
            ],
        )?;

        let mut status = RepoStatus {
            root: root.display().to_string(),
            ..Default::default()
        };

        // Records are NUL-separated; a rename record is followed by a second
        // NUL-terminated field holding the original path.
        let mut records = raw.split('\0').peekable();
        while let Some(record) = records.next() {
            if record.is_empty() {
                continue;
            }

            if let Some(header) = record.strip_prefix("# ") {
                parse_branch_header(header, &mut status);
                continue;
            }

            let mut chars = record.chars();
            let tag = chars.next().unwrap_or(' ');
            let rest = chars.as_str().trim_start();

            match tag {
                '1' => {
                    if let Some(file) = parse_ordinary_entry(rest) {
                        status.files.push(file);
                    }
                }
                '2' => {
                    // Rename or copy: the original path is the next record.
                    let original = records.next().map(|s| s.to_string());
                    if let Some(mut file) = parse_ordinary_entry(rest) {
                        file.original_path = original;
                        status.files.push(file);
                    }
                }
                'u' => {
                    if let Some(path) = rest.split(' ').nth(8) {
                        status.files.push(FileStatus {
                            path: path.to_string(),
                            original_path: None,
                            stage: StageState::Conflicted,
                            index_change: Some(ChangeKind::Unmerged),
                            worktree_change: Some(ChangeKind::Unmerged),
                        });
                    }
                }
                '?' => status.files.push(FileStatus {
                    path: rest.to_string(),
                    original_path: None,
                    stage: StageState::Untracked,
                    index_change: None,
                    worktree_change: Some(ChangeKind::Untracked),
                }),
                '!' => status.files.push(FileStatus {
                    path: rest.to_string(),
                    original_path: None,
                    stage: StageState::Ignored,
                    index_change: None,
                    worktree_change: None,
                }),
                _ => {}
            }
        }

        // Dirty means tracked changes exist. Untracked files alone are not
        // "dirty" — reporting them as such makes the indicator useless in repos
        // with build output lying around.
        status.dirty = status
            .files
            .iter()
            .any(|f| !matches!(f.stage, StageState::Untracked | StageState::Ignored));

        status.operation_in_progress = self.detect_operation(root);
        Ok(status)
    }

    /// Detect a merge, rebase, cherry-pick, bisect, or revert in progress.
    ///
    /// Surfaced because a commit means something different mid-rebase, and a user
    /// must not be told "3 changed files" without that context.
    fn detect_operation(&self, root: &Path) -> Option<String> {
        let git_dir = self
            .run(root, &["rev-parse", "--absolute-git-dir"])
            .ok()
            .map(|s| PathBuf::from(s.trim()))?;

        let checks: [(&str, &str); 6] = [
            ("rebase-merge", "Rebase in progress"),
            ("rebase-apply", "Rebase in progress"),
            ("MERGE_HEAD", "Merge in progress"),
            ("CHERRY_PICK_HEAD", "Cherry-pick in progress"),
            ("REVERT_HEAD", "Revert in progress"),
            ("BISECT_LOG", "Bisect in progress"),
        ];
        checks
            .iter()
            .find(|(marker, _)| git_dir.join(marker).exists())
            .map(|(_, label)| label.to_string())
    }

    /// Diff for the requested change set.
    pub fn diff(&self, root: &Path, mode: DiffMode) -> Result<Vec<FileDiff>> {
        let mut args = vec!["diff", "--no-color", "--no-ext-diff", "--find-renames"];
        match mode {
            DiffMode::Unstaged => {}
            DiffMode::Staged => args.push("--cached"),
            DiffMode::WorkingTree => args.push("HEAD"),
        }
        // A repository with no commits has no HEAD to diff against.
        let raw = match self.run(root, &args) {
            Ok(raw) => raw,
            Err(GitError::CommandFailed { stderr, .. })
                if stderr.contains("unknown revision")
                    || stderr.contains("ambiguous argument 'HEAD'") =>
            {
                self.run(root, &["diff", "--no-color", "--no-ext-diff"])?
            }
            Err(e) => return Err(e),
        };
        Ok(parse_unified_diff(&raw))
    }

    /// Diff for one path only, which is what the review pane fetches on demand.
    pub fn diff_file(&self, root: &Path, mode: DiffMode, path: &str) -> Result<Option<FileDiff>> {
        let mut args = vec!["diff", "--no-color", "--no-ext-diff"];
        match mode {
            DiffMode::Unstaged => {}
            DiffMode::Staged => args.push("--cached"),
            DiffMode::WorkingTree => args.push("HEAD"),
        }
        args.push("--");
        args.push(path);
        let raw = self.run(root, &args)?;
        Ok(parse_unified_diff(&raw).into_iter().next())
    }

    /// Untracked files have no diff against the index, so their content is shown
    /// as an all-added diff instead of an empty one.
    pub fn diff_untracked(&self, root: &Path, path: &str) -> Result<Option<FileDiff>> {
        // `--no-index` exits 1 when the files differ, which is the normal case
        // here, so a non-zero status is not an error.
        let output = Command::new("git")
            .env("GIT_TERMINAL_PROMPT", "0")
            .current_dir(root)
            .args([
                "diff",
                "--no-color",
                "--no-ext-diff",
                "--no-index",
                "--",
                "/dev/null",
                path,
            ])
            .output()?;
        let raw = String::from_utf8_lossy(&output.stdout).to_string();
        Ok(parse_unified_diff(&raw).into_iter().next().map(|mut file| {
            // `--no-index` against `/dev/null` writes `new file mode`, which the parser
            // reads as `Added` — the word this codebase uses for a file that has been
            // staged. Untracked is what it actually is, and it is the marker the
            // inspector's changed-file footer already draws for the same path, so the
            // two lists agree by eye as well as by path.
            file.kind = ChangeKind::Untracked;
            file
        }))
    }

    /// Every untracked file in the worktree, as all-added diffs.
    ///
    /// `git diff` in any of its modes is a comparison between things git is tracking, so
    /// an untracked file is invisible to all three — which made "All uncommitted" in
    /// Review a list that did not contain files the rest of the interface was calling
    /// uncommitted. `ls-files --others` is the enumeration git offers, and it respects
    /// `.gitignore` through `--exclude-standard`, so build output does not arrive here.
    ///
    /// Bounded, because this is one subprocess per file rather than one for the set:
    /// a worktree with an unpacked archive in it would otherwise spawn thousands before
    /// the surface drew anything. Nothing is unreachable past the bound — `diff_untracked`
    /// answers for any single path, which is the route the inspector's footer takes.
    pub fn diff_untracked_all(&self, root: &Path, limit: usize) -> Result<Vec<FileDiff>> {
        // `-z` because a path may contain a newline, and `ls-files` would otherwise quote
        // it into something that is no longer the path on disk.
        let raw = self.run(root, &["ls-files", "--others", "--exclude-standard", "-z"])?;
        raw.split('\0')
            .filter(|path| !path.is_empty())
            .take(limit)
            .filter_map(|path| self.diff_untracked(root, path).transpose())
            .collect()
    }

    pub fn branches(&self, root: &Path) -> Result<Vec<Branch>> {
        let raw = self.run(
            root,
            &[
                "for-each-ref",
                "--format=%(refname:short)%09%(HEAD)%09%(upstream:short)%09%(objectname)%09%(committerdate:iso8601)%09%(contents:subject)",
                "refs/heads",
            ],
        )?;

        Ok(raw
            .lines()
            .filter_map(|line| {
                let mut f = line.split('\t');
                let name = f.next()?.to_string();
                let is_head = f.next().unwrap_or("") == "*";
                let upstream = f.next().unwrap_or("");
                let sha = f.next().unwrap_or("");
                let date = f.next().unwrap_or("");
                let subject = f.next().unwrap_or("");
                Some(Branch {
                    name,
                    is_head,
                    upstream: none_if_empty(upstream),
                    last_commit_sha: none_if_empty(sha),
                    last_commit_subject: none_if_empty(subject),
                    last_commit_date: none_if_empty(date),
                })
            })
            .collect())
    }

    pub fn worktrees(&self, root: &Path) -> Result<Vec<Worktree>> {
        let raw = self.run(root, &["worktree", "list", "--porcelain"])?;
        let current = self.repo_root(root).map(|p| p.display().to_string());

        let mut out = Vec::new();
        let mut path: Option<String> = None;
        let mut head: Option<String> = None;
        let mut branch: Option<String> = None;
        let mut locked = false;

        fn flush(
            current: &Option<String>,
            path: &mut Option<String>,
            head: &mut Option<String>,
            branch: &mut Option<String>,
            locked: &mut bool,
            out: &mut Vec<Worktree>,
        ) {
            if let Some(p) = path.take() {
                let is_current = current.as_deref() == Some(p.as_str());
                // An all-zero id is git saying the branch has no commit, not a
                // commit whose id happens to be zeros. Reporting it as a sha
                // would put a checkout's worth of confidence behind an empty
                // directory.
                let raw_head = head.take();
                let unborn = raw_head.as_deref().is_some_and(is_null_oid);
                out.push(Worktree {
                    path: p,
                    branch: branch.take(),
                    head_sha: raw_head.filter(|_| !unborn),
                    is_current,
                    locked: *locked,
                    unborn,
                });
            }
            *locked = false;
        }

        for line in raw.lines() {
            if let Some(rest) = line.strip_prefix("worktree ") {
                flush(
                    &current,
                    &mut path,
                    &mut head,
                    &mut branch,
                    &mut locked,
                    &mut out,
                );
                path = Some(rest.to_string());
            } else if let Some(rest) = line.strip_prefix("HEAD ") {
                head = Some(rest.to_string());
            } else if let Some(rest) = line.strip_prefix("branch ") {
                branch = Some(rest.trim_start_matches("refs/heads/").to_string());
            } else if line.starts_with("locked") {
                locked = true;
            }
        }
        flush(
            &current,
            &mut path,
            &mut head,
            &mut branch,
            &mut locked,
            &mut out,
        );
        Ok(out)
    }

    /// Create a worktree at `path`, checked out on a new branch.
    ///
    /// Returns the worktree as `git worktree list` then describes it, not as it
    /// was asked for, because those differ in a case that matters: in a
    /// repository with no commits `git worktree add -b` does not fail. git prints
    /// "No possible source branch, inferring '--orphan'" and succeeds, leaving an
    /// empty directory on an unborn branch that holds none of the project. The
    /// returned worktree carries `unborn` for exactly that, so a caller about to
    /// hand the directory to an agent can say what it is instead of presenting an
    /// empty checkout as a copy of the repository.
    ///
    /// The new worktree is checked out at HEAD, so it does not carry `root`'s
    /// uncommitted changes. That is the isolation property, and it is also the
    /// surprise: work in progress in the main tree is not there.
    ///
    /// `path` may be absent or an existing empty directory; git refuses one with
    /// anything in it ("already exists"). `branch` must not exist ("a branch named
    /// … already exists"). Both refusals are returned verbatim.
    pub fn add_worktree(&self, root: &Path, path: &Path, branch: &str) -> Result<Worktree> {
        self.run(root, &["worktree", "add", "-b", branch, path_arg(path)?])?;

        // Located by branch rather than by path: git reports the path it resolved,
        // and on macOS a caller's `/var/…` comes back as `/private/var/…`. The
        // branch was just created by `-b`, so it names exactly one worktree.
        self.worktrees(root)?
            .into_iter()
            .find(|w| w.branch.as_deref() == Some(branch))
            .ok_or_else(|| GitError::WorktreeNotListed {
                branch: branch.to_string(),
            })
    }

    /// Remove a worktree and delete its directory.
    ///
    /// `force` is a parameter and is never defaulted true. Without it git refuses
    /// a worktree that "contains modified or untracked files", and that refusal is
    /// the only thing between a Thread ending and an agent's uncommitted work
    /// being deleted. The message comes back as `CommandFailed` so the caller can
    /// show git's own words rather than a paraphrase of them.
    ///
    /// Removing a worktree does not delete its branch; see [`Self::delete_branch`].
    pub fn remove_worktree(&self, root: &Path, path: &Path, force: bool) -> Result<()> {
        let mut args = vec!["worktree", "remove"];
        if force {
            args.push("--force");
        }
        args.push(path_arg(path)?);
        self.run(root, &args)?;
        Ok(())
    }

    /// Delete a branch, keeping commits that exist nowhere else.
    ///
    /// `git branch -d`, never `-D`. git refuses a branch whose commits are not
    /// merged anywhere ("the branch 'x' is not fully merged") and refuses one that
    /// a worktree still has checked out, and both refusals are returned. There is
    /// deliberately no force variant: discarding unmerged commits is a decision
    /// with a consequence the user can see, and it belongs with the code that
    /// makes that decision rather than behind a `bool` here.
    pub fn delete_branch(&self, root: &Path, name: &str) -> Result<()> {
        self.run(root, &["branch", "-d", name])?;
        Ok(())
    }

    /// Recent commits. `tervin_marker` identifies commits Tervin made itself, so
    /// external and agent-created commits can be shown as such.
    pub fn log(
        &self,
        root: &Path,
        limit: usize,
        tervin_marker: Option<&str>,
    ) -> Result<Vec<Commit>> {
        let raw = self.run(
            root,
            &[
                "log",
                &format!("-{limit}"),
                "--format=%H%x09%h%x09%an%x09%ae%x09%aI%x09%s%x09%b%x1e",
            ],
        )?;

        Ok(raw
            .split('\u{1e}')
            .filter(|r| !r.trim().is_empty())
            .filter_map(|record| {
                let mut f = record.trim_start_matches('\n').split('\t');
                let sha = f.next()?.to_string();
                let short_sha = f.next()?.to_string();
                let author_name = f.next().unwrap_or("").to_string();
                let author_email = f.next().unwrap_or("").to_string();
                let date = f.next().unwrap_or("").to_string();
                let subject = f.next().unwrap_or("").to_string();
                let body = f.next().unwrap_or("");
                let external = match tervin_marker {
                    Some(marker) => !body.contains(marker) && !subject.contains(marker),
                    None => false,
                };
                Some(Commit {
                    sha,
                    short_sha,
                    subject,
                    author_name,
                    author_email,
                    date,
                    external,
                })
            })
            .collect())
    }

    pub fn stage(&self, root: &Path, paths: &[String]) -> Result<()> {
        let mut args = vec!["add", "--"];
        args.extend(paths.iter().map(|s| s.as_str()));
        self.run(root, &args)?;
        Ok(())
    }

    pub fn unstage(&self, root: &Path, paths: &[String]) -> Result<()> {
        let mut args = vec!["restore", "--staged", "--"];
        args.extend(paths.iter().map(|s| s.as_str()));
        self.run(root, &args)?;
        Ok(())
    }

    /// Apply a patch, used for hunk-level staging and reverting.
    ///
    /// Applying always goes through `git apply` so its safety checks and
    /// whitespace handling apply, rather than Tervin editing files itself.
    pub fn apply_patch(&self, root: &Path, patch: &str, reverse: bool, cached: bool) -> Result<()> {
        use std::io::Write as _;
        use std::process::Stdio;

        let mut args: Vec<&str> = vec!["apply"];
        if reverse {
            args.push("--reverse");
        }
        if cached {
            args.push("--cached");
        }

        let mut child = Command::new("git")
            .env("GIT_TERMINAL_PROMPT", "0")
            .current_dir(root)
            .args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    GitError::GitMissing
                } else {
                    GitError::Io(e)
                }
            })?;

        // `.stdin(Stdio::piped())` is set on the builder above, and `spawn` fills
        // `child.stdin` in exactly that case. Nothing has taken it since: `child` is
        // the previous statement's local and has not left this function.
        #[allow(
            clippy::expect_used,
            reason = "`.stdin(Stdio::piped())` is on this builder"
        )]
        let stdin = child.stdin.as_mut().expect("stdin was piped");
        stdin.write_all(patch.as_bytes())?;

        let output = child.wait_with_output()?;
        if !output.status.success() {
            return Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
            });
        }
        Ok(())
    }

    /// Detect a browser URL for the repository's remote, for pull-request links.
    pub fn remote_web_url(&self, root: &Path) -> Option<String> {
        let raw = self.run(root, &["remote", "get-url", "origin"]).ok()?;
        normalise_remote_url(raw.trim())
    }
}

fn none_if_empty(s: &str) -> Option<String> {
    if s.trim().is_empty() {
        None
    } else {
        Some(s.trim().to_string())
    }
}

/// `# branch.oid …`, `# branch.head …`, `# branch.upstream …`, `# branch.ab …`
fn parse_branch_header(header: &str, status: &mut RepoStatus) {
    if let Some(rest) = header.strip_prefix("branch.oid ") {
        if rest != "(initial)" {
            status.head_sha = Some(rest.trim().to_string());
        }
    } else if let Some(rest) = header.strip_prefix("branch.head ") {
        let name = rest.trim();
        if name == "(detached)" {
            status.detached = true;
        } else {
            status.branch = Some(name.to_string());
        }
    } else if let Some(rest) = header.strip_prefix("branch.upstream ") {
        status.upstream = none_if_empty(rest);
    } else if let Some(rest) = header.strip_prefix("branch.ab ") {
        for token in rest.split_whitespace() {
            if let Some(v) = token.strip_prefix('+') {
                status.ahead = v.parse().unwrap_or(0);
            } else if let Some(v) = token.strip_prefix('-') {
                status.behind = v.parse().unwrap_or(0);
            }
        }
    }
}

/// Porcelain v2 ordinary/rename entry:
/// `<XY> <sub> <mH> <mI> <mW> <hH> <hI> [<X><score> ]<path>`
fn parse_ordinary_entry(rest: &str) -> Option<FileStatus> {
    let mut fields = rest.split(' ');
    let xy = fields.next()?;
    let x = xy.chars().next()?;
    let y = xy.chars().nth(1)?;

    // Skip <sub> <mH> <mI> <mW> <hH> <hI>.
    for _ in 0..6 {
        fields.next()?;
    }

    let remainder: Vec<&str> = fields.collect();
    let mut remainder = remainder.join(" ");

    // Rename and copy entries carry a score field such as `R100` before the path.
    if remainder.starts_with('R') || remainder.starts_with('C') {
        if let Some((score, path)) = remainder.split_once(' ') {
            if score.len() > 1 && score[1..].chars().all(|c| c.is_ascii_digit()) {
                remainder = path.to_string();
            }
        }
    }

    if remainder.is_empty() {
        return None;
    }

    // '.' means no change on that side.
    let index_change = (x != '.').then(|| change_kind_from_code(x));
    let worktree_change = (y != '.').then(|| change_kind_from_code(y));

    let stage = match (x != '.', y != '.') {
        (true, true) => StageState::Both,
        (true, false) => StageState::Staged,
        _ => StageState::Unstaged,
    };

    Some(FileStatus {
        path: remainder,
        original_path: None,
        stage,
        index_change,
        worktree_change,
    })
}

/// Turn an SSH or git remote into a browsable https URL.
fn normalise_remote_url(url: &str) -> Option<String> {
    let url = url.trim().trim_end_matches(".git");
    if url.is_empty() {
        return None;
    }
    if let Some(rest) = url.strip_prefix("git@") {
        // git@github.com:owner/repo
        let rest = rest.replacen(':', "/", 1);
        return Some(format!("https://{rest}"));
    }
    if let Some(rest) = url.strip_prefix("ssh://git@") {
        return Some(format!("https://{rest}"));
    }
    if url.starts_with("https://") || url.starts_with("http://") {
        return Some(url.to_string());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A throwaway repository with a deterministic identity, so tests never
    /// depend on the developer's own git configuration.
    struct TempRepo {
        dir: tempfile::TempDir,
    }

    impl TempRepo {
        fn new() -> Self {
            let repo = Self {
                dir: tempfile::tempdir().unwrap(),
            };
            repo.git(&["init", "--initial-branch=main"]);
            repo.git(&["config", "user.email", "test@tervin.local"]);
            repo.git(&["config", "user.name", "Tervin Test"]);
            repo.git(&["config", "commit.gpgsign", "false"]);
            repo
        }

        fn path(&self) -> &Path {
            self.dir.path()
        }

        fn write(&self, name: &str, content: &str) {
            let p = self.path().join(name);
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).unwrap();
            }
            std::fs::write(p, content).unwrap();
        }

        fn git(&self, args: &[&str]) {
            let out = Command::new("git")
                .current_dir(self.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }

        /// Run a command that is expected to fail, such as a conflicting merge.
        fn git_allow_failure(&self, args: &[&str]) {
            let _ = Command::new("git")
                .current_dir(self.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap();
        }

        fn commit_file(&self, name: &str, content: &str, message: &str) {
            self.write(name, content);
            self.git(&["add", "."]);
            self.git(&["commit", "-m", message]);
        }
    }

    fn svc() -> GitService {
        GitService::new()
    }

    #[test]
    fn reports_branch_and_clean_state() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");

        let status = svc().status(repo.path()).unwrap();
        assert_eq!(status.branch.as_deref(), Some("main"));
        assert!(!status.dirty);
        assert!(status.files.is_empty());
        assert!(status.head_sha.is_some());
    }

    #[test]
    fn distinguishes_staged_from_unstaged_changes() {
        let repo = TempRepo::new();
        repo.write("a.txt", "one\n");
        repo.write("b.txt", "one\n");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "initial"]);

        repo.write("a.txt", "staged\n");
        repo.git(&["add", "a.txt"]);
        repo.write("b.txt", "unstaged\n");

        let status = svc().status(repo.path()).unwrap();
        assert!(status.dirty);
        assert_eq!(status.staged_count(), 1);
        assert_eq!(status.unstaged_count(), 1);
    }

    #[test]
    fn untracked_files_alone_do_not_mark_the_repo_dirty() {
        // Build output lying around must not make the dirty indicator useless.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.write("scratch.log", "noise\n");

        let status = svc().status(repo.path()).unwrap();
        assert!(!status.dirty, "untracked files should not count as dirty");
        assert!(status
            .files
            .iter()
            .any(|f| f.stage == StageState::Untracked && f.path == "scratch.log"));
    }

    #[test]
    fn an_untracked_file_has_a_diff_of_its_own_contents() {
        // `git diff` in every mode compares things git is tracking, so without this an
        // untracked file is in the changed-file list the inspector draws and in none of
        // the diffs Review can show — and clicking it opened some other file.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.write("newfile.rs", "x\ny\n");

        assert!(
            svc()
                .diff(repo.path(), DiffMode::WorkingTree)
                .unwrap()
                .is_empty(),
            "git diff itself is expected to be blind to it; that is what this covers"
        );

        let diff = svc()
            .diff_untracked(repo.path(), "newfile.rs")
            .unwrap()
            .expect("an untracked file produced no diff");
        assert_eq!(diff.path, "newfile.rs");
        // Untracked, not `Added`: `Added` is this codebase's word for a staged file, and
        // this one is neither staged nor committed. It is also the marker the inspector's
        // footer draws for the same path.
        assert_eq!(diff.kind, ChangeKind::Untracked);
        assert_eq!(diff.added_lines, 2);
        assert_eq!(diff.removed_lines, 0);
    }

    #[test]
    fn every_untracked_file_is_listed_and_ignored_ones_are_not() {
        let repo = TempRepo::new();
        repo.commit_file(".gitignore", "build/\n", "initial");
        repo.write("newfile.rs", "x\n");
        repo.write("sub/deep/other.rs", "z\n");
        repo.write("build/artifact.o", "binary-ish\n");

        let diffs = svc().diff_untracked_all(repo.path(), 200).unwrap();
        let paths: Vec<&str> = diffs.iter().map(|d| d.path.as_str()).collect();
        // Nested files individually, because `git status` reports a wholly-untracked
        // directory as one entry and Review needs the files inside it.
        assert_eq!(paths, vec!["newfile.rs", "sub/deep/other.rs"]);
        assert!(
            !paths.contains(&"build/artifact.o"),
            "an ignored file reached Review: {paths:?}"
        );
    }

    #[test]
    fn the_untracked_bound_stops_the_listing_and_leaves_the_files_reachable() {
        // The bound is on subprocess spawns, so what matters is that stopping early does
        // not make a file unreachable: asking for one path still answers.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        for i in 0..4 {
            repo.write(&format!("f{i}.txt"), "x\n");
        }

        let diffs = svc().diff_untracked_all(repo.path(), 2).unwrap();
        assert_eq!(diffs.len(), 2);
        assert!(
            svc()
                .diff_untracked(repo.path(), "f3.txt")
                .unwrap()
                .is_some(),
            "a file past the bound could not be fetched on its own"
        );
    }

    #[test]
    fn handles_paths_with_spaces() {
        // The reason for `-z`: a naive split would break this path in two.
        let repo = TempRepo::new();
        repo.commit_file("my dir/a file.txt", "one\n", "initial");
        repo.write("my dir/a file.txt", "two\n");

        let status = svc().status(repo.path()).unwrap();
        assert!(
            status.files.iter().any(|f| f.path == "my dir/a file.txt"),
            "got {:?}",
            status.files.iter().map(|f| &f.path).collect::<Vec<_>>()
        );
    }

    #[test]
    fn produces_diffs_with_hunks() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\nthree\n", "initial");
        repo.write("a.txt", "one\nTWO\nthree\n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged).unwrap();
        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].path, "a.txt");
        assert_eq!(diffs[0].added_lines, 1);
        assert_eq!(diffs[0].removed_lines, 1);
        assert_eq!(diffs[0].hunks.len(), 1);
    }

    #[test]
    fn diffs_a_repository_with_no_commits() {
        // `HEAD` does not resolve before the first commit; this must not error.
        let repo = TempRepo::new();
        repo.write("a.txt", "one\n");
        repo.git(&["add", "."]);

        let diffs = svc().diff(repo.path(), DiffMode::WorkingTree);
        assert!(diffs.is_ok(), "unborn HEAD should not error: {diffs:?}");
    }

    #[test]
    fn detects_renames() {
        let repo = TempRepo::new();
        let content = "content long enough for rename detection\n".repeat(5);
        repo.commit_file("old.txt", &content, "initial");
        repo.git(&["mv", "old.txt", "new.txt"]);

        let status = svc().status(repo.path()).unwrap();
        let renamed = status
            .files
            .iter()
            .find(|f| f.path == "new.txt")
            .expect("rename not reported");
        assert_eq!(renamed.original_path.as_deref(), Some("old.txt"));
    }

    #[test]
    fn applies_a_single_hunk_patch() {
        // The hunk-level accept path, end to end through real git.
        let repo = TempRepo::new();
        let original: String = (1..=20).map(|i| format!("line {i}\n")).collect();
        repo.commit_file("a.txt", &original, "initial");

        let mut edited: Vec<String> = original.lines().map(|l| format!("{l}\n")).collect();
        edited[1] = "CHANGED 2\n".to_string();
        edited[17] = "CHANGED 18\n".to_string();
        repo.write("a.txt", &edited.concat());

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged).unwrap();
        let file = &diffs[0];
        assert_eq!(file.hunks.len(), 2, "expected two separate hunks");

        // Stage only the second hunk.
        let patch = file.patch_for_hunks(&[1]).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        let staged = svc().diff(repo.path(), DiffMode::Staged).unwrap();
        let staged_added: Vec<String> = staged[0]
            .hunks
            .iter()
            .flat_map(|h| h.lines.iter())
            .filter(|l| l.kind == DiffLineKind::Added)
            .map(|l| l.content.clone())
            .collect();
        assert_eq!(staged_added, vec!["CHANGED 18".to_string()]);
    }

    #[test]
    fn lists_branches_and_marks_head() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.git(&["branch", "feature/x"]);

        let branches = svc().branches(repo.path()).unwrap();
        assert_eq!(branches.len(), 2);
        let head = branches.iter().find(|b| b.is_head).unwrap();
        assert_eq!(head.name, "main");
        assert!(branches.iter().any(|b| b.name == "feature/x"));
    }

    #[test]
    fn lists_the_main_worktree() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");

        let worktrees = svc().worktrees(repo.path()).unwrap();
        assert_eq!(worktrees.len(), 1);
        assert_eq!(worktrees[0].branch.as_deref(), Some("main"));
        assert!(!worktrees[0].unborn);
    }

    /// Worktrees are created beside the repository, never inside it: one added
    /// under the repo's own directory turns up as untracked noise in status.
    fn scratch() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    fn git_in(dir: &Path, args: &[&str]) {
        let out = Command::new("git")
            .current_dir(dir)
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?} in {} failed: {}",
            dir.display(),
            String::from_utf8_lossy(&out.stderr)
        );
    }

    #[test]
    fn a_new_worktree_is_listed_on_its_own_branch() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");

        let created = svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        assert_eq!(created.branch.as_deref(), Some("tervin/thread-1"));
        assert!(!created.is_current, "the new worktree is not where we are");
        assert!(!created.unborn, "a repository with a commit is not unborn");
        assert!(created.head_sha.is_some());

        let listed = svc().worktrees(repo.path()).unwrap();
        assert_eq!(listed.len(), 2, "got {listed:?}");
        assert!(listed
            .iter()
            .any(|w| w.branch.as_deref() == Some("tervin/thread-1")));
        assert!(
            path.join("a.txt").exists(),
            "the project was not checked out"
        );
    }

    #[test]
    fn a_new_worktree_does_not_carry_the_main_trees_uncommitted_changes() {
        // The isolation property two Threads depend on, and the surprise that
        // comes with it: a worktree starts at HEAD, so work in progress in the
        // main tree is not in it.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "committed\n", "initial");
        repo.write("a.txt", "uncommitted edit\n");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");

        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();

        assert_eq!(
            std::fs::read_to_string(path.join("a.txt")).unwrap(),
            "committed\n",
            "the main tree's uncommitted edit leaked into the new worktree"
        );
        assert!(
            svc().status(repo.path()).unwrap().dirty,
            "and the main tree still has it"
        );
    }

    #[test]
    fn a_dirty_worktree_is_not_removed_without_force() {
        // 16.2's cleanup policy is built on top of this refusal rather than
        // around it: an agent's uncommitted work is not deleted by a Thread
        // simply ending.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");
        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        std::fs::write(path.join("a.txt"), "agent's unsaved work\n").unwrap();

        let err = svc()
            .remove_worktree(repo.path(), &path, false)
            .expect_err("a dirty worktree was removed without force");
        let GitError::CommandFailed { stderr, .. } = &err else {
            panic!("expected git's own refusal, got {err:?}");
        };
        assert!(
            stderr.contains("contains modified or untracked files"),
            "git's own message must reach the caller, got {stderr:?}"
        );

        assert!(path.join("a.txt").exists(), "the work was deleted anyway");
        assert_eq!(svc().worktrees(repo.path()).unwrap().len(), 2);
    }

    #[test]
    fn forcing_removal_deletes_a_dirty_worktree() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");
        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        std::fs::write(path.join("untracked.log"), "noise\n").unwrap();

        svc().remove_worktree(repo.path(), &path, true).unwrap();

        assert!(!path.exists(), "the directory survived a forced removal");
        let listed = svc().worktrees(repo.path()).unwrap();
        assert_eq!(listed.len(), 1, "got {listed:?}");
    }

    #[test]
    fn a_worktree_created_before_the_first_commit_is_reported_as_unborn() {
        // `worktree add -b` does not fail here. git infers `--orphan` and hands
        // back an empty directory, which must not be presented as a checkout of
        // the project.
        let repo = TempRepo::new();
        repo.write("a.txt", "never committed\n");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");

        let created = svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();

        assert!(
            created.unborn,
            "an orphan worktree was presented as a normal one: {created:?}"
        );
        assert_eq!(
            created.head_sha, None,
            "git's all-zero id must not be reported as a commit"
        );
        assert!(
            !path.join("a.txt").exists(),
            "the checkout is empty; this test exists because that is not obvious"
        );

        // The main worktree of a repository with no commits is unborn too, and
        // listing says so rather than reporting forty zeros as a sha.
        let main = svc()
            .worktrees(repo.path())
            .unwrap()
            .into_iter()
            .find(|w| w.branch.as_deref() == Some("main"))
            .expect("main worktree not listed");
        assert!(main.unborn);
        assert_eq!(main.head_sha, None);
    }

    #[test]
    fn deleting_a_branch_with_unmerged_commits_is_refused() {
        // The end of a Thread: remove the worktree, then try to delete its
        // branch. Commits that exist nowhere else keep the branch alive.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");
        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        std::fs::write(path.join("a.txt"), "agent's committed work\n").unwrap();
        git_in(&path, &["commit", "-am", "work from the thread"]);

        svc().remove_worktree(repo.path(), &path, false).unwrap();

        let err = svc()
            .delete_branch(repo.path(), "tervin/thread-1")
            .expect_err("a branch holding the only copy of a commit was deleted");
        let GitError::CommandFailed { stderr, .. } = &err else {
            panic!("expected git's own refusal, got {err:?}");
        };
        assert!(
            stderr.contains("not fully merged"),
            "git's own message must reach the caller, got {stderr:?}"
        );
        assert!(svc()
            .branches(repo.path())
            .unwrap()
            .iter()
            .any(|b| b.name == "tervin/thread-1"));
    }

    #[test]
    fn a_merged_thread_branch_is_deleted() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");
        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        svc().remove_worktree(repo.path(), &path, false).unwrap();

        svc().delete_branch(repo.path(), "tervin/thread-1").unwrap();

        assert!(!svc()
            .branches(repo.path())
            .unwrap()
            .iter()
            .any(|b| b.name == "tervin/thread-1"));
    }

    #[test]
    fn a_thread_branch_name_is_one_git_will_accept() {
        // Checked by git itself, because the rules for a ref name are git's and
        // a hand-written approximation of them is what would drift.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");

        for label in [
            "Fix the parser bug",
            "  spaces  everywhere  ",
            "feature/nested~weird^chars:here",
            "trailing.dot.",
            "..leading",
            // Interior, which is the case the ends-trim cannot reach. A label like this
            // is what an agent writes when it names a range or elides a phrase.
            "fix..the bug",
            "a...b",
            "index.lock",
            "日本語だけ",
            "",
        ] {
            let name = thread_branch_name(label);
            assert!(
                name.starts_with(THREAD_BRANCH_PREFIX),
                "{label:?} produced {name:?}"
            );
            git_in(
                repo.path(),
                &["check-ref-format", &format!("refs/heads/{name}")],
            );
        }

        assert_eq!(
            thread_branch_name("Fix the parser bug"),
            "tervin/Fix-the-parser-bug"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_worktree_path_that_is_not_utf8_is_refused_rather_than_mangled() {
        // Lossy conversion would hand git a different path and then report
        // success for a worktree created somewhere else.
        use std::os::unix::ffi::OsStrExt as _;
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let bad = PathBuf::from(std::ffi::OsStr::from_bytes(b"/tmp/tervin-\xff-wt"));

        let err = svc()
            .add_worktree(repo.path(), &bad, "tervin/thread-1")
            .expect_err("a non-UTF-8 path was accepted");
        assert!(matches!(err, GitError::NonUtf8Path(_)), "got {err:?}");
        assert!(
            svc().branches(repo.path()).unwrap().len() == 1,
            "the branch was created before the path was checked"
        );
    }

    #[test]
    fn flags_commits_not_made_through_tervin() {
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "outside commit");

        let log = svc().log(repo.path(), 5, Some("Tervin-Session:")).unwrap();
        assert_eq!(log.len(), 1);
        assert!(
            log[0].external,
            "a commit without the marker must be shown as external"
        );
        assert_eq!(log[0].subject, "outside commit");
    }

    #[test]
    fn reports_a_merge_in_progress_with_conflicts() {
        // A commit means something different mid-merge, so the state must surface.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.git(&["checkout", "-b", "other"]);
        repo.write("a.txt", "other\n");
        repo.git(&["commit", "-am", "other change"]);
        repo.git(&["checkout", "main"]);
        repo.write("a.txt", "main\n");
        repo.git(&["commit", "-am", "main change"]);
        repo.git_allow_failure(&["merge", "other"]);

        let status = svc().status(repo.path()).unwrap();
        assert_eq!(
            status.operation_in_progress.as_deref(),
            Some("Merge in progress")
        );
        assert!(status.conflicted_count() > 0, "expected a conflicted file");
    }

    #[test]
    fn returns_none_outside_a_repository() {
        let dir = tempfile::tempdir().unwrap();
        assert!(svc().repo_root(dir.path()).is_none());
    }

    #[test]
    fn normalises_remote_urls_for_browsing() {
        assert_eq!(
            normalise_remote_url("git@github.com:owner/repo.git").as_deref(),
            Some("https://github.com/owner/repo")
        );
        assert_eq!(
            normalise_remote_url("https://gitlab.com/owner/repo.git").as_deref(),
            Some("https://gitlab.com/owner/repo")
        );
        assert_eq!(normalise_remote_url("").as_deref(), None);
    }
}
