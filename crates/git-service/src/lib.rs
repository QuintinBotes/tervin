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
//!
//! **Except for programs, on Tervin's own behalf.** A refresh, a Review read or a hunk the
//! person stages is a `git` Tervin starts without anyone asking for whatever program a
//! repository's configuration names, which an agent working in it can write. Those run
//! [`contained`]: no fsmonitor, no hook, no signature check, no textconv, and no filter
//! whose program the repository's own configuration names. Nor do they look inside a
//! submodule, whose configuration the same agent can write: it is reported once it is at
//! another commit, and an edit inside it is not. The person's own global and
//! system filters still run, so git-lfs keeps working. Nor does such a `git` fetch an
//! object a partial clone lacks from its remote. A squash or a launch the person approved
//! runs with everything in force (`run_write`).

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

pub mod carry;
pub mod checkpoint;
pub mod conflict;
pub mod diff;
pub mod history;
pub mod identity;
pub mod model;
pub mod publish;
pub mod pushed;
pub mod rewrite;

pub use checkpoint::{BlockCheckpoint, Checkpoint, STORE_BYTES};
pub use conflict::{Choice, ConflictBlock, ConflictedFile, Conflicts, Operation, Resolution};
pub use diff::parse_unified_diff;
pub use history::{Blame, BlameGroup, GraphCommit};
pub use identity::Identity;
pub use model::{
    Branch, ChangeKind, Commit, DiffLine, DiffLineKind, DiffMode, FileDiff, FileStatus, Hunk,
    RepoStatus, StageState, Worktree,
};

pub use publish::{Committed, Compared, PushOffer, Pushed, Staged, StagedId};
pub use pushed::{Bringing, OriginBranches};
pub use rewrite::{RebasePlan, RebaseRow, RebaseStep, RebaseVerb, Rebased, Stash};

use model::{change_kind_from_code, is_null_oid};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use tervin_core::binaries::{self, RunFailure};
use tervin_core::requests::{asked, Ended, Feature, To};

#[derive(Debug, thiserror::Error)]
pub enum GitError {
    #[error("`git` was not found on PATH")]
    GitMissing,
    /// The directory git was to run in is not there, which `spawn` reports with the same
    /// error kind as a missing program; [`spawn_failed`] tells the two apart.
    #[error("the directory {0} does not exist, so git was not run in it")]
    DirectoryMissing(String),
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
    /// work done somewhere else. The same holds for a path git prints: decoded lossily,
    /// `a\xff` and `a\xfe` would be one name for two files, naming neither. It is spelled
    /// here with its bytes escaped.
    #[error("path is not valid UTF-8: {0}")]
    NonUtf8Path(String),
    /// `git worktree add` reported success and `git worktree list` does not show
    /// the result. Nothing in this crate can reconcile that, and inventing a
    /// `Worktree` to return would be reporting a checkout nobody has seen.
    #[error("git created a worktree on branch {branch} but did not list it")]
    WorktreeNotListed { branch: String },
    /// git stopped at a file whose filter [`contained`] emptied, because the repository's
    /// own configuration names the filter's program.
    #[error(
        "git stopped at a file the {driver} filter converts. This repository's own configuration names that filter's program, and Tervin does not run it on its own behalf; run git in a terminal to use it. git said: {stderr}"
    )]
    FilterNotRun { driver: String, stderr: String },
    /// git needed an object a partial clone does not hold, and [`contained`] does not let
    /// it fetch one from the remote.
    #[error(
        "this repository is a partial clone and git needed an object it does not hold. Tervin does not fetch from the remote on its own behalf; fetch it in a terminal, or run git there. git said: {stderr}"
    )]
    NotFetched { stderr: String },
    /// The project's hooks made a commit of Tervin's hold other files than it was given. The
    /// branch is where it was; `commit` still holds what they wrote.
    #[error(
        "a commit hook changed {files}{}. What it wrote is in commit {commit}",
        if *.restored { "" } else { ", and the files on disk could not be put back" }
    )]
    HookChanged {
        files: String,
        commit: String,
        /// Whether the checkout's files are as they were too.
        restored: bool,
    },
    /// Tervin's own refusal, before or instead of running git.
    #[error("{0}")]
    Refused(String),
    /// A `git` still running after [`GIT_LIMIT`], for example on a network filesystem that
    /// stopped answering.
    #[error("git {args:?} had not finished after {limit:?}, so Tervin stopped it")]
    TimedOut { args: Vec<String>, limit: Duration },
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

/// Only full SHA-1 or SHA-256 object names. A revision supplied by a report must never
/// become an option or resolve differently as the checkout changes.
pub fn is_object_id(name: &str) -> bool {
    matches!(name.len(), 40 | 64) && name.bytes().all(|b| b.is_ascii_hexdigit())
}

impl DiffMode {
    fn revisions<'a>(&'a self, args: &mut Vec<&'a str>) -> Result<()> {
        match self {
            Self::Unstaged => {}
            Self::Staged => args.push("--cached"),
            Self::WorkingTree => args.push("HEAD"),
            Self::Range { base, candidate } => {
                if !is_object_id(base) || !is_object_id(candidate) {
                    return Err(GitError::Refused(
                        "A diff range needs two full commit ids.".into(),
                    ));
                }
                args.push(base);
                args.push(candidate);
            }
        }
        Ok(())
    }
}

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

/// Variables that point `git` at a repository, an index or an object store ahead of the
/// directory it runs in.
///
/// Tervin inherits its environment from whatever started it, and a shell or a hook that
/// exported `GIT_INDEX_FILE` would otherwise have Review stage a hunk into that index
/// instead of the repository `confined_to_project` allowed. Everything from `GIT_ALTERNATE…`
/// to `GIT_COMMON_DIR` is git's own list, the one `git rev-parse --local-env-vars` prints
/// and git clears when it moves into another repository; `GIT_NAMESPACE` is added because
/// it narrows which refs every command sees. A `-c` handed down from a parent `git`
/// (`GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_COUNT`) is on git's list for the same reason.
pub const REPOSITORY_VARIABLES: [&str; 16] = [
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_COUNT",
    "GIT_OBJECT_DIRECTORY",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_IMPLICIT_WORK_TREE",
    "GIT_GRAFT_FILE",
    "GIT_INDEX_FILE",
    "GIT_NO_REPLACE_OBJECTS",
    "GIT_REPLACE_REF_BASE",
    "GIT_PREFIX",
    "GIT_SHALLOW_FILE",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
];

/// Every `git` this crate starts in a repository, so the repository is the one found
/// from `cwd` and a credential prompt fails rather than wedging a background refresh.
pub(crate) fn git(cwd: &Path) -> Command {
    let mut command = Command::new("git");
    for var in REPOSITORY_VARIABLES {
        command.env_remove(var);
    }
    command.env("GIT_TERMINAL_PROMPT", "0").current_dir(cwd);
    command
}

/// Objects as their ids name them. No graft is read from a path that cannot hold one.
const AS_STORED: [(&str, &str); 2] = [
    ("GIT_NO_REPLACE_OBJECTS", "1"),
    ("GIT_GRAFT_FILE", "/dev/null/none"),
];

/// How long a `git` started on Tervin's own behalf may run before it is stopped (#511).
/// Long, because a first `status` or a worktree's checkout on a large repository is slow
/// and is not stalled.
const GIT_LIMIT: Duration = Duration::from_secs(5 * 60);

/// `command`'s output with `input` on its stdin, or [`GitError::TimedOut`] once it has run
/// for `limit`.
fn output_within(
    cwd: &Path,
    mut command: Command,
    input: Option<&[u8]>,
    limit: Duration,
) -> Result<Output> {
    use std::io::Write as _;

    fn drain(pipe: Option<impl std::io::Read + Send + 'static>) -> mpsc::Receiver<Vec<u8>> {
        let (sent, read) = mpsc::channel();
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            let all = pipe.map(|mut pipe| pipe.read_to_end(&mut bytes));
            // A read that broke off sends nothing, so half an answer is never a whole one.
            if matches!(all, Some(Ok(_))) {
                let _ = sent.send(bytes);
            }
        });
        read
    }

    let mut child = command
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| spawn_failed(cwd, e))?;
    let deadline = Instant::now() + limit;
    // On its own thread, because git can stop reading its input until its output is read.
    let written = match (input, child.stdin.take()) {
        (Some(input), Some(mut stdin)) => {
            let input = input.to_vec();
            Some(std::thread::spawn(move || stdin.write_all(&input)))
        }
        _ => None,
    };
    let (stdout, stderr) = (drain(child.stdout.take()), drain(child.stderr.take()));
    let read = |pipe: mpsc::Receiver<Vec<u8>>| {
        pipe.recv_timeout(deadline.saturating_duration_since(Instant::now()))
    };
    match (read(stdout), read(stderr)) {
        // Both pipes ended, so git has exited or is about to.
        (Ok(stdout), Ok(stderr)) => {
            let status = child.wait()?;
            // git that stops before it has read its input closes the pipe, and its own words
            // say why.
            if let (true, Some(written)) = (status.success(), written) {
                written
                    .join()
                    .map_err(|_| std::io::Error::other("git's input could not be written"))??;
            }
            Ok(Output {
                status,
                stdout,
                stderr,
            })
        }
        (Err(mpsc::RecvTimeoutError::Timeout), _) | (_, Err(mpsc::RecvTimeoutError::Timeout)) => {
            // SIGTERM, on which git removes its lock files; SIGKILL would leave an
            // `index.lock` every later git refuses on. Waited for elsewhere, because a
            // process stuck in a filesystem call does not die until the call returns.
            // SAFETY: the child has not been waited for, so its pid is still its own.
            unsafe { libc::kill(child.id() as libc::pid_t, libc::SIGTERM) };
            std::thread::spawn(move || child.wait());
            Err(GitError::TimedOut {
                args: command
                    .get_args()
                    .map(|arg| arg.to_string_lossy().into_owned())
                    .collect(),
                limit,
            })
        }
        _ => Err(std::io::Error::other("git's output could not be read").into()),
    }
}

/// The start of every diff Review reads. No external diff or textconv, whose output cannot
/// be applied back as a hunk. Prefixes named, because `diff.noprefix` drops `a/` and `b/`
/// while `git apply` strips one component regardless, which applied a hunk of `docs/a.txt`
/// to the repository's own `a.txt`.
const DIFF: [&str; 6] = [
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--src-prefix=a/",
    "--dst-prefix=b/",
];

/// What Review's diffs add to [`DIFF`]: the whole blob ids, which a hunk's digest binds
/// (`Hunk::digest`), and git's default context whatever `diff.context` says, because
/// `git apply` reads a hunk without trailing context as one at the end of the file.
const REVIEW_DIFF: [&str; 2] = ["--full-index", "--unified=3"];

/// Settings under which git starts none of the programs it would otherwise start on its
/// own, for [`contained`].
const NO_PROGRAMS: [(&str, &str); 3] = [
    // `status`, and every command that refreshes the index, asks it what changed.
    ("core.fsmonitor", "false"),
    // Every hook in a hooks directory: `worktree add` runs post-checkout, an index write
    // runs post-index-change, a ref update runs reference-transaction. A hook set as
    // `hook.<name>.command` is not stopped by this and is turned off by name.
    ("core.hooksPath", "/dev/null"),
    // `log` verifies a signed commit with `gpg.program` when this is on.
    ("log.showSignature", "false"),
];

/// The settings that name a filter's program or a hook's command, read by [`contained`].
const PROGRAM_KEYS: &str = r"^(filter\..+\.(clean|smudge|process)|hook\..+\.command)$";

/// The commands here that read or write a file's content, where a filter runs, or write
/// the index or a ref, where a hook runs. Only these pay for reading [`PROGRAM_KEYS`].
const RUNS_PROGRAMS: [&str; 12] = [
    "status",
    "diff",
    "add",
    "apply",
    "restore",
    "reset",
    "worktree",
    "branch",
    "checkout-index",
    "hash-object",
    "update-index",
    // It writes the trees it made back into the index.
    "write-tree",
];

/// A `git` started on Tervin's own behalf, and the filter drivers it emptied.
struct Contained {
    command: Command,
    emptied: Vec<String>,
}

/// A `git` that runs no program a repository's configuration names (see the crate's
/// header), for `args` in `cwd`.
///
/// A hook is turned off whatever configured it. A filter is emptied only where the
/// repository's own configuration (local or worktree scope, and what they include) names
/// its program, and is marked required, so git refuses a file that needed it rather than
/// reading or writing that file unconverted. `config_from` is every directory whose
/// configuration the command reads: `cwd`, and for `worktree remove` the worktree its
/// `status` child runs in.
fn contained(
    cwd: &Path,
    args: &[&str],
    config_from: &[&Path],
    limit: Duration,
) -> Result<Contained> {
    use std::os::unix::ffi::OsStrExt as _;

    let mut settings: Vec<(Vec<u8>, &str)> = NO_PROGRAMS
        .iter()
        .map(|(key, value)| (key.as_bytes().to_vec(), *value))
        .collect();
    // `diff` writes the index whatever `GIT_OPTIONAL_LOCKS` says, unless this is off. A list of
    // names then holds a file that was only touched; a patch and `--numstat` do not.
    settings.push((b"diff.autoRefreshIndex".to_vec(), "false"));
    let mut emptied = Vec::new();
    if args
        .first()
        .is_some_and(|verb| RUNS_PROGRAMS.contains(verb))
    {
        let mut configured = Vec::new();
        for dir in config_from {
            configured.extend(program_keys(dir, limit)?);
        }
        for (scope, key) in configured {
            if let Some(name) = key
                .strip_prefix(b"hook.")
                .and_then(|rest| rest.strip_suffix(b".command"))
            {
                settings.push(([b"hook.", name, b".enabled"].concat(), "false"));
            } else if matches!(scope.as_slice(), b"local" | b"worktree") {
                // `filter.<driver>.<clean|smudge|process>`, and a driver's name may hold dots.
                let Some(driver) = key
                    .strip_prefix(b"filter.")
                    .and_then(|rest| rest.get(..rest.iter().rposition(|b| *b == b'.')?))
                else {
                    continue;
                };
                settings.push(([b"filter.", driver, b".required"].concat(), "true"));
                emptied.push(String::from_utf8_lossy(driver).into_owned());
                settings.push((key, ""));
            }
        }
    }

    let mut command = git(cwd);
    command
        .env("GIT_OPTIONAL_LOCKS", "0")
        // Even Git versions without GIT_NO_LAZY_FETCH honor an empty transport allowlist.
        // Let Git report a refused transport rather than silently skipping the fetch.
        .env("GIT_ALLOW_PROTOCOL", "")
        .env_remove("GIT_NO_LAZY_FETCH")
        .env("GIT_CONFIG_COUNT", settings.len().to_string());
    // As variables rather than `-c`, which splits at the first `=` and so cannot name a
    // driver with `=` in it. git hands them on to the git processes it starts itself.
    for (i, (key, value)) in settings.iter().enumerate() {
        command
            .env(
                format!("GIT_CONFIG_KEY_{i}"),
                std::ffi::OsStr::from_bytes(key),
            )
            .env(format!("GIT_CONFIG_VALUE_{i}"), value);
    }
    match args.split_first() {
        // Each would run `git status` inside a checked-out submodule, as that submodule's own
        // configuration has it: git hands none of the variables above to that child.
        Some((verb @ (&"status" | &"diff"), rest)) => {
            command.args([verb, "--ignore-submodules=dirty"]).args(rest);
        }
        _ => {
            command.args(args);
        }
    }
    Ok(Contained { command, emptied })
}

/// Every setting under [`PROGRAM_KEYS`] in `dir`'s configuration, as `(scope, key)`.
///
/// Read through git with includes followed, so a key set in an included file is found
/// under its includer's scope. A read that fails answers nothing: the command that follows
/// reads the same configuration and fails on it the same way. One past `limit` is an error,
/// because the command after it may get through and run what was not read. A git older than 2.26 has no
/// `--show-scope`, and one older than 2.31 does not read `GIT_CONFIG_COUNT`; on either,
/// [`contained`] cannot turn off repository-configured programs.
fn program_keys(dir: &Path, limit: Duration) -> Result<Vec<(Vec<u8>, Vec<u8>)>> {
    let mut config = git(dir);
    config.args([
        "config",
        "--show-scope",
        "--includes",
        "--null",
        "--get-regexp",
        PROGRAM_KEYS,
    ]);
    let output = match output_within(dir, config, None, limit) {
        Ok(output) => output,
        Err(stalled @ GitError::TimedOut { .. }) => return Err(stalled),
        Err(_) => return Ok(Vec::new()),
    };
    // `--null` writes each setting as `scope NUL key LF value NUL`.
    let mut fields = output.stdout.split(|b| *b == 0);
    let mut keys = Vec::new();
    while let (Some(scope), Some(setting)) = (fields.next(), fields.next()) {
        let key = setting.split(|b| *b == b'\n').next().unwrap_or_default();
        keys.push((scope.to_vec(), key.to_vec()));
    }
    Ok(keys)
}

/// git stopping at something [`contained`] turned off, said as what it is: a filter it
/// emptied (git writes `clean filter 'x' failed` and `smudge filter x failed`), or an
/// object a partial clone would have fetched.
fn contained_refusal(emptied: &[String], stderr: &str) -> Option<GitError> {
    if stderr
        .lines()
        .any(|line| line.starts_with("fatal: transport '") && line.ends_with("' not allowed"))
    {
        return Some(GitError::NotFetched {
            stderr: stderr.to_string(),
        });
    }
    emptied
        .iter()
        .find(|driver| {
            stderr.contains(&format!("filter '{driver}' failed"))
                || stderr.contains(&format!("filter {driver} failed"))
        })
        .map(|driver| GitError::FilterNotRun {
            driver: driver.clone(),
            stderr: stderr.to_string(),
        })
}

/// A name git printed that is not UTF-8, spelled with its bytes escaped (`a\xff`).
pub(crate) fn non_utf8(bytes: &[u8]) -> GitError {
    GitError::NonUtf8Path(bytes.escape_ascii().to_string())
}

/// `-z` output as its records, each read strictly, because each names a path.
fn utf8_records(raw: &[u8]) -> Result<Vec<&str>> {
    raw.split(|b| *b == 0)
        .map(|record| std::str::from_utf8(record).map_err(|_| non_utf8(record)))
        .collect()
}

/// Why a `git` could not be started in `cwd`.
///
/// `spawn` reports a working directory that is not there with the same `NotFound` as a
/// program that is not there, because the child's `chdir` fails before git runs. Asking
/// the directory afterwards is what keeps a Thread worktree removed a moment ago from
/// being reported as git missing from PATH.
fn spawn_failed(cwd: &Path, e: std::io::Error) -> GitError {
    if e.kind() != std::io::ErrorKind::NotFound {
        GitError::Io(e)
    } else if !cwd.is_dir() {
        GitError::DirectoryMissing(cwd.display().to_string())
    } else {
        GitError::GitMissing
    }
}

/// git argument lists in this crate are `&str`; a path has to survive that.
fn path_arg(path: &Path) -> Result<&str> {
    path.to_str()
        .ok_or_else(|| GitError::NonUtf8Path(path.display().to_string()))
}

type Result<T> = std::result::Result<T, GitError>;

/// A file that is no longer what Review drew.
fn changed_since() -> GitError {
    GitError::Refused("The file changed after Review read it, so nothing was applied.".to_string())
}

/// Refuse `path` where a directory above it is a link, which every read and write follows.
fn refuse_linked(root: &Path, path: &str) -> Result<()> {
    let mut above = root.to_path_buf();
    let parts: Vec<_> = Path::new(path).components().collect();
    for part in &parts[..parts.len().saturating_sub(1)] {
        above.push(part);
        if above
            .symlink_metadata()
            .is_ok_and(|m| m.file_type().is_symlink())
        {
            return Err(GitError::Refused(format!(
                "{path} is reached through a link, {}, so Review does not read it.",
                above.display()
            )));
        }
    }
    Ok(())
}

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

impl SquashMessage<'_> {
    fn text(&self) -> String {
        let mut text = format!("{}: {}\n\n", self.task_key, self.task_title);
        if let Some(slug) = self.spec_slug {
            text.push_str(&format!("Spec: .tervin/specs/{slug}.md\n\n"));
        }
        text.push_str(&format!(
            "Co-Authored-By: {0} <{0}@tervin.invalid>\n",
            self.runtime_id
        ));
        text
    }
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

/// What [`GitService::merges_in_turn`] came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InTurn {
    /// The files after each, as a tree.
    Merged(Vec<String>),
    /// The place of the first that conflicts with what is before it, and the files it does in.
    Conflict { at: usize, files: Vec<String> },
}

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
    // even when it fails, and must not inherit this runner's lock suppression or its
    // refusal to run the programs a repository configures.
    fn run(&self, cwd: &Path, args: &[&str]) -> Result<String> {
        String::from_utf8(self.run_bytes(cwd, args, &[cwd])?).map_err(|e| non_utf8(e.as_bytes()))
    }

    /// [`Self::run`] for output that is only drawn, never handed back to git as a name: a
    /// commit's subject in whatever encoding its author wrote.
    fn run_lossy(&self, cwd: &Path, args: &[&str]) -> Result<String> {
        Ok(String::from_utf8_lossy(&self.run_bytes(cwd, args, &[cwd])?).into_owned())
    }

    /// [`Self::run`]'s output as git wrote it, reading the configuration of every
    /// directory in `config_from` for the programs [`contained`] turns off.
    fn run_bytes(&self, cwd: &Path, args: &[&str], config_from: &[&Path]) -> Result<Vec<u8>> {
        self.run_bytes_within(cwd, args, config_from, GIT_LIMIT)
    }

    fn run_bytes_within(
        &self,
        cwd: &Path,
        args: &[&str],
        config_from: &[&Path],
        limit: Duration,
    ) -> Result<Vec<u8>> {
        self.answer(
            cwd,
            args,
            contained(cwd, args, config_from, limit)?,
            None,
            limit,
        )
    }

    /// [`Self::run_exact`] with `input` on its stdin.
    fn run_input(&self, cwd: &Path, args: &[&str], input: &[u8]) -> Result<Vec<u8>> {
        self.run_stored(cwd, args, Some(input))
    }

    /// [`Self::run_bytes`] for a command that names a path, which is that file and never
    /// pathspec magic (a file called `:(top)` is one file), reading objects as they are
    /// stored: a replacement ref or a graft cannot make an id name something else.
    fn run_exact(&self, cwd: &Path, args: &[&str]) -> Result<Vec<u8>> {
        self.run_stored(cwd, args, None)
    }

    fn run_stored(&self, cwd: &Path, args: &[&str], input: Option<&[u8]>) -> Result<Vec<u8>> {
        let mut contained = contained(cwd, args, &[cwd], GIT_LIMIT)?;
        contained.command.envs(AS_STORED);
        literal_paths(&mut contained.command);
        self.answer(cwd, args, contained, input, GIT_LIMIT)
    }

    /// [`Self::run`] where each path is the one file of that name: `*.txt` is a name a file can have.
    fn run_literal(&self, root: &Path, args: &[&str]) -> Result<()> {
        let mut contained = contained(root, args, &[root], GIT_LIMIT)?;
        literal_paths(&mut contained.command);
        self.answer(root, args, contained, None, GIT_LIMIT)?;
        Ok(())
    }

    /// A contained command that reads and writes `index` in place of the checkout's own.
    fn run_on_index(&self, root: &Path, args: &[&str], index: &Path) -> Result<Vec<u8>> {
        let mut contained = contained(root, args, &[root], GIT_LIMIT)?;
        contained.command.env("GIT_INDEX_FILE", index);
        self.answer(root, args, contained, None, GIT_LIMIT)
    }

    /// A contained command's stdout, or why it failed.
    fn answer(
        &self,
        cwd: &Path,
        args: &[&str],
        Contained { command, emptied }: Contained,
        input: Option<&[u8]>,
        limit: Duration,
    ) -> Result<Vec<u8>> {
        let output = output_within(cwd, command, input, limit)?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            if let Some(refused) = contained_refusal(&emptied, &stderr) {
                return Err(refused);
            }
            if stderr.contains("not a git repository") {
                return Err(GitError::NotARepository(cwd.display().to_string()));
            }
            return Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr,
                stdout: String::new(),
            });
        }
        Ok(output.stdout)
    }

    /// Unlike `run`, writes retain both streams and the exit status: git merge
    /// reports conflicts on stdout with an empty stderr. There is no optional
    /// lock suppression here because these commands are supposed to write, and the
    /// repository's hooks, filters and signing stay in force: these are the squash and
    /// the launch the person approved, and `merge_squash` promises its hooks.
    fn run_write(&self, cwd: &Path, args: &[&str]) -> Result<Output> {
        self.run_write_env(cwd, args, &[])
    }

    fn run_write_env(&self, cwd: &Path, args: &[&str], env: &[(&str, &str)]) -> Result<Output> {
        git(cwd)
            .envs(env.iter().copied())
            .args(args)
            .output()
            .map_err(|e| spawn_failed(cwd, e))
    }

    /// The commit checked out in the repository containing `dir`, if it has one.
    pub fn head_commit(&self, dir: &Path) -> Option<String> {
        self.commit_at(dir, "HEAD")
    }

    /// The commit a full ref name, or `HEAD`, leads to now. Not for a name somebody typed: that can be
    /// an option.
    pub fn commit_at(&self, dir: &Path, full_ref: &str) -> Option<String> {
        let commit = format!("{full_ref}^{{commit}}");
        let out = self
            .run(dir, &["rev-parse", "--verify", "-q", &commit])
            .ok()?;
        Some(out.trim().to_string()).filter(|sha| !sha.is_empty())
    }

    /// Whether the repository containing `dir` holds the commit `sha`: what tells a checkout of
    /// the same project from another one put at the same path.
    pub fn has_commit(&self, dir: &Path, sha: &str) -> bool {
        !sha.starts_with('-')
            && self
                .run(dir, &["cat-file", "-e", &format!("{sha}^{{commit}}")])
                .is_ok()
    }

    /// The repository root containing `path`, if any.
    pub fn repo_root(&self, path: &Path) -> Option<PathBuf> {
        let out = self
            .run(path, &["rev-parse", "--show-toplevel"])
            .ok()?
            .trim_end_matches('\n')
            .to_string();
        if out.is_empty() {
            None
        } else {
            Some(PathBuf::from(out))
        }
    }

    /// The git directory every worktree of the repository containing `path` shares, if any.
    pub fn common_dir(&self, path: &Path) -> Option<PathBuf> {
        let out = self
            .run(
                path,
                &["rev-parse", "--path-format=absolute", "--git-common-dir"],
            )
            .ok()?;
        Some(PathBuf::from(out.trim_end_matches('\n'))).filter(|p| p.is_absolute())
    }

    /// Full repository status.
    pub fn status(&self, root: &Path) -> Result<RepoStatus> {
        let raw = self.run_bytes(
            root,
            &[
                "status",
                "--porcelain=v2",
                "--branch",
                "--untracked-files=normal",
                "-z",
            ],
            &[root],
        )?;
        let mut status = parse_status(&raw)?;
        status.root = root.display().to_string();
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

    /// The operation in progress, as git's own command and the words for it.
    fn operation(&self, root: &Path) -> Option<(&'static str, &'static str)> {
        let git_dir = self
            .run(root, &["rev-parse", "--absolute-git-dir"])
            .ok()
            .map(|s| PathBuf::from(s.trim()))?;

        OPERATIONS
            .iter()
            .find(|(marker, _, _)| git_dir.join(marker).exists())
            .map(|(_, command, label)| (*command, *label))
    }

    /// Diff for the requested change set.
    pub fn diff(&self, root: &Path, mode: DiffMode, within: &str) -> Result<Vec<FileDiff>> {
        let mut args = DIFF.to_vec();
        args.push("--find-renames");
        args.extend(REVIEW_DIFF);
        mode.revisions(&mut args)?;
        if let DiffMode::Range { base, candidate } = &mode {
            // What a merge of the range takes, whatever `diff.submodule` or a committed
            // `.gitmodules` says to leave out of a diff.
            args.extend(["--submodule=short", "--ignore-submodules=none"]);
            // Hex says only that it is a name. A tree diffs too, and a name the store
            // lacks is a refusal the caller should read as one, not as no changes.
            for id in [base, candidate] {
                let kind = self
                    .run_exact(root, &["cat-file", "-t", id])
                    .unwrap_or_default();
                if kind.trim_ascii() != b"commit" {
                    return Err(GitError::Refused(format!(
                        "A diff range needs two commits; {id} is not a commit in this repository."
                    )));
                }
            }
        }
        let pathspec: &[&str] = if within.is_empty() {
            &[]
        } else {
            &["--", within]
        };
        // Even a full object name can also name a file in the working tree.
        if matches!(mode, DiffMode::Range { .. }) && pathspec.is_empty() {
            args.push("--");
        }
        args.extend_from_slice(pathspec);
        // A repository with no commits has no HEAD to diff against. Objects as stored, as
        // `apply_patch` reads them: a replacement ref would draw one old side and apply
        // another (#589).
        let raw = match self.run_exact(root, &args) {
            Ok(raw) => raw,
            Err(GitError::CommandFailed { stderr, .. })
                if mode == DiffMode::WorkingTree
                    && (stderr.contains("unknown revision")
                        || stderr.contains("ambiguous argument 'HEAD'")
                        || stderr.contains("bad revision 'HEAD'")) =>
            {
                self.run_exact(root, &[&DIFF[..], &REVIEW_DIFF[..], pathspec].concat())?
            }
            Err(e) => return Err(e),
        };
        let mut files = parse_unified_diff(&raw)?;
        for file in &mut files {
            file.name_hunks(root);
        }
        Ok(files)
    }

    /// Diff for one path only, which is what the review pane fetches on demand.
    pub fn diff_file(&self, root: &Path, mode: DiffMode, path: &str) -> Result<Option<FileDiff>> {
        let mut args = DIFF.to_vec();
        args.extend(REVIEW_DIFF);
        mode.revisions(&mut args)?;
        args.push("--");
        args.push(path);
        let raw = self.run_exact(root, &args)?;
        let mut file = parse_unified_diff(&raw)?.into_iter().next();
        if let Some(file) = file.as_mut() {
            file.name_hunks(root);
        }
        Ok(file)
    }

    /// Untracked files have no diff against the index, so their content is shown
    /// as an all-added diff instead of an empty one.
    /// The bytes `path` had on the old side of a diff in `mode`: the index's for `Unstaged`,
    /// the last commit's otherwise.
    pub fn old_side(&self, root: &Path, mode: DiffMode, path: &str) -> Result<Vec<u8>> {
        let spec = match mode {
            DiffMode::Unstaged => format!(":{path}"),
            DiffMode::Staged | DiffMode::WorkingTree => format!("HEAD:{path}"),
            DiffMode::Range { .. } => {
                return Err(GitError::Refused(
                    "The deletion check needs a working tree or index diff.".into(),
                ))
            }
        };
        self.run_exact(root, &["cat-file", "blob", &spec])
    }

    pub fn diff_untracked(&self, root: &Path, path: &str) -> Result<Option<FileDiff>> {
        // `--no-index` follows a symlink, and against `/dev/null` one to a directory is read
        // as `<target>/null`: a file wherever the link points, outside the project or the
        // repository. An embedded repository's `sub/` is the same case without a link.
        // shortcut: such an entry is left out of Review rather than drawn as its link text,
        // and a link swapped in after this check is still followed; a per-file read that
        // refuses non-regular files would close both.
        if std::fs::metadata(root.join(path)).is_ok_and(|m| m.is_dir()) {
            return Ok(None);
        }
        // A link among the directories above it is followed by every read, so a path that
        // names only project directories can still reach a file anywhere (#672). `ls-files`
        // never lists one, so only a path asked for by name meets this.
        refuse_linked(root, path)?;
        let mut args = DIFF.to_vec();
        // The whole blob id, which is what [`Self::edit_lines`] is held to.
        args.extend(["--full-index", "--no-index", "--", "/dev/null", path]);
        let Contained { command, emptied } = contained(root, &args, &[root], GIT_LIMIT)?;
        let output = output_within(root, command, None, GIT_LIMIT)?;
        // `--no-index` exits 1 when the files differ, which is the normal case here. Past
        // that, git stopped: a file it could not read, or a filter it was not let run.
        if !matches!(output.status.code(), Some(0 | 1)) {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(contained_refusal(&emptied, &stderr).unwrap_or_else(|| {
                GitError::CommandFailed {
                    args: args.iter().map(|s| s.to_string()).collect(),
                    stderr,
                    stdout: String::new(),
                }
            }));
        }
        Ok(parse_unified_diff(&output.stdout)?
            .into_iter()
            .next()
            .map(|mut file| {
                // `--no-index` against `/dev/null` writes `new file mode`, which the parser
                // reads as `Added` — the word this codebase uses for a file that has been
                // staged. Untracked is what it actually is, and it is the marker the
                // inspector's changed-file footer already draws for the same path, so the
                // two lists agree by eye as well as by path.
                file.kind = ChangeKind::Untracked;
                file
            }))
    }

    /// Untracked files in the requested directory, as all-added diffs.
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
    pub fn diff_untracked_all(
        &self,
        root: &Path,
        limit: usize,
        within: &str,
    ) -> Result<Vec<FileDiff>> {
        // `-z` because a path may contain a newline, and `ls-files` would otherwise quote
        // it into something that is no longer the path on disk.
        let mut args = vec!["ls-files", "--others", "--exclude-standard", "-z"];
        if !within.is_empty() {
            args.extend(["--", within]);
        }
        let raw = self.run_exact(root, &args)?;
        utf8_records(&raw)?
            .into_iter()
            .filter(|path| !path.is_empty())
            .take(limit)
            .filter_map(|path| self.diff_untracked(root, path).transpose())
            .collect()
    }

    /// Every path changed in `root`: since it forked from the commit `base` where one is
    /// named (committed and uncommitted), else since HEAD. Untracked files are in both.
    ///
    /// A rename is both of its names, because another checkout editing the old one
    /// overlaps it. A name that is not UTF-8 is an error rather than a lossy spelling, so
    /// two files never read as one.
    pub fn changed_paths(&self, root: &Path, base: Option<&str>) -> Result<Vec<String>> {
        let since = match base {
            Some(base) => self
                .run(root, &["merge-base", "--end-of-options", "HEAD", base])?
                .trim()
                .to_string(),
            None => "HEAD".to_string(),
        };
        let mut args = DIFF.to_vec();
        args.extend(["--raw", "--no-renames", "-z", &since, "--"]);
        let mut listed = self.run_bytes(root, &args, &[root])?;
        // What is staged and then undone on disk is in neither the files nor a commit.
        args.insert(1, "--cached");
        listed.extend(self.run_bytes(root, &args, &[root])?);
        // `:mode mode id id status`, then the path. Only a file git gives no new id for, in the
        // same mode, may be one that was touched and not changed. That takes its content, and the
        // rest is told from ids alone, which a partial clone always has.
        let listed = utf8_records(&listed)?;
        let (entries, _) = listed.as_chunks::<2>();
        let (unsure, sure): (Vec<[&str; 2]>, Vec<_>) = entries.iter().partition(|entry| {
            let about: Vec<&str> = entry[0].trim_start_matches(':').split(' ').collect();
            matches!(about[..], [was, is, _, id, "M"]
                if was == is && was != "160000" && id.bytes().all(|b| b == b'0'))
        });
        let mut changed: std::collections::BTreeSet<&str> =
            sure.into_iter().map(|entry| entry[1]).collect();
        let unsure: Vec<&str> = unsure
            .into_iter()
            .map(|entry| entry[1])
            .filter(|path| !changed.contains(path))
            .collect();
        let top = self.repo_root(root).unwrap_or_else(|| root.to_path_buf());
        let mut counted = Vec::new();
        // As many names as fit a command line, each of 1,024 bytes at most on macOS.
        for some in unsure.chunks(500) {
            let mut args = DIFF.to_vec();
            args.extend(["--numstat", "--no-renames", "-z", &since, "--"]);
            args.extend(some);
            let mut contained = contained(&top, &args, &[root], GIT_LIMIT)?;
            literal_paths(&mut contained.command);
            counted.extend(self.answer(&top, &args, contained, None, GIT_LIMIT)?);
        }
        // `added TAB removed TAB path`.
        changed.extend(
            utf8_records(&counted)?
                .into_iter()
                .filter_map(|entry| entry.splitn(3, '\t').nth(2)),
        );
        let raw = self.run_bytes(
            root,
            &[
                "ls-files",
                "--others",
                "--exclude-standard",
                "-z",
                "--full-name",
            ],
            &[root],
        )?;
        Ok(utf8_records(&raw)?
            .into_iter()
            .chain(changed)
            .filter(|path| !path.is_empty())
            .map(str::to_string)
            .collect::<std::collections::BTreeSet<_>>()
            .into_iter()
            .collect())
    }

    /// Whether `checkout` is the root of a working tree of the repository `root` is in, by
    /// git's own answer, so a `.git` file or a `core.worktree` written into it cannot point
    /// a command somewhere else.
    pub fn is_checkout_of(&self, checkout: &Path, root: &Path) -> bool {
        let common = |dir: &Path| {
            let answer = self.run(dir, &["rev-parse", "--git-common-dir"]).ok()?;
            dir.join(answer.trim_end_matches('\n')).canonicalize().ok()
        };
        let top = self
            .repo_root(checkout)
            .and_then(|top| top.canonicalize().ok());
        // A link in the place of a worktree is another checkout by this one's name.
        top.is_some()
            && checkout.symlink_metadata().is_ok_and(|m| m.is_dir())
            && top == checkout.canonicalize().ok()
            && common(checkout).is_some()
            && common(checkout) == common(root)
    }

    /// Refused before a write Tervin makes in a partial clone, which could fetch a missing
    /// object from the remote: a press in Review is nobody asking to reach the network.
    fn refuse_partial_clone(&self, root: &Path) -> Result<()> {
        const KEYS: &str =
            r"^(extensions\.partialclone|remote\..+\.(promisor|partialclonefilter))$";
        match self.run(root, &["config", "--get-regexp", KEYS]) {
            Ok(_) => Err(GitError::Refused(
                "This repository is a partial clone, and this could fetch from its remote. Run it with git in a pane.".into(),
            )),
            Err(_) => Ok(()),
        }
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

    /// The `diff.external`, `diff.<driver>.textconv` and `diff.<driver>.command` settings the repository at
    /// `dir` sets in its own local or worktree configuration, by key. Another program that runs
    /// `git diff` here without `--no-textconv` and `--no-ext-diff` runs what they name. The
    /// person's global and system files are theirs and are not read.
    pub fn repository_diff_programs(&self, dir: &Path) -> Result<Vec<String>> {
        let mut config = git(dir);
        config
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .args([
                "config",
                "--show-scope",
                "--includes",
                "--null",
                "--get-regexp",
                r"^diff\.(external|.+\.(textconv|command))$",
            ]);
        let output = output_within(dir, config, None, GIT_LIMIT)?;
        // 1 is "no such setting"; anything else unread is refused by the caller, not skipped.
        match output.status.code() {
            Some(0) => {}
            Some(1) => return Ok(Vec::new()),
            _ => {
                return Err(std::io::Error::other(
                    "git could not read this repository's configuration",
                )
                .into())
            }
        }
        let mut fields = output.stdout.split(|b| *b == 0);
        let mut keys = Vec::new();
        while let (Some(scope), Some(setting)) = (fields.next(), fields.next()) {
            if matches!(scope, b"local" | b"worktree") {
                let key = setting.split(|b| *b == b'\n').next().unwrap_or_default();
                keys.push(String::from_utf8_lossy(key).into_owned());
            }
        }
        Ok(keys)
    }

    /// How many commits HEAD at `root` has that `commit` does not.
    pub fn commits_since(&self, root: &Path, commit: &str) -> Result<u64> {
        let range = format!("{commit}..HEAD");
        let count = self.run(root, &["rev-list", "--count", "--end-of-options", &range])?;
        count
            .trim()
            .parse()
            .map_err(|_| std::io::Error::other("git did not answer with a count").into())
    }

    /// The commit `a` and `b` last shared, as git's full id. Both are taken as values.
    pub fn merge_base(&self, root: &Path, a: &str, b: &str) -> Result<String> {
        self.run(root, &["merge-base", "--end-of-options", a, b])
            .map(|sha| sha.trim().to_string())
    }

    /// The branch the remote `origin` calls its default, as `origin/main`, when this clone recorded
    /// one: a symbolic ref only, which is what `git symbolic-ref` answers for.
    pub fn origin_default(&self, root: &Path) -> Option<String> {
        let args = ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"];
        Some(self.run(root, &args).ok()?.trim().to_string())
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
        // Lossy: a subject is only drawn, and a branch name git cannot read back as
        // UTF-8 names no ref when handed to git, which git then refuses.
        let raw = self.run_lossy(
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

    /// The submodules checked out in `root`, by path. [`Self::status`] never looks inside one, so
    /// a caller that must know a checkout holds nothing uncommitted asks each for its own.
    pub fn submodules(&self, root: &Path) -> Result<Vec<PathBuf>> {
        use std::os::unix::ffi::OsStrExt;
        let raw = self.run_bytes(root, &["ls-files", "--stage", "-z"], &[root])?;
        Ok(raw
            .split(|b| *b == 0)
            .filter(|entry| entry.starts_with(b"160000 "))
            .filter_map(|entry| entry.splitn(2, |b| *b == b'\t').nth(1))
            .map(|path| root.join(std::ffi::OsStr::from_bytes(path)))
            .filter(|path| path.join(".git").exists())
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

    /// A worktree at `commit` on no branch, for work that is thrown away with it.
    pub fn add_detached_worktree(&self, root: &Path, path: &Path, commit: &str) -> Result<()> {
        let args = ["worktree", "add", "--detach", "--", path_arg(path)?, commit];
        check_write(&args, self.run_write(root, &args)?)
    }

    /// Fetch one branch of a repository on a host the person's own `ssh` reaches, and
    /// answer the commit it named. `git fetch ssh://<alias><path> refs/heads/<branch>` into
    /// `FETCH_HEAD` only: no ref of this repository moves, nothing is forced, and the alias
    /// is resolved by the person's ssh config. `env` is the whole environment `git` and its
    /// `ssh` get, so a caller decides what a `SendEnv` could carry. Past `limit` it is stopped with
    /// its `ssh`, which would otherwise go on waiting for the host. No ref is being written, so what
    /// that can leave is a temporary pack, which git clears away itself.
    pub fn fetch_from_host(
        &self,
        root: &Path,
        alias: &str,
        path: &str,
        branch: &str,
        env: &[(std::ffi::OsString, std::ffi::OsString)],
        limit: Duration,
    ) -> Result<String> {
        // git decodes `%41` in a URL's path, which would name another directory there.
        let url = format!("ssh://{alias}{}", path.replace('%', "%25"));
        let source = format!("refs/heads/{branch}");
        // Nor a submodule's: that would reach whatever remote its own configuration names.
        let args = [
            "fetch",
            "--no-tags",
            "--no-recurse-submodules",
            &url,
            &source,
        ];
        let mut command = git(root);
        command
            .env_clear()
            .envs(env.iter().map(|(k, v)| (k, v)))
            .env("GIT_TERMINAL_PROMPT", "0")
            .args(args)
            .stdin(Stdio::null());
        let listed = asked(Feature::GitFetch, "git", To::Url(&url));
        let (status, _, stderr) =
            binaries::run_bounded_whole(&mut command, limit).map_err(|e| match e {
                RunFailure::NotStarted(why) => {
                    listed.ended(Ended::NoConnection);
                    spawn_failed(root, std::io::Error::other(why))
                }
                RunFailure::TimedOut | RunFailure::Overflow { .. } => GitError::TimedOut {
                    args: args.iter().map(|s| s.to_string()).collect(),
                    limit,
                },
            })?;
        if !status.success() {
            return Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr: String::from_utf8_lossy(&stderr).trim().to_string(),
                stdout: String::new(),
            });
        }
        // The line for this branch: a fetch that ran beside this one can have written the file since.
        let at = self.run(root, &["rev-parse", "--git-path", "FETCH_HEAD"])?;
        let text = std::fs::read_to_string(root.join(at.trim())).unwrap_or_default();
        match fetched_commit(&text, branch) {
            Some(commit) => self.resolve_commit(root, commit),
            None => Err(GitError::CommandFailed {
                args: args.iter().map(|s| s.to_string()).collect(),
                stderr: "another fetch in this repository ran at the same moment; try again".into(),
                stdout: String::new(),
            }),
        }
    }

    /// Fetch configured remotes, or explain that the repository has none.
    ///
    /// `--all` honours git's fetch configuration, including remote skip settings;
    /// it does not require a remote called `origin` and never pulls into HEAD.
    /// This blocks without a timeout. Terminal credential prompts are disabled,
    /// but a transport or credential helper can still hang; callers must keep it
    /// off the UI thread, as with the rest of this service.
    pub fn fetch_if_remote(&self, root: &Path) -> Result<Fetched> {
        let remotes = self.run(root, &["remote"])?;
        if remotes.trim().is_empty() {
            return Ok(Fetched::Skipped {
                reason: "This repository has no remote to fetch.".to_string(),
            });
        }
        self.list_fetch(root);
        let args = ["fetch", "--all"];
        check_write(&args, self.run_write(root, &args)?)?;
        Ok(Fetched::Fetched)
    }

    /// One row for each address `fetch --all` is about to reach. Whatever cannot be read here is
    /// left to the fetch, which goes ahead the same.
    fn list_fetch(&self, root: &Path) {
        let Ok(remotes) = self.run(root, &["remote", "-v"]) else {
            asked(Feature::GitFetch, "git", To::Unknown);
            return;
        };
        // Exits 1 where nothing is set, which is most repositories.
        let skips = self
            .run(
                root,
                &[
                    "config",
                    "--type=bool",
                    "--get-regexp",
                    r"^remote\..*\.(skipfetchall|skipdefaultupdate)$",
                ],
            )
            .unwrap_or_default();
        let skipped = |name: &str| {
            let of = |key: &str| {
                let line = format!("remote.{name}.{key} true");
                skips.lines().any(|set| set == line)
            };
            of("skipfetchall") || of("skipdefaultupdate")
        };
        let mut listed = Vec::new();
        for line in remotes.lines() {
            let Some((name, at)) = line.split_once('\t') else {
                continue;
            };
            let Some((url, _)) = at.rsplit_once(" (fetch)") else {
                continue;
            };
            if !skipped(name) && !listed.contains(&url) {
                asked(Feature::GitFetch, "git", To::Url(url));
                listed.push(url);
            }
        }
    }

    /// Squash `branch` into the current checkout, then commit the staged result.
    ///
    /// The caller owns the choice of checkout and its readiness for a merge;
    /// git's hooks, identity and signing configuration remain in force. This is
    /// two commands, not a transaction: a conflict stays unresolved, and a commit
    /// refusal leaves the staged result available for repair. A commit whose files a hook
    /// changed is taken off again. Retrying does not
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
        let before = self.resolve_commit(root, "HEAD")?;
        let merge = ["merge", "--squash", "--", branch];
        check_write(&merge, self.run_write(root, &merge)?)?;
        // Not read from the index where there is a choice: a `post-merge` hook has run already.
        let given = match self.contains(root, branch, &before) {
            true => self.resolve_tree(root, branch)?,
            false => self.run(root, &["write-tree"])?.trim().to_string(),
        };
        Ok(Merged {
            commit_sha: self.commit_given(root, &given, &before, &before, message)?,
        })
    }

    /// Commit what is staged on `base`, the commit `root` is at, and answer with that commit where
    /// it holds the files of the tree `given`. Otherwise the branch goes back to `back`.
    fn commit_given(
        &self,
        root: &Path,
        given: &str,
        base: &str,
        back: &str,
        message: &SquashMessage<'_>,
    ) -> Result<String> {
        let branch = self.run(root, &["symbolic-ref", "-q", "HEAD"]);
        let branch = branch.map_or_else(|_| "HEAD".into(), |b| b.trim_end().to_string());
        let commit = ["commit", "-m", &message.text()];
        let ran = self
            .run_write(root, &commit)
            .and_then(|out| check_write(&commit, out));
        let Err(e) = ran else {
            return self.unhooked(root, &branch, given, Some(base), back);
        };
        // A commit a hook made itself outlives the one that failed because of it.
        let made = self.resolve_commit(root, &branch)?;
        if made != base {
            let hooked = self.put_back(root, &branch, given, (&made, &made), back)?;
            if self.resolve_tree(root, &made)? != given {
                return Err(hooked);
            }
        } else if back != base {
            self.move_branch(root, base, back)?;
        }
        Err(e)
    }

    /// The commit `branch` is at, where it holds the files of the tree `given`, which is what
    /// Tervin asked git to put there, and so does each commit after `base`. Where a hook of the
    /// project changed them, the branch and `root`'s files go back to `back`.
    fn unhooked(
        &self,
        root: &Path,
        branch: &str,
        given: &str,
        base: Option<&str>,
        back: &str,
    ) -> Result<String> {
        let made = self.resolve_commit(root, branch)?;
        // A commit a hook adds and another that takes it back both land.
        let since = match base {
            Some(base) => self.run(root, &["rev-list", &format!("{base}..{made}")])?,
            None => String::new(),
        };
        for commit in std::iter::once(made.as_str()).chain(since.lines()) {
            if self.resolve_tree(root, commit)? != given {
                return Err(self.put_back(root, branch, given, (&made, commit), back)?);
            }
        }
        Ok(made)
    }

    /// Move `branch` from `made` back to `back`, with `root`'s files where it is still on that
    /// branch, and answer with what a hook wrote: how `hooked` differs from `given`.
    fn put_back(
        &self,
        root: &Path,
        branch: &str,
        given: &str,
        (made, hooked): (&str, &str),
        back: &str,
    ) -> Result<GitError> {
        // By name and only from that commit: a hook, or a person, can have switched branches.
        let args = ["update-ref", "-m", "tervin: merge", branch, back, made];
        check_write(&args, self.run_write(root, &args)?)?;
        let here = self.run(root, &["symbolic-ref", "-q", "HEAD"]);
        let restored = (branch == "HEAD" || here.is_ok_and(|here| here.trim_end() == branch))
            && self.files_back(root, made, back).is_ok();
        Ok(GitError::HookChanged {
            files: self.named_changes(root, given, hooked),
            commit: hooked.chars().take(12).collect(),
            restored,
        })
    }

    /// Take `root`'s index and files from the commit `made` to `back`. An edit that is in neither
    /// is kept, staged or not, and one in the way stops this with nothing changed.
    fn files_back(&self, root: &Path, made: &str, back: &str) -> Result<()> {
        // It fails where a file has an edit, which `read-tree` is the one to judge.
        let _ = self.run_write(root, &["update-index", "-q", "--refresh"]);
        // An ignored file a hook added by force was there before it, and is only untracked again.
        let added = ["diff-tree", "-r", "-z", "--name-only", "--no-renames"];
        let added = [&added[..], &["--diff-filter=A", back, made]].concat();
        let added = self.run_exact(root, &added)?;
        let ignored = self.run_exact(root, &["ls-files", "-ciz", "--exclude-standard"])?;
        let added: std::collections::HashSet<&[u8]> = added.split(|b| *b == 0).collect();
        let kept: Vec<&[u8]> = ignored
            .split(|b| *b == 0)
            .filter(|path| !path.is_empty() && added.contains(path))
            .collect();
        if !kept.is_empty() {
            let args = ["update-index", "-z", "--force-remove", "--stdin"];
            self.run_input(root, &args, &[kept.join(&0), vec![0]].concat())?;
        }
        let args = ["read-tree", "-m", "-u", made, back];
        check_write(&args, self.run_write(root, &args)?)
    }

    /// The files that differ between two trees, as a sentence names them.
    fn named_changes(&self, root: &Path, from: &str, to: &str) -> String {
        /// More names than this are a count: the sentence is read in one line.
        const NAMED: usize = 5;
        // Not `-z`: git's quoting keeps a name with a line break in it on one line.
        let args = ["-c", "core.quotePath=false", "diff-tree", "-r"];
        let args = [&args[..], &["--name-only", "--no-renames", from, to]].concat();
        let changed = self.run_lossy(root, &args).unwrap_or_default();
        let all: Vec<&str> = changed.lines().collect();
        match all.len() {
            // The answer is about a commit that differs, so there are some.
            0 => "files that could not be listed".into(),
            1 => all[0].into(),
            n if n <= NAMED => format!("{} and {}", all[..n - 1].join(", "), all[n - 1]),
            n => format!("{} and {} more", all[..NAMED].join(", "), n - NAMED),
        }
    }

    /// The commit a finished rebase of `commits` onto `onto` left `branch` at, where no hook
    /// changed what they come to; otherwise the branch goes back to `before`. A difference that is
    /// no evidence of a hook is let through, since a rebase on its own is never refused.
    pub fn unhooked_rebase(
        &self,
        root: &Path,
        branch: &str,
        onto: &str,
        commits: &[&str],
        before: &str,
    ) -> Result<String> {
        let made = self.resolve_commit(root, branch)?;
        let compared = self.replayed_tree(root, onto, commits).and_then(|given| {
            Ok((!self.drivers_differ(root, onto, before, &given, &made)?).then_some(given))
        });
        match compared {
            Ok(Some(given)) => self.unhooked(root, branch, &given, None, before),
            Ok(None) => Ok(made),
            Err(e) => {
                tracing::warn!("a rebase could not be compared with a replay of it: {e}");
                Ok(made)
            }
        }
    }

    /// Whether every file that differs between a replay and the rebase can differ with no hook: a
    /// merge driver of the project's own is told other names in each, and attributes that change
    /// on either side are read at other moments.
    fn drivers_differ(
        &self,
        root: &Path,
        onto: &str,
        before: &str,
        given: &str,
        made: &str,
    ) -> Result<bool> {
        let names = |from: &str, to: &str| {
            let args = ["diff-tree", "-r", "-z", "--name-only", "--no-renames"];
            self.run_exact(root, &[&args[..], &[from, to]].concat())
        };
        let changed = names(given, made)?;
        if changed.is_empty() {
            return Ok(false);
        }
        let base = self.merge_base(root, onto, before)?;
        for side in [onto, before] {
            let mut paths = names(&base, side)?;
            paths.push(0);
            if paths
                .split(|b| *b == 0)
                .any(|path| path.ends_with(b".gitattributes"))
            {
                return Ok(true);
            }
        }
        // shortcut: `merge.default` naming a driver is not read; do when a project sets it.
        let args = ["check-attr", "-z", "--stdin", "merge"];
        let said = self.run_input(root, &args, &changed)?;
        let fields: Vec<&[u8]> = said.split(|b| *b == 0).collect();
        let built_in: [&[u8]; 6] = [
            b"unspecified",
            b"set",
            b"unset",
            b"text",
            b"binary",
            b"union",
        ];
        Ok(fields
            .as_chunks::<3>()
            .0
            .iter()
            .all(|[_, _, driver]| !built_in.contains(driver)))
    }

    /// The tree `commits` come to, each replayed on the one before it from `onto`, by the merge a
    /// rebase uses and with no hook run.
    fn replayed_tree(&self, root: &Path, onto: &str, commits: &[&str]) -> Result<String> {
        let write = |args: &[&str]| {
            self.run_write_env(root, args, &[&AS_STORED[..], &checkpoint::AUTHOR].concat())
        };
        // `merge-tree` finds its own merge base before git 2.40, so each side is given one.
        let commit = |tree: &str, parent: Option<&str>| {
            let mut args = vec!["commit-tree", "--no-gpg-sign", "-m", "tervin: replay", tree];
            args.extend(parent.into_iter().flat_map(|parent| ["-p", parent]));
            let out = write(&args)?;
            let sha = String::from_utf8_lossy(&out.stdout).trim().to_string();
            check_write(&args, out).map(|()| sha)
        };
        let mut tree = self.resolve_tree(root, onto)?;
        for sha in commits {
            let base = commit(&self.resolve_tree(root, &format!("{sha}^"))?, None)?;
            let ours = commit(&tree, Some(&base))?;
            let theirs = commit(&self.resolve_tree(root, sha)?, Some(&base))?;
            let args = [
                "merge-tree",
                "--write-tree",
                "--no-messages",
                &ours,
                &theirs,
            ];
            let out = write(&args)?;
            // 1 is a conflict, whose tree is named before the files in it, and a rebase that did
            // not stop at one had other files. Without one the tree is the last line: a merge
            // driver can print before it.
            let conflict = out.status.code() == Some(1);
            let said = String::from_utf8_lossy(&out.stdout).into_owned();
            if !conflict {
                check_write(&args, out)?;
            }
            let named = match conflict {
                true => said.lines().next(),
                false => said.lines().last(),
            };
            tree = self.resolve_tree(root, named.unwrap_or_default())?;
        }
        Ok(tree)
    }

    /// Merge the commits `tips` one after another on `onto`, by a merge that moves no branch, runs
    /// no hook and writes no file in a checkout.
    pub fn merges_in_turn(&self, root: &Path, onto: &str, tips: &[&str]) -> Result<InTurn> {
        let write = |args: &[&str]| {
            self.run_write_env(root, args, &[&AS_STORED[..], &checkpoint::AUTHOR].concat())
        };
        let mut before = self.resolve_commit(root, onto)?;
        let mut trees = Vec::new();
        for (at, tip) in tips.iter().enumerate() {
            let tip = self.resolve_commit(root, tip)?;
            let args = [
                "merge-tree",
                "--write-tree",
                "--no-messages",
                "--name-only",
                "-z",
                &before,
                &tip,
            ];
            let out = write(&args)?;
            let said = String::from_utf8_lossy(&out.stdout).into_owned();
            let mut said = said.split('\0').filter(|part| !part.is_empty());
            if out.status.code() == Some(1) {
                return Ok(InTurn::Conflict {
                    at,
                    files: said.skip(1).map(str::to_owned).collect(),
                });
            }
            check_write(&args, out)?;
            // The tree is what git printed last: a merge driver can print before it.
            let named = said.next_back().unwrap_or_default();
            let named = named.lines().last().unwrap_or_default();
            let tree = self.resolve_tree(root, named)?;
            let args = [
                "commit-tree",
                "--no-gpg-sign",
                "-m",
                "tervin: trial",
                "-p",
                &before,
                &tree,
            ];
            let out = write(&args)?;
            let made = String::from_utf8_lossy(&out.stdout).trim().to_string();
            check_write(&args, out)?;
            before = made;
            trees.push(tree);
        }
        Ok(InTurn::Merged(trees))
    }

    /// Commit the files of `tree` in `root`, a clean checkout, with the project's hooks. A commit
    /// whose files a hook changed is taken off again.
    pub fn commit_tree(
        &self,
        root: &Path,
        tree: &str,
        message: &SquashMessage<'_>,
    ) -> Result<String> {
        let before = self.resolve_commit(root, "HEAD")?;
        let args = ["read-tree", "-m", "-u", "HEAD", tree];
        check_write(&args, self.run_write(root, &args)?)?;
        self.commit_given(root, tree, &before, &before, message)
    }

    /// Make everything `worktree`'s branch holds after `onto` one commit on it, and answer with
    /// that commit. `tip` is where the branch is now, and `onto` is below it.
    ///
    /// On the branch and not on the target, so it can be checked as the commit that will land;
    /// [`Self::fast_forward`] then lands that one or nothing. A refused commit, a hook's say, puts
    /// the branch back at `tip`, and so does one whose files a hook changed.
    pub fn squash_branch(
        &self,
        worktree: &Path,
        onto: &str,
        tip: &str,
        message: &SquashMessage<'_>,
    ) -> Result<String> {
        self.move_branch(worktree, tip, onto)?;
        let given = self.resolve_tree(worktree, tip)?;
        self.commit_given(worktree, &given, onto, tip, message)
    }

    /// Point `worktree`'s branch at `to` where it is still at `from`, in one step of git's own.
    /// No file and nothing staged is changed.
    pub fn move_branch(&self, worktree: &Path, from: &str, to: &str) -> Result<()> {
        let args = ["update-ref", "-m", "tervin: merge queue", "HEAD", to, from];
        check_write(&args, self.run_write(worktree, &args)?)
    }

    /// Whether the repository replaces or grafts commits. Review reads a commit as it is stored
    /// and git merges what stands in for it, so the two could be of different files.
    pub fn replaces_commits(&self, root: &Path) -> Result<bool> {
        let replaced = self.run(root, &["for-each-ref", "--count=1", "refs/replace"])?;
        let grafts = self.run(root, &["rev-parse", "--git-path", "info/grafts"])?;
        Ok(!replaced.trim().is_empty() || root.join(grafts.trim_end_matches('\n')).exists())
    }

    /// Whether `a` and `b` hold the same files.
    pub fn same_tree(&self, root: &Path, a: &str, b: &str) -> bool {
        matches!((self.resolve_tree(root, a), self.resolve_tree(root, b)), (Ok(a), Ok(b)) if a == b)
    }

    /// Whether `commit` is `of` or below it.
    pub fn contains(&self, root: &Path, of: &str, commit: &str) -> bool {
        self.merge_base(root, of, commit).ok().as_deref() == Some(commit)
    }

    /// Move the current checkout to `commit`, which git refuses unless nothing else was
    /// committed there meanwhile.
    pub fn fast_forward(&self, root: &Path, commit: &str) -> Result<()> {
        let args = ["merge", "--ff-only", "--end-of-options", commit];
        check_write(&args, self.run_write(root, &args)?)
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
        // Its `status` child runs in `path`, under that worktree's configuration too.
        self.run_bytes(root, &args, &[root, path])?;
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

    /// A new branch at `commit`, which nothing is checked out on. Git refuses a name that is
    /// taken, so this never moves a branch somebody has work on.
    pub fn create_branch(&self, root: &Path, name: &str, commit: &str) -> Result<()> {
        let args = ["branch", "--no-track", "--", name, commit];
        check_write(&args, self.run_write(root, &args)?)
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
        let raw = self.run_lossy(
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

    /// Refuses the whole of `paths` where one is unmerged: `add` would mark it resolved with its
    /// markers in it, and it may have become so after the list a person pressed on was drawn.
    pub fn stage(&self, root: &Path, paths: &[String]) -> Result<()> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = vec!["ls-files", "-u", "-z", "--"];
        // Without the slash, as they are added below.
        args.extend(paths.iter().map(|path| path.trim_end_matches('/')));
        let unmerged = self.run_exact(root, &args)?;
        // `mode id stage TAB path`, once for each side.
        let unmerged: std::collections::BTreeSet<&str> = utf8_records(&unmerged)?
            .into_iter()
            .filter_map(|entry| Some(entry.split_once('\t')?.1))
            .collect();
        if !unmerged.is_empty() {
            return Err(GitError::Refused(format!(
                "In conflict now: {}. Staging would mark that as resolved, so nothing was staged.",
                unmerged.into_iter().collect::<Vec<_>>().join(", ")
            )));
        }
        // `add` runs a submodule's own programs to see whether it changed (see [`contained`]);
        // `update-index` only reads which commit it is at.
        let top = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
        // A tracked file that is gone, and a folder has its name: `status` lists what is in that
        // folder under other names, and `add` would take all of it.
        let (replaced, paths): (Vec<&String>, Vec<&String>) = paths.iter().partition(|path| {
            let at = root.join(path);
            !path.ends_with('/')
                && at.symlink_metadata().is_ok_and(|at| at.is_dir())
                && !at.join(".git").exists()
                && at.canonicalize().is_ok_and(|at| at != top)
        });
        let (links, files): (Vec<&str>, Vec<&str>) = paths
            .iter()
            // `status` names an embedded repository `sub/`, which `update-index` ignores.
            .map(|path| path.trim_end_matches('/'))
            // The repository's own top, `.` included, is not a submodule of itself.
            .partition(|path| {
                let at = root.join(path);
                at.join(".git").exists() && at.canonicalize().map_or(true, |at| at != top)
            });
        for (verb, paths) in [
            (&["add", "--"][..], files),
            (&["update-index", "--add", "--"], links),
            (
                &["update-index", "--remove", "--"],
                replaced.into_iter().map(String::as_str).collect(),
            ),
        ] {
            if !paths.is_empty() {
                self.run_literal(root, &[verb, &paths].concat())?;
            }
        }
        Ok(())
    }

    pub fn unstage(&self, root: &Path, paths: &[String]) -> Result<()> {
        // `reset` with no path is the whole index.
        if paths.is_empty() {
            return Ok(());
        }
        // `restore` reads HEAD, which is not there before the first commit; `reset` does without.
        let mut args = match self.head_commit(root) {
            Some(_) => vec!["restore", "--staged", "--"],
            None => vec!["reset", "-q", "--"],
        };
        args.extend(paths.iter().map(|s| s.as_str()));
        self.run_literal(root, &args)
    }

    /// Apply a patch, used for hunk-level staging and reverting.
    ///
    /// Through `git apply` so its safety checks and whitespace handling apply, rather than
    /// Tervin editing files itself. The one exception is [`Self::reject_hunks`]'s.
    pub fn apply_patch(
        &self,
        root: &Path,
        patch: &[u8],
        reverse: bool,
        cached: bool,
    ) -> Result<()> {
        // `nowarn` over whatever `apply.whitespace` says: `fix` would stage bytes other than
        // the ones Review drew.
        // `--no-ignore-whitespace` over `apply.ignoreWhitespace`, which would match lines
        // that are not the ones it is asked to replace.
        let mut args: Vec<&str> = vec!["apply", "--whitespace=nowarn", "--no-ignore-whitespace"];
        if reverse {
            args.push("--reverse");
        }
        if cached {
            args.push("--cached");
        }
        self.run_input(root, &args, patch)?;
        Ok(())
    }

    /// Revert `selected` hunks of `diff`, a diff whose new side is the working tree.
    ///
    /// For a modified regular file, done here rather than by `git apply`, which rewrites the
    /// whole file through the checkout's filters and line-ending conversion, recreates it with
    /// the index's mode, and leaves it empty when a smudge filter fails (#589). The file's
    /// bytes must be exactly the new side Review drew (`--no-filters` hashes to the header's
    /// postimage id), only the drawn lines change, the result replaces it by rename with its
    /// mode, and a file that changed under the read is left as it was. Anything else goes to
    /// `git apply --reverse` with `patch`, as before.
    pub fn reject_hunks(
        &self,
        root: &Path,
        diff: &FileDiff,
        selected: &[usize],
        patch: &[u8],
    ) -> Result<()> {
        let at = root.join(&diff.path);
        let regular = std::fs::symlink_metadata(&at).is_ok_and(|m| m.file_type().is_file());
        // A mode change between two regular files is parsed as a type change; its lines are
        // reverted here all the same, and the mode the file has now is kept.
        let lines_only = diff.kind == ChangeKind::Modified
            || (diff.kind == ChangeKind::TypeChanged
                && diff
                    .raw_header
                    .iter()
                    .filter(|l| l.starts_with("old mode ") || l.starts_with("new mode "))
                    .all(|l| l.rsplit(' ').next().is_some_and(|m| m.starts_with("100"))));
        let Some(postimage) = diff.postimage_id().filter(|_| regular && lines_only) else {
            return self.apply_patch(root, patch, true, false);
        };
        let hunks: Vec<&Hunk> = selected.iter().filter_map(|&i| diff.hunks.get(i)).collect();
        self.replace_drawn(root, &diff.path, postimage, |bytes| {
            crate::model::reverse_hunks(bytes, &hunks).ok_or_else(changed_since)
        })
    }

    /// Replace the regular file `path` with what `change` makes of its bytes, where those are
    /// exactly the blob `drawn` that Review drew: by rename, with its mode, and only while it is
    /// the file that was read.
    fn replace_drawn(
        &self,
        root: &Path,
        path: &str,
        drawn: &str,
        change: impl FnOnce(&[u8]) -> Result<Vec<u8>>,
    ) -> Result<()> {
        use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};

        let at = root.join(path);
        let mut file = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW)
            .open(&at)?;
        let before = file.metadata()?;
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut file, &mut bytes)?;
        let hashed = self.run_input(root, &["hash-object", "--no-filters", "--stdin"], &bytes)?;
        if String::from_utf8_lossy(&hashed).trim() != drawn {
            return Err(GitError::Refused(
                "The file on disk is not byte for byte what Review shows: it changed since, or \
                 git converts it (a filter or a line-ending setting). Nothing was applied; \
                 edit it in your editor."
                    .to_string(),
            ));
        }
        let replacement = change(&bytes)?;

        let name = at
            .file_name()
            .ok_or_else(changed_since)?
            .to_string_lossy()
            .into_owned();
        let scratch = at.with_file_name(format!(
            ".{name}.tervin-reject.{}.{}",
            std::process::id(),
            before.mtime_nsec()
        ));
        // Removed on failure only once this call created it: a file already at that name is
        // somebody else's.
        let mut created = false;
        let written = (|| -> std::io::Result<()> {
            let mut out = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&scratch)?;
            created = true;
            std::io::Write::write_all(&mut out, &replacement)?;
            // After the write, which clears a set-user-ID bit on macOS.
            out.set_permissions(std::fs::Permissions::from_mode(before.mode() & 0o7777))?;
            out.sync_all()
        })();
        // The same file, unwritten since it was read and still under no link, or nothing is replaced.
        let same = refuse_linked(root, path).is_ok()
            && std::fs::symlink_metadata(&at).is_ok_and(|now| {
                (
                    now.dev(),
                    now.ino(),
                    now.len(),
                    now.mtime(),
                    now.mtime_nsec(),
                    // A chmod moves only this.
                    now.ctime(),
                    now.ctime_nsec(),
                ) == (
                    before.dev(),
                    before.ino(),
                    before.len(),
                    before.mtime(),
                    before.mtime_nsec(),
                    before.ctime(),
                    before.ctime_nsec(),
                )
            });
        // shortcut: a write landing between this check and the rename is still lost; no
        // filesystem call compares and swaps a path's contents.
        let renamed = match written {
            Ok(()) if same => std::fs::rename(&scratch, &at).map_err(GitError::from),
            Ok(()) => Err(changed_since()),
            Err(e) => Err(e.into()),
        };
        if renamed.is_err() && created {
            let _ = std::fs::remove_file(&scratch);
        }
        renamed
    }

    /// Detect a browser URL for the repository's remote, for pull-request links.
    pub fn remote_web_url(&self, root: &Path) -> Option<String> {
        normalise_remote_url(&self.remote_url(root)?)
    }

    /// Every remote as a web address, for matching a repository somebody else names (#328).
    /// Reads local configuration only.
    pub fn remote_web_urls(&self, root: &Path) -> Vec<String> {
        let names = self.run(root, &["remote"]).unwrap_or_default();
        names
            .lines()
            .filter_map(|name| self.run(root, &["remote", "get-url", "--", name]).ok())
            .filter_map(|url| normalise_remote_url(&url))
            .collect()
    }

    /// Every commit [`Self::bundle`] sends of `base..head`, newest first and as stored: one more
    /// than `most` at the most. Refused unless they are one straight line down to `base`, because
    /// a merge brings in work that no commit's own diff shows (#328).
    pub fn outgoing(
        &self,
        root: &Path,
        base: &str,
        head: &str,
        most: usize,
    ) -> Result<Vec<Outgoing>> {
        if !is_object_id(base) || !is_object_id(head) {
            return Err(GitError::Refused(
                "A range needs two full commit ids.".into(),
            ));
        }
        let raw = self.run_exact(
            root,
            &[
                "log",
                "-z",
                "--topo-order",
                "--no-show-signature",
                &format!("-{}", most + 1),
                "--format=%H%x1f%P%x1f%an <%ae>%x1f%cn <%ce>%x1f%B",
                "--end-of-options",
                &format!("{base}..{head}"),
                "--",
            ],
        )?;
        let raw = String::from_utf8_lossy(&raw);
        let mut all = Vec::new();
        let mut next = head.to_string();
        for record in raw.split('\0').filter(|record| !record.trim().is_empty()) {
            let mut fields = record.trim_start().splitn(5, '\u{1f}');
            let mut field = || fields.next().unwrap_or_default().trim().to_string();
            let (id, parent) = (field(), field());
            if id != next || !is_object_id(&parent) {
                return Err(not_straight(base));
            }
            next.clone_from(&parent);
            all.push(Outgoing {
                id,
                parent,
                author: field(),
                committer: field(),
                message: field(),
            });
        }
        if next != base && all.len() <= most {
            return Err(not_straight(base));
        }
        Ok(all)
    }

    /// `git bundle create` of `base..head` under the one name `refs/heads/<branch>` (#328),
    /// whatever the branch is called here, because a bundle carries the names its repository has.
    ///
    /// `scratch` is an empty directory of the caller's. A bare repository is made in it that
    /// borrows `root`'s objects, so nothing is copied and no ref of `root` is written.
    pub fn bundle(
        &self,
        root: &Path,
        scratch: &Path,
        base: &str,
        head: &str,
        branch: &str,
        most: u64,
    ) -> Result<Vec<u8>> {
        if !is_object_id(base) || !is_object_id(head) {
            return Err(GitError::Refused(
                "A bundle needs two full commit ids.".into(),
            ));
        }
        let shared = self
            .common_dir(root)
            .ok_or_else(|| GitError::NotARepository(root.display().to_string()))?;
        let format = if base.len() == 64 { "sha256" } else { "sha1" };
        // No template, so nothing a person's own template has is run or read here.
        self.run(
            scratch,
            &[
                "init",
                "--bare",
                "--quiet",
                "--template=",
                &format!("--object-format={format}"),
                ".",
            ],
        )?;
        let info = scratch.join("objects/info");
        std::fs::create_dir_all(&info)?;
        let mut from = shared.join("objects").into_os_string();
        from.push("\n");
        std::fs::write(
            info.join("alternates"),
            std::os::unix::ffi::OsStrExt::as_bytes(from.as_os_str()),
        )?;
        // Where a shallow clone's history ends is a file beside the objects, not in them.
        if shared.join("shallow").exists() {
            std::fs::copy(shared.join("shallow"), scratch.join("shallow"))?;
        }
        let name = format!("refs/heads/{branch}");
        self.run_exact(scratch, &["update-ref", "--end-of-options", &name, head])?;
        self.run_exact(
            scratch,
            &[
                "bundle",
                "create",
                "--quiet",
                "out.bundle",
                &format!("{base}..{name}"),
            ],
        )?;
        let made = scratch.join("out.bundle");
        let long = std::fs::metadata(&made)?.len();
        if long > most {
            return Err(GitError::Refused(format!(
                "The commits come to {} MiB, and Tervin sends at most {} MiB.",
                long / (1024 * 1024),
                most / (1024 * 1024)
            )));
        }
        Ok(std::fs::read(made)?)
    }

    /// `origin`'s URL as git's configuration spells it. A read of local configuration:
    /// `git remote get-url` contacts nothing.
    pub fn remote_url(&self, root: &Path) -> Option<String> {
        let raw = self.run(root, &["remote", "get-url", "origin"]).ok()?;
        none_if_empty(&raw)
    }
}

/// One commit as [`GitService::outgoing`] reads it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Outgoing {
    pub id: String,
    pub parent: String,
    pub author: String,
    pub committer: String,
    pub message: String,
}

fn not_straight(base: &str) -> GitError {
    GitError::Refused(format!(
        "The branch has a merge, or no longer holds {base}, so what it would send cannot be \
         shown commit by commit. Rebase it onto that commit."
    ))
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

/// Each path names one file. Git refuses this beside the other three, which a person's shell can set.
fn literal_paths(command: &mut Command) {
    command
        .env("GIT_LITERAL_PATHSPECS", "1")
        .env_remove("GIT_GLOB_PATHSPECS")
        .env_remove("GIT_NOGLOB_PATHSPECS")
        .env_remove("GIT_ICASE_PATHSPECS");
}

/// What a git directory holds during an operation, git's own command for it, and the words for it.
pub const OPERATIONS: [(&str, &str, &str); 6] = [
    ("rebase-merge", "rebase", "Rebase in progress"),
    ("rebase-apply", "rebase", "Rebase in progress"),
    ("MERGE_HEAD", "merge", "Merge in progress"),
    ("CHERRY_PICK_HEAD", "cherry-pick", "Cherry-pick in progress"),
    ("REVERT_HEAD", "revert", "Revert in progress"),
    ("BISECT_LOG", "bisect", "Bisect in progress"),
];

/// What `git status --porcelain=v2 --branch -z` printed, here or on another machine. `root` and the
/// operation in progress are the caller's to fill in: git does not print them.
pub fn parse_status(raw: &[u8]) -> Result<RepoStatus> {
    let mut status = RepoStatus::default();

    // Records are NUL-separated; a rename record is followed by a second
    // NUL-terminated field holding the original path.
    let mut records = utf8_records(raw)?.into_iter().peekable();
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
        // One space and no more: a file's name can begin with another.
        let rest = chars.as_str();
        let rest = rest.strip_prefix(' ').unwrap_or(rest);

        match tag {
            '1' => {
                if let Some(file) = parse_ordinary_entry(rest, false) {
                    status.files.push(file);
                }
            }
            '2' => {
                // Rename or copy: the original path is the next record.
                let original = records.next().map(|s| s.to_string());
                if let Some(mut file) = parse_ordinary_entry(rest, true) {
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
    Ok(status)
}

/// `# branch.oid …`, `# branch.head …`, `# branch.upstream …`, `# branch.ab …`
fn parse_branch_header(header: &str, status: &mut RepoStatus) {
    if let Some(rest) = header.strip_prefix("branch.oid ") {
        if rest != "(initial)" {
            status.head_sha = Some(rest.trim().to_string());
        }
    } else if let Some(rest) = header.strip_prefix("branch.head ") {
        // As it is: the record ends at a NUL, and git lets a branch end in a no-break space.
        let name = rest;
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
/// `<XY> <sub> <mH> <mI> <mW> <hH> <hI> [<X><score> ]<path>`, the score only where the record is a
/// rename or a copy: a changed file can be called `R100 notes`.
fn parse_ordinary_entry(rest: &str, scored: bool) -> Option<FileStatus> {
    let mut fields = rest.split(' ');
    let xy = fields.next()?;
    let x = xy.chars().next()?;
    let y = xy.chars().nth(1)?;

    // Skip <sub> <mH> <mI> <mW> <hH> <hI>.
    for _ in 0..6 {
        fields.next()?;
    }

    if scored {
        fields.next()?;
    }
    let remainder = fields.collect::<Vec<&str>>().join(" ");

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

/// The commit a `FETCH_HEAD` names for `branch`.
fn fetched_commit<'a>(fetch_head: &'a str, branch: &str) -> Option<&'a str> {
    let named = format!("branch '{branch}' of ");
    fetch_head.lines().find_map(|line| {
        let mut fields = line.splitn(3, '\t');
        let commit = fields.next()?;
        fields.nth(1)?.starts_with(&named).then_some(commit)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A throwaway repository with a deterministic identity, so tests never
    /// depend on the developer's own git configuration.
    pub(crate) struct TempRepo {
        dir: tempfile::TempDir,
    }

    impl TempRepo {
        pub(crate) fn new() -> Self {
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

        pub(crate) fn path(&self) -> &Path {
            self.dir.path()
        }

        pub(crate) fn write(&self, name: &str, content: &str) {
            let p = self.path().join(name);
            if let Some(parent) = p.parent() {
                std::fs::create_dir_all(parent).unwrap();
            }
            std::fs::write(p, content).unwrap();
        }

        pub(crate) fn git(&self, args: &[&str]) {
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

        pub(crate) fn read_git(&self, args: &[&str]) -> String {
            let out = self.git_output(args);
            assert!(out.status.success(), "git {args:?}: {out:?}");
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        }

        /// Run a command that is expected to fail, such as a conflicting merge.
        pub(crate) fn git_allow_failure(&self, args: &[&str]) {
            let _ = Command::new("git")
                .current_dir(self.path())
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .args(args)
                .output()
                .unwrap();
        }

        pub(crate) fn commit_file(&self, name: &str, content: &str, message: &str) {
            self.write(name, content);
            self.git(&["add", "."]);
            self.git(&["commit", "-m", message]);
        }
    }

    pub(crate) fn svc() -> GitService {
        GitService::new()
    }

    /// A contributor without git installed should not see a red suite.
    pub(crate) fn have_git() -> bool {
        svc().is_available()
    }

    #[test]
    fn status_names_a_file_that_starts_with_a_space_or_looks_like_a_rename_score() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.write("R100 notes", "one\n");
        repo.commit_file("C1 x", "one\n", "first");
        repo.write("R100 notes", "two\n");
        repo.write("C1 x", "two\n");
        repo.write(" new", "x");
        let status = svc().status(repo.path()).unwrap();
        let mut paths: Vec<&str> = status.files.iter().map(|f| f.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, [" new", "C1 x", "R100 notes"]);
    }

    #[test]
    fn a_file_named_like_a_pattern_is_staged_and_unstaged_alone() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("*.txt", "one\n", "first");
        repo.write("*.txt", "two\n");
        repo.write("private.txt", "not to be staged\n");
        let named = ["*.txt".to_string()];
        let staged = || -> Vec<String> {
            let status = svc().status(repo.path()).unwrap();
            let staged = status.files.into_iter();
            let staged = staged.filter(|f| f.stage == StageState::Staged);
            staged.map(|f| f.path).collect()
        };

        svc().stage(repo.path(), &named).unwrap();
        assert_eq!(staged(), ["*.txt"]);

        svc()
            .stage(repo.path(), &["private.txt".to_string()])
            .unwrap();
        svc().unstage(repo.path(), &named).unwrap();
        assert_eq!(staged(), ["private.txt"]);
    }

    #[test]
    fn a_file_that_became_a_conflict_is_never_staged_as_resolved() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "first");
        repo.commit_file("b.txt", "one\n", "second");
        repo.git(&["checkout", "-q", "-b", "other"]);
        repo.commit_file("a.txt", "theirs\n", "theirs");
        repo.git(&["checkout", "-q", "main"]);
        repo.commit_file("a.txt", "ours\n", "ours");
        repo.git_allow_failure(&["merge", "other"]);
        repo.write("b.txt", "two\n");

        let drawn = ["b.txt".to_string(), "a.txt".to_string()];
        let why = svc().stage(repo.path(), &drawn).unwrap_err().to_string();
        assert!(why.contains("a.txt") && !why.contains("b.txt"), "{why}");
        let files = svc().status(repo.path()).unwrap().files;
        let stages: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.stage)).collect();
        assert!(
            stages.contains(&("a.txt", StageState::Conflicted)),
            "{stages:?}"
        );
        assert!(
            stages.contains(&("b.txt", StageState::Unstaged)),
            "{stages:?}"
        );
        // `status` names a repository inside this one with a slash, and it may be a file since.
        assert!(svc().stage(repo.path(), &["a.txt/".to_string()]).is_err());
        assert_ne!(repo.read_git(&["ls-files", "-u"]), "");
        svc().stage(repo.path(), &drawn[..1]).unwrap();
    }

    #[test]
    fn everything_is_unstaged_before_the_first_commit_and_stays_on_disk() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.write("a[1].txt", "one\n");
        repo.write("sub/b.txt", "one\n");
        repo.git(&["add", "."]);
        repo.write("sub/b.txt", "two\n");
        let staged = ["a[1].txt".to_string(), "sub/b.txt".to_string()];
        svc().unstage(repo.path(), &[]).unwrap();
        assert_eq!(repo.read_git(&["ls-files"]), "a[1].txt\nsub/b.txt");
        svc().unstage(repo.path(), &staged[..1]).unwrap();
        assert_eq!(repo.read_git(&["ls-files"]), "sub/b.txt");
        svc().unstage(repo.path(), &staged).unwrap();
        assert_eq!(repo.read_git(&["ls-files"]), "");
        let kept = std::fs::read_to_string(repo.path().join("sub/b.txt")).unwrap();
        assert_eq!(kept, "two\n");
    }

    #[test]
    fn no_diff_rewrites_the_index_or_lists_a_file_only_touched() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        for name in ["touched", "changed", "mode", "tab\there", "gone"] {
            repo.commit_file(name, "one\n", name);
        }
        let old = std::time::UNIX_EPOCH + Duration::from_secs(1_500_000_000);
        let file = std::fs::File::options()
            .write(true)
            .open(repo.path().join("touched"))
            .unwrap();
        file.set_modified(old).unwrap();
        repo.write("changed", "two\n");
        repo.write("tab\there", "two\n");
        repo.write("empty", "");
        repo.git(&["add", "empty"]);
        std::fs::remove_file(repo.path().join("gone")).unwrap();
        let mode = std::os::unix::fs::PermissionsExt::from_mode(0o755);
        std::fs::set_permissions(repo.path().join("mode"), mode).unwrap();

        let index = || std::fs::read(repo.path().join(".git/index")).unwrap();
        let before = index();
        let drawn = svc()
            .diff(repo.path(), DiffMode::Unstaged, "")
            .unwrap()
            .len();
        svc().diff(repo.path(), DiffMode::WorkingTree, "").unwrap();
        let touched = svc().diff_file(repo.path(), DiffMode::Unstaged, "touched");
        let paths = svc().changed_paths(repo.path(), None).unwrap();
        assert!(index() == before, "a diff wrote the index");
        assert_eq!(drawn, 4);
        assert!(touched.unwrap().is_none());
        assert_eq!(paths, ["changed", "empty", "gone", "mode", "tab\there"]);
    }

    #[test]
    fn a_deleted_file_is_staged_without_the_folder_that_took_its_name() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("config", "one\n", "first");
        std::fs::remove_file(repo.path().join("config")).unwrap();
        repo.write("config/private.txt", "not to be staged\n");
        svc().stage(repo.path(), &["config".to_string()]).unwrap();
        let files = svc().status(repo.path()).unwrap().files;
        let staged: Vec<_> = files
            .iter()
            .filter(|f| f.stage == StageState::Staged)
            .map(|f| (f.path.as_str(), f.index_change))
            .collect();
        assert_eq!(staged, [("config", Some(ChangeKind::Deleted))]);
    }

    #[test]
    fn a_name_is_one_file_whatever_pathspec_settings_the_shell_had() {
        let mut command = Command::new("git");
        command
            .env("GIT_GLOB_PATHSPECS", "1")
            .env("GIT_ICASE_PATHSPECS", "1");
        literal_paths(&mut command);
        let set: Vec<_> = command
            .get_envs()
            .filter(|(_, value)| value.is_some())
            .collect();
        assert_eq!(
            set,
            [("GIT_LITERAL_PATHSPECS".as_ref(), Some("1".as_ref()))]
        );
    }

    #[test]
    fn a_git_that_stalls_is_stopped_and_the_caller_is_told() {
        // git opens `HEAD` to find the repository, and opening a fifo nobody writes to
        // blocks for ever.
        let repo = TempRepo::new();
        let head = repo.path().join(".git/HEAD");
        std::fs::remove_file(&head).unwrap();
        let made = Command::new("mkfifo").arg(&head).status().unwrap();
        assert!(made.success());

        // `status` stalls one `git` earlier, reading which programs to turn off: that read
        // must not answer "none" and let the status through.
        for (args, stalled) in [
            (["rev-parse", "HEAD"], "rev-parse"),
            (["status", "-z"], "config"),
        ] {
            let err = GitService
                .run_bytes_within(
                    repo.path(),
                    &args,
                    &[repo.path()],
                    Duration::from_millis(300),
                )
                .unwrap_err();
            assert!(
                matches!(&err, GitError::TimedOut { args, .. } if args[0] == stalled),
                "{err}"
            );
        }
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
    fn a_branch_that_ends_in_a_no_break_space_keeps_it() {
        // Git allows it, and without it the name is another branch's.
        let mut status = RepoStatus::default();
        parse_branch_header("branch.head feature\u{a0}", &mut status);
        assert_eq!(status.branch.as_deref(), Some("feature\u{a0}"));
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
                .diff(repo.path(), DiffMode::WorkingTree, "")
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

        let diffs = svc().diff_untracked_all(repo.path(), 200, "").unwrap();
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
    fn an_untracked_link_to_a_directory_reads_nothing_from_where_it_points() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(outside.path().join("null"), "outside the project\n").unwrap();
        std::fs::create_dir(repo.path().join("docs")).unwrap();
        std::os::unix::fs::symlink(outside.path(), repo.path().join("docs/link")).unwrap();

        let diffs = svc().diff_untracked_all(repo.path(), 200, "").unwrap();
        assert!(
            diffs.iter().all(|d| !d.path.starts_with("docs/link")),
            "Review drew a file from the link's target: {:?}",
            diffs.iter().map(|d| &d.path).collect::<Vec<_>>()
        );
        assert!(svc()
            .diff_untracked(repo.path(), "docs/link")
            .unwrap()
            .is_none());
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

        let diffs = svc().diff_untracked_all(repo.path(), 2, "").unwrap();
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

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].path, "a.txt");
        assert_eq!(diffs[0].added_lines, 1);
        assert_eq!(diffs[0].removed_lines, 1);
        assert_eq!(diffs[0].hunks.len(), 1);
    }

    #[test]
    fn a_range_diff_between_two_commits_lists_the_files_and_hunks_git_does() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\nthree\n", "base");
        let head = |repo: &TempRepo| {
            let out = repo.git_output(&["rev-parse", "HEAD"]);
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        };
        let base = head(&repo);
        repo.commit_file("a.txt", "one\nTWO\nthree\n", "candidate");
        repo.commit_file("b.txt", "new\n", "candidate two");
        let candidate = head(&repo);
        // Uncommitted work is not in the range.
        repo.write("a.txt", "dirty\n");

        let diffs = svc()
            .diff(
                repo.path(),
                DiffMode::Range {
                    base: base.clone(),
                    candidate: candidate.clone(),
                },
                "",
            )
            .unwrap();
        let paths: Vec<&str> = diffs.iter().map(|d| d.path.as_str()).collect();
        assert_eq!(paths, ["a.txt", "b.txt"]);
        assert_eq!(diffs[0].added_lines, 1);
        assert_eq!(diffs[0].removed_lines, 1);
        assert_eq!(diffs[0].hunks.len(), 1);

        // Only object names: anything else could be read by git as an option.
        for (base, candidate) in [
            ("--output=/tmp/x".to_string(), candidate.clone()),
            (base.clone(), "HEAD".to_string()),
            (base.clone(), String::new()),
        ] {
            assert!(svc()
                .diff(repo.path(), DiffMode::Range { base, candidate }, "")
                .is_err());
        }

        // A tree is an object id too, and an id nothing in the store names reads as
        // an empty diff rather than a refusal: both ends must be commits here.
        let tree = String::from_utf8(repo.git_output(&["rev-parse", "HEAD^{tree}"]).stdout)
            .unwrap()
            .trim()
            .to_string();
        for (base, candidate) in [
            (tree.clone(), candidate.clone()),
            (base.clone(), "0".repeat(40)),
        ] {
            let refused = svc()
                .diff(repo.path(), DiffMode::Range { base, candidate }, "")
                .unwrap_err();
            assert!(refused.to_string().contains("commit"), "{refused}");
        }
    }

    /// `.gitmodules` is a committed file, so whoever wrote the candidate could otherwise
    /// leave its submodule change out of the diff a person merges by.
    #[test]
    fn a_range_shows_a_submodule_change_the_repository_asks_git_to_ignore() {
        let repo = TempRepo::new();
        let head = || {
            let out = repo.git_output(&["rev-parse", "HEAD"]);
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        };
        let link = |id: &str| {
            let entry = format!("160000,{},s", id.repeat(40));
            repo.git_output(&["update-index", "--add", "--cacheinfo", &entry]);
            repo.git_output(&["commit", "-q", "-m", id]);
        };
        repo.commit_file(
            ".gitmodules",
            "[submodule \"s\"]\n\tpath = s\n\turl = ./s\n\tignore = all\n",
            "modules",
        );
        repo.git_output(&["config", "diff.submodule", "log"]);
        link("1");
        let base = head();
        link("2");
        let candidate = head();
        assert_ne!(base, candidate);
        let diffs = svc()
            .diff(repo.path(), DiffMode::Range { base, candidate }, "")
            .unwrap();
        let paths: Vec<&str> = diffs.iter().map(|d| d.path.as_str()).collect();
        assert_eq!(paths, ["s"]);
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

        let diffs = svc().diff(repo.path(), DiffMode::WorkingTree, "");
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

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let file = &diffs[0];
        assert_eq!(file.hunks.len(), 2, "expected two separate hunks");

        // Stage only the second hunk.
        let patch = file.patch_for_hunks(&[1], false).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        let staged = svc().diff(repo.path(), DiffMode::Staged, "").unwrap();
        let staged_added: Vec<String> = staged[0]
            .hunks
            .iter()
            .flat_map(|h| h.lines.iter())
            .filter(|l| l.kind == DiffLineKind::Added)
            .map(|l| l.content.clone())
            .collect();
        assert_eq!(staged_added, vec!["CHANGED 18".to_string()]);
    }

    /// `prefix` filler lines, a seven-line block whose fourth line is `first`, three more
    /// filler lines, the same block with `second`, and filler after: two blocks `git apply`
    /// can mistake for each other.
    fn twin_blocks(prefix: std::ops::RangeInclusive<u32>, first: &str, second: &str) -> String {
        let block = |mid: &str| format!("b1\nb2\nb3\n{mid}\nb5\nb6\nb7\n");
        let filler =
            |r: std::ops::RangeInclusive<u32>| -> String { r.map(|i| format!("f{i}\n")).collect() };
        format!(
            "{}{}g1\ng2\ng3\n{}{}",
            filler(prefix),
            block(first),
            block(second),
            filler(100..=106)
        )
    }

    #[test]
    fn staging_one_hunk_stages_the_block_it_was_drawn_at_not_its_twin() {
        if !have_git() {
            return;
        }
        // Review round 1 on #156: identical blocks at index lines 17-23 and 27-33, ten lines
        // prepended and the first block's `old` made `new`. The second hunk alone is
        // `@@ -17,7 +27,7 @@`, and `git apply` looks first at line 27, the twin.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", &twin_blocks(1..=16, "old", "old"), "initial");
        let prepended: String = (0..10).map(|i| format!("p{i}\n")).collect();
        repo.write(
            "a.txt",
            &format!("{prepended}{}", twin_blocks(1..=16, "new", "old")),
        );

        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(file.hunks.len(), 2);
        let patch = file.patch_for_hunks(&[1], false).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        let staged = repo.read_git(&["show", ":a.txt"]);
        assert_eq!(staged, twin_blocks(1..=16, "new", "old").trim_end());
    }

    #[test]
    fn rejecting_one_hunk_reverts_the_block_it_was_drawn_at_not_its_twin() {
        if !have_git() {
            return;
        }
        // The reverse case: the working copy drops ten lines from the top and makes the first
        // block `new`, equal to its twin. Reverting the second hunk alone starts at the old
        // side's line 17, where the twin now is.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", &twin_blocks(1..=16, "old", "new"), "initial");
        let edited = twin_blocks(11..=16, "new", "new");
        repo.write("a.txt", &edited);

        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(file.hunks.len(), 2);
        let patch = file.patch_for_hunks(&[1], true).unwrap();
        svc()
            .reject_hunks(repo.path(), &file, &[1], &patch)
            .unwrap();

        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            twin_blocks(11..=16, "old", "new")
        );
    }

    /// Reject one hunk of `a.txt` the way Review does: the unstaged diff, then its patch.
    fn reject_first_hunk(repo: &Path) -> Result<()> {
        let file = svc()
            .diff_file(repo, DiffMode::Unstaged, "a.txt")?
            .expect("a.txt has no diff");
        let patch = file.patch_for_hunks(&[0], true).expect("no patch");
        svc().reject_hunks(repo, &file, &[0], &patch)
    }

    #[test]
    fn rejecting_a_hunk_keeps_an_owner_only_file_owner_only() {
        // #589 case 3.
        use std::os::unix::fs::PermissionsExt;
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\n", "initial");
        repo.write("a.txt", "one\nTWO\n");
        let at = repo.path().join("a.txt");
        std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o600)).unwrap();

        reject_first_hunk(repo.path()).unwrap();

        assert_eq!(std::fs::read_to_string(&at).unwrap(), "one\ntwo\n");
        let mode = std::fs::metadata(&at).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "the file was recreated as {mode:o}");
    }

    #[test]
    fn a_reject_under_a_line_ending_conversion_changes_no_byte_it_did_not_show() {
        // #589 case 1: git compares the converted text, and its rewrite converts every line.
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file(".gitattributes", "a.txt text eol=crlf\n", "attributes");
        repo.commit_file("a.txt", "a\nb\nc\n", "initial");
        // The last line was saved with a bare LF, which Review's diff cannot show.
        let edited = "a\r\nB\r\nc\n";
        repo.write("a.txt", edited);

        let result = reject_first_hunk(repo.path());

        let now = std::fs::read(repo.path().join("a.txt")).unwrap();
        assert!(
            now == edited.as_bytes() || now == b"a\r\nb\r\nc\n",
            "{result:?}: {:?}",
            String::from_utf8_lossy(&now)
        );
    }

    #[test]
    fn a_replacement_ref_does_not_change_what_review_reads_as_the_old_side() {
        // #589 case 4: the diff read replaced objects, and `git apply` stored ones.
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let stored = repo.read_git(&["rev-parse", "HEAD:a.txt"]);
        repo.write("other.txt", "zzz\n");
        let other = repo.read_git(&["hash-object", "-w", "other.txt"]);
        std::fs::remove_file(repo.path().join("other.txt")).unwrap();
        repo.git(&["replace", &stored, &other]);
        repo.write("a.txt", "two\n");

        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        let removed: Vec<_> = file.hunks[0]
            .lines
            .iter()
            .filter(|l| l.kind == DiffLineKind::Removed)
            .map(|l| l.content.as_str())
            .collect();
        assert_eq!(removed, ["one"]);
        reject_first_hunk(repo.path()).unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "one\n"
        );
    }

    #[test]
    fn a_reject_restores_a_missing_final_newline_and_takes_one_away() {
        if !have_git() {
            return;
        }
        for (committed, edited) in [("a\nb", "a\nB\n"), ("a\nb\n", "a\nB"), ("x", "")] {
            let repo = TempRepo::new();
            repo.commit_file("a.txt", committed, "initial");
            repo.write("a.txt", edited);
            reject_first_hunk(repo.path()).unwrap();
            assert_eq!(
                std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
                committed
            );
        }
    }

    #[test]
    fn a_reject_of_every_hunk_restores_the_whole_file() {
        if !have_git() {
            return;
        }
        let original: String = (1..=40).map(|i| format!("line {i}\n")).collect();
        let edited = original
            .replace("line 2\n", "")
            .replace("line 20\n", "line 20\nadded\n")
            .replace("line 39\n", "LINE 39\n");
        let repo = TempRepo::new();
        repo.commit_file("a.txt", &original, "initial");
        repo.write("a.txt", &edited);
        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(file.hunks.len(), 3);
        let patch = file.patch_for_hunks(&[0, 1, 2], true).unwrap();
        svc()
            .reject_hunks(repo.path(), &file, &[0, 1, 2], &patch)
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            original
        );
    }

    #[test]
    fn a_failed_reject_leaves_a_file_at_its_scratch_name_alone() {
        // Review round 1, finding 1: the scratch name was removed whoever had made it.
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.write("a.txt", "two\n");
        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        let patch = file.patch_for_hunks(&[0], true).unwrap();
        // The name this call will pick, taken already.
        let nsec = {
            use std::os::unix::fs::MetadataExt;
            std::fs::metadata(repo.path().join("a.txt"))
                .unwrap()
                .mtime_nsec()
        };
        let theirs = format!(".a.txt.tervin-reject.{}.{nsec}", std::process::id());
        repo.write(&theirs, "keep me\n");

        assert!(svc()
            .reject_hunks(repo.path(), &file, &[0], &patch)
            .is_err());
        assert_eq!(
            std::fs::read_to_string(repo.path().join(&theirs)).unwrap(),
            "keep me\n"
        );
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "two\n"
        );
    }

    #[test]
    fn a_reject_beside_a_blank_line_printed_bare_reverts_the_hunk() {
        // Review round 1, P2: `diff.suppressBlankEmpty` prints empty context as "\n".
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.git(&["config", "diff.suppressBlankEmpty", "true"]);
        repo.commit_file("a.txt", "a\n\nb\n", "initial");
        repo.write("a.txt", "a\n\nB\n");
        reject_first_hunk(repo.path()).unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "a\n\nb\n"
        );
    }

    #[test]
    fn a_reject_of_a_file_whose_executable_bit_changed_keeps_the_bit_and_reverts_the_lines() {
        // Review round 1, finding 2: the mode change made it a type change, and git apply.
        use std::os::unix::fs::PermissionsExt;
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.git(&["config", "core.fileMode", "true"]);
        repo.commit_file("a.txt", "one\ntwo\n", "initial");
        repo.write("a.txt", "one\nTWO\n");
        let at = repo.path().join("a.txt");
        std::fs::set_permissions(&at, std::fs::Permissions::from_mode(0o700)).unwrap();

        reject_first_hunk(repo.path()).unwrap();

        assert_eq!(std::fs::read_to_string(&at).unwrap(), "one\ntwo\n");
        let mode = std::fs::metadata(&at).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700, "{mode:o}");
    }

    const SMUDGE_FAILS_CHILD: &str = "TERVIN_TEST_SMUDGE_FAILS";

    #[test]
    fn a_reject_under_a_smudge_filter_that_fails_does_not_empty_the_file() {
        // #589 case 2: git removed the file and then could not write it back. The person's
        // own configuration names the filter, so it is not one Tervin turns off.
        if !have_git() {
            return;
        }
        if let Ok(repo) = std::env::var(SMUDGE_FAILS_CHILD) {
            let _ = reject_first_hunk(Path::new(&repo));
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\ntwo\n", "initial");
        repo.commit_file(".gitattributes", "a.txt filter=broken\n", "attributes");
        repo.write("a.txt", "one\nTWO\n");
        let dir = scratch();
        let global = dir.path().join("gitconfig");
        std::fs::write(
            &global,
            "[filter \"broken\"]\n\tclean = cat\n\tsmudge = false\n\trequired = true\n",
        )
        .unwrap();

        let child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::a_reject_under_a_smudge_filter_that_fails_does_not_empty_the_file",
                "--nocapture",
            ])
            .env(SMUDGE_FAILS_CHILD, repo.path())
            .env("GIT_CONFIG_GLOBAL", &global)
            .output()
            .unwrap();
        assert!(child.status.success(), "{child:?}");
        let now = std::fs::read_to_string(repo.path().join("a.txt")).unwrap();
        assert!(now == "one\nTWO\n" || now == "one\ntwo\n", "{now:?}");
    }

    #[test]
    fn a_hunk_read_under_zero_context_is_staged_where_it_was_drawn() {
        if !have_git() {
            return;
        }
        // Review of feat-review-hunks: with `diff.context=0` a hunk has no context, and
        // `git apply` takes the missing trailing context to mean the end of the file.
        let repo = TempRepo::new();
        repo.git(&["config", "diff.context", "0"]);
        let original: String = (1..=66).map(|i| format!("line {i}\n")).collect();
        repo.commit_file("a.txt", &original, "initial");
        let edited = original.replace("line 8\n", "line 8\ninserted\n");
        repo.write("a.txt", &edited);

        let file = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        let patch = file.patch_for_hunks(&[0], false).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        assert_eq!(repo.read_git(&["show", ":a.txt"]), edited.trim_end());
    }

    #[test]
    fn a_revert_after_the_file_changed_discards_the_hunk_that_was_shown_or_nothing() {
        if !have_git() {
            return;
        }
        // #156 (spec 037 T055): draw two hunks, add a third above them on disk, then revert
        // the one that was second. Its index now names another hunk; its digest names none.
        let repo = TempRepo::new();
        let original: String = (1..=40).map(|i| format!("line {i}\n")).collect();
        repo.commit_file("a.txt", &original, "initial");
        let drawn = original
            .replace("line 20\n", "TWENTY\n")
            .replace("line 35\n", "THIRTY-FIVE\n");
        repo.write("a.txt", &drawn);
        let shown = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(shown.hunks.len(), 2);
        let second = shown.hunks[1].digest.clone();

        let now = drawn.replace("line 3\n", "THREE\n");
        repo.write("a.txt", &now);
        let fresh = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(fresh.hunks.len(), 3);
        assert_eq!(fresh.select(&[second]), None, "a changed file is refused");
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            now
        );

        // Unchanged since it was drawn, the same digest reverts that hunk and only it.
        let first = fresh.hunks[0].digest.clone();
        let picked = fresh.select(&[fresh.hunks[2].digest.clone()]).unwrap();
        assert_eq!(picked, vec![2]);
        let patch = fresh.patch_for_hunks(&picked, true).unwrap();
        svc()
            .reject_hunks(repo.path(), &fresh, &picked, &patch)
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            now.replace("THIRTY-FIVE\n", "line 35\n")
        );
        assert_eq!(fresh.select(std::slice::from_ref(&first)), Some(vec![0]));
        let after = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(
            after.select(&[first]),
            None,
            "every digest of a changed file moves"
        );
    }

    #[test]
    fn a_hunk_drawn_on_an_emptied_file_does_not_stage_its_deletion() {
        if !have_git() {
            return;
        }
        // Review round 1 on #156: the hunk of an emptied file and of the same file deleted
        // are the same bytes; the header that deletes it is not.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "old\n", "initial");
        repo.write("a.txt", "");
        let shown = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        std::fs::remove_file(repo.path().join("a.txt")).unwrap();
        let fresh = svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "a.txt")
            .unwrap()
            .unwrap();
        assert_eq!(fresh.hunks[0].raw, shown.hunks[0].raw);
        assert_eq!(fresh.select(&[shown.hunks[0].digest.clone()]), None);
    }

    #[test]
    fn the_same_hunk_in_another_repository_has_another_digest() {
        if !have_git() {
            return;
        }
        // A project switch between drawing and Accept resolves the same arguments in another
        // repository; the digest says which one it was drawn from.
        let [one, two] = [TempRepo::new(), TempRepo::new()];
        for repo in [&one, &two] {
            repo.commit_file("a.txt", "old\n", "initial");
            repo.write("a.txt", "new\n");
        }
        let read = |repo: &TempRepo| {
            svc()
                .diff(repo.path(), DiffMode::Unstaged, "")
                .unwrap()
                .remove(0)
        };
        let (a, b) = (read(&one), read(&two));
        assert_eq!(a.hunks[0].raw, b.hunks[0].raw);
        assert_eq!(b.select(&[a.hunks[0].digest.clone()]), None);
        assert_eq!(a.select(&[a.hunks[0].digest.clone()]), Some(vec![0]));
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

    pub(crate) fn git_in(dir: &Path, args: &[&str]) {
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
    fn the_fetched_commit_is_the_branch_asked_for_and_not_whatever_a_fetch_beside_it_wrote() {
        if !have_git() {
            return;
        }
        let there = TempRepo::new();
        there.git(&["commit", "-q", "--allow-empty", "-m", "one"]);
        there.git(&["branch", "task/one"]);
        there.git(&["commit", "-q", "--allow-empty", "-m", "two"]);
        there.git(&["branch", "task/two"]);
        let here = TempRepo::new();
        let from = there.path().display().to_string();
        let head = || std::fs::read_to_string(here.path().join(".git/FETCH_HEAD")).unwrap();
        here.git(&[
            "fetch",
            "-q",
            &from,
            "refs/heads/task/two",
            "refs/heads/task/one",
        ]);
        let one = there.read_git(&["rev-parse", "task/one"]);
        assert_eq!(fetched_commit(&head(), "task/one"), Some(one.trim()));
        here.git(&["fetch", "-q", &from, "refs/heads/task/two"]);
        assert_eq!(fetched_commit(&head(), "task/one"), None);
    }

    #[test]
    fn a_bundle_holds_the_one_branch_it_was_asked_for_and_names_no_other() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        let base = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["switch", "-q", "-c", "task/one-again"]);
        repo.commit_file("a.txt", "two\n", "work");
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let refs = repo.read_git(&["for-each-ref"]);
        let scratch = tempfile::tempdir().unwrap();
        let bundle = svc()
            .bundle(
                repo.path(),
                scratch.path(),
                &base,
                &head,
                "scf/run-1",
                1 << 20,
            )
            .unwrap();
        assert_eq!(repo.read_git(&["for-each-ref"]), refs, "no ref was written");

        let file = scratch.path().join("read.bundle");
        std::fs::write(&file, bundle).unwrap();
        let there = TempRepo::new();
        let from = repo.path().to_str().unwrap();
        there.git(&["fetch", "-q", from, &base]);
        let file = file.to_str().unwrap();
        there.git(&["bundle", "verify", "-q", file]);
        assert_eq!(
            there.read_git(&["bundle", "list-heads", file]),
            format!("{head} refs/heads/scf/run-1")
        );
        there.git(&["fetch", "-q", file, "refs/heads/scf/run-1:got"]);
        assert_eq!(there.read_git(&["show", "got:a.txt"]), "two");

        for bad in ["../x", "a..b", "a b"] {
            let scratch = tempfile::tempdir().unwrap();
            let refused = svc().bundle(repo.path(), scratch.path(), &base, &head, bad, 1 << 20);
            assert!(refused.is_err(), "{bad:?} is no branch's name");
        }
        let scratch = tempfile::tempdir().unwrap();
        let refused = svc().bundle(repo.path(), scratch.path(), &base, &head, "x", 10);
        assert!(refused.unwrap_err().to_string().contains("at most"));
    }

    #[test]
    fn what_a_bundle_sends_is_a_straight_line_of_named_commits_or_refused() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        let base = repo.read_git(&["rev-parse", "HEAD"]);
        repo.commit_file("key.txt", "added by mistake\n", "one");
        repo.git(&["rm", "-q", "key.txt"]);
        repo.git(&["commit", "-qm", "two\n\nA body."]);
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let out = |head: &str, most| svc().outgoing(repo.path(), &base, head, most);
        let all = out(&head, 9).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].message, "two\n\nA body.");
        assert_eq!((&all[1].message[..], &all[1].parent), ("one", &base));
        assert_eq!(out(&head, 1).unwrap().len(), 2, "one more than was asked");
        assert_eq!(out(&base, 9).unwrap(), []);

        repo.git(&["switch", "-q", "-c", "side", &base]);
        repo.commit_file("b.txt", "side\n", "side");
        repo.git(&["merge", "-q", "--no-edit", &head]);
        let merged = repo.read_git(&["rev-parse", "HEAD"]);
        assert!(out(&merged, 9).is_err());
        repo.git(&["switch", "-q", "--orphan", "other"]);
        repo.commit_file("c.txt", "c\n", "unrelated");
        assert!(out(&repo.read_git(&["rev-parse", "HEAD"]), 9).is_err());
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

    #[test]
    fn a_push_address_that_is_not_text_does_not_stop_a_fetch() {
        use std::os::unix::ffi::OsStrExt;
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let upstream = TempRepo::new();
        upstream.commit_file("a.txt", "a\n", "tip");
        repo.git(&["remote", "add", "up", upstream.path().to_str().unwrap()]);
        let set = std::process::Command::new("git")
            .current_dir(repo.path())
            .args(["config", "remote.up.pushurl"])
            .arg(std::ffi::OsStr::from_bytes(b"../p\xff"))
            .status()
            .unwrap();
        assert!(set.success());
        assert_eq!(
            svc().fetch_if_remote(repo.path()).unwrap(),
            Fetched::Fetched
        );
    }

    #[test]
    fn a_fetch_lists_the_host_git_was_asked_for_and_no_credential_or_path() {
        if !have_git() {
            return;
        }
        tervin_core::requests::list_loopback_too();
        // Taken and closed again, so git reaches nothing.
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .and_then(|l| l.local_addr())
            .unwrap()
            .port();
        let repo = TempRepo::new();
        let who = "someone:s3cret";
        let url = format!("http://{who}@127.0.0.1:{port}/team/private.git");
        repo.git(&["remote", "add", "origin", &url]);
        repo.git(&["remote", "add", "same", &url]);
        let skipped = format!("http://127.0.0.2:{port}/x.git");
        repo.git(&["remote", "add", "archive", &skipped]);
        repo.git(&["config", "remote.archive.skipFetchAll", "yes"]);

        svc().fetch_if_remote(repo.path()).unwrap_err();

        let to = format!("http://127.0.0.1:{port}");
        let mut rows = tervin_core::requests::read().requests;
        let all = format!("{rows:?}");
        assert!(!all.contains("s3cret") && !all.contains("private"), "{all}");
        assert!(
            !all.contains("127.0.0.2"),
            "git was not asked for it: {all}"
        );
        rows.retain(|row| row.to.as_ref() == Some(&to));
        assert_eq!(rows.len(), 1, "{rows:?}");
        assert_eq!(rows[0].feature, Feature::GitFetch);
        assert_eq!((rows[0].sent, rows[0].received), (None, None));
    }

    // Two commits, so the squash cannot happen to be byte-identical to the branch
    // tip. Their identity and ancestry are what makes a later `branch -d` refuse.
    pub(crate) fn squash_repo() -> TempRepo {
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

    pub(crate) fn squash_message() -> SquashMessage<'static> {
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
    fn a_branch_squashed_in_place_lands_by_fast_forward_or_not_at_all() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let head = || repo.read_git(&["rev-parse", "HEAD"]);
        let onto = head();
        repo.git(&["checkout", "feature"]);
        repo.git(&["rebase", &onto]);
        repo.git(&["commit", "--allow-empty", "-m", "a second one"]);
        let tip = head();
        let made = svc()
            .squash_branch(repo.path(), &onto, &tip, &squash_message())
            .unwrap();
        assert_eq!(repo.read_git(&["rev-parse", "HEAD^"]), onto, "one commit");
        assert!(svc().same_tree(repo.path(), &made, &tip));
        assert_eq!(repo.read_git(&["status", "--porcelain"]), "");

        repo.git(&["checkout", "-B", "target", &onto]);
        assert!(!svc().contains(repo.path(), "HEAD", &made));
        // The same files in somebody else's commit are not this one.
        repo.git(&["merge", "--squash", &tip]);
        repo.git(&["commit", "-m", "someone else's"]);
        assert!(!svc().contains(repo.path(), "HEAD", &made));
        let theirs = head();
        assert!(svc().fast_forward(repo.path(), &made).is_err());
        assert_eq!(head(), theirs, "a target that moved is left alone");

        repo.git(&["reset", "--hard", &onto]);
        svc().fast_forward(repo.path(), &made).unwrap();
        repo.git(&["commit", "--allow-empty", "-m", "and more after it"]);
        assert!(svc().contains(repo.path(), "HEAD", &made));
    }

    #[test]
    fn a_squash_a_hook_refuses_leaves_the_branch_and_its_files_as_they_were() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let onto = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["checkout", "feature"]);
        repo.git(&["rebase", &onto]);
        let tip = repo.read_git(&["rev-parse", "HEAD"]);
        let hook = repo.path().join(".git/hooks/pre-commit");
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        std::fs::write(&hook, "#!/bin/sh\necho not today >&2\nexit 1\n").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let why = svc()
            .squash_branch(repo.path(), &onto, &tip, &squash_message())
            .unwrap_err()
            .to_string();
        assert!(why.contains("not today"), "{why}");
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), tip);
        assert_eq!(repo.read_git(&["status", "--porcelain"]), "");
    }

    #[cfg(unix)]
    fn hook(repo: &TempRepo, name: &str, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        let hook = repo.path().join(".git/hooks").join(name);
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        std::fs::write(&hook, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// What is on disk or staged and is in no commit of the merge's is a person's (#825).
    #[cfg(unix)]
    #[test]
    fn taking_a_hooks_commit_back_keeps_ignored_files_and_edits_no_commit_holds() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        repo.commit_file(".gitignore", "local\n", "ignores");
        repo.commit_file("theirs", "committed\n", "theirs");
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        repo.write("local", "only here\n");
        // The edit is made once the merge is under way, as somebody in the checkout could.
        hook(
            &repo,
            "pre-commit",
            "echo x > 'one, two' && git add -f 'one, two' local",
        );
        hook(
            &repo,
            "post-commit",
            "echo staged > theirs && git add theirs && echo later > theirs",
        );
        let e = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap_err();
        let GitError::HookChanged {
            files, restored, ..
        } = &e
        else {
            panic!("{e}")
        };
        assert_eq!(files, "local and one, two");
        assert!(restored);
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), before);
        let read = |name: &str| std::fs::read_to_string(repo.path().join(name)).unwrap();
        assert_eq!(read("local"), "only here\n");
        assert_eq!(read("theirs"), "later\n");
        assert_eq!(repo.read_git(&["show", ":theirs"]), "staged");
        assert_eq!(repo.read_git(&["status", "--porcelain"]), "MM theirs");
    }

    #[cfg(unix)]
    #[test]
    fn a_hook_that_switches_branches_does_not_get_the_other_branch_moved() {
        if !have_git() {
            return;
        }
        let repo = squash_repo();
        let main = repo.read_git(&["symbolic-ref", "HEAD"]);
        let before = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["checkout", "-q", "-b", "other"]);
        repo.commit_file("elsewhere", "work\n", "work on another branch");
        let other = repo.read_git(&["rev-parse", "HEAD"]);
        repo.git(&["checkout", "-q", "-"]);
        hook(&repo, "pre-commit", "echo x > extra && git add extra");
        hook(&repo, "post-commit", "git checkout -q other");
        let e = svc()
            .merge_squash(repo.path(), "feature", &squash_message())
            .unwrap_err();
        assert!(
            matches!(
                e,
                GitError::HookChanged {
                    restored: false,
                    ..
                }
            ),
            "{e}"
        );
        assert_eq!(repo.read_git(&["rev-parse", "other"]), other);
        assert_eq!(repo.read_git(&["rev-parse", &main]), before);
    }

    /// Attributes that change on the way, and a driver that writes the names it is told and
    /// prints as it works, make a replay differ from the rebase with no hook anywhere.
    #[test]
    fn a_rebase_that_merges_by_attribute_is_not_taken_for_a_hooks_work() {
        if !have_git() {
            return;
        }
        for attributes in ["a.txt merge=union\n", "a.txt merge=named\n"] {
            let repo = TempRepo::new();
            repo.git(&[
                "config",
                "merge.named.driver",
                "echo merging; echo %X %Y > %A",
            ]);
            repo.commit_file(".gitattributes", attributes, "attributes");
            repo.commit_file("a.txt", "base\n", "base");
            repo.git(&["checkout", "-q", "-b", "task"]);
            repo.commit_file("a.txt", "task\n", "task");
            if attributes.contains("union") {
                repo.commit_file(".gitattributes", "", "no attributes");
            }
            let tip = repo.read_git(&["rev-parse", "HEAD"]);
            repo.git(&["checkout", "-q", "-"]);
            repo.commit_file("a.txt", "main\n", "main");
            let onto = repo.read_git(&["rev-parse", "HEAD"]);
            repo.git(&["checkout", "-q", "task"]);
            let commits = repo.read_git(&["rev-list", "--reverse", &format!("{onto}..{tip}")]);
            let commits: Vec<&str> = commits.lines().collect();
            repo.git(&["rebase", "-q", &onto]);
            let made = repo.read_git(&["rev-parse", "HEAD"]);
            let replayed = svc().replayed_tree(repo.path(), &onto, &commits);
            assert_ne!(
                replayed.ok(),
                svc().resolve_tree(repo.path(), &made).ok(),
                "the test needs a difference"
            );
            let kept = svc()
                .unhooked_rebase(repo.path(), "refs/heads/task", &onto, &commits, &tip)
                .unwrap();
            assert_eq!(kept, made);
        }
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
    fn the_remotes_default_branch_is_the_one_this_clone_recorded_and_none_before() {
        let repo = TempRepo::new();
        repo.write("a.txt", "a");
        repo.git(&["add", "."]);
        repo.git(&["commit", "-qm", "a"]);
        let default = || GitService::new().origin_default(repo.path());
        assert_eq!(default(), None);
        repo.git(&["update-ref", "refs/remotes/origin/trunk", "HEAD"]);
        let head = "refs/remotes/origin/HEAD";
        repo.git(&["symbolic-ref", head, "refs/remotes/origin/trunk"]);
        assert_eq!(default().as_deref(), Some("origin/trunk"));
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

    #[test]
    fn every_variable_git_names_as_repository_local_is_removed() {
        if !have_git() {
            return;
        }
        // git's own answer to "what must not follow me into another repository", so a
        // variable a later git adds to it fails here rather than leaking in silently.
        let out = Command::new("git")
            .args(["rev-parse", "--local-env-vars"])
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
        let listed = String::from_utf8(out.stdout).unwrap();
        for var in listed.lines() {
            assert!(
                REPOSITORY_VARIABLES.contains(&var),
                "{var} is repository-local to git and is inherited by the git Tervin starts"
            );
        }
    }

    /// Set in the second process by
    /// [`a_repository_named_in_tervins_environment_is_not_the_one_git_reads_or_writes`].
    const INHERITED_REPOSITORY_CHILD: &str = "TERVIN_TEST_INHERITED_REPOSITORY";

    #[test]
    fn a_repository_named_in_tervins_environment_is_not_the_one_git_reads_or_writes() {
        if !have_git() {
            return;
        }
        // The variables are set on a second run of this test binary rather than on this
        // process, because every other test here runs in this process at the same time.
        if let Ok(repo) = std::env::var(INHERITED_REPOSITORY_CHILD) {
            let repo = Path::new(&repo);
            let status = svc().status(repo).unwrap();
            let paths: Vec<&str> = status.files.iter().map(|f| f.path.as_str()).collect();
            assert_eq!(paths, vec!["a.txt"], "status read another repository");
            let diffs = svc().diff(repo, DiffMode::Unstaged, "").unwrap();
            assert_eq!(diffs.len(), 1, "diff read another repository: {diffs:?}");
            let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
            svc().apply_patch(repo, &patch, false, true).unwrap();
            return;
        }

        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.write("a.txt", "two\n");
        let other = TempRepo::new();
        other.commit_file("b.txt", "other\n", "initial");
        let elsewhere = scratch();
        let index = elsewhere.path().join("other.index");

        let child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::a_repository_named_in_tervins_environment_is_not_the_one_git_reads_or_writes",
                "--nocapture",
            ])
            .env(INHERITED_REPOSITORY_CHILD, repo.path())
            .env("GIT_DIR", other.path().join(".git"))
            .env("GIT_INDEX_FILE", &index)
            .output()
            .unwrap();
        assert!(
            child.status.success(),
            "the second process failed:\n{}\n{}",
            String::from_utf8_lossy(&child.stdout),
            String::from_utf8_lossy(&child.stderr)
        );
        // The second process ran the test rather than filtering it out.
        assert!(
            String::from_utf8_lossy(&child.stdout).contains("1 passed"),
            "{}",
            String::from_utf8_lossy(&child.stdout)
        );
        // The hunk is in the repository's own index, and nothing was written where the
        // environment pointed.
        assert_eq!(repo.read_git(&["diff", "--cached", "--name-only"]), "a.txt");
        assert!(!index.exists(), "a hunk was staged into GIT_INDEX_FILE");
        assert_eq!(other.read_git(&["status", "--porcelain"]), "");
    }

    #[test]
    fn a_directory_that_is_gone_is_reported_as_gone_and_never_as_git_missing() {
        if !have_git() {
            return;
        }
        // A Thread worktree removed a moment before a refresh reads it: git is installed,
        // and the sentence must not send anyone to reinstall it.
        let scratch = scratch();
        let gone = scratch.path().join("removed-worktree");
        let gone_dir = gone.display().to_string();

        let answers = [
            ("run", svc().status(&gone).map(|_| ())),
            ("run_write", svc().delete_branch_force(&gone, "tervin/x")),
            ("apply", svc().apply_patch(&gone, b"", false, true)),
            (
                "diff --no-index",
                svc().diff_untracked(&gone, "a.txt").map(|_| ()),
            ),
        ];
        for (site, answer) in answers {
            match answer {
                Err(GitError::DirectoryMissing(dir)) => assert_eq!(dir, gone_dir, "{site}"),
                other => panic!("{site} answered {other:?} for a missing directory"),
            }
        }
        let sentence = svc().status(&gone).unwrap_err().to_string();
        assert!(sentence.contains(&gone_dir), "{sentence}");
        assert!(!sentence.contains("PATH"), "{sentence}");
        assert!(svc().is_available(), "and git is still there");
    }

    /// A program that records that it ran in `dir`, then runs `then`, for a program a
    /// repository's configuration names and git must not start on Tervin's behalf.
    #[cfg(unix)]
    fn marking_program(dir: &Path, name: &str, then: &str) -> String {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join(name);
        let mark = dir.join(format!("{name}.ran"));
        std::fs::write(
            &path,
            format!("#!/bin/sh\necho \"$*\" >> '{}'\n{then}\n", mark.display()),
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.display().to_string()
    }

    fn ran(dir: &Path, name: &str) -> bool {
        dir.join(format!("{name}.ran")).exists()
    }

    /// HEAD rewritten as a commit carrying a signature, so `log` has one to check.
    fn sign_head(repo: &TempRepo) {
        let tree = repo.read_git(&["rev-parse", "HEAD^{tree}"]);
        let parent = repo.read_git(&["rev-parse", "HEAD"]);
        let text = format!(
            "tree {tree}\nparent {parent}\nauthor T <t@t> 1700000000 +0000\ncommitter T <t@t> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQ==\n -----END PGP SIGNATURE-----\n\nsigned\n"
        );
        let file = repo.path().join(".git/signed-commit");
        std::fs::write(&file, text).unwrap();
        let commit = repo.read_git(&["hash-object", "-t", "commit", "-w", file.to_str().unwrap()]);
        repo.git(&["update-ref", "refs/heads/main", &commit]);
    }

    #[cfg(unix)]
    #[test]
    fn a_refresh_runs_no_program_the_repositorys_configuration_names() {
        if !have_git() {
            return;
        }
        // The Git panel's refresh, Review's read and the log, against a repository an agent
        // has configured: each answers, and none starts what the configuration names.
        let repo = TempRepo::new();
        repo.commit_file("a.conv", "one\n", "initial");
        repo.commit_file(".gitattributes", "*.conv diff=conv\n", "attributes");
        sign_head(&repo);
        let marks = scratch();
        let fsmonitor = marking_program(marks.path(), "fsmonitor", "exit 1");
        let textconv = marking_program(marks.path(), "textconv", "cat \"$1\"");
        let gpg = marking_program(marks.path(), "gpg", "exit 1");
        repo.git(&["config", "core.fsmonitor", &fsmonitor]);
        repo.git(&["config", "diff.conv.textconv", &textconv]);
        repo.git(&["config", "log.showSignature", "true"]);
        repo.git(&["config", "gpg.program", &gpg]);
        repo.write("a.conv", "two\n");

        let status = svc().status(repo.path()).unwrap();
        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let file = svc()
            .diff_file(repo.path(), DiffMode::WorkingTree, "a.conv")
            .unwrap();
        let log = svc().log(repo.path(), 5, None).unwrap();

        let started: Vec<&str> = ["fsmonitor", "textconv", "gpg"]
            .into_iter()
            .filter(|program| ran(marks.path(), program))
            .collect();
        assert!(started.is_empty(), "started {started:?}");
        assert_eq!(status.files.len(), 1, "{status:?}");
        assert_eq!(diffs.len(), 1);
        assert!(file.is_some());
        assert_eq!(log.len(), 3);
    }

    #[cfg(unix)]
    #[test]
    fn removing_a_thread_worktree_runs_no_program_its_configuration_names() {
        if !have_git() {
            return;
        }
        // The issue's own route: `git worktree remove` runs `git status` in the worktree,
        // under that worktree's configuration as well as the repository's.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.commit_file(".gitattributes", "a.txt filter=mark\n", "attributes");
        let scratch = scratch();
        let path = scratch.path().join("thread-1");
        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();
        let marks = tempfile::tempdir().unwrap();
        let fsmonitor = marking_program(marks.path(), "fsmonitor", "exit 1");
        let clean = marking_program(marks.path(), "clean", "exec cat");
        repo.git(&["config", "extensions.worktreeConfig", "true"]);
        git_in(
            &path,
            &["config", "--worktree", "filter.mark.clean", &clean],
        );
        git_in(&path, &["config", "core.fsmonitor", &fsmonitor]);
        // The same bytes with a new mtime, so `status` hashes the file, through the
        // filter, to call it unchanged.
        std::fs::write(path.join("a.txt"), "one\n").unwrap();

        let answer = svc().remove_worktree(repo.path(), &path, false);

        assert!(!ran(marks.path(), "fsmonitor"), "fsmonitor ran");
        assert!(
            !ran(marks.path(), "clean"),
            "the worktree's clean filter ran"
        );
        match answer {
            Ok(()) => assert!(!path.exists()),
            Err(GitError::FilterNotRun { driver, .. }) => {
                assert_eq!(driver, "mark");
                assert!(
                    path.join("a.txt").exists(),
                    "a refusal deleted the worktree"
                );
            }
            Err(other) => panic!("removal answered {other:?}"),
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_filter_the_repository_names_is_refused_in_review_and_the_sentence_says_why() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.commit_file(".gitattributes", "a.txt filter=mark\n", "attributes");
        repo.commit_file("b.txt", "one\n", "unfiltered");
        let marks = scratch();
        let clean = marking_program(marks.path(), "clean", "exec cat");
        repo.git(&["config", "filter.mark.clean", &clean]);
        repo.write("a.txt", "two\n");
        repo.write("b.txt", "two\n");
        repo.write("c.txt", "untracked\n");

        let refusals = [
            (
                "diff",
                svc().diff(repo.path(), DiffMode::Unstaged, "").map(|_| ()),
            ),
            ("stage", svc().stage(repo.path(), &["a.txt".to_string()])),
        ];
        for (site, answer) in refusals {
            match answer {
                Err(error @ GitError::FilterNotRun { .. }) => {
                    let sentence = error.to_string();
                    assert!(sentence.contains("mark"), "{sentence}");
                    assert!(sentence.contains("own configuration"), "{sentence}");
                }
                other => panic!("{site} answered {other:?}"),
            }
        }
        assert!(
            !ran(marks.path(), "clean"),
            "the repository's clean filter ran"
        );
        assert_eq!(repo.read_git(&["diff", "--cached", "--name-only"]), "");
        // A file no filter touches is read as before.
        assert!(svc()
            .diff_file(repo.path(), DiffMode::Unstaged, "b.txt")
            .unwrap()
            .is_some());
        assert!(svc()
            .diff_untracked(repo.path(), "c.txt")
            .unwrap()
            .is_some());
    }

    /// Set in the second process by
    /// [`a_filter_the_persons_own_configuration_names_still_runs`].
    const GLOBAL_FILTER_CHILD: &str = "TERVIN_TEST_GLOBAL_FILTER";

    #[cfg(unix)]
    #[test]
    fn a_filter_the_persons_own_configuration_names_still_runs() {
        if !have_git() {
            return;
        }
        // git-lfs installs its filter in the global configuration; Review must still read
        // a file through it. The variable is set on a second run of this binary.
        if let Ok(repo) = std::env::var(GLOBAL_FILTER_CHILD) {
            let diffs = svc()
                .diff(Path::new(&repo), DiffMode::Unstaged, "")
                .unwrap();
            assert_eq!(diffs.len(), 1, "{diffs:?}");
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        repo.commit_file(".gitattributes", "a.txt filter=mark\n", "attributes");
        repo.write("a.txt", "two\n");
        let marks = scratch();
        let clean = marking_program(marks.path(), "clean", "exec cat");
        let global = marks.path().join("gitconfig");
        std::fs::write(&global, format!("[filter \"mark\"]\n\tclean = {clean}\n")).unwrap();

        let child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::a_filter_the_persons_own_configuration_names_still_runs",
                "--nocapture",
            ])
            .env(GLOBAL_FILTER_CHILD, repo.path())
            .env("GIT_CONFIG_GLOBAL", &global)
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&child.stdout);
        assert!(
            child.status.success() && stdout.contains("1 passed"),
            "{stdout}\n{}",
            String::from_utf8_lossy(&child.stderr)
        );
        assert!(ran(marks.path(), "clean"), "the global filter did not run");
    }

    #[test]
    fn staging_the_top_of_the_repository_stages_what_changed_in_it() {
        // The top has a `.git` too, and is not a submodule of itself (#549's review).
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        std::fs::write(repo.path().join("a.txt"), "two\n").unwrap();
        svc().stage(repo.path(), &[".".to_string()]).unwrap();
        assert_eq!(
            svc().status(repo.path()).unwrap().files[0].stage,
            StageState::Staged
        );
    }

    /// `.gitmodules` is not needed: a directory with its own repository in it, recorded in
    /// the index as a commit, is what git looks into.
    #[cfg(unix)]
    #[test]
    fn nothing_tervin_reads_or_stages_runs_a_program_a_submodule_configures() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let sub = repo.path().join("sub");
        std::fs::create_dir(&sub).unwrap();
        let in_sub = |args: &[&str]| {
            let mut all = vec!["-C", "sub"];
            all.extend(args);
            repo.git(&all);
        };
        in_sub(&["init", "-q"]);
        std::fs::write(sub.join("b.txt"), "one\n").unwrap();
        std::fs::write(sub.join(".gitattributes"), "b.txt filter=mark\n").unwrap();
        in_sub(&["add", "."]);
        let commit = [
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@t",
            "commit",
            "--allow-empty",
            "-qm",
            "sub",
        ];
        in_sub(&commit);
        in_sub(&commit);
        repo.git(&["add", "sub"]);
        repo.git(&commit);

        let marks = scratch();
        let clean = marking_program(marks.path(), "clean", "exec cat");
        let monitor = marking_program(marks.path(), "monitor", "exit 1");
        in_sub(&["config", "filter.mark.clean", &clean]);
        in_sub(&["config", "core.fsmonitor", &monitor]);
        std::fs::write(sub.join("b.txt"), "two\n").unwrap();

        let no_program_ran = |after: &str| {
            for mark in ["clean", "monitor"] {
                assert!(
                    !ran(marks.path(), mark),
                    "{after} ran the submodule's {mark}"
                );
            }
        };
        svc().status(repo.path()).unwrap();
        no_program_ran("status");
        for mode in [DiffMode::Unstaged, DiffMode::Staged, DiffMode::WorkingTree] {
            svc().diff(repo.path(), mode.clone(), "").unwrap();
            svc().diff_file(repo.path(), mode, "sub").unwrap();
        }
        svc().changed_paths(repo.path(), None).unwrap();
        no_program_ran("diff");
        let all = ["sub/".to_string(), "a.txt".to_string()];
        svc().stage(repo.path(), &all).unwrap();
        no_program_ran("stage");
        svc().unstage(repo.path(), &all).unwrap();
        no_program_ran("unstage");

        // A submodule at another commit is still a change, and can still be staged.
        in_sub(&["update-ref", "HEAD", "HEAD~1"]);
        let stage = || svc().status(repo.path()).unwrap().files[0].stage;
        assert_eq!(stage(), StageState::Unstaged);
        svc().stage(repo.path(), &["sub/".to_string()]).unwrap();
        assert_eq!(stage(), StageState::Staged);
        no_program_ran("staging the submodule's new commit");
    }

    #[cfg(unix)]
    #[test]
    fn cutting_a_thread_worktree_runs_no_hook_the_repository_installed() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "initial");
        let marks = scratch();
        let hook = marking_program(marks.path(), "configured-hook", "exit 0");
        install_hook(
            &repo,
            "post-checkout",
            &format!(
                "#!/bin/sh\ntouch '{}'\n",
                marks.path().join("post-checkout.ran").display()
            ),
        );
        repo.git(&["config", "hook.mark.command", &hook]);
        repo.git(&["config", "hook.mark.event", "post-checkout"]);
        repo.git(&[
            "config",
            "--add",
            "hook.mark.event",
            "reference-transaction",
        ]);
        let scratch = scratch();
        let path = scratch.path().join("thread-1");

        svc()
            .add_worktree(repo.path(), &path, "tervin/thread-1")
            .unwrap();

        assert!(path.join("a.txt").exists());
        assert!(
            !ran(marks.path(), "post-checkout"),
            "the hooks directory's hook ran"
        );
        assert!(
            !ran(marks.path(), "configured-hook"),
            "a hook.<name>.command ran"
        );
    }

    #[test]
    fn a_missing_commit_is_not_fetched_even_without_the_lazy_fetch_switch() {
        let source = TempRepo::new();
        source.commit_file("a.txt", "one\n", "first");
        source.git(&["config", "uploadpack.allowFilter", "true"]);
        source.git(&["config", "uploadpack.allowAnySHA1InWant", "true"]);
        let place = scratch();
        let clone = place.path().join("clone");
        let url = format!("file://{}", source.path().display());
        source.git(&[
            "clone",
            "--no-checkout",
            "--filter=blob:none",
            &url,
            clone.to_str().unwrap(),
        ]);
        source.commit_file("a.txt", "two\n", "only on the remote");
        let missing = source.read_git(&["rev-parse", "HEAD"]);
        std::fs::write(clone.join(".git/HEAD"), format!("{missing}\n")).unwrap();
        source.git(&[
            "-C",
            clone.to_str().unwrap(),
            "config",
            "protocol.file.allow",
            "always",
        ]);

        let args = ["rev-parse", "--verify", "--end-of-options", "HEAD^{commit}"];
        let Contained {
            mut command,
            emptied,
        } = contained(&clone, &args, &[&clone], GIT_LIMIT).unwrap();
        let output = command.env_remove("GIT_NO_LAZY_FETCH").output().unwrap();
        assert!(
            !output.status.success(),
            "a contained read fetched {missing}"
        );
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert!(
            matches!(
                contained_refusal(&emptied, &stderr),
                Some(GitError::NotFetched { .. })
            ),
            "{stderr}"
        );
        assert!(matches!(
            svc().resolve_commit(&clone, "HEAD"),
            Err(GitError::NotFetched { .. })
        ));
    }

    #[test]
    fn a_partial_clone_is_read_without_fetching_from_its_remote() {
        if !have_git() {
            return;
        }
        // A blobless clone over file://, so the remote is real and answers a fetch.
        let source = TempRepo::new();
        source.commit_file("a.txt", "one\n", "first");
        source.commit_file("a.txt", "two\n", "second");
        source.git(&["config", "uploadpack.allowFilter", "true"]);
        source.git(&["config", "uploadpack.allowAnySHA1InWant", "true"]);
        let place = scratch();
        let clone = place.path().join("clone");
        // The fixture's own git never fetches lazily, so only the service's could.
        let offline = |dir: &Path, args: &[&str]| {
            let out = Command::new("git")
                .current_dir(dir)
                .env("GIT_CONFIG_GLOBAL", "/dev/null")
                .env("GIT_CONFIG_SYSTEM", "/dev/null")
                .env("GIT_NO_LAZY_FETCH", "1")
                .args(args)
                .output()
                .unwrap();
            (
                out.status.success(),
                String::from_utf8_lossy(&out.stdout).trim().to_string(),
            )
        };
        let url = format!("file://{}", source.path().display());
        let (cloned, _) = offline(
            place.path(),
            &[
                "clone",
                "--quiet",
                "--no-checkout",
                "--filter=blob:none",
                &url,
                "clone",
            ],
        );
        assert!(cloned);
        assert!(offline(&clone, &["reset", "--quiet"]).0);
        let (_, blob) = offline(&clone, &["rev-parse", "HEAD:a.txt"]);
        let held = || offline(&clone, &["cat-file", "-e", &blob]).0;
        assert!(
            !held(),
            "the clone already holds the blob, so nothing would fetch"
        );
        std::fs::write(clone.join("a.txt"), "edited\n").unwrap();
        // That it changed is told from ids, with neither commit's content here.
        let changed = svc().changed_paths(&clone, Some("HEAD~1"));
        assert_eq!(changed.unwrap(), ["a.txt"]);

        let answer = svc().diff(&clone, DiffMode::Unstaged, "");

        assert!(!held(), "a Review read fetched from the remote");
        match answer {
            Err(error @ GitError::NotFetched { .. }) => {
                let sentence = error.to_string();
                assert!(sentence.contains(&blob), "{sentence}");
                assert!(sentence.contains("partial clone"), "{sentence}");
            }
            other => panic!("the read answered {other:?}"),
        }
    }

    #[test]
    fn staging_a_hunk_of_a_crlf_file_stages_its_carriage_returns() {
        if !have_git() {
            return;
        }
        // The index holds `old\n` and the working copy `new\r\n`: the hunk the person
        // looked at adds `new\r`, and that is what must reach the index.
        let repo = TempRepo::new();
        repo.git(&["config", "core.autocrlf", "false"]);
        repo.commit_file("a.txt", "old\n", "initial");
        repo.write("a.txt", "new\r\n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        let staged = repo.git_output(&["cat-file", "blob", ":a.txt"]).stdout;
        assert_eq!(String::from_utf8_lossy(&staged), "new\r\n");
    }

    #[test]
    fn reverting_a_hunk_of_a_crlf_file_restores_the_bytes_the_index_holds() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.git(&["config", "core.autocrlf", "false"]);
        repo.commit_file("a.txt", "one\r\ntwo\r\n", "initial");
        repo.write("a.txt", "one\r\nTWO\r\n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let patch = diffs[0].patch_for_hunks(&[0], true).unwrap();
        let reverted = svc().reject_hunks(repo.path(), &diffs[0], &[0], &patch);

        assert!(reverted.is_ok(), "{reverted:?}");
        assert_eq!(
            std::fs::read_to_string(repo.path().join("a.txt")).unwrap(),
            "one\r\ntwo\r\n"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_mode_change_is_neither_staged_nor_reverted_with_a_hunk() {
        if !have_git() {
            return;
        }
        use std::os::unix::fs::PermissionsExt;
        // A hunk is lines. The executable bit changed beside it is a change of its own,
        // and one made after the diff was drawn is not one the person looked at.
        let lines: String = (1..=20).map(|i| format!("line {i}\n")).collect();
        let edited = lines.replace("line 2\n", "CHANGED 2\n");
        let executable = |repo: &TempRepo| {
            let file = repo.path().join("a.txt");
            std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
        };

        let staged = TempRepo::new();
        staged.git(&["config", "core.fileMode", "true"]);
        staged.commit_file("a.txt", &lines, "initial");
        staged.write("a.txt", &edited);
        executable(&staged);
        let diffs = svc().diff(staged.path(), DiffMode::Unstaged, "").unwrap();
        assert!(diffs[0]
            .raw_header
            .iter()
            .any(|l| l.starts_with("new mode")));
        let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
        svc()
            .apply_patch(staged.path(), &patch, false, true)
            .unwrap();
        let entry = staged.read_git(&["ls-files", "-s", "a.txt"]);
        assert!(entry.starts_with("100644 "), "the mode was staged: {entry}");
        assert_eq!(
            staged.read_git(&["diff", "--cached", "--name-only"]),
            "a.txt",
            "and the hunk was"
        );

        let reverted = TempRepo::new();
        reverted.git(&["config", "core.fileMode", "true"]);
        reverted.commit_file("a.txt", &lines, "initial");
        reverted.write("a.txt", &edited);
        executable(&reverted);
        let diffs = svc().diff(reverted.path(), DiffMode::Unstaged, "").unwrap();
        let patch = diffs[0].patch_for_hunks(&[0], true).unwrap();
        svc()
            .reject_hunks(reverted.path(), &diffs[0], &[0], &patch)
            .unwrap();
        let file = reverted.path().join("a.txt");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), lines);
        assert_eq!(
            std::fs::metadata(&file).unwrap().permissions().mode() & 0o111,
            0o111,
            "the executable bit was reverted with the hunk"
        );
    }

    /// An index entry named by `name`'s bytes, which macOS's file systems refuse to hold
    /// on disk when they are not UTF-8, as a repository cloned elsewhere can carry them.
    #[cfg(unix)]
    fn index_entry(repo: &TempRepo, name: &[u8]) {
        use std::os::unix::ffi::OsStrExt;
        let blob = repo.path().join(".git/entry-content");
        std::fs::write(&blob, "content\n").unwrap();
        let id = repo.read_git(&["hash-object", "-w", blob.to_str().unwrap()]);
        let mut info = format!("100644,{id},").into_bytes();
        info.extend_from_slice(name);
        let out = Command::new("git")
            .current_dir(repo.path())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(["update-index", "--add", "--cacheinfo"])
            .arg(std::ffi::OsStr::from_bytes(&info))
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
    }

    #[cfg(unix)]
    #[test]
    fn two_paths_whose_names_are_not_utf8_are_never_reported_as_one() {
        if !have_git() {
            return;
        }
        // `a\xff` and `a\xfe` both decoded lossily to `a\u{FFFD}`: one name for two files,
        // which a later command handed back would name neither of.
        let repo = TempRepo::new();
        repo.commit_file("b.txt", "one\n", "initial");
        index_entry(&repo, b"a\xff");
        index_entry(&repo, b"a\xfe");

        let answers = [
            ("status", svc().status(repo.path()).map(|s| s.files.len())),
            (
                "diff",
                svc()
                    .diff(repo.path(), DiffMode::Staged, "")
                    .map(|d| d.len()),
            ),
        ];
        for (site, answer) in answers {
            match answer {
                Err(GitError::NonUtf8Path(named)) => assert!(
                    named.contains("a\\xff") || named.contains("a\\xfe"),
                    "{site} named {named}"
                ),
                other => panic!("{site} answered {other:?}"),
            }
        }
    }

    #[test]
    fn a_path_git_quotes_in_a_diff_reads_as_the_file_it_names() {
        if !have_git() {
            return;
        }
        // git writes `"a/caf\303\251.txt"` in a diff's header; the name is `café.txt`.
        let repo = TempRepo::new();
        repo.commit_file("café.txt", "one\n", "initial");
        repo.write("café.txt", "two\n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let status = svc().status(repo.path()).unwrap();

        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].path, "café.txt");
        assert_eq!(diffs[0].path, status.files[0].path);
    }

    #[test]
    fn a_hunk_of_a_file_that_is_not_utf8_stages_its_own_bytes() {
        if !have_git() {
            return;
        }
        // Latin-1 text: `\xe9` is é. Read lossily, the hunk went back as U+FFFD's bytes.
        let repo = TempRepo::new();
        std::fs::write(repo.path().join("a.txt"), b"caf\xe9\nend\n").unwrap();
        repo.git(&["add", "."]);
        repo.git(&["commit", "-m", "initial"]);
        std::fs::write(repo.path().join("a.txt"), b"caf\xe8\nend\n").unwrap();

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
        let staged = svc().apply_patch(repo.path(), &patch, false, true);

        assert!(staged.is_ok(), "{staged:?}");
        let blob = repo.git_output(&["cat-file", "blob", ":a.txt"]).stdout;
        assert_eq!(blob, b"caf\xe8\nend\n");
    }

    #[test]
    fn a_path_with_a_tab_in_its_name_reads_as_the_file_it_names() {
        if !have_git() {
            return;
        }
        // git quotes a tab inside a name as `\t`, and writes a real tab after a name that
        // holds a space. Unquoting before cutting at the tab read `a<TAB>b.txt` as `a`.
        let repo = TempRepo::new();
        repo.commit_file("a\tb.txt", "old\n", "tab");
        repo.commit_file("with space.txt", "old\n", "space");
        repo.write("a\tb.txt", "new\n");
        repo.write("with space.txt", "new\n");

        let mut paths: Vec<String> = svc()
            .diff(repo.path(), DiffMode::Unstaged, "")
            .unwrap()
            .into_iter()
            .map(|d| d.path)
            .collect();
        paths.sort();

        assert_eq!(
            paths,
            vec!["a\tb.txt".to_string(), "with space.txt".to_string()]
        );
    }

    #[test]
    fn a_hunk_read_under_diff_noprefix_is_applied_to_the_file_it_names() {
        if !have_git() {
            return;
        }
        // `diff.noprefix` drops `a/` and `b/`, and `git apply` strips one component anyway:
        // a hunk of `docs/a.txt` was staged into the repository's own `a.txt`.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "old\n", "top");
        repo.commit_file("docs/a.txt", "old\n", "docs");
        repo.git(&["config", "diff.noprefix", "true"]);
        repo.write("docs/a.txt", "new\n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        assert_eq!(diffs[0].path, "docs/a.txt");
        let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
        let staged = svc().apply_patch(repo.path(), &patch, false, true);

        assert!(staged.is_ok(), "{staged:?}");
        assert_eq!(
            repo.read_git(&["diff", "--cached", "--name-only"]),
            "docs/a.txt"
        );
    }

    #[test]
    fn a_staged_hunk_keeps_the_whitespace_it_was_drawn_with() {
        if !have_git() {
            return;
        }
        // `apply.whitespace=fix` in any configuration would strip the trailing space Review
        // showed, and stage bytes nobody saw.
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "old\n", "initial");
        repo.git(&["config", "apply.whitespace", "fix"]);
        repo.write("a.txt", "new \n");

        let diffs = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        let patch = diffs[0].patch_for_hunks(&[0], false).unwrap();
        svc().apply_patch(repo.path(), &patch, false, true).unwrap();

        let staged = repo.git_output(&["cat-file", "blob", ":a.txt"]).stdout;
        assert_eq!(String::from_utf8_lossy(&staged), "new \n");
    }

    /// A worktree of `repo` on a new branch, with an identity to commit under.
    pub(crate) fn agent_worktree(repo: &TempRepo) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let tree = dir.path().join("wt");
        repo.git(&[
            "worktree",
            "add",
            "-q",
            "-b",
            "agent",
            tree.to_str().unwrap(),
        ]);
        (dir, tree.canonicalize().unwrap())
    }

    #[test]
    fn changed_paths_since_a_fork_are_committed_and_uncommitted_work_and_both_names_of_a_rename() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.commit_file("old.txt", "renamed whole\n", "old");
        let (_dir, tree) = agent_worktree(&repo);
        std::fs::write(tree.join("a.txt"), "agent\n").unwrap();
        git_in(&tree, &["commit", "-qam", "agent work"]);
        git_in(&tree, &["mv", "old.txt", "new.txt"]);
        std::fs::write(tree.join("untracked.txt"), "x\n").unwrap();
        repo.commit_file("b.txt", "main moved on\n", "main");
        assert_eq!(
            svc().changed_paths(&tree, Some("main")).unwrap(),
            ["a.txt", "new.txt", "old.txt", "untracked.txt"]
        );
        repo.write("c.txt", "uncommitted\n");
        assert_eq!(svc().changed_paths(repo.path(), None).unwrap(), ["c.txt"]);
    }

    #[test]
    fn a_checkout_whose_git_file_points_at_another_repository_is_not_this_ones() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        let (_dir, tree) = agent_worktree(&repo);
        assert!(svc().is_checkout_of(&tree, repo.path()));
        assert!(svc().is_checkout_of(repo.path(), repo.path()));
        std::fs::create_dir(tree.join("sub")).unwrap();
        assert!(!svc().is_checkout_of(&tree.join("sub"), repo.path()));
        let other = TempRepo::new();
        std::fs::write(
            tree.join(".git"),
            format!("gitdir: {}\n", other.path().join(".git").display()),
        )
        .unwrap();
        assert!(!svc().is_checkout_of(&tree, repo.path()));
    }

    /// `main` and `other` both change line two of `name`, and `main` has merged `other`,
    /// leaving it conflicted, in git's default marker style whatever the machine's.
    fn conflicted_repo(name: &str) -> TempRepo {
        let repo = TempRepo::new();
        repo.git(&["config", "merge.conflictStyle", "merge"]);
        repo.git(&["config", "rerere.enabled", "false"]);
        repo.commit_file(name, "one\ntwo\nthree\n", "base");
        repo.git(&["checkout", "-q", "-b", "other"]);
        repo.commit_file(name, "one\nTHEIRS\nthree\n", "theirs");
        repo.git(&["checkout", "-q", "main"]);
        repo.commit_file(name, "one\nOURS\nthree\n", "ours");
        repo.git_allow_failure(&["merge", "other"]);
        repo
    }

    fn read(repo: &TempRepo, name: &str) -> String {
        std::fs::read_to_string(repo.path().join(name)).unwrap()
    }

    fn block(index: usize, choice: Choice) -> Resolution {
        Resolution::Block { index, choice }
    }

    fn unmerged(repo: &TempRepo) -> Vec<String> {
        let found = svc().conflicts(repo.path()).unwrap().files;
        found.into_iter().map(|f| f.path).collect()
    }

    fn token(repo: &TempRepo) -> String {
        let found = svc().conflicts(repo.path()).unwrap().operation;
        found.unwrap().token.unwrap()
    }

    #[test]
    fn conflicts_lists_every_conflicted_path_with_its_blocks() {
        if !have_git() {
            return;
        }
        // Named like pathspec magic, which is a file's name here.
        for name in ["a.txt", "my notes.txt", ":(top)x"] {
            let repo = conflicted_repo(name);
            let found = svc().conflicts(repo.path()).unwrap();
            assert_eq!(found.operation.unwrap().label, "Merge in progress");
            assert_eq!(found.files.len(), 1);
            let file = &found.files[0];
            assert_eq!((file.path.as_str(), &file.problem), (name, &None));
            assert!(!file.binary && !file.settled);
            assert_eq!(file.blocks.len(), 1);
            assert_eq!(file.blocks[0].ours, "OURS\n");
            assert_eq!(file.blocks[0].theirs, "THEIRS\n");
        }
    }

    #[test]
    fn a_conflicted_file_is_unmerged_in_the_unstaged_diff_and_not_missing_from_it() {
        if !have_git() {
            return;
        }
        // Missing, it reads as wholly staged, which is what Review calls accepted.
        let repo = conflicted_repo("a.txt");
        let files = svc().diff(repo.path(), DiffMode::Unstaged, "").unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(
            (files[0].path.as_str(), files[0].kind),
            ("a.txt", ChangeKind::Unmerged)
        );
    }

    #[test]
    fn choosing_a_side_writes_those_bytes_and_stages_them_and_leaves_no_conflicted_path() {
        if !have_git() {
            return;
        }
        for (choice, want) in [
            (Choice::Ours, "one\nOURS\nthree\n"),
            (Choice::Theirs, "one\nTHEIRS\nthree\n"),
            (Choice::Both, "one\nOURS\nTHEIRS\nthree\n"),
            (
                Choice::Edited {
                    text: "by hand\r\n".into(),
                },
                "one\nby hand\r\nthree\n",
            ),
        ] {
            let repo = conflicted_repo("a.txt");
            let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
            let done = svc()
                .resolve(repo.path(), "a.txt", &file.snapshot, &block(0, choice))
                .unwrap();
            assert!(done);
            assert_eq!(read(&repo, "a.txt"), want);
            assert_eq!(
                git_bytes(repo.path(), &["show", ":a.txt"]),
                want.as_bytes(),
                "the index holds the chosen bytes"
            );
            assert!(unmerged(&repo).is_empty());
        }
    }

    fn git_bytes(dir: &Path, args: &[&str]) -> Vec<u8> {
        let out = Command::new("git")
            .current_dir(dir)
            .args(args)
            .output()
            .unwrap();
        assert!(out.status.success(), "{out:?}");
        out.stdout
    }

    #[test]
    fn one_block_of_two_is_written_and_the_file_waits_for_the_other() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let one = read(&repo, "a.txt");
        repo.write("a.txt", &format!("{one}{one}"));
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(!svc()
            .resolve(
                repo.path(),
                "a.txt",
                &file.snapshot,
                &block(1, Choice::Ours)
            )
            .unwrap());
        assert_eq!(read(&repo, "a.txt"), format!("{one}one\nOURS\nthree\n"));
        assert_eq!(unmerged(&repo), ["a.txt"]);
    }

    #[test]
    fn a_resolution_of_a_file_or_an_index_that_moved_writes_nothing() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let shown = svc().conflicts(repo.path()).unwrap().files.remove(0);
        // A second block with the same two sides, above the one that was drawn.
        let before = read(&repo, "a.txt");
        let moved = format!("<<<<<<< HEAD\nOURS\n=======\nTHEIRS\n>>>>>>> other\n{before}");
        repo.write("a.txt", &moved);
        for how in [
            block(0, Choice::Theirs),
            Resolution::Ours,
            Resolution::AsItStands,
        ] {
            let err = svc()
                .resolve(repo.path(), "a.txt", &shown.snapshot, &how)
                .unwrap_err();
            assert!(err.to_string().contains("changed since"), "{err}");
        }
        assert_eq!(read(&repo, "a.txt"), moved);

        // The same bytes over another merge's stages.
        repo.write("a.txt", &before);
        let oid = git_bytes(repo.path(), &["rev-parse", "HEAD:a.txt"]);
        let oid = String::from_utf8(oid).unwrap();
        let info = format!("100644 {} 3	a.txt\n", oid.trim());
        svc()
            .run_input(
                repo.path(),
                &["update-index", "--index-info"],
                info.as_bytes(),
            )
            .unwrap();
        assert!(svc()
            .resolve(
                repo.path(),
                "a.txt",
                &shown.snapshot,
                &block(0, Choice::Ours)
            )
            .is_err());
        assert_eq!(read(&repo, "a.txt"), before);
    }

    #[test]
    fn a_file_git_would_convert_or_mark_another_way_is_never_resolved_by_block() {
        if !have_git() {
            return;
        }
        // Round 3: an `eol=lf` file's CRLF is normalised on its way to the index.
        let repo = conflicted_repo("a.txt");
        repo.write(".gitattributes", "a.txt text eol=lf\n");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        let before = read(&repo, "a.txt");
        let edited = block(
            0,
            Choice::Edited {
                text: "keep\r\n".into(),
            },
        );
        let err = svc()
            .resolve(repo.path(), "a.txt", &file.snapshot, &edited)
            .unwrap_err();
        assert!(err.to_string().contains("line endings"), "{err}");
        assert_eq!(read(&repo, "a.txt"), before);

        for attribute in [
            "eol=crlf",
            "conflict-marker-size=3",
            "filter=x",
            "working-tree-encoding=UTF-16",
        ] {
            repo.write(".gitattributes", &format!("a.txt {attribute}\n"));
            let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
            assert!(file.problem.is_some(), "{attribute}");
            assert!(svc()
                .resolve(
                    repo.path(),
                    "a.txt",
                    &file.snapshot,
                    &block(0, Choice::Ours)
                )
                .is_err());
        }
        assert_eq!(read(&repo, "a.txt"), before);
    }

    #[test]
    fn a_leftover_marker_of_any_length_keeps_the_file_unresolved() {
        if !have_git() {
            return;
        }
        for mark in ["<<", "<<<", "<<<<<<<<<"] {
            let repo = conflicted_repo("a.txt");
            let text = read(&repo, "a.txt");
            repo.write("a.txt", &format!("{text}{mark} HEAD\nx\n"));
            let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
            let long = mark.len() > 7;
            assert_eq!(file.problem.is_some(), long, "{:?}", file.problem);
            if !long {
                assert!(!svc()
                    .resolve(
                        repo.path(),
                        "a.txt",
                        &file.snapshot,
                        &block(0, Choice::Ours)
                    )
                    .unwrap());
            }
            let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
            assert!(svc()
                .resolve(
                    repo.path(),
                    "a.txt",
                    &file.snapshot,
                    &Resolution::AsItStands
                )
                .is_err());
            assert_eq!(unmerged(&repo), ["a.txt"]);
        }
    }

    #[test]
    fn a_link_is_never_read_as_the_file_a_conflict_is_in() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let elsewhere = scratch();
        let target = elsewhere.path().join("outside.txt");
        std::fs::write(&target, "<<<<<<< a\nsecret\n=======\n>>>>>>> b\n").unwrap();
        std::fs::remove_file(repo.path().join("a.txt")).unwrap();
        std::os::unix::fs::symlink(&target, repo.path().join("a.txt")).unwrap();
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(file.blocks.is_empty() && !file.whole);
        assert!(file.problem.unwrap().contains("symbolic link"));
        for how in [
            block(0, Choice::Ours),
            Resolution::Ours,
            Resolution::AsItStands,
        ] {
            assert!(svc()
                .resolve(repo.path(), "a.txt", &file.snapshot, &how)
                .is_err());
        }
        assert!(std::fs::read_to_string(&target).unwrap().contains("secret"));
    }

    #[test]
    fn a_whole_side_is_taken_and_a_deletion_never_takes_an_edit_with_it() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(svc()
            .resolve(repo.path(), "a.txt", &file.snapshot, &Resolution::Theirs)
            .unwrap());
        assert_eq!(read(&repo, "a.txt"), "one\nTHEIRS\nthree\n");
        assert!(unmerged(&repo).is_empty());

        let repo = TempRepo::new();
        repo.commit_file("a.txt", "base\n", "base");
        repo.git(&["checkout", "-q", "-b", "other"]);
        repo.git(&["rm", "-q", "a.txt"]);
        repo.git(&["commit", "-qm", "delete"]);
        repo.git(&["checkout", "-q", "main"]);
        repo.commit_file("a.txt", "ours\n", "ours");
        repo.git_allow_failure(&["merge", "other"]);
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(file.ours_exists && !file.theirs_exists);
        assert!(file.problem.is_some());
        repo.write("a.txt", "ours, edited since\n");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        let err = svc()
            .resolve(repo.path(), "a.txt", &file.snapshot, &Resolution::Theirs)
            .unwrap_err();
        assert!(err.to_string().contains("edited after"), "{err}");
        assert_eq!(read(&repo, "a.txt"), "ours, edited since\n");
        repo.write("a.txt", "ours\n");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        svc()
            .resolve(repo.path(), "a.txt", &file.snapshot, &Resolution::Theirs)
            .unwrap();
        assert!(!repo.path().join("a.txt").exists());
        assert!(unmerged(&repo).is_empty());
    }

    #[test]
    fn a_file_resolved_by_hand_is_marked_resolved_as_it_stands() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.write("a.txt", "resolved in an editor\n");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(file.settled);
        assert!(svc()
            .resolve(
                repo.path(),
                "a.txt",
                &file.snapshot,
                &Resolution::AsItStands
            )
            .unwrap());
        assert!(unmerged(&repo).is_empty());
        assert_eq!(
            git_bytes(repo.path(), &["show", ":a.txt"]),
            b"resolved in an editor\n"
        );
    }

    #[test]
    fn continue_runs_the_operation_status_names() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        svc()
            .resolve(
                repo.path(),
                "a.txt",
                &file.snapshot,
                &block(0, Choice::Ours),
            )
            .unwrap();
        svc()
            .operation_continue(repo.path(), &token(&repo))
            .unwrap();
        assert_eq!(
            svc().status(repo.path()).unwrap().operation_in_progress,
            None
        );
        let parents = repo.read_git(&["rev-list", "--parents", "-n", "1", "HEAD"]);
        assert_eq!(parents.split(' ').count(), 3, "a merge commit");
    }

    #[test]
    fn continue_with_a_block_unresolved_returns_gits_own_words() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let err = svc()
            .operation_continue(repo.path(), &token(&repo))
            .unwrap_err();
        let GitError::CommandFailed {
            args,
            stderr,
            stdout,
        } = &err
        else {
            panic!("{err}");
        };
        assert_eq!(args, &["merge", "--continue"]);
        assert!(format!("{stderr}{stdout}")
            .to_lowercase()
            .contains("unmerged"));
    }

    #[test]
    fn a_work_id_names_every_change_no_commit_holds_and_stays_while_nothing_changes() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.git(&["merge", "--abort"]);
        repo.commit_file("notes.txt", "notes\n", "notes");
        repo.write(".gitignore", "ignored\n");
        let id = || svc().work_id(repo.path()).unwrap();
        let mut seen = vec![id()];
        let mut moved = |what: &str| {
            let now = id();
            assert!(!seen.contains(&now), "{what} was not noticed");
            assert_eq!(id(), now, "{what}: the id moved by itself");
            seen.push(now);
        };
        repo.write("notes.txt", "once\n");
        moved("an edit");
        repo.write("notes.txt", "twice\n");
        moved("a second edit of the same file");
        repo.git(&["add", "notes.txt"]);
        moved("a file staged");
        repo.write("new file", "one");
        moved("an untracked file");
        repo.write("new file", "two");
        moved("an untracked file of the same length");
        repo.write("ignored", "build output");
        assert_eq!(Some(&id()), seen.last(), "an ignored file counted");
    }

    #[test]
    fn abort_after_anything_moved_discards_nothing() {
        if !have_git() {
            return;
        }
        // Round 3: the same merge restarted, so every conflicted byte is as it was, and an
        // unrelated edit staged, which Abort would throw away.
        let repo = conflicted_repo("a.txt");
        repo.git(&["merge", "--abort"]);
        repo.commit_file("notes.txt", "notes\n", "notes");
        repo.git_allow_failure(&["merge", "other"]);
        let shown = token(&repo);
        repo.write("notes.txt", "an edit in no commit\n");
        let unstaged = token(&repo);
        assert_ne!(unstaged, shown);
        repo.git(&["add", "notes.txt"]);
        for stale in [&shown, &unstaged] {
            let err = svc().operation_abort(repo.path(), stale).unwrap_err();
            assert!(err.to_string().contains("changed since"), "{err}");
        }
        assert_eq!(read(&repo, "notes.txt"), "an edit in no commit\n");
        // And a resolution half made in the conflicted file, which `git diff` need not show.
        let shown = token(&repo);
        let text = read(&repo, "a.txt").replace("THEIRS", "half made");
        repo.write("a.txt", &text);
        assert!(svc().operation_abort(repo.path(), &shown).is_err());
        assert_eq!(read(&repo, "a.txt"), text);
        assert_eq!(
            svc().conflicts(repo.path()).unwrap().changed,
            ["notes.txt"],
            "and what Abort would discard is listed"
        );
    }

    #[test]
    fn abort_restores_head_and_another_worktree_is_unchanged() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let head = repo.read_git(&["rev-parse", "HEAD"]);
        let (_dir, tree) = agent_worktree(&repo);
        std::fs::write(tree.join("a.txt"), "side edit\n").unwrap();
        svc().operation_abort(repo.path(), &token(&repo)).unwrap();
        assert_eq!(repo.read_git(&["rev-parse", "HEAD"]), head);
        assert_eq!(read(&repo, "a.txt"), "one\nOURS\nthree\n");
        assert_eq!(
            std::fs::read_to_string(tree.join("a.txt")).unwrap(),
            "side edit\n"
        );
    }

    #[test]
    fn a_conflict_no_operation_left_is_listed_with_nothing_to_continue() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.git(&["merge", "--abort"]);
        repo.git_allow_failure(&["merge", "--squash", "other"]);
        let found = svc().conflicts(repo.path()).unwrap();
        assert_eq!(found.operation, None);
        assert_eq!(found.files.len(), 1);
        assert!(svc().operation_abort(repo.path(), "anything").is_err());
        repo.git(&["reset", "-q", "--hard"]);
        assert_eq!(
            svc().conflicts(repo.path()).unwrap(),
            Conflicts {
                operation: None,
                files: vec![],
                changed: vec![]
            }
        );
    }

    #[test]
    fn a_partial_clone_is_never_written_to_from_review() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.git(&["config", "remote.origin.promisor", "true"]);
        let found = svc().conflicts(repo.path()).unwrap();
        let snapshot = &found.files[0].snapshot;
        let err = svc()
            .resolve(repo.path(), "a.txt", snapshot, &block(0, Choice::Ours))
            .unwrap_err();
        assert!(err.to_string().contains("partial clone"), "{err}");
        assert!(svc().operation_abort(repo.path(), &token(&repo)).is_err());
    }

    #[test]
    fn an_unmerged_path_is_its_own_field_even_with_a_space_in_it() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("my notes.txt", "one\ntwo\n", "base");
        repo.git(&["checkout", "-b", "other"]);
        repo.commit_file("my notes.txt", "one\nTHEIRS\n", "theirs");
        repo.git(&["checkout", "main"]);
        repo.commit_file("my notes.txt", "one\nOURS\n", "ours");
        repo.git_allow_failure(&["merge", "other"]);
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
    fn a_press_while_another_git_writes_the_index_changes_nothing() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        let before = read(&repo, "a.txt");
        // A pane's `git add`, between its check of the index and its write of it.
        let lock = repo.path().join(".git/index.lock");
        std::fs::write(&lock, "theirs").unwrap();
        for how in [block(0, Choice::Ours), Resolution::Theirs] {
            let err = svc()
                .resolve(repo.path(), "a.txt", &file.snapshot, &how)
                .unwrap_err();
            assert!(err.to_string().contains("Another git"), "{err}");
        }
        assert_eq!(read(&repo, "a.txt"), before);
        assert_eq!(std::fs::read_to_string(&lock).unwrap(), "theirs");
        std::fs::remove_file(&lock).unwrap();
        svc()
            .resolve(repo.path(), "a.txt", &file.snapshot, &Resolution::Theirs)
            .unwrap();
        assert!(unmerged(&repo).is_empty());
        assert!(read(&repo, "a.txt").contains("THEIRS"));
        for left in [
            ".git/index.lock",
            ".git/index.tervin",
            "a.txt.before-tervin",
        ] {
            assert!(!repo.path().join(left).exists(), "{left}");
        }
    }

    #[test]
    fn text_that_is_not_utf8_and_still_holds_a_marker_is_not_marked_resolved() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        let mut bytes = read(&repo, "a.txt").into_bytes();
        bytes.push(0xff);
        std::fs::write(repo.path().join("a.txt"), bytes).unwrap();
        let file = svc().conflicts(repo.path()).unwrap().files.remove(0);
        assert!(file.binary && !file.settled);
        assert!(svc()
            .resolve(
                repo.path(),
                "a.txt",
                &file.snapshot,
                &Resolution::AsItStands
            )
            .is_err());
        assert_eq!(unmerged(&repo), ["a.txt"]);
    }

    #[test]
    fn a_patch_replaces_only_the_bytes_it_was_drawn_from() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        repo.git(&["config", "apply.ignoreWhitespace", "change"]);
        repo.write("a.txt", "one \t\n");
        let patch = "--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one \n+two\n";
        assert!(svc()
            .apply_patch(repo.path(), patch.as_bytes(), false, false)
            .is_err());
        assert_eq!(read(&repo, "a.txt"), "one \t\n");
    }

    #[test]
    fn a_change_that_is_only_staged_is_a_changed_path() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        repo.write("a.txt", "two\n");
        repo.git(&["add", "a.txt"]);
        repo.write("a.txt", "one\n");
        assert_eq!(svc().changed_paths(repo.path(), None).unwrap(), ["a.txt"]);
    }

    #[test]
    fn a_link_in_the_place_of_a_worktree_is_not_that_worktree() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        let (dir, tree) = agent_worktree(&repo);
        assert!(svc().is_checkout_of(&tree, repo.path()));
        let link = dir.path().join("another");
        std::os::unix::fs::symlink(&tree, &link).unwrap();
        assert!(!svc().is_checkout_of(&link, repo.path()));
    }

    #[test]
    fn a_stopped_rebase_names_the_commands_continue_would_run() {
        if !have_git() {
            return;
        }
        let repo = conflicted_repo("a.txt");
        repo.git(&["merge", "--abort"]);
        let rebase = Command::new("git")
            .current_dir(repo.path())
            .args(["rebase", "-q", "--exec", "make fmt", "other"])
            .output()
            .unwrap();
        assert!(!rebase.status.success());
        let operation = svc().conflicts(repo.path()).unwrap().operation.unwrap();
        assert_eq!(operation.runs, ["make fmt"]);
    }

    #[test]
    fn abort_is_refused_over_an_ignored_file_it_would_replace() {
        if !have_git() {
            return;
        }
        let repo = TempRepo::new();
        repo.commit_file("a.txt", "one\n", "base");
        repo.commit_file("local.env", "tracked\n", "tracks it");
        repo.git(&["checkout", "-q", "-b", "other", "HEAD~1"]);
        repo.commit_file("a.txt", "theirs\n", "theirs");
        repo.git(&["checkout", "-q", "main"]);
        repo.commit_file("a.txt", "ours\n", "ours");
        repo.git(&["rm", "-q", "local.env"]);
        repo.git(&["commit", "-qm", "untracks it"]);
        repo.git(&["checkout", "-q", "-b", "task", "main~1"]);
        let rebase = Command::new("git")
            .current_dir(repo.path())
            .args(["rebase", "-q", "--onto", "other", "HEAD~1"])
            .output()
            .unwrap();
        assert!(!rebase.status.success());
        std::fs::write(repo.path().join(".git/info/exclude"), "local.env\n").unwrap();
        repo.write("local.env", "the only copy\n");
        let token = svc()
            .conflicts(repo.path())
            .unwrap()
            .operation
            .unwrap()
            .token;
        let err = svc()
            .operation_abort(repo.path(), &token.unwrap())
            .unwrap_err();
        assert!(err.to_string().contains("local.env"), "{err}");
        assert_eq!(read(&repo, "local.env"), "the only copy\n");
    }
}
