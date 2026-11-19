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

pub mod conflict;
pub mod diff;
pub mod identity;
pub mod model;

pub use conflict::{Choice, ConflictBlock};
pub use diff::parse_unified_diff;
pub use identity::Identity;
pub use model::{
    BlameGroup, Branch, ChangeKind, Commit, ConflictedFile, DiffLine, DiffLineKind, DiffMode,
    FileDiff, FileStatus, GraphCommit, Hunk, RebasePlan, RebaseRow, RebaseVerb, RepoStatus,
    StageState, Stash, Worktree,
};

use model::{change_kind_from_code, is_null_oid};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("`git` was not found on PATH")]
    GitMissing,
    #[error("not a git repository: {0}")]
    NotARepository(String),
    #[error("git {args:?} failed: {stderr}{stdout}")]
    CommandFailed {
        args: Vec<String>,
        stderr: String,
        /// Write commands can explain a failure on stdout, notably a conflicted
        /// merge. Kept separately so stderr stays git's own text.
        stdout: String,
    },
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

/// A remote-free repository is an ordinary launch, with nothing to fetch.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fetched {
    Fetched,
    Skipped { reason: String },
}

/// Attribution that remains meaningful when the commit is read in a clone.
///
/// The task key is scoped by that repository; the Spec is its versioned file's
/// slug, never the local database id. A directly filed Task may have no Spec.
/// `runtime_id` is the runtime's configured id, not a vendor or display name.
/// Callers supply single-line metadata from the Task they approved.
#[derive(Debug, Clone, Copy)]
pub struct SquashMessage<'a> {
    pub task_key: &'a str,
    pub task_title: &'a str,
    pub spec_slug: Option<&'a str>,
    pub runtime_id: &'a str,
}

/// The commit git wrote, read back after a successful squash and commit.
/// This is a git result, not a member of the board's TaskStatus vocabulary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Merged {
    pub commit_sha: String,
}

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

    // Read callers only consume successful stdout. Keep that contract here;
    // launch writes use `run_write` because a merge reports conflicts on stdout
    // even when it fails, and must not inherit this runner's lock suppression.
    fn run(&self, cwd: &Path, args: &[&str]) -> Result<String> {
        self.run_env(cwd, args, &[])
    }

    fn run_env(&self, cwd: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<String> {
        let output = git_command()
            // Never prompt: a hung credential prompt inside a background status
            // refresh would silently wedge the panel.
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .envs(env.iter().copied())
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
                stdout: String::new(),
            });
        }

        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }

    /// Unlike `run`, writes retain both streams and the exit status: git merge
    /// reports conflicts on stdout with an empty stderr. There is no optional
    /// lock suppression here because these commands are supposed to write.
    fn run_write(&self, cwd: &Path, args: &[&str]) -> Result<Output> {
        self.run_write_env(cwd, args, &[])
    }

    fn run_write_env(&self, cwd: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<Output> {
        git_command()
            // Credential prompts must fail instead of wedging a background launch.
            .env("GIT_TERMINAL_PROMPT", "0")
            .envs(env.iter().copied())
            .current_dir(cwd)
            .args(args)
            .output()
            .map_err(|e| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    GitError::GitMissing
                } else {
                    GitError::Io(e)
                }
            })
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
                    // `<XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>`: the path is the
                    // tenth field and the rest of the record, spaces included.
                    if let Some(path) = rest.splitn(10, ' ').nth(9) {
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
        self.operation(root).map(|(_, label)| label.to_string())
    }

    /// The operation in progress as git's own command name and the label status shows.
    fn operation(&self, root: &Path) -> Option<(&'static str, &'static str)> {
        let git_dir = self
            .run(root, &["rev-parse", "--absolute-git-dir"])
            .ok()
            .map(|s| PathBuf::from(s.trim()))?;

        const CHECKS: [(&str, &str, &str); 6] = [
            ("rebase-merge", "rebase", "Rebase in progress"),
            ("rebase-apply", "rebase", "Rebase in progress"),
            ("MERGE_HEAD", "merge", "Merge in progress"),
            ("CHERRY_PICK_HEAD", "cherry-pick", "Cherry-pick in progress"),
            ("REVERT_HEAD", "revert", "Revert in progress"),
            ("BISECT_LOG", "bisect", "Bisect in progress"),
        ];
        CHECKS
            .iter()
            .find(|(marker, _, _)| git_dir.join(marker).exists())
            .map(|(_, command, label)| (*command, *label))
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
        let output = git_command()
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

    /// The full upstream ref, so a tag or local branch with the same short name
    /// cannot redirect a launch. The caller has already selected a listed branch.
    pub fn upstream_ref(&self, root: &Path, branch: &str) -> Result<Option<String>> {
        let reference = format!("refs/heads/{branch}");
        let answer = self.run(
            root,
            &["for-each-ref", "--format=%(upstream)", "--", &reference],
        )?;
        Ok(none_if_empty(answer.trim()))
    }

    /// Resolve a ref after fetch, retaining git's full commit id rather than a
    /// display abbreviation. `--end-of-options` keeps an editable base a value.
    pub fn resolve_commit(&self, root: &Path, reference: &str) -> Result<String> {
        self.run(
            root,
            &[
                "rev-parse",
                "--verify",
                "--end-of-options",
                &format!("{reference}^{{commit}}"),
            ],
        )
        .map(|sha| sha.trim().to_string())
    }

    /// The tree a ref's commit points at. Two commits holding the same content name one
    /// tree, which a commit id never does; `resolve_commit` cannot answer this because it
    /// peels to `^{commit}`.
    pub fn resolve_tree(&self, root: &Path, reference: &str) -> Result<String> {
        self.run(
            root,
            &[
                "rev-parse",
                "--verify",
                "--end-of-options",
                &format!("{reference}^{{tree}}"),
            ],
        )
        .map(|sha| sha.trim().to_string())
    }

    pub fn branches(&self, root: &Path) -> Result<Vec<Branch>> {
        let raw = self.run(
            root,
            &[
                "for-each-ref",
                "--format=%(refname:strip=2)%09%(HEAD)%09%(upstream:short)%09%(objectname)%09%(committerdate:iso8601)%09%(contents:subject)",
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

    /// Create a new branch and worktree from the named base's current tip.
    ///
    /// An explicit base must resolve to a commit: an unborn or missing base is
    /// git's refusal, unlike `add_worktree`'s inferred orphan at an unborn HEAD.
    /// The result is re-read from git so the caller gets the observed checkout.
    pub fn add_worktree_from(
        &self,
        root: &Path,
        path: &Path,
        branch: &str,
        base: &str,
    ) -> Result<Worktree> {
        let args = ["worktree", "add", "-b", branch, "--", path_arg(path)?, base];
        check_write(&args, self.run_write(root, &args)?)?;

        // git resolves symlinks in paths, including macOS's /var. The new branch
        // identifies the listing regardless of how the caller spelled its path.
        self.worktrees(root)?
            .into_iter()
            .find(|w| w.branch.as_deref() == Some(branch))
            .ok_or_else(|| GitError::WorktreeNotListed {
                branch: branch.to_string(),
            })
    }

    /// Fetch configured remotes, or explain that the repository has none.
    ///
    /// `--all` honours git's fetch configuration, including remote skip settings;
    /// it does not require a remote called `origin` and never pulls into HEAD.
    /// This blocks without a timeout. Terminal credential prompts are disabled,
    /// but a transport or credential helper can still hang; callers must keep it
    /// off the UI thread, as with the rest of this service.
    pub fn fetch_if_remote(&self, root: &Path) -> Result<Fetched> {
        if self.run(root, &["remote"])?.trim().is_empty() {
            return Ok(Fetched::Skipped {
                reason: "This repository has no remote to fetch.".to_string(),
            });
        }
        let args = ["fetch", "--all"];
        check_write(&args, self.run_write(root, &args)?)?;
        Ok(Fetched::Fetched)
    }

    /// Squash `branch` into the current checkout, then commit the staged result.
    ///
    /// The caller owns the choice of checkout and its readiness for a merge;
    /// git's hooks, identity and signing configuration remain in force. This is
    /// two commands, not a transaction: a conflict stays unresolved, and a commit
    /// refusal leaves the staged result available for repair. Retrying does not
    /// promise success or create empty commits; git decides whether work remains.
    ///
    /// The message names the Task and versioned Spec file. No trace link is
    /// emitted until the external URL allowlist has an approved trace verb.
    /// The runtime id is the coauthor name and uses RFC 2606's reserved `.invalid`
    /// domain, so it cannot fabricate a person's mailbox. `log` does not expose
    /// this body today; the attribution is for readers of the repository.
    pub fn merge_squash(
        &self,
        root: &Path,
        branch: &str,
        message: &SquashMessage<'_>,
    ) -> Result<Merged> {
        let mut text = format!("{}: {}\n\n", message.task_key, message.task_title);
        if let Some(slug) = message.spec_slug {
            text.push_str(&format!("Spec: .tervin/specs/{slug}.md\n\n"));
        }
        text.push_str(&format!(
            "Co-Authored-By: {0} <{0}@tervin.invalid>\n",
            message.runtime_id
        ));

        let merge = ["merge", "--squash", "--", branch];
        check_write(&merge, self.run_write(root, &merge)?)?;
        let commit = ["commit", "-m", &text];
        check_write(&commit, self.run_write(root, &commit)?)?;
        Ok(Merged {
            commit_sha: self.run(root, &["rev-parse", "HEAD"])?.trim().to_string(),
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
    /// no implicit force: discarding unmerged commits is a decision with a
    /// consequence the user can see. The explicit `delete_branch_force` exists
    /// for an approved squash, whose original commits are not ancestors of the
    /// result, and the caller making that decision must choose it by name.
    pub fn delete_branch(&self, root: &Path, name: &str) -> Result<()> {
        self.run(root, &["branch", "-d", name])?;
        Ok(())
    }

    /// Delete even a branch whose commits are not ancestors of HEAD.
    ///
    /// A squash copies changes into a new commit, so `branch -d` cannot recognise
    /// that integration. This explicit force operation is for a caller that has
    /// decided to discard those original commits; it does not prove a squash
    /// happened. git still refuses a branch checked out in any worktree.
    pub fn delete_branch_force(&self, root: &Path, name: &str) -> Result<()> {
        let args = ["branch", "-D", "--", name];
        check_write(&args, self.run_write(root, &args)?)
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
        let mut args: Vec<&str> = vec!["apply"];
        if reverse {
            args.push("--reverse");
        }
        if cached {
            args.push("--cached");
        }
        let output = self.run_stdin(root, &args, patch.as_bytes(), &[])?;
        if !output.status.success() {
            return Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
                stdout: String::new(),
            });
        }
        Ok(())
    }

    /// A git command fed `input` on stdin, with both streams and the status kept.
    fn run_stdin(
        &self,
        root: &Path,
        args: &[&str],
        input: &[u8],
        env: &[(&str, &str)],
    ) -> Result<Output> {
        use std::io::Write as _;
        use std::process::Stdio;

        let mut child = git_command()
            .env("GIT_TERMINAL_PROMPT", "0")
            .envs(env.iter().copied())
            .current_dir(root)
            .args(args)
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
        stdin.write_all(input)?;
        Ok(child.wait_with_output()?)
    }

    /// A refusal for a partial clone, where git could fetch a missing object from the
    /// remote to answer. Checked by configuration, so it holds on any version of git.
    fn offline_only(&self, root: &Path) -> Result<()> {
        if self
            .run(root, &["config", "--get", "extensions.partialClone"])
            .is_ok()
        {
            return Err(GitError::CommandFailed {
                args: vec!["config".into(), "extensions.partialClone".into()],
                stderr: PARTIAL_CLONE.into(),
                stdout: String::new(),
            });
        }
        Ok(())
    }

    /// Why a conflicted path is not resolved here, when git could change its bytes between
    /// what Tervin parsed and what lands in the worktree or index, or could have written
    /// markers of another length into it.
    fn unreadable_conflict(&self, root: &Path, path: &str) -> Result<Option<String>> {
        if std::fs::symlink_metadata(root.join(path)).is_ok_and(|m| m.file_type().is_symlink()) {
            return Ok(Some(format!(
                "{path} is a symbolic link; resolve it with git."
            )));
        }
        let attrs = self.run_env(
            root,
            &[
                "check-attr",
                "-z",
                "conflict-marker-size",
                "filter",
                "ident",
                "working-tree-encoding",
                "crlf",
                "eol",
                "--",
                path,
            ],
            SAFE_READ,
        )?;
        let fields: Vec<&str> = attrs.split('\0').collect();
        let converted = fields.chunks(3).any(|f| match f {
            [_, "eol", value] => *value == "crlf",
            [_, _, value] => !matches!(*value, "unspecified" | "unset" | ""),
            _ => false,
        });
        let config = |key: &str| {
            self.run(root, &["config", "--get", key])
                .map(|v| v.trim().to_lowercase())
                .unwrap_or_default()
        };
        if converted
            || matches!(config("core.autocrlf").as_str(), "true" | "input")
            || config("core.eol") == "crlf"
        {
            return Ok(Some(format!(
                "{path} has attributes or configuration under which git converts its bytes or writes markers of another length; resolve it with git or an editor."
            )));
        }
        Ok(None)
    }

    /// Every path git lists as unmerged in `root`, each read for conflict blocks.
    ///
    /// Reading is the only thing done to the files: a problem with one (a missing file in
    /// a modify/delete conflict, an unterminated marker) is that file's `problem` and does
    /// not hide the others.
    pub fn conflicts(&self, root: &Path) -> Result<Vec<ConflictedFile>> {
        self.offline_only(root)?;
        let paths: Vec<String> = self
            .status(root)?
            .files
            .into_iter()
            .filter(|f| f.stage == StageState::Conflicted)
            .map(|f| f.path)
            .collect();
        paths
            .into_iter()
            .map(|path| {
                let snapshot = self.conflict_snapshot(root, &path)?;
                let problem = self.unreadable_conflict(root, &path)?;
                let mut file = ConflictedFile {
                    path,
                    snapshot,
                    binary: false,
                    blocks: Vec::new(),
                    problem,
                };
                if file.problem.is_some() {
                    return Ok(file);
                }
                match std::fs::read(root.join(&file.path)) {
                    Err(e) => {
                        file.problem = Some(format!(
                            "{} cannot be read ({e}); one side may have deleted it.",
                            file.path
                        ))
                    }
                    Ok(bytes) => match conflict::parse(&bytes) {
                        Ok(conflict::Parsed::Binary) => file.binary = true,
                        Ok(conflict::Parsed::Text(blocks)) => {
                            let text = String::from_utf8_lossy(&bytes);
                            let opened = text.lines().filter(|l| l.starts_with("<<<<<<<")).count();
                            if opened != blocks.len() {
                                file.problem = Some(format!(
                                    "{} has conflict markers longer than seven characters, which Tervin does not read. Resolve it with git or an editor.",
                                    file.path
                                ));
                            }
                            file.blocks = blocks;
                        }
                        Err(problem) => file.problem = Some(problem),
                    },
                }
                Ok(file)
            })
            .collect()
    }

    /// The worktree file's blob id and its index stages, as one string: what a resolution
    /// is bound to, so a file, a block or a merge that changed since it was drawn is
    /// refused rather than resolved differently.
    fn conflict_snapshot(&self, root: &Path, path: &str) -> Result<String> {
        let worktree = self
            .run_env(root, &["hash-object", "--", path], SAFE_READ)
            .map(|oid| oid.trim().to_string())
            .unwrap_or_else(|_| "absent".into());
        let stages = self.run_env(root, &["ls-files", "-u", "-z", "--", path], SAFE_READ)?;
        let stages: Vec<&str> = stages
            .split('\0')
            .filter_map(|record| record.split('\t').next())
            .filter(|entry| !entry.is_empty())
            .collect();
        Ok(format!("{worktree} {}", stages.join(" ")))
    }

    /// The mode of the index entry a resolved file keeps: ours, else theirs.
    fn conflict_mode(&self, root: &Path, path: &str) -> Result<String> {
        let stages = self.run_env(root, &["ls-files", "-u", "-z", "--", path], SAFE_READ)?;
        let mut modes: Vec<(String, String)> = stages
            .split('\0')
            .filter_map(|record| {
                let meta = record.split('\t').next()?;
                let mut f = meta.split(' ');
                let mode = f.next()?.to_string();
                let stage = f.nth(1)?.to_string();
                Some((stage, mode))
            })
            .filter(|(stage, _)| stage == "2" || stage == "3")
            .collect();
        modes.sort();
        modes
            .into_iter()
            .next()
            .map(|(_, mode)| mode)
            .ok_or_else(|| GitError::CommandFailed {
                args: vec!["ls-files".into(), "-u".into()],
                stderr: format!("{path} has neither our nor their side in the index."),
                stdout: String::new(),
            })
    }

    /// git's description of the rebase or merge in progress, used to bind Continue and
    /// Abort to the operation the person was shown.
    pub fn operation_token(&self, root: &Path) -> Option<String> {
        let git_dir = PathBuf::from(
            self.run(root, &["rev-parse", "--absolute-git-dir"])
                .ok()?
                .trim(),
        );
        let read = |name: &str| {
            std::fs::read_to_string(git_dir.join(name))
                .ok()
                .map(|s| s.trim().to_string())
        };
        let head = self.resolve_commit(root, "HEAD").ok()?;
        // Every unmerged file as it is now, so a merge restarted against the same commit,
        // or a resolution edited since, is a different operation from the one shown.
        let files = self
            .status(root)
            .ok()?
            .files
            .into_iter()
            .filter(|f| f.stage == StageState::Conflicted)
            .map(|f| {
                self.conflict_snapshot(root, &f.path)
                    .map(|s| format!("{}={s}", f.path))
            })
            .collect::<Result<Vec<_>>>()
            .ok()?
            .join(" ");
        let what = match self.operation(root)? {
            ("merge", _) => format!("merge {}", read("MERGE_HEAD")?),
            ("rebase", _) => {
                let dir = ["rebase-merge", "rebase-apply"]
                    .into_iter()
                    .find(|d| git_dir.join(d).exists())?;
                let step = read(&format!("{dir}/done"))
                    .map(|done| done.lines().count().to_string())
                    .or_else(|| read(&format!("{dir}/next")))
                    .unwrap_or_default();
                format!(
                    "rebase {} onto {} step {step}",
                    read(&format!("{dir}/orig-head"))?,
                    read(&format!("{dir}/onto"))?
                )
            }
            _ => return None,
        };
        Some(format!("{what} at {head} with {files}"))
    }

    /// The unmerged path `path` names, or a refusal: nothing is read or written for a path
    /// git does not list as conflicted in `root` at this moment.
    fn unmerged(&self, root: &Path, path: &str) -> Result<()> {
        let listed = self
            .status(root)?
            .files
            .iter()
            .any(|f| f.stage == StageState::Conflicted && f.path == path);
        if listed {
            Ok(())
        } else {
            Err(GitError::CommandFailed {
                args: vec!["status".into()],
                stderr: format!("{path} is not an unmerged path in this checkout."),
                stdout: String::new(),
            })
        }
    }

    /// Resolve one block of a conflicted file and say whether the file is now staged.
    ///
    /// The block at `index` must still hold the `ours` and `theirs` the caller drew, so a
    /// file that changed since it was shown is refused rather than resolved differently.
    /// The write is `git apply` of a whole-file patch, never this process opening the file;
    /// `git add` follows only when no block is left, so a half-resolved file is never
    /// marked resolved.
    pub fn resolve_block(
        &self,
        root: &Path,
        path: &str,
        index: usize,
        snapshot: &str,
        choice: &Choice,
    ) -> Result<bool> {
        self.unmerged(root, path)?;
        let refused = |why: String| GitError::CommandFailed {
            args: vec!["apply".into()],
            stderr: why,
            stdout: String::new(),
        };
        self.offline_only(root)?;
        if let Some(problem) = self.unreadable_conflict(root, path)? {
            return Err(refused(problem));
        }
        if self.conflict_snapshot(root, path)? != snapshot {
            return Err(refused(format!(
                "{path} changed since its conflicts were shown. Read them again."
            )));
        }
        let bytes = std::fs::read(root.join(path))?;
        let conflict::Parsed::Text(blocks) = conflict::parse(&bytes).map_err(refused)? else {
            return Err(refused(
                "This file is binary: choose ours or theirs for the whole file.".into(),
            ));
        };
        if index >= blocks.len() {
            return Err(refused(format!("This file has no block {}.", index + 1)));
        }
        let old = std::str::from_utf8(&bytes).map_err(|e| refused(e.to_string()))?;
        let new = conflict::resolve(&bytes, index, choice).map_err(refused)?;
        // `--whitespace=nowarn` overrides an `apply.whitespace=fix` in the person's config,
        // which would otherwise write different bytes from the ones they chose.
        let args = ["apply", "--whitespace=nowarn"];
        let patch = conflict::whole_file_patch(path, old, &new);
        check_write(&args, self.run_stdin(root, &args, patch.as_bytes(), &[])?)?;
        if new
            .lines()
            .any(|l| l.starts_with("<<<<<<<") || l.starts_with(">>>>>>>"))
        {
            return Ok(false);
        }
        // The index gets exactly the resolved bytes, not whatever the worktree holds by the
        // time `git add` would read it; an edit raced in after the apply stays unstaged.
        let mode = self.conflict_mode(root, path)?;
        let with_path = format!("--path={path}");
        let hash = ["hash-object", "-w", "--stdin", with_path.as_str()];
        let out = self.run_stdin(root, &hash, new.as_bytes(), &[])?;
        let oid = String::from_utf8_lossy(&out.stdout).trim().to_string();
        check_write(&hash, out)?;
        // Read again at the last moment: a resolution a pane staged since the snapshot is
        // refused rather than replaced. The moment between this read and git taking the
        // index lock is the one nothing outside git can close.
        let stages_now = self.conflict_snapshot(root, path)?;
        if stages_now.split_once(' ').map(|(_, s)| s) != snapshot.split_once(' ').map(|(_, s)| s) {
            return Err(refused(format!(
                "{path} was staged elsewhere since it was shown; its file holds Tervin's resolution and the index is left as it is."
            )));
        }
        let entry = format!("{mode},{oid},{path}");
        let update = ["update-index", "--cacheinfo", entry.as_str()];
        check_write(&update, self.run_write(root, &update)?)?;
        Ok(true)
    }

    /// A binary conflicted file taken whole from one side, by git, then staged.
    pub fn resolve_whole_file(
        &self,
        root: &Path,
        path: &str,
        snapshot: &str,
        theirs: bool,
    ) -> Result<()> {
        self.unmerged(root, path)?;
        self.offline_only(root)?;
        if self.conflict_snapshot(root, path)? != snapshot {
            return Err(GitError::CommandFailed {
                args: vec!["checkout".into()],
                stderr: format!("{path} changed since its conflicts were shown. Read them again."),
                stdout: String::new(),
            });
        }
        let side = if theirs { "--theirs" } else { "--ours" };
        let args = ["checkout", side, "--", path];
        check_write(&args, self.run_write_env(root, &args, LITERAL)?)?;
        let add = ["add", "--", path];
        check_write(&add, self.run_write_env(root, &add, LITERAL)?)
    }

    /// The rebase or merge in progress, or a refusal naming what is in progress instead.
    fn rebase_or_merge(&self, root: &Path, shown: &str) -> Result<&'static str> {
        self.offline_only(root)?;
        if self.operation_token(root).as_deref() != Some(shown) {
            return Err(GitError::CommandFailed {
                args: vec!["status".into()],
                stderr: "The operation in progress is no longer the one shown. Read the conflicts again.".into(),
                stdout: String::new(),
            });
        }
        match self.operation(root) {
            Some(("rebase", _)) => Ok("rebase"),
            Some(("merge", _)) => Ok("merge"),
            other => Err(GitError::CommandFailed {
                args: vec!["status".into()],
                stderr: match other {
                    Some((_, label)) => format!(
                        "{label}. Tervin continues or aborts only a rebase or a merge; finish this one with git."
                    ),
                    None => "No rebase or merge is in progress here.".into(),
                },
                stdout: String::new(),
            }),
        }
    }

    /// `git rebase --continue` or `git merge --continue`, whichever is in progress.
    ///
    /// `GIT_EDITOR=true` takes the message git prepared, unedited: no editor can open in
    /// a process with no terminal, and git's own message is the one the operation wrote.
    pub fn operation_continue(&self, root: &Path, shown: &str) -> Result<()> {
        let args = [self.rebase_or_merge(root, shown)?, "--continue"];
        check_write(
            &args,
            self.run_write_env(root, &args, &[("GIT_EDITOR", "true")])?,
        )
    }

    /// `git rebase --abort` or `git merge --abort`, whichever is in progress.
    pub fn operation_abort(&self, root: &Path, shown: &str) -> Result<()> {
        let args = [self.rebase_or_merge(root, shown)?, "--abort"];
        check_write(&args, self.run_write(root, &args)?)
    }

    /// Paths changed in `root`: since it forked from `base` when one is named (committed
    /// and uncommitted), else uncommitted against HEAD; untracked files in both cases.
    pub fn changed_paths(&self, root: &Path, base: Option<&str>) -> Result<Vec<String>> {
        self.offline_only(root)?;
        let since = match base {
            Some(base) => self
                .run_env(
                    root,
                    &["merge-base", "HEAD", "--end-of-options", base],
                    SAFE_READ,
                )?
                .trim()
                .to_string(),
            None => "HEAD".to_string(),
        };
        let mut paths: Vec<String> = self
            .run_env(
                root,
                &[
                    "diff",
                    "--name-only",
                    "-z",
                    "--end-of-options",
                    &since,
                    "--",
                ],
                SAFE_READ,
            )?
            .split('\0')
            .chain(
                self.run_env(
                    root,
                    &["ls-files", "--others", "--exclude-standard", "-z"],
                    SAFE_READ,
                )?
                .split('\0'),
            )
            .filter(|p| !p.is_empty())
            .map(str::to_string)
            .collect();
        paths.sort();
        paths.dedup();
        Ok(paths)
    }

    /// Up to `limit` commits reachable from `refs`, newest first in topological order,
    /// each placed in the lane of the first ref (in the order given) whose history
    /// holds it.
    pub fn graph(&self, root: &Path, refs: &[String], limit: usize) -> Result<Vec<GraphCommit>> {
        self.offline_only(root)?;
        let tips = refs
            .iter()
            .map(|r| self.resolve_commit(root, r))
            .collect::<Result<Vec<_>>>()?;
        let max = format!("--max-count={limit}");
        let mut args = vec![
            "log",
            "--topo-order",
            &max,
            "--format=%H%x09%P%x09%s%x09%b%x1e",
            "--end-of-options",
        ];
        args.extend(tips.iter().map(String::as_str));
        args.push("--");
        let raw = self.run_env(root, &args, SAFE_READ)?;
        let mut rows: Vec<GraphCommit> = raw
            .split('\u{1e}')
            .filter(|r| !r.trim().is_empty())
            .filter_map(|record| {
                let mut f = record.trim_start_matches('\n').splitn(4, '\t');
                let sha = f.next()?.to_string();
                let parents = f
                    .next()?
                    .split(' ')
                    .filter(|p| !p.is_empty())
                    .map(str::to_string)
                    .collect();
                let subject = f.next().unwrap_or("").to_string();
                Some(GraphCommit {
                    sha,
                    parents,
                    subject,
                    lane: None,
                    squash_runtime: squash_runtime(f.next().unwrap_or("")),
                })
            })
            .collect();
        let at: std::collections::HashMap<String, usize> = rows
            .iter()
            .enumerate()
            .map(|(i, r)| (r.sha.clone(), i))
            .collect();
        for (lane, tip) in tips.iter().enumerate() {
            let mut stack = vec![tip.clone()];
            while let Some(sha) = stack.pop() {
                let Some(&i) = at.get(&sha) else { continue };
                if rows[i].lane.is_some() {
                    continue;
                }
                rows[i].lane = Some(lane);
                stack.extend(rows[i].parents.iter().cloned());
            }
        }
        Ok(rows)
    }

    /// `git blame --porcelain` of one path, consecutive lines of one commit grouped.
    pub fn blame(&self, root: &Path, path: &str) -> Result<Vec<BlameGroup>> {
        self.offline_only(root)?;
        let raw = self.run_env(root, &["blame", "--porcelain", "--", path], SAFE_READ)?;
        let mut groups: Vec<BlameGroup> = Vec::new();
        let mut subjects: std::collections::HashMap<String, String> = Default::default();
        let mut current: Option<(String, usize)> = None;
        for line in raw.lines() {
            if line.starts_with('\t') {
                continue;
            }
            let mut fields = line.split(' ');
            let first = fields.next().unwrap_or("");
            if first.len() >= 40 && first.chars().all(|c| c.is_ascii_hexdigit()) {
                let start = fields.nth(1).and_then(|n| n.parse().ok()).unwrap_or(0);
                current = Some((first.to_string(), start));
                match groups.last_mut() {
                    Some(g) if g.sha == first && g.start + g.lines == start => g.lines += 1,
                    _ => groups.push(BlameGroup {
                        sha: first.to_string(),
                        start,
                        lines: 1,
                        subject: String::new(),
                        squash_runtime: None,
                    }),
                }
            } else if let (Some(subject), Some((sha, _))) =
                (line.strip_prefix("summary "), &current)
            {
                subjects.insert(sha.clone(), subject.to_string());
            }
        }
        let committed: Vec<&str> = {
            let mut shas: Vec<&str> = groups
                .iter()
                .map(|g| g.sha.as_str())
                .filter(|s| !is_null_oid(s))
                .collect();
            shas.sort();
            shas.dedup();
            shas
        };
        let mut bodies: std::collections::HashMap<String, Option<String>> = Default::default();
        if !committed.is_empty() {
            let mut args = vec![
                "log",
                "--no-walk=unsorted",
                "--format=%H%x09%b%x1e",
                "--end-of-options",
            ];
            args.extend(committed.iter().copied());
            args.push("--");
            for record in self.run_env(root, &args, SAFE_READ)?.split('\u{1e}') {
                if let Some((sha, body)) = record.trim_start_matches('\n').split_once('\t') {
                    bodies.insert(sha.to_string(), squash_runtime(body));
                }
            }
        }
        for g in &mut groups {
            g.subject = subjects.get(&g.sha).cloned().unwrap_or_default();
            g.squash_runtime = bodies.get(&g.sha).cloned().flatten();
        }
        Ok(groups)
    }

    /// The commits `git rebase -i <target>` would replay in `root`, oldest first, all
    /// picked, with the command and todo path running them would use.
    pub fn rebase_plan(&self, root: &Path, target: &str, todo_dir: &Path) -> Result<RebasePlan> {
        self.offline_only(root)?;
        let target_sha = self.resolve_commit(root, target)?;
        let head = self.resolve_commit(root, "HEAD")?;
        // A rebase rewrites the branch checked out; a detached HEAD has none to name.
        let branch = self
            .run(root, &["symbolic-ref", "-q", "HEAD"])
            .map(|b| b.trim().to_string())
            .map_err(|_| GitError::CommandFailed {
                args: vec!["symbolic-ref".into(), "HEAD".into()],
                stderr: "This checkout is on a detached HEAD, so there is no branch to rebase."
                    .into(),
                stdout: String::new(),
            })?;
        // The order and the set `rebase -i` itself writes into its todo by default.
        let range = format!("{target_sha}...{head}");
        let raw = self.run(
            root,
            &[
                "log",
                "--reverse",
                "--topo-order",
                "--no-merges",
                "--cherry-pick",
                "--right-only",
                "--format=%H%x09%s",
                "--end-of-options",
                &range,
                "--",
            ],
        )?;
        let rows = raw
            .lines()
            .filter_map(|line| {
                let (sha, subject) = line.split_once('\t')?;
                Some(RebaseRow {
                    sha: sha.to_string(),
                    subject: subject.to_string(),
                    verb: RebaseVerb::Pick,
                })
            })
            .collect();
        let command_line =
            rebase_invocation(&todo_path(todo_dir, &head), &target_sha, &head, &branch).2;
        Ok(RebasePlan {
            target_sha,
            head_sha: head,
            branch,
            rows,
            command_line,
        })
    }

    /// Run the plan with each row's verb, and return the command line that ran.
    ///
    /// The plan is read again first and the rows must name exactly its commits in its
    /// order, so a row cannot be added, removed or moved, and no line but
    /// `pick|squash|drop <sha>` reaches the todo. A conflict leaves the rebase in progress
    /// for the person to resolve; the todo file is removed on every path.
    pub fn rebase_run(
        &self,
        root: &Path,
        target_sha: &str,
        head_sha: &str,
        branch: &str,
        rows: &[(String, RebaseVerb)],
        todo_dir: &Path,
    ) -> Result<String> {
        // One rebase at a time from this process: the todo path is the plan's, and two
        // runs of one plan would otherwise write one file.
        static RUNNING: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _one = RUNNING
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let plan = self.rebase_plan(root, target_sha, todo_dir)?;
        let same = plan.target_sha == target_sha
            && plan.head_sha == head_sha
            && plan.branch == branch
            && plan.rows.len() == rows.len()
            && plan
                .rows
                .iter()
                .zip(rows)
                .all(|(p, (sha, _))| &p.sha == sha);
        if !same {
            return Err(GitError::CommandFailed {
                args: vec!["rebase".into(), "-i".into()],
                stderr:
                    "The commits to rebase changed since the plan was read. Read the plan again."
                        .into(),
                stdout: String::new(),
            });
        }
        let todo = todo_path(todo_dir, head_sha);
        let text: String = rows
            .iter()
            .map(|(sha, verb)| {
                let word = match verb {
                    RebaseVerb::Pick => "pick",
                    RebaseVerb::Squash => "squash",
                    RebaseVerb::Drop => "drop",
                };
                format!("{word} {sha}\n")
            })
            .collect();
        std::fs::create_dir_all(todo_dir)?;
        std::fs::write(&todo, text)?;
        let (env, args, line) = rebase_invocation(&todo, &plan.target_sha, head_sha, branch);
        let env: Vec<(&str, &str)> = env.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let args: Vec<&str> = args.iter().map(String::as_str).collect();
        let ran = self.run_write_env(root, &args, &env);
        let _ = std::fs::remove_file(&todo);
        check_write(&args, ran?)?;
        Ok(line)
    }

    /// Every stash in `root`, newest first.
    pub fn stash_list(&self, root: &Path) -> Result<Vec<Stash>> {
        self.offline_only(root)?;
        Ok(self
            .run(root, &["stash", "list", "--format=%gd%x09%H%x09%gs"])?
            .lines()
            .filter_map(|line| {
                let mut f = line.splitn(3, '\t');
                let index = f
                    .next()?
                    .strip_prefix("stash@{")?
                    .strip_suffix('}')?
                    .parse()
                    .ok()?;
                Some(Stash {
                    index,
                    sha: f.next()?.to_string(),
                    subject: f.next().unwrap_or("").to_string(),
                })
            })
            .collect())
    }

    /// A stash the list holds now, by the object id the caller saw; nothing else is shown or
    /// applied, and no `stash@{n}`, which moves when another stash is pushed, is involved.
    fn listed_stash(&self, root: &Path, sha: &str) -> Result<()> {
        if self.stash_list(root)?.iter().any(|s| s.sha == sha) {
            Ok(())
        } else {
            Err(GitError::CommandFailed {
                args: vec!["stash".into()],
                stderr: format!("{sha} is not a stash here any more. Read the stashes again."),
                stdout: String::new(),
            })
        }
    }

    pub fn stash_show(&self, root: &Path, sha: &str) -> Result<Vec<FileDiff>> {
        self.listed_stash(root, sha)?;
        let raw = self.run_env(
            root,
            &["stash", "show", "-p", "--no-color", "--no-ext-diff", sha],
            SAFE_READ,
        )?;
        Ok(parse_unified_diff(&raw))
    }

    /// `git stash apply <sha>`: the stash stays listed, and a conflict is git's words.
    pub fn stash_apply(&self, root: &Path, sha: &str) -> Result<()> {
        self.listed_stash(root, sha)?;
        let args = ["stash", "apply", sha];
        check_write(&args, self.run_write(root, &args)?)
    }

    /// Detect a browser URL for the repository's remote, for pull-request links.
    pub fn remote_web_url(&self, root: &Path) -> Option<String> {
        let raw = self.run(root, &["remote", "get-url", "origin"]).ok()?;
        normalise_remote_url(raw.trim())
    }
}

/// What a command in a partial clone answers instead of running.
const PARTIAL_CLONE: &str = "This repository is a partial clone. Tervin does not run these git commands in it, because git could fetch from its remote to answer.";

/// A `git` process whose repository is the one found from its working directory: the
/// variables that would point it at another repository, index or object store are not
/// inherited from whatever started Tervin.
fn git_command() -> Command {
    let mut command = Command::new("git");
    for var in [
        "GIT_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        "GIT_COMMON_DIR",
        "GIT_NAMESPACE",
    ] {
        command.env_remove(var);
    }
    command
}

/// For a git command that names a path: the path is a file name, never pathspec magic, so a
/// file called `:(top)` is that file.
const LITERAL: &[(&str, &str)] = &[("GIT_LITERAL_PATHSPECS", "1")];

/// For a read: literal paths, and a partial clone answers with what it has rather than
/// fetching a missing object from its remote.
const SAFE_READ: &[(&str, &str)] = &[("GIT_LITERAL_PATHSPECS", "1"), ("GIT_NO_LAZY_FETCH", "1")];

/// The runtime id in the `Co-Authored-By: {id} <{id}@tervin.invalid>` trailer
/// [`GitService::merge_squash`] writes, read from a commit body.
pub fn squash_runtime(body: &str) -> Option<String> {
    body.lines().find_map(|line| {
        let rest = line.trim().strip_prefix("Co-Authored-By: ")?;
        let (name, mail) = rest.split_once(" <")?;
        (mail == format!("{name}@tervin.invalid>")).then(|| name.to_string())
    })
}

fn todo_path(dir: &Path, head: &str) -> PathBuf {
    dir.join(format!("rebase-{}.todo", &head[..head.len().min(12)]))
}

fn shell_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// The environment, argv and printed line of one `rebase -i`, from one place so the line
/// a plan shows is the line a run runs.
fn rebase_invocation(
    todo: &Path,
    target_sha: &str,
    head_sha: &str,
    branch: &str,
) -> (Vec<(&'static str, String)>, Vec<String>, String) {
    // git's own record of the tip and the branch it is rebasing must be the ones the plan
    // was read at, or the editor fails and git abandons the rebase before replaying anything.
    let editor = format!(
        r#"test "$(cat "$(git rev-parse --git-path rebase-merge/orig-head)")" = {} && test "$(cat "$(git rev-parse --git-path rebase-merge/head-name)")" = {} && cp {}"#,
        shell_quote(head_sha),
        shell_quote(branch),
        shell_quote(&todo.display().to_string())
    );
    let line = format!(
        "GIT_SEQUENCE_EDITOR={} GIT_EDITOR=true git rebase -i {target_sha}",
        shell_quote(&editor)
    );
    (
        vec![
            ("GIT_SEQUENCE_EDITOR", editor),
            ("GIT_EDITOR", "true".into()),
        ],
        vec!["rebase".into(), "-i".into(), target_sha.into()],
        line,
    )
}

fn check_write(args: &[&str], output: Output) -> Result<()> {
    if output.status.success() {
        Ok(())
    } else {
        // Neither stream is trimmed or paraphrased. In particular, an empty
        // stderr must not hide a merge conflict that git explained on stdout.
        Err(GitError::CommandFailed {
            args: args.iter().map(|s| s.to_string()).collect(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        })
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
            // The service inherits configuration on purpose. These local settings
            // keep a contributor's hooks and rerere from deciding the fixture's result.
            repo.git(&["config", "core.hooksPath", ".git/hooks"]);
            repo.git(&["config", "rerere.enabled", "false"]);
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
            let out = self.git_output(args);
            assert!(
                out.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }

        fn git_output(&self, args: &[&str]) -> std::process::Output {
            Command::new("git")
                .current_dir(self.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap()
        }

        fn read_git(&self, args: &[&str]) -> String {
            let out = self.git_output(args);
            assert!(out.status.success(), "git {args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap().trim().to_string()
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

    /// A contributor without git installed should not see a red suite.
    fn have_git() -> bool {
        svc().is_available()
    }

    #[test]
    fn reports_branch_and_clean_state() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");

        let status = svc().status(repo.path()).unwrap();
        assert_eq!(status.branch.as_deref(), Some("main"));
        assert!(!status.dirty);
        assert!(status.files.is_empty());
        assert!(status.head_sha.is_some());
    }

    #[test]
    fn a_branch_tip_resolves_to_its_tree_and_equal_content_gives_equal_trees() {
        if !have_git() {
            return;
        }
        // Two lanes cut from one base that commit the same bytes by different commits are
        // identical diffs, and only the tree says so: their commit ids always differ.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.git(&["branch", "lane-a"]);
        repo.git(&["branch", "lane-b"]);
        repo.git(&["branch", "lane-c"]);
        for (lane, content) in [
            ("lane-a", "same\n"),
            ("lane-b", "same\n"),
            ("lane-c", "other\n"),
        ] {
            repo.git(&["checkout", "-q", lane]);
            repo.commit_file("a.txt", content, lane);
        }
        repo.git(&["checkout", "-q", "main"]);

        let tree = |reference: &str| svc().resolve_tree(repo.path(), reference).unwrap();
        assert_eq!(tree("refs/heads/lane-a"), tree("refs/heads/lane-b"));
        assert_ne!(tree("refs/heads/lane-a"), tree("refs/heads/lane-c"));
        assert_ne!(
            svc()
                .resolve_commit(repo.path(), "refs/heads/lane-a")
                .unwrap(),
            svc()
                .resolve_commit(repo.path(), "refs/heads/lane-b")
                .unwrap(),
        );
        // The tree is git's own, not a commit id that happens to compare equal.
        assert_eq!(
            tree("refs/heads/lane-a"),
            repo.read_git(&["rev-parse", "refs/heads/lane-a^{tree}"])
        );
        assert!(svc()
            .resolve_tree(repo.path(), "refs/heads/absent")
            .is_err());
    }

    #[test]
    fn distinguishes_staged_from_unstaged_changes() {
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
        // `HEAD` does not resolve before the first commit; this must not error.
        let repo = TempRepo::new();
        repo.write("a.txt", "one\n");
        repo.git(&["add", "."]);

        let diffs = svc().diff(repo.path(), DiffMode::WorkingTree);
        assert!(diffs.is_ok(), "unborn HEAD should not error: {diffs:?}");
    }

    #[test]
    fn detects_renames() {
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        let err = svc()
            .add_worktree_from(repo.path(), &bad, "tervin/thread-1", "main")
            .expect_err("a non-UTF-8 path was accepted for a named base");
        assert!(matches!(err, GitError::NonUtf8Path(_)), "got {err:?}");
        assert!(
            svc().branches(repo.path()).unwrap().len() == 1,
            "the branch was created before the path was checked"
        );
    }

    #[test]
    fn flags_commits_not_made_through_tervin() {
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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
        if !have_git() {
            return;
        }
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

    #[test]
    fn a_worktree_from_a_named_base_checks_out_its_tip_and_returns_gits_listing() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "initial\n", "initial");
        repo.git(&["checkout", "-b", "release"]);
        repo.commit_file("a.txt", "release tip\n", "release work");
        let tip = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["checkout", "main"]);
        assert_ne!(
            tip,
            repo.read_git(&["rev-parse", "HEAD"]),
            "fixture needs a base ahead of HEAD"
        );
        repo.write("a.txt", "uncommitted\n");
        let scratch = scratch();
        let path = scratch.path().join("launch with spaces");
        assert!(
            !path.starts_with(repo.path()),
            "fixture worktree must be outside the repository"
        );

        let created = svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "release")
            .unwrap();

        assert_eq!(
            created.head_sha.as_deref(),
            Some(tip.as_str()),
            "checkout did not use the named base's tip"
        );
        assert_eq!(
            std::fs::read_to_string(path.join("a.txt")).unwrap(),
            "release tip\n"
        );
        let listed = svc()
            .worktrees(repo.path())
            .unwrap()
            .into_iter()
            .find(|w| w.branch.as_deref() == Some("tervin/launch"))
            .unwrap();
        assert_eq!(
            created, listed,
            "returned worktree differs from git's own listing"
        );
        assert!(!created.unborn);
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "uncommitted\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_worktree_from_a_base_is_found_when_git_resolves_the_supplied_path() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let scratch = scratch();
        let actual = scratch.path().join("actual");
        std::fs::create_dir(&actual).unwrap();
        let alias = scratch.path().join("alias");
        std::os::unix::fs::symlink(&actual, &alias).unwrap();
        assert_ne!(
            alias,
            alias.canonicalize().unwrap(),
            "fixture must exercise two path spellings"
        );
        let path = alias.join("launch");

        let created = svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "feature")
            .unwrap();

        assert_eq!(
            PathBuf::from(&created.path),
            path.canonicalize().unwrap(),
            "return git's resolved path"
        );
        assert_eq!(created.branch.as_deref(), Some("tervin/launch"));
    }

    #[cfg(unix)]
    #[test]
    fn a_worktree_from_a_base_returns_the_lock_git_observed_after_checkout() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        install_hook(
            &repo,
            "post-checkout",
            "#!/bin/sh\ngit worktree lock --reason 'fixture lock' \"$PWD\"\n",
        );
        let scratch = scratch();
        let path = scratch.path().join("launch");

        let created = svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "feature")
            .unwrap();

        let listed = svc()
            .worktrees(repo.path())
            .unwrap()
            .into_iter()
            .find(|w| w.branch.as_deref() == Some("tervin/launch"))
            .unwrap();
        assert!(
            listed.locked,
            "fixture hook must lock the new checkout before the service lists it"
        );
        assert!(
            created.locked,
            "return the lock from git's listing, not a reconstructed request"
        );
    }

    #[test]
    fn a_missing_worktree_base_returns_gits_argv_and_stderr_without_creating_a_branch() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let scratch = scratch();
        let path = scratch.path().join("launch");
        let args = [
            "worktree",
            "add",
            "-b",
            "tervin/launch",
            "--",
            path.to_str().unwrap(),
            "missing-base",
        ];
        let expected = repo.git_output(&args);
        assert!(
            !expected.status.success(),
            "fixture's missing base unexpectedly resolved"
        );
        assert!(String::from_utf8_lossy(&expected.stderr).contains("invalid reference"));

        let err = svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "missing-base")
            .unwrap_err();

        assert_write_failure(&err, &args, &expected);
        assert!(!path.exists());
        assert!(!svc()
            .branches(repo.path())
            .unwrap()
            .iter()
            .any(|b| b.name == "tervin/launch"));
    }

    #[test]
    fn an_unborn_named_base_is_refused_instead_of_becoming_an_empty_checkout() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        let scratch = scratch();
        let path = scratch.path().join("launch");
        assert!(
            svc().worktrees(repo.path()).unwrap()[0].unborn,
            "fixture must have no commits"
        );

        let err = svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "main")
            .unwrap_err();

        let GitError::CommandFailed { stderr, .. } = err else {
            panic!("expected git's refusal")
        };
        assert!(
            stderr.contains("invalid reference"),
            "git's refusal was lost: {stderr:?}"
        );
        assert!(
            !path.exists(),
            "an empty orphan was handed out for a named base"
        );
    }

    #[test]
    fn a_fetch_without_remotes_is_skipped_with_a_reason_and_remains_skipped_on_retry() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        assert!(
            repo.read_git(&["remote"]).is_empty(),
            "fixture must have no remotes"
        );

        for _ in 0..2 {
            let fetched = svc().fetch_if_remote(repo.path()).unwrap();
            let Fetched::Skipped { reason } = fetched else {
                panic!("no remote was reported as fetched")
            };
            assert!(
                reason.contains("no remote"),
                "skip must explain the absent remote: {reason:?}"
            );
            assert!(
                !repo.path().join(".git/FETCH_HEAD").exists(),
                "a skipped fetch wrote FETCH_HEAD"
            );
        }
    }

    #[test]
    fn a_fetch_updates_real_remote_refs_even_without_an_origin_and_keeps_the_checkout() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let upstream = TempRepo::new();
        upstream.commit_file("upstream.txt", "new tip\n", "upstream tip");
        let second = TempRepo::new();
        second.commit_file("second.txt", "second tip\n", "second tip");
        repo.git(&[
            "remote",
            "add",
            "upstream",
            upstream.path().to_str().unwrap(),
        ]);
        repo.git(&["remote", "add", "second", second.path().to_str().unwrap()]);
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        assert_eq!(
            repo.read_git(&["remote"]),
            "second\nupstream",
            "fixture must have two remotes and no origin"
        );
        assert!(!repo
            .git_output(&["rev-parse", "--verify", "refs/remotes/upstream/main"])
            .status
            .success());

        assert_eq!(
            svc().fetch_if_remote(repo.path()).unwrap(),
            Fetched::Fetched
        );

        assert_eq!(
            repo.read_git(&["rev-parse", "refs/remotes/upstream/main"]),
            upstream.read_git(&["rev-parse", "HEAD"]),
            "upstream ref was not fetched"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "refs/remotes/second/main"]),
            second.read_git(&["rev-parse", "HEAD"]),
            "second ref was not fetched"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "HEAD"]),
            before,
            "fetch changed the local checkout"
        );
        upstream.commit_file("upstream.txt", "later tip\n", "later tip");
        assert_eq!(
            svc().fetch_if_remote(repo.path()).unwrap(),
            Fetched::Fetched
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "refs/remotes/upstream/main"]),
            upstream.read_git(&["rev-parse", "HEAD"]),
            "a second fetch missed the new tip"
        );
    }

    #[test]
    fn a_failed_fetch_returns_gits_failure_instead_of_claiming_a_skip_or_success() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        let scratch = scratch();
        let missing = scratch.path().join("missing.git");
        repo.git(&["remote", "add", "upstream", missing.to_str().unwrap()]);
        let args = ["fetch", "--all"];
        let expected = repo.git_output(&args);
        assert!(!expected.status.success());
        assert!(String::from_utf8_lossy(&expected.stderr)
            .contains("does not appear to be a git repository"));

        let err = svc().fetch_if_remote(repo.path()).unwrap_err();

        assert_write_failure(&err, &args, &expected);
    }

    // Two commits, so the squash cannot happen to be byte-identical to the branch
    // tip. Their identity and ancestry are what makes a later `branch -d` refuse.
    fn squash_repo() -> TempRepo {
        let repo = TempRepo::new();
        repo.write(
            ".tervin/specs/launch-work-model.md",
            "# Launch work model\n",
        );
        repo.write(".tervin/specs/checkout-fix.md", "# Checkout fix\n");
        repo.commit_file("a.txt", "base\n", "initial");
        repo.git(&["checkout", "-b", "feature"]);
        repo.commit_file("a.txt", "first\n", "first change");
        repo.commit_file("b.txt", "second\n", "second change");
        assert_eq!(
            repo.read_git(&["rev-list", "--count", "main..feature"]),
            "2",
            "fixture must have two commits to squash"
        );
        repo.git(&["checkout", "main"]);
        repo
    }

    fn squash_message() -> SquashMessage<'static> {
        SquashMessage {
            task_key: "TERV-42",
            task_title: "Ship the launch",
            spec_slug: Some("launch-work-model"),
            runtime_id: "local-8080",
        }
    }

    fn assert_write_failure(err: &GitError, args: &[&str], expected: &std::process::Output) {
        let GitError::CommandFailed {
            args: actual_args,
            stdout,
            stderr,
        } = err
        else {
            panic!("expected git's command failure, got {err:?}");
        };
        assert_eq!(actual_args, args, "failure must name the argv git received");
        assert_eq!(
            stderr.as_bytes(),
            expected.stderr,
            "git's stderr must survive verbatim"
        );
        assert_eq!(
            stdout.as_bytes(),
            expected.stdout,
            "git's stdout must survive verbatim"
        );
    }

    #[test]
    fn a_squash_creates_one_commit_with_the_branch_tree_and_only_the_old_head_as_parent() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        let branch = repo.read_git(&["rev-parse", "feature"]);

        let merged = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();

        assert_eq!(
            merged.commit_sha,
            repo.read_git(&["rev-parse", "HEAD"]),
            "return the commit git actually wrote"
        );
        assert_eq!(
            repo.read_git(&["rev-list", "--count", "HEAD"]),
            "2",
            "the two branch commits were not squashed into one"
        );
        assert_eq!(
            repo.read_git(&["show", "-s", "--format=%P", "HEAD"]),
            before,
            "a squash has only the previous HEAD as parent"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "HEAD^{tree}"]),
            repo.read_git(&["rev-parse", "feature^{tree}"]),
            "squash lost the branch's content"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "feature"]),
            branch,
            "merge changed the source branch"
        );
        assert!(svc().status(repo.path()).unwrap().files.is_empty());
    }

    #[test]
    fn a_squash_commit_is_titled_with_the_task_key_and_title() {
        if !have_git() {
            return;
        }
        for (key, title, expected) in [
            ("TERV-42", "Ship the launch", "TERV-42: Ship the launch"),
            ("DEMO-7", "Fix the checkout", "DEMO-7: Fix the checkout"),
        ] {
            let repo = squash_repo();
            let message = SquashMessage {
                task_key: key,
                task_title: title,
                ..squash_message()
            };
            svc()
                .merge_squash(repo.path(), "feature", &message)
                .unwrap();
            assert_eq!(
                repo.read_git(&["show", "-s", "--format=%s", "HEAD"]),
                expected,
                "commit subject must name the task"
            );
        }
    }

    #[test]
    fn a_squash_commit_names_the_versioned_spec_slug() {
        if !have_git() {
            return;
        }
        for (slug, expected) in [
            (
                "launch-work-model",
                "Spec: .tervin/specs/launch-work-model.md",
            ),
            ("checkout-fix", "Spec: .tervin/specs/checkout-fix.md"),
        ] {
            let repo = squash_repo();
            assert!(
                !repo
                    .read_git(&["show", &format!("HEAD:.tervin/specs/{slug}.md")])
                    .is_empty(),
                "fixture's spec must be versioned and readable in a clone"
            );
            let message = SquashMessage {
                spec_slug: Some(slug),
                ..squash_message()
            };
            svc()
                .merge_squash(repo.path(), "feature", &message)
                .unwrap();
            let body = repo.read_git(&["show", "-s", "--format=%b", "HEAD"]);
            assert!(
                body.lines().any(|line| line == expected),
                "commit must name the clone's spec file: {body:?}"
            );
            assert!(
                !body.contains("SpecId") && !body.contains("spec_"),
                "local ids have no meaning in a clone: {body:?}"
            );
        }
    }

    #[test]
    fn a_squash_commit_has_no_trace_link_or_placeholder() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();
        let body = repo.read_git(&["show", "-s", "--format=%b", "HEAD"]);
        assert!(
            !body.contains("://") && !body.to_lowercase().contains("trace"),
            "no resolving trace verb exists: {body:?}"
        );
    }

    #[test]
    fn a_squash_commit_coauthor_is_the_runtime_id_at_a_reserved_invalid_address() {
        if !have_git() {
            return;
        }
        for (runtime_id, expected) in [
            ("local-8080", "local-8080 <local-8080@tervin.invalid>"),
            ("acp-team", "acp-team <acp-team@tervin.invalid>"),
        ] {
            let repo = squash_repo();
            let message = SquashMessage {
                runtime_id,
                ..squash_message()
            };
            svc()
                .merge_squash(repo.path(), "feature", &message)
                .unwrap();
            let trailers = repo.read_git(&[
                "show",
                "-s",
                "--format=%(trailers:key=Co-Authored-By,valueonly)",
                "HEAD",
            ]);
            assert_eq!(
                trailers, expected,
                "coauthor must be the runtime, with no routable mailbox or vendor identity"
            );
        }
    }

    #[test]
    fn a_task_without_a_spec_writes_no_invented_spec_reference() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let message = SquashMessage {
            spec_slug: None,
            ..squash_message()
        };
        svc()
            .merge_squash(repo.path(), "feature", &message)
            .unwrap();
        assert_eq!(
            repo.read_git(&["show", "-s", "--format=%b", "HEAD"]),
            "Co-Authored-By: local-8080 <local-8080@tervin.invalid>",
            "a task without a spec must not invent one"
        );
    }

    #[test]
    fn a_conflicted_squash_returns_gits_stdout_and_stderr_and_does_not_commit() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        repo.commit_file("a.txt", "main conflict\n", "diverge on main");
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        let args = ["merge", "--squash", "--", "feature"];
        let expected = repo.git_output(&args);
        assert_eq!(
            expected.status.code(),
            Some(1),
            "fixture must produce a real merge conflict"
        );
        assert!(
            String::from_utf8_lossy(&expected.stdout).contains("CONFLICT"),
            "fixture no longer exercises git's stdout conflict report"
        );
        assert!(
            expected.stderr.is_empty(),
            "fixture no longer exercises failure with empty stderr"
        );
        // Only the disposable fixture is reset, to reproduce the same conflict
        // through the public method and compare both streams byte for byte.
        repo.git(&["reset", "--hard", &before]);

        let err = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap_err();

        assert_write_failure(&err, &args, &expected);
        assert!(
            err.to_string().contains("CONFLICT"),
            "displayed error dropped the conflict report: {err}"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "HEAD"]),
            before,
            "a failed squash committed anyway"
        );
        assert!(
            svc().status(repo.path()).unwrap().conflicted_count() > 0,
            "conflict state must remain available for resolution"
        );
    }

    #[cfg(unix)]
    fn install_hook(repo: &TempRepo, name: &str, script: &str) {
        use std::os::unix::fs::PermissionsExt;
        let hooks = repo.path().join(".git/hooks");
        repo.git(&["config", "core.hooksPath", hooks.to_str().unwrap()]);
        let hook = hooks.join(name);
        std::fs::write(&hook, script).unwrap();
        std::fs::set_permissions(hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_refused_squash_commit_keeps_both_output_streams_and_the_staged_result() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        install_hook(
            &repo,
            "pre-commit",
            "#!/bin/sh\nprintf 'hook stdout\\n'\nprintf 'hook stderr\\n' >&2\nexit 1\n",
        );

        let err = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap_err();

        let GitError::CommandFailed {
            args,
            stdout,
            stderr,
        } = &err
        else {
            panic!("expected commit failure: {err:?}")
        };
        assert_eq!(
            args[0], "commit",
            "failure must name the failed commit, not the preceding merge"
        );
        // Git itself redirects hook stdout to stderr.
        assert!(stdout.is_empty());
        assert_eq!(
            stderr, "hook stdout\nhook stderr\n",
            "commit stderr must remain verbatim"
        );
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), before);
        assert!(
            svc().status(repo.path()).unwrap().staged_count() > 0,
            "commit refusal must leave the staged result for the user"
        );
    }

    #[cfg(unix)]
    #[test]
    fn squash_writes_disable_terminal_prompts_and_do_not_disable_optional_locks() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        install_hook(&repo, "pre-commit", "#!/bin/sh\nprintf '%s\\n' \"${GIT_TERMINAL_PROMPT-unset}\" \"${GIT_OPTIONAL_LOCKS-unset}\" > .git/write-env\n");

        svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();

        let observed = std::fs::read_to_string(repo.path().join(".git/write-env")).unwrap();
        let values: Vec<_> = observed.lines().collect();
        assert_eq!(values.len(), 2, "hook fixture must observe both variables");
        assert_eq!(
            values[0], "0",
            "write subprocess allowed a credential prompt"
        );
        assert_ne!(
            values[1], "0",
            "write subprocess inherited the read runner's lock suppression"
        );
    }

    #[test]
    fn a_squashed_branch_requires_explicit_force_deletion_and_its_commit_survives() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let merged = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();
        let ancestor = repo.git_output(&["merge-base", "--is-ancestor", "feature", "HEAD"]);
        assert_eq!(
            ancestor.status.code(),
            Some(1),
            "fixture branch commits must not be ancestors of the squash"
        );
        let err = svc().delete_branch(repo.path(), "feature").unwrap_err();
        let GitError::CommandFailed { stderr, .. } = err else {
            panic!("expected safe deletion's refusal")
        };
        assert!(
            stderr.contains("not fully merged"),
            "safe deletion must preserve git's own refusal: {stderr}"
        );

        svc()
            .delete_branch_force(repo.path(), "feature")
            .expect("explicit force must delete a squash-merged branch");

        assert!(
            !svc()
                .branches(repo.path())
                .unwrap()
                .iter()
                .any(|b| b.name == "feature"),
            "force reported deletion but kept the branch"
        );
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), merged.commit_sha);
        assert_eq!(
            std::fs::read_to_string(repo.path().join("b.txt")).unwrap(),
            "second\n"
        );
    }

    #[test]
    fn retrying_a_completed_squash_returns_gits_no_change_failure_without_an_empty_commit() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let merged = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();
        let count = repo.read_git(&["rev-list", "--count", "HEAD"]);

        let err = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap_err();

        let GitError::CommandFailed { args, stdout, .. } = &err else {
            panic!("expected git's no-change failure: {err:?}")
        };
        assert_eq!(args[0], "commit");
        assert!(
            stdout.contains("nothing to commit"),
            "git's no-change explanation was lost: {err}"
        );
        assert_eq!(
            repo.read_git(&["rev-parse", "HEAD"]),
            merged.commit_sha,
            "retry wrote another commit"
        );
        assert_eq!(repo.read_git(&["rev-list", "--count", "HEAD"]), count);
    }

    #[test]
    fn force_deletion_still_refuses_a_branch_checked_out_in_a_worktree() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let scratch = scratch();
        let path = scratch.path().join("launch");
        svc()
            .add_worktree_from(repo.path(), &path, "tervin/launch", "feature")
            .unwrap();
        let args = ["branch", "-D", "--", "tervin/launch"];
        let expected = repo.git_output(&args);
        assert!(
            !expected.status.success(),
            "fixture's checked-out branch must resist even -D"
        );

        let err = svc()
            .delete_branch_force(repo.path(), "tervin/launch")
            .unwrap_err();

        assert_write_failure(&err, &args, &expected);
        assert!(
            path.join("a.txt").exists(),
            "force branch deletion removed the worktree"
        );
    }

    // ------------------------------------------------------------ spec 013

    /// `main` and `other` both change line two of `a.txt`, and `main` has merged `other`,
    /// leaving `a.txt` conflicted. git's default marker style, whatever the machine's.
    fn conflicted_repo(name: &str) -> TempRepo {
        let repo = TempRepo::new();
        repo.git(&["config", "merge.conflictStyle", "merge"]);
        repo.commit_file(name, "one\ntwo\nthree\n", "base");
        repo.git(&["checkout", "-b", "other"]);
        repo.commit_file(name, "one\nTHEIRS\nthree\n", "theirs");
        repo.git(&["checkout", "main"]);
        repo.commit_file(name, "one\nOURS\nthree\n", "ours");
        repo.git_allow_failure(&["merge", "other"]);
        repo
    }

    #[test]
    fn an_unmerged_path_is_its_own_field_even_with_a_space_in_it() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("my notes.txt");
        let status = svc().status(repo.path()).unwrap();
        let conflicted: Vec<&str> = status
            .files
            .iter()
            .filter(|f| f.stage == StageState::Conflicted)
            .map(|f| f.path.as_str())
            .collect();
        assert_eq!(conflicted, vec!["my notes.txt"]);
    }

    #[test]
    fn conflicts_lists_every_conflicted_path_with_its_blocks() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let files = svc().conflicts(repo.path()).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].path, "a.txt");
        assert!(!files[0].binary);
        assert_eq!(files[0].problem, None);
        assert_eq!(files[0].blocks.len(), 1);
        assert_eq!(files[0].blocks[0].ours, "OURS\n");
        assert_eq!(files[0].blocks[0].theirs, "THEIRS\n");
        assert!(svc()
            .operation_token(repo.path())
            .unwrap()
            .starts_with("merge "));
    }

    #[test]
    fn choosing_theirs_writes_through_apply_patch_and_stage_and_leaves_no_conflicted_path() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let theirs = repo.read_git(&["show", "other:a.txt"]) + "\n";
        let file = &svc().conflicts(repo.path()).unwrap()[0];
        let staged = svc()
            .resolve_block(repo.path(), "a.txt", 0, &file.snapshot, &Choice::Theirs)
            .unwrap();
        assert!(staged);
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            theirs
        );
        assert_eq!(
            repo.read_git(&["show", ":a.txt"]) + "\n",
            theirs,
            "the index holds the chosen bytes"
        );
        let status = svc().status(repo.path()).unwrap();
        assert!(status
            .files
            .iter()
            .all(|f| f.stage != StageState::Conflicted));
    }

    #[test]
    fn a_resolution_against_a_snapshot_that_moved_writes_nothing() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let file = &svc().conflicts(repo.path()).unwrap()[0];
        // A second block with the same two sides, inserted above the one that was drawn.
        let before = std::fs::read_to_string(repo.path().join("a.txt")).unwrap();
        let moved = format!("<<<<<<< HEAD\nOURS\n=======\nTHEIRS\n>>>>>>> other\n{before}");
        repo.write("a.txt", &moved);
        let err = svc()
            .resolve_block(repo.path(), "a.txt", 0, &file.snapshot, &Choice::Theirs)
            .unwrap_err();
        assert!(err.to_string().contains("changed since"), "{err}");
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            moved
        );
    }

    #[test]
    fn a_file_with_markers_longer_than_seven_is_reported_and_never_staged() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let text = std::fs::read_to_string(repo.path().join("a.txt")).unwrap();
        repo.write(
            "a.txt",
            &format!("{text}<<<<<<<<< HEAD\nx\n=========\ny\n>>>>>>>>> other\n"),
        );
        let file = &svc().conflicts(repo.path()).unwrap()[0];
        assert!(file
            .problem
            .as_deref()
            .unwrap_or("")
            .contains("longer than seven"));
        let staged = svc()
            .resolve_block(repo.path(), "a.txt", 0, &file.snapshot, &Choice::Ours)
            .unwrap();
        assert!(!staged);
        let status = svc().status(repo.path()).unwrap();
        assert!(status
            .files
            .iter()
            .any(|f| f.stage == StageState::Conflicted));
    }

    #[test]
    fn a_path_written_like_pathspec_magic_is_resolved_as_that_one_file() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo(":(top)x");
        let file = svc().conflicts(repo.path()).unwrap().remove(0);
        assert_eq!(file.path, ":(top)x");
        assert!(svc()
            .resolve_block(repo.path(), ":(top)x", 0, &file.snapshot, &Choice::Both)
            .unwrap());
        assert_eq!(
            std::fs::read_to_string(repo.path().join(":(top)x")).unwrap(),
            "one\nOURS\nTHEIRS\nthree\n"
        );
    }

    #[test]
    fn continue_runs_the_operation_status_names() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let before = repo.read_git(&["rev-list", "--count", "HEAD"]);
        let file = &svc().conflicts(repo.path()).unwrap()[0];
        svc()
            .resolve_block(repo.path(), "a.txt", 0, &file.snapshot, &Choice::Ours)
            .unwrap();
        // The operation as it is shown once the resolution is drawn.
        let token = svc().operation_token(repo.path()).unwrap();
        svc().operation_continue(repo.path(), &token).unwrap();
        assert_eq!(
            svc().status(repo.path()).unwrap().operation_in_progress,
            None
        );
        assert_eq!(
            repo.read_git(&["rev-list", "--count", "HEAD"]),
            (before.parse::<u32>().unwrap() + 2).to_string()
        );
        assert_eq!(
            repo.read_git(&["rev-list", "--parents", "-n", "1", "HEAD"])
                .split(' ')
                .count(),
            3,
            "a merge commit"
        );
    }

    #[test]
    fn continue_or_abort_of_an_operation_that_is_no_longer_the_one_shown_does_nothing() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let shown = svc().operation_token(repo.path()).unwrap();
        repo.git(&["merge", "--abort"]);
        repo.git(&["checkout", "-b", "third", "other~1"]);
        repo.commit_file("a.txt", "one\nTHIRD\nthree\n", "third");
        repo.git(&["checkout", "main"]);
        repo.git_allow_failure(&["merge", "third"]);
        let now = svc().operation_token(repo.path()).unwrap();
        assert_ne!(shown, now);
        let err = svc().operation_abort(repo.path(), &shown).unwrap_err();
        assert!(err.to_string().contains("no longer the one shown"), "{err}");
        assert_eq!(
            svc().operation_token(repo.path()),
            Some(now),
            "the merge in progress is untouched"
        );
    }

    #[test]
    fn abort_restores_head_and_another_worktree_is_unchanged() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let elsewhere = scratch();
        let tree = elsewhere.path().join("wt");
        repo.git(&[
            "worktree",
            "add",
            "-b",
            "side",
            tree.to_str().unwrap(),
            "other",
        ]);
        std::fs::write(tree.join("a.txt"), "side edit\n").unwrap();
        let token = svc().operation_token(repo.path()).unwrap();
        svc().operation_abort(repo.path(), &token).unwrap();
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), head);
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "one\nOURS\nthree\n"
        );
        assert_eq!(
            std::fs::read_to_string(tree.join("a.txt")).unwrap(),
            "side edit\n"
        );
    }

    #[test]
    fn a_refusal_returns_gits_own_words() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let token = svc().operation_token(repo.path()).unwrap();
        // Nothing resolved: git refuses to continue, and says why.
        let err = svc().operation_continue(repo.path(), &token).unwrap_err();
        let GitError::CommandFailed {
            args,
            stderr,
            stdout,
        } = &err
        else {
            panic!("{err}");
        };
        assert_eq!(args, &vec!["merge".to_string(), "--continue".to_string()]);
        assert!(
            format!("{stderr}{stdout}")
                .to_lowercase()
                .contains("unmerged"),
            "{err}"
        );
    }

    #[test]
    fn changed_paths_since_a_fork_include_committed_and_untracked_work() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        let dir = scratch();
        let tree = dir.path().join("wt");
        repo.git(&["worktree", "add", "-b", "agent", tree.to_str().unwrap()]);
        git_in(&tree, &["config", "user.email", "test@tervin.local"]);
        git_in(&tree, &["config", "user.name", "Tervin Test"]);
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        git_in(&tree, &["commit", "-qam", "agent work"]);
        std::fs::write(tree.join("new.txt"), "untracked\n").unwrap();
        repo.commit_file("b.txt", "main moved on\n", "main");
        assert_eq!(
            svc().changed_paths(&tree, Some("main")).unwrap(),
            vec!["a.txt".to_string(), "new.txt".to_string()]
        );
        repo.write("c.txt", "uncommitted\n");
        assert_eq!(
            svc().changed_paths(repo.path(), None).unwrap(),
            vec!["c.txt".to_string()]
        );
    }

    #[test]
    fn graph_lists_rev_list_parents_in_topo_order_capped_at_five_hundred() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "0\n", "c0");
        repo.git(&["checkout", "-b", "task"]);
        repo.commit_file("t.txt", "1\n", "t1");
        repo.git(&["checkout", "main"]);
        repo.commit_file("a.txt", "1\n", "m1");
        repo.commit_file("a.txt", "2\n", "m2");
        let rows = svc()
            .graph(
                repo.path(),
                &["refs/heads/main".into(), "refs/heads/task".into()],
                500,
            )
            .unwrap();
        let subjects: Vec<&str> = rows.iter().map(|r| r.subject.as_str()).collect();
        assert_eq!(subjects.len(), 4);
        assert_eq!(subjects.last(), Some(&"c0"), "parents after children");
        let lane = |s: &str| rows.iter().find(|r| r.subject == s).unwrap().lane;
        assert_eq!(lane("m2"), Some(0));
        assert_eq!(
            lane("c0"),
            Some(0),
            "the first ref given claims the shared history"
        );
        assert_eq!(lane("t1"), Some(1));
        let t1 = rows.iter().find(|r| r.subject == "t1").unwrap();
        let c0 = rows.iter().find(|r| r.subject == "c0").unwrap();
        assert_eq!(t1.parents, vec![c0.sha.clone()]);
        let capped = svc()
            .graph(repo.path(), &["refs/heads/main".into()], 2)
            .unwrap();
        assert_eq!(capped.len(), 2);
    }

    #[test]
    fn a_squash_merge_squash_made_is_attributed_by_its_trailer_and_an_external_commit_is_not() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap();
        repo.commit_file("c.txt", "by hand\n", "a commit nobody's trailer names");
        let rows = svc()
            .graph(repo.path(), &["refs/heads/main".into()], 500)
            .unwrap();
        assert_eq!(rows[0].squash_runtime, None);
        assert_eq!(
            rows[1].squash_runtime.as_deref(),
            Some(squash_message().runtime_id)
        );
        // A trailer naming a mailbox that is not the runtime's own is not the squash's.
        assert_eq!(
            squash_runtime("Co-Authored-By: codex <someone@example.com>"),
            None
        );
    }

    #[test]
    fn blame_porcelain_groups_lines_by_commit() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\nthree\n", "first");
        repo.commit_file("a.txt", "one\nTWO\nthree\nfour\n", "second");
        let groups = svc().blame(repo.path(), "a.txt").unwrap();
        let spans: Vec<(usize, usize, &str)> = groups
            .iter()
            .map(|g| (g.start, g.lines, g.subject.as_str()))
            .collect();
        assert_eq!(
            spans,
            vec![
                (1, 1, "first"),
                (2, 1, "second"),
                (3, 1, "first"),
                (4, 1, "second")
            ]
        );
        assert!(groups.iter().all(|g| g.squash_runtime.is_none()));
    }

    /// `main` and a `feat` branch three commits ahead, checked out in its own worktree.
    fn rebase_fixture() -> (TempRepo, tempfile::TempDir, PathBuf) {
        let repo = TempRepo::new();
        repo.git(&["config", "merge.conflictStyle", "merge"]);
        repo.commit_file("base.txt", "0\n", "base");
        let dir = scratch();
        let tree = dir.path().join("wt");
        repo.git(&["worktree", "add", "-b", "feat", tree.to_str().unwrap()]);
        for (i, name) in ["first", "second", "third"].iter().enumerate() {
            std::fs::write(tree.join(format!("f{i}.txt")), format!("{name}\n")).unwrap();
            git_in(&tree, &["add", "."]);
            git_in(
                &tree,
                &[
                    "-c",
                    "user.email=t@t",
                    "-c",
                    "user.name=t",
                    "commit",
                    "-qm",
                    name,
                ],
            );
        }
        (repo, dir, tree)
    }

    fn subjects(dir: &Path, range: &str) -> Vec<String> {
        let out = Command::new("git")
            .current_dir(dir)
            .args(["log", "--format=%s", range])
            .output()
            .unwrap();
        String::from_utf8(out.stdout)
            .unwrap()
            .lines()
            .map(str::to_string)
            .collect()
    }

    #[test]
    fn the_rebase_plan_lists_target_to_branch_with_pick_for_each() {
        if !have_git() {
            return;
        }
        let (repo, dir, tree) = rebase_fixture();
        let plan = svc()
            .rebase_plan(&tree, "main", &dir.path().join("todo"))
            .unwrap();
        let rows: Vec<(&str, RebaseVerb)> = plan
            .rows
            .iter()
            .map(|r| (r.subject.as_str(), r.verb))
            .collect();
        assert_eq!(
            rows,
            vec![
                ("first", RebaseVerb::Pick),
                ("second", RebaseVerb::Pick),
                ("third", RebaseVerb::Pick)
            ]
        );
        assert_eq!(plan.target_sha, repo.read_git(&["rev-parse", "main"]));
    }

    #[test]
    fn dropping_the_middle_of_three_commits_leaves_two_and_no_trace_of_its_subject() {
        if !have_git() {
            return;
        }
        let (_repo, dir, tree) = rebase_fixture();
        let todo = dir.path().join("todo");
        let plan = svc().rebase_plan(&tree, "main", &todo).unwrap();
        let rows: Vec<(String, RebaseVerb)> = plan
            .rows
            .iter()
            .enumerate()
            .map(|(i, r)| {
                (
                    r.sha.clone(),
                    if i == 1 {
                        RebaseVerb::Drop
                    } else {
                        RebaseVerb::Pick
                    },
                )
            })
            .collect();
        let ran = svc()
            .rebase_run(
                &tree,
                &plan.target_sha,
                &plan.head_sha,
                &plan.branch,
                &rows,
                &todo,
            )
            .unwrap();
        assert_eq!(subjects(&tree, "main..HEAD"), vec!["third", "first"]);
        assert!(!tree.join("f1.txt").exists());
        assert_eq!(
            ran, plan.command_line,
            "the_command_line_shown_is_the_one_run"
        );
        assert_eq!(
            std::fs::read_dir(&todo).unwrap().count(),
            0,
            "the todo is removed"
        );
    }

    #[test]
    fn the_command_line_shown_is_the_one_run() {
        if !have_git() {
            return;
        }
        let (_repo, dir, tree) = rebase_fixture();
        let todo = dir.path().join("it's here");
        let plan = svc().rebase_plan(&tree, "main", &todo).unwrap();
        let rows: Vec<(String, RebaseVerb)> = plan
            .rows
            .iter()
            .map(|r| (r.sha.clone(), RebaseVerb::Pick))
            .collect();
        let ran = svc()
            .rebase_run(
                &tree,
                &plan.target_sha,
                &plan.head_sha,
                &plan.branch,
                &rows,
                &todo,
            )
            .unwrap();
        assert_eq!(ran, plan.command_line);
        assert!(
            ran.contains("git rebase -i ")
                && ran.contains(&plan.target_sha)
                && ran.contains(&plan.head_sha)
        );
        assert_eq!(
            subjects(&tree, "main..HEAD"),
            vec!["third", "second", "first"]
        );
    }

    #[test]
    fn a_rebase_whose_tip_moved_after_the_plan_was_read_replays_nothing() {
        if !have_git() {
            return;
        }
        let (_repo, dir, tree) = rebase_fixture();
        let todo = dir.path().join("todo");
        let plan = svc().rebase_plan(&tree, "main", &todo).unwrap();
        let rows: Vec<(String, RebaseVerb)> = plan
            .rows
            .iter()
            .map(|r| (r.sha.clone(), RebaseVerb::Drop))
            .collect();
        std::fs::write(tree.join("late.txt"), "late\n").unwrap();
        git_in(&tree, &["add", "."]);
        git_in(
            &tree,
            &[
                "-c",
                "user.email=t@t",
                "-c",
                "user.name=t",
                "commit",
                "-qm",
                "late",
            ],
        );
        let err = svc()
            .rebase_run(
                &tree,
                &plan.target_sha,
                &plan.head_sha,
                &plan.branch,
                &rows,
                &todo,
            )
            .unwrap_err();
        assert!(err.to_string().contains("changed since the plan"), "{err}");
        assert_eq!(
            subjects(&tree, "main..HEAD"),
            vec!["late", "third", "second", "first"]
        );
        // The editor's own check, for the moment between the reread and git starting.
        let (env, args, _) = rebase_invocation(
            &todo.join("x.todo"),
            &plan.target_sha,
            &plan.head_sha,
            &plan.branch,
        );
        std::fs::create_dir_all(&todo).unwrap();
        std::fs::write(todo.join("x.todo"), "drop deadbeef\n").unwrap();
        let out = Command::new("git")
            .current_dir(&tree)
            .envs(env.iter().map(|(k, v)| (*k, v.as_str())))
            .args(&args)
            .output()
            .unwrap();
        assert!(!out.status.success());
        assert_eq!(svc().status(&tree).unwrap().operation_in_progress, None);
        assert_eq!(
            subjects(&tree, "main..HEAD"),
            vec!["late", "third", "second", "first"]
        );
    }

    #[test]
    fn a_conflict_during_the_run_leaves_the_operation_for_conflicts() {
        if !have_git() {
            return;
        }
        let (repo, dir, tree) = rebase_fixture();
        repo.commit_file("f0.txt", "main's own first\n", "main side");
        let todo = dir.path().join("todo");
        let plan = svc().rebase_plan(&tree, "main", &todo).unwrap();
        let rows: Vec<(String, RebaseVerb)> = plan
            .rows
            .iter()
            .map(|r| (r.sha.clone(), RebaseVerb::Pick))
            .collect();
        let err = svc()
            .rebase_run(
                &tree,
                &plan.target_sha,
                &plan.head_sha,
                &plan.branch,
                &rows,
                &todo,
            )
            .unwrap_err();
        assert!(err.to_string().contains("CONFLICT"), "{err}");
        assert_eq!(
            svc()
                .status(&tree)
                .unwrap()
                .operation_in_progress
                .as_deref(),
            Some("Rebase in progress")
        );
        assert_eq!(svc().conflicts(&tree).unwrap()[0].path, "f0.txt");
        assert!(svc().operation_token(&tree).unwrap().starts_with("rebase "));
    }

    #[test]
    fn stash_list_show_and_apply_each_do_one_thing() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.write("a.txt", "stashed\n");
        repo.git(&["stash", "push", "-m", "one change"]);
        let list = svc().stash_list(repo.path()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].index, 0);
        assert!(list[0].subject.contains("one change"));
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "base\n",
            "listing changed nothing"
        );
        let shown = svc().stash_show(repo.path(), &list[0].sha).unwrap();
        assert_eq!(shown.len(), 1);
        assert_eq!(shown[0].path, "a.txt");
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "base\n",
            "showing changed nothing"
        );
        svc().stash_apply(repo.path(), &list[0].sha).unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "stashed\n"
        );
        assert_eq!(
            svc().stash_list(repo.path()).unwrap().len(),
            1,
            "apply keeps the stash"
        );
        let err = svc().stash_apply(repo.path(), &"0".repeat(40)).unwrap_err();
        assert!(err.to_string().contains("not a stash here"), "{err}");
    }

    #[test]
    fn a_rebase_on_another_branch_at_the_same_tip_replays_nothing() {
        if !have_git() {
            return;
        }
        let (_repo, dir, tree) = rebase_fixture();
        let todo = dir.path().join("todo");
        let plan = svc().rebase_plan(&tree, "main", &todo).unwrap();
        assert_eq!(plan.branch, "refs/heads/feat");
        let rows: Vec<(String, RebaseVerb)> = plan
            .rows
            .iter()
            .map(|r| (r.sha.clone(), RebaseVerb::Drop))
            .collect();
        git_in(&tree, &["checkout", "-q", "-b", "scratch"]);
        let err = svc()
            .rebase_run(
                &tree,
                &plan.target_sha,
                &plan.head_sha,
                &plan.branch,
                &rows,
                &todo,
            )
            .unwrap_err();
        assert!(err.to_string().contains("changed since the plan"), "{err}");
        // And the editor's own check, for a switch after the reread.
        let (env, args, _) = rebase_invocation(
            &todo.join("x.todo"),
            &plan.target_sha,
            &plan.head_sha,
            &plan.branch,
        );
        std::fs::create_dir_all(&todo).unwrap();
        std::fs::write(todo.join("x.todo"), "drop deadbeef\n").unwrap();
        let out = Command::new("git")
            .current_dir(&tree)
            .envs(env.iter().map(|(k, v)| (*k, v.as_str())))
            .args(&args)
            .output()
            .unwrap();
        assert!(!out.status.success());
        assert_eq!(
            subjects(&tree, "main..scratch"),
            vec!["third", "second", "first"]
        );
    }

    #[test]
    fn a_partial_clone_is_refused_before_any_other_git_command() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.git(&["config", "extensions.partialClone", "origin"]);
        let refused = |r: Result<()>| assert!(r.unwrap_err().to_string().contains("partial clone"));
        refused(svc().conflicts(repo.path()).map(|_| ()));
        refused(svc().graph(repo.path(), &["HEAD".into()], 5).map(|_| ()));
        refused(svc().blame(repo.path(), "a.txt").map(|_| ()));
        refused(svc().stash_list(repo.path()).map(|_| ()));
        refused(svc().changed_paths(repo.path(), None).map(|_| ()));
        refused(svc().operation_abort(repo.path(), "anything"));
        assert!(repo.path().join(".git/MERGE_HEAD").exists(), "nothing ran");
    }

    #[test]
    fn a_conflicted_file_git_would_convert_is_listed_with_a_problem_and_not_resolved() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.write(".gitattributes", "a.txt eol=crlf\n");
        let file = svc().conflicts(repo.path()).unwrap().remove(0);
        assert!(
            file.problem.as_deref().unwrap_or("").contains("converts"),
            "{file:?}"
        );
        assert!(file.blocks.is_empty());
        let before = std::fs::read(repo.path().join("a.txt")).unwrap();
        assert!(svc()
            .resolve_block(repo.path(), "a.txt", 0, &file.snapshot, &Choice::Ours)
            .is_err());
        assert_eq!(std::fs::read(repo.path().join("a.txt")).unwrap(), before);
    }

    #[test]
    fn a_conflicted_symbolic_link_is_never_followed() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("x", "x\n", "base");
        repo.git(&["checkout", "-b", "other"]);
        std::fs::remove_file(repo.path().join("x")).unwrap();
        std::os::unix::fs::symlink("/etc/hosts", repo.path().join("x")).unwrap();
        repo.git(&["add", "."]);
        repo.git(&["commit", "-qm", "a link"]);
        repo.git(&["checkout", "main"]);
        repo.commit_file("x", "changed\n", "changed");
        repo.git(&["checkout", "-q", "other"]);
        repo.git_allow_failure(&["merge", "main"]);
        let files = svc().conflicts(repo.path()).unwrap();
        let file = files
            .iter()
            .find(|f| f.path == "x")
            .expect("x is conflicted");
        if std::fs::symlink_metadata(repo.path().join("x"))
            .unwrap()
            .file_type()
            .is_symlink()
        {
            assert!(file
                .problem
                .as_deref()
                .unwrap_or("")
                .contains("symbolic link"));
            assert!(file.blocks.is_empty());
        }
    }

    #[test]
    fn an_abort_bound_to_a_merge_restarted_and_edited_since_does_nothing() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let shown = svc().operation_token(repo.path()).unwrap();
        repo.git(&["merge", "--abort"]);
        repo.git_allow_failure(&["merge", "other"]);
        repo.write("a.txt", "a resolution typed by hand\n");
        let err = svc().operation_abort(repo.path(), &shown).unwrap_err();
        assert!(err.to_string().contains("no longer the one shown"), "{err}");
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "a resolution typed by hand\n"
        );
    }

    #[test]
    fn the_git_processes_started_here_do_not_inherit_a_repository() {
        let command = git_command();
        let removed: Vec<String> = command
            .get_envs()
            .filter(|(_, value)| value.is_none())
            .map(|(key, _)| key.to_string_lossy().into_owned())
            .collect();
        for var in [
            "GIT_DIR",
            "GIT_WORK_TREE",
            "GIT_INDEX_FILE",
            "GIT_OBJECT_DIRECTORY",
            "GIT_COMMON_DIR",
        ] {
            assert!(removed.iter().any(|r| r == var), "{var} is inherited");
        }
    }
}
