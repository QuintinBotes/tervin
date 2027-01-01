//! Pull requests, through the `gh` the person already signed in (spec 043 US3).
//!
//! Tervin holds no GitHub token and opens no connection of its own: every read and both writes
//! are one run of `gh`, found by absolute path, with its prompts off so that a missing sign-in
//! fails instead of waiting on a question nobody can see.
//!
//! **A create and a merge are a person's press.** The four commands over a Task are in
//! `work.rs`, only the window can call a command, and
//! `tervins_own_create_and_merge_are_reached_only_from_the_window`
//! holds that no trigger, routine, agent, MCP tool or control-socket verb names it. Each write
//! carries what the person was shown and is refused where the host no longer finds the same.
//!
//! **Nothing runs on a timer.** The window reads when a Task is opened, when it regains focus and
//! when Refresh is pressed. A side tab's read ([`tab_pull_request`], #974) is off until the person
//! switches it on, and the host reads the switch itself.
//!
//! **What `gh` prints is somebody else's text.** Titles, checks, logs and review comments are
//! drawn as GitHub's, and decide nothing but whether Merge is offered.

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tervin_core::requests::{asked, Feature, To};
use tervin_core::{binaries, RunId, Timestamp, Verdict};
use tervin_work::{PullRequestState, Store as Board, Task, TaskId, TaskPullRequest, TaskStatus};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::commands::{blocking, status_of, CommandError, Result};
use crate::project_extras::services::{MayAsk, GITHUB};
use crate::state::{AppState, ThreadWorktree};
use crate::work::{pr_destination, project_key, task_row, PrDestination};

pub mod branch;

/// The longest one read may take. A person is looking at the row it fills, and a `gh` that has
/// not answered by then is waiting on a network that is not there.
pub(crate) const READ: Duration = Duration::from_secs(30);

/// The longest a create or a merge may take before Tervin stops waiting. Longer than a read,
/// because stopping one leaves nobody knowing whether GitHub took it.
const WRITE: Duration = Duration::from_secs(120);

/// The most one answer may weigh. A hundred review threads with their hunks are a few hundred
/// kilobytes.
pub(crate) const MAX_ANSWER: u64 = 4 * 1024 * 1024;

/// The most one failed job's log may weigh while its tail is found.
const MAX_LOG: u64 = 32 * 1024 * 1024;

/// How much of a failed job's log is kept: about two hundred lines, past where a failing step
/// says why and short enough to read before sending it.
const LOG_TAIL: usize = 16 * 1024;

/// `gh help exit-codes`: "requires authentication".
const UNSIGNED: i32 = 4;

/// How much of `gh`'s own words an error carries. Its longest refusals are a few lines.
const MAX_WORDS: usize = 2000;

const THREADS: &str = "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){isMergeQueueEnabled reviewThreads(first:100){totalCount nodes{id isResolved isOutdated path line originalLine comments(first:50){totalCount nodes{author{login} body url diffHunk}}}}}}}";

// ------------------------------------------------------------------------- gh

/// The person's `gh`.
#[derive(Debug, Clone)]
pub struct Gh {
    program: PathBuf,
    /// A `gh` that is a script finds its interpreter on this, which a Tervin opened from the
    /// Dock does not have.
    search: OsString,
    /// Whether the project it is asked for still has GitHub on, read again before each run.
    /// `None` only in a test, which drives a `gh` of its own.
    asks: Option<MayAsk>,
}

pub(crate) struct Ran {
    code: Option<i32>,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

pub(crate) enum Unrun {
    NotStarted(String),
    TimedOut,
}

impl Gh {
    /// What `find` finds, for the project at `root` and while GitHub is on for it. Every `gh` that
    /// is asked comes through here, and one that is off is not even looked for.
    pub fn for_project(
        store: &Arc<block_engine::Store>,
        root: &std::path::Path,
        find: impl FnOnce() -> std::result::Result<Self, String>,
    ) -> std::result::Result<Self, String> {
        let asks = MayAsk::of(store, root, GITHUB);
        asks.now()?;
        Ok(Self {
            asks: Some(asks),
            ..find()?
        })
    }

    /// Find it, or say why not. Blocking: it may ask the login shell for its PATH.
    pub fn find() -> std::result::Result<Self, String> {
        Self::of(&binaries::locate("gh"))
    }

    /// The sentence is [`binaries::Located::note`]'s, so "not installed" is said only where the
    /// login shell answered.
    pub fn of(located: &binaries::Located) -> std::result::Result<Self, String> {
        let program = located
            .path()
            .filter(|p| p.is_absolute())
            .ok_or_else(|| {
                located
                    .note("gh")
                    .unwrap_or_else(|| "The `gh` Tervin found is not at an absolute path.".into())
            })?
            .to_path_buf();
        let dirs = binaries::search_dirs();
        Ok(Self {
            program,
            search: std::env::join_paths(dirs.iter().filter(|d| d.is_absolute()))
                .unwrap_or_default(),
            asks: None,
        })
    }

    pub(crate) async fn run(
        &self,
        args: &[String],
        stdin: &[u8],
        limit: Duration,
        most: u64,
    ) -> std::result::Result<Ran, Unrun> {
        if let Some(asks) = &self.asks {
            asks.now().map_err(Unrun::NotStarted)?;
        }
        let mut command = tokio::process::Command::new(&self.program);
        command
            .args(args)
            .env("PATH", &self.search)
            .env("GH_PROMPT_DISABLED", "1")
            .env("GIT_TERMINAL_PROMPT", "0")
            // `gh` sends its own usage data and looks for its own updates unless told not to.
            .env("GH_TELEMETRY", "0")
            .env("GH_NO_UPDATE_NOTIFIER", "1")
            .env("NO_COLOR", "1")
            // Each would change where a command goes or what its output looks like.
            .env_remove("GH_REPO")
            .env_remove("GH_HOST")
            // A token from whatever shell started Tervin outranks the account the person signed
            // `gh` in to, and a create or a merge would be in another name.
            .env_remove("GH_TOKEN")
            .env_remove("GITHUB_TOKEN")
            .env_remove("GH_FORCE_TTY")
            .env_remove("GH_DEBUG")
            .env_remove("CLICOLOR_FORCE")
            // Not the project: every command names its repository, and a directory somebody else
            // wrote is not where to start a program from.
            .current_dir("/")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let mut child = command
            .spawn()
            .map_err(|e| Unrun::NotStarted(e.to_string()))?;
        asked(Feature::GitHub, "gh", To::Url("https://github.com"));
        let (Some(mut into), Some(out), Some(err)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(Unrun::NotStarted("it has no pipes".into()));
        };
        let talk = async {
            let write = async move {
                // A `gh` that refused before reading has closed this; its status says so.
                let _ = into.write_all(stdin).await;
            };
            let (_, stdout, stderr) = tokio::join!(write, held(out, most), held(err, MAX_ANSWER));
            let status = child.wait().await;
            (status, stdout, stderr)
        };
        match tokio::time::timeout(limit, talk).await {
            Ok((Ok(status), stdout, stderr)) => Ok(Ran {
                code: status.code(),
                stdout,
                stderr,
            }),
            _ => Err(Unrun::TimedOut),
        }
    }

    /// Run a read and hand back its output, or the sentence saying why there is none.
    pub(crate) async fn read(
        &self,
        args: &[String],
        most: u64,
    ) -> std::result::Result<Vec<u8>, String> {
        match self.run(args, b"", READ, most).await {
            Ok(ran) if ran.stdout.len() as u64 > most => {
                Err("gh printed more than Tervin reads.".into())
            }
            Ok(ran) if ran.code == Some(0) => Ok(ran.stdout),
            Ok(ran) => Err(refusal(&ran)),
            Err(Unrun::NotStarted(why)) => Err(format!("gh could not be started: {why}")),
            Err(Unrun::TimedOut) => Err(format!("gh did not answer in {} s.", READ.as_secs())),
        }
    }

    pub(crate) async fn json<T: DeserializeOwned>(
        &self,
        args: &[String],
    ) -> std::result::Result<T, String> {
        let out = self.read(args, MAX_ANSWER).await?;
        serde_json::from_slice(&out)
            .map_err(|e| format!("gh's answer was not in the shape Tervin reads: {e}"))
    }
}

/// Read a pipe to its end or one byte past `most`, then let go of it: a program still printing
/// past the bound meets a closed pipe rather than a full one.
async fn held(pipe: impl tokio::io::AsyncRead + Unpin, most: u64) -> Vec<u8> {
    let mut held = Vec::new();
    let _ = pipe.take(most + 1).read_to_end(&mut held).await;
    held
}

/// Text from `gh` with its control characters out, line breaks and tabs kept.
pub(crate) fn plain(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .chars()
        .filter(|c| matches!(c, '\n' | '\t') || !c.is_control())
        .collect()
}

/// What `gh` said when it refused, in its own words.
pub(crate) fn refusal(ran: &Ran) -> String {
    let all = plain(&ran.stderr);
    let words: String = all.trim().chars().take(MAX_WORDS).collect();
    match ran.code {
        Some(UNSIGNED) => {
            format!("gh is not signed in to github.com. Run `gh auth login`. It said: {words}")
        }
        Some(code) if words.is_empty() => format!("gh exited {code} and said nothing."),
        _ => format!("gh said: {words}"),
    }
}

pub(crate) fn args(words: &[&str]) -> Vec<String> {
    words.iter().map(|w| (*w).to_string()).collect()
}

/// A command as a shell would be given it, for Rules to read and a person to see.
pub(crate) fn line(args: &[String]) -> String {
    let plain = |c: char| c.is_ascii_alphanumeric() || "-_./:@=,+".contains(c);
    std::iter::once("gh".to_string())
        .chain(args.iter().map(|word| {
            if !word.is_empty() && word.chars().all(plain) {
                word.clone()
            } else {
                format!("'{}'", word.replace('\'', r"'\''"))
            }
        }))
        .collect::<Vec<_>>()
        .join(" ")
}

fn create_args(repo: &str, base: &str, branch: &str, title: &str) -> Vec<String> {
    let at = format!("github.com/{repo}");
    args(&[
        "pr",
        "create",
        "--repo",
        &at,
        "--base",
        base,
        "--head",
        branch,
        "--title",
        title,
        "--body-file",
        "-",
    ])
}

/// Squash, as Approve's own merge is. `--match-head-commit` is what makes GitHub refuse any
/// commit but the approved one, whatever was pushed since it was read.
fn merge_args(repo: &str, number: u32, head: &str) -> Vec<String> {
    let at = format!("github.com/{repo}");
    let number = number.to_string();
    args(&[
        "pr",
        "merge",
        &number,
        "--repo",
        &at,
        "--squash",
        "--match-head-commit",
        head,
    ])
}

// --------------------------------------------------------- what the window draws

/// What Review draws about a Task's pull request.
#[derive(Debug, Clone, Serialize)]
pub struct PullRequestView {
    pub read_at: Timestamp,
    /// `owner/name` on github.com, or `None` with `absent` saying why.
    pub repo: Option<String>,
    pub branch: Option<String>,
    /// The branch's newest commit on this machine, which is what Approve records.
    pub local_head: Option<String>,
    /// Where this clone last saw `origin` hold the branch.
    pub pushed_head: Option<String>,
    /// What the board holds, which is what Approve acts on.
    pub recorded: Option<TaskPullRequest>,
    /// Why nothing here can be a pull request; `gh` was not run.
    pub absent: Option<String>,
    /// Why `gh` did not answer.
    pub problem: Option<String>,
    pub create: Option<CreateOffer>,
    pub pull_request: Option<PullRequest>,
    /// Whether this read found it merged at the approved commit and finished the Task.
    pub finished: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreateOffer {
    pub base: String,
    /// The command a press runs, with the draft's title standing in for itself.
    pub command: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PullRequest {
    pub number: u32,
    pub url: String,
    pub title: String,
    pub state: PullRequestState,
    pub draft: bool,
    pub head: String,
    pub base: String,
    pub checks: Vec<Check>,
    pub checks_problem: Option<String>,
    pub threads: Vec<ReviewThread>,
    /// How many review threads were past the hundred one read asks for.
    pub threads_unread: u64,
    pub threads_problem: Option<String>,
    pub merge: Merge,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Merge {
    Offered { command: String },
    Absent { reason: String },
}

/// One check, in GitHub's words. `bucket` is `gh`'s own sorting of `state`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct Check {
    pub name: String,
    #[serde(default)]
    pub workflow: String,
    pub state: String,
    pub bucket: String,
    #[serde(default)]
    pub link: String,
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(default)]
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReviewThread {
    pub id: String,
    pub path: String,
    pub line: Option<u64>,
    pub resolved: bool,
    pub outdated: bool,
    /// The diff the thread was written on.
    pub hunk: String,
    pub comments: Vec<ReviewComment>,
    pub comments_unread: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReviewComment {
    /// As GitHub names them; `None` for an account that is gone.
    pub author: Option<String>,
    pub body: String,
    pub url: String,
}

// ---------------------------------------------------------- what `gh` answers

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Listed {
    number: u32,
    url: String,
    title: String,
    state: String,
    is_draft: bool,
    head_ref_oid: String,
    base_ref_name: String,
    is_cross_repository: bool,
}

impl Listed {
    fn state(&self) -> std::result::Result<PullRequestState, String> {
        match self.state.as_str() {
            "OPEN" => Ok(PullRequestState::Open),
            "CLOSED" => Ok(PullRequestState::Closed),
            "MERGED" => Ok(PullRequestState::Merged),
            other => Err(format!(
                "gh reports pull request #{} as {other}, which Tervin does not know.",
                self.number
            )),
        }
    }

    fn noted(&self) -> std::result::Result<TaskPullRequest, String> {
        Ok(TaskPullRequest {
            number: self.number,
            url: self.url.clone(),
            state: self.state()?,
        })
    }
}

/// The open one, else the newest. One from a fork that happens to name its branch alike is not
/// this Task's.
fn the_one(listed: Vec<Listed>) -> Option<Listed> {
    listed
        .into_iter()
        .filter(|p| !p.is_cross_repository)
        .max_by_key(|p| (p.state == "OPEN", p.number))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Repository {
    is_fork: bool,
    default_branch_ref: Option<DefaultBranch>,
}

#[derive(Deserialize)]
struct DefaultBranch {
    name: String,
}

#[derive(Deserialize)]
struct Threads {
    data: ThreadsData,
}
#[derive(Deserialize)]
struct ThreadsData {
    repository: ThreadsRepository,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadsRepository {
    pull_request: ThreadsPullRequest,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadsPullRequest {
    is_merge_queue_enabled: bool,
    review_threads: Page<ThreadNode>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page<T> {
    total_count: u64,
    nodes: Vec<T>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadNode {
    id: String,
    is_resolved: bool,
    is_outdated: bool,
    path: String,
    line: Option<u64>,
    original_line: Option<u64>,
    comments: Page<CommentNode>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CommentNode {
    author: Option<Author>,
    body: String,
    url: String,
    diff_hunk: String,
}
#[derive(Deserialize)]
struct Author {
    login: String,
}

/// What people said on a pull request, and whether its base merges through a queue.
#[derive(Default)]
struct Reviews {
    threads: Vec<ReviewThread>,
    unread: u64,
    queue: bool,
}

impl<T> Page<T> {
    fn unread(&self) -> u64 {
        self.total_count.saturating_sub(self.nodes.len() as u64)
    }
}

impl From<ThreadNode> for ReviewThread {
    fn from(node: ThreadNode) -> Self {
        Self {
            comments_unread: node.comments.unread(),
            hunk: node
                .comments
                .nodes
                .first()
                .map(|c| c.diff_hunk.clone())
                .unwrap_or_default(),
            comments: node
                .comments
                .nodes
                .into_iter()
                .map(|c| ReviewComment {
                    author: c.author.map(|a| a.login),
                    body: c.body,
                    url: c.url,
                })
                .collect(),
            id: node.id,
            path: node.path,
            line: node.line.or(node.original_line),
            resolved: node.is_resolved,
            outdated: node.is_outdated,
        }
    }
}

// --------------------------------------------------------------- when to merge

/// Why Merge is not offered, or `None` when it is. The window draws this and [`merge`] enforces
/// it, so the two cannot come apart.
fn merge_refusal(
    pr: &Listed,
    state: PullRequestState,
    checks: std::result::Result<&[Check], &str>,
    queue: std::result::Result<bool, &str>,
    approved: Option<&Approval>,
) -> Option<String> {
    let short = |sha: &str| sha.chars().take(8).collect::<String>();
    match state {
        PullRequestState::Open => {}
        PullRequestState::Closed => return Some("It is closed on GitHub.".into()),
        PullRequestState::Merged => return Some("It is already merged on GitHub.".into()),
    }
    if pr.is_draft {
        return Some("It is a draft on GitHub.".into());
    }
    match approved.map(|a| (a.verdict, a.head.as_deref(), a.base.as_deref())) {
        Some((Verdict::Approve, Some(head), Some(base)))
            if head == pr.head_ref_oid && base == pr.base_ref_name => {}
        Some((Verdict::Approve, Some(head), Some(base))) if head == pr.head_ref_oid => {
            return Some(format!(
                "Approve was given to merge it into {base}, and the pull request is into {} now. Read it in Review and approve it again.",
                pr.base_ref_name
            ))
        }
        Some((Verdict::Approve, Some(head), None)) if head == pr.head_ref_oid => {
            return Some(
                "Approve was given in an older Tervin, which kept no record of the branch it was to merge into. Read it in Review and approve it again.".into(),
            )
        }
        Some((Verdict::Approve, Some(head), _)) => {
            return Some(format!(
            "Approve was given on {}, and the pull request is at {}. Approve that commit first.",
            short(head),
            short(&pr.head_ref_oid)
        ))
        }
        _ => {
            return Some(format!(
                "The newest verdict is not an Approve of {}, the commit the pull request is at.",
                short(&pr.head_ref_oid)
            ))
        }
    }
    match queue {
        Ok(false) => {}
        // `gh` would hand it to the queue, which can merge a later commit than the approved one.
        Ok(true) => {
            return Some(format!(
                "{} has a merge queue, which could merge a later commit than the one approved. Merge it on GitHub.",
                pr.base_ref_name
            ))
        }
        Err(why) => {
            return Some(format!(
                "Whether {} has a merge queue could not be read. {why}",
                pr.base_ref_name
            ))
        }
    }
    let checks = match checks {
        Ok(checks) => checks,
        Err(why) => return Some(format!("Its checks could not be read. {why}")),
    };
    let named = |wanted: &dyn Fn(&str) -> bool| {
        checks
            .iter()
            .filter(|c| wanted(&c.bucket))
            .map(|c| c.name.as_str())
            .collect::<Vec<_>>()
    };
    let failed = named(&|b| !matches!(b, "pass" | "skipping" | "pending"));
    if !failed.is_empty() {
        return Some(format!(
            "GitHub does not report these checks as passing: {}.",
            failed.join(", ")
        ));
    }
    let pending = named(&|b| b == "pending");
    if !pending.is_empty() {
        return Some(format!(
            "These checks have not finished: {}.",
            pending.join(", ")
        ));
    }
    None
}

/// The newest verdict a Task was given.
struct Approval {
    verdict: Verdict,
    head: Option<String>,
    /// The branch it was approved to merge into.
    base: Option<String>,
}

// -------------------------------------------------------------------- the host

/// One read or write at a time: a slow read that began before a create would otherwise end
/// after it and tell the board there is no pull request.
static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// What a press on a command does about Rules: refuse it, or say which gate it passed.
pub type Permit = Arc<dyn Fn(&str) -> Result<Gate> + Send + Sync>;

/// Everything these reads and writes touch, handed in so a test drives them with no window.
#[derive(Clone)]
pub struct PullRequests {
    pub gh: std::result::Result<Gh, String>,
    pub board: Arc<Board>,
    pub store: Arc<block_engine::Store>,
    pub git: git_service::GitService,
    pub root: PathBuf,
    pub permit: Permit,
    /// publish-guard where it is installed; a test hands in a stand-in.
    pub publish_guard: Arc<dyn Fn() -> Option<crate::publish_guard::Guard> + Send + Sync>,
}

/// What this machine knows about a Task's pull request before GitHub is asked.
struct Facts {
    task: Task,
    /// `owner/name` and the branch, or why there can be no pull request.
    place: std::result::Result<(String, String), String>,
    local_head: Option<String>,
    pushed_head: Option<String>,
    newest: Option<Approval>,
}

/// The newest commit on a Task's branch, which is what its pull request is made from.
pub(crate) fn branch_tip(
    git: &git_service::GitService,
    root: &std::path::Path,
    task: &Task,
) -> Option<String> {
    let repo = git.repo_root(root)?;
    let branch = task.branch.as_ref()?;
    git.resolve_commit(&repo, &format!("refs/heads/{branch}"))
        .ok()
}

/// What [`PullRequests::create`] did. `problem` is what went wrong after GitHub had it.
#[derive(Debug, Clone, Serialize)]
pub struct Created {
    pub url: String,
    pub problem: Option<String>,
}

impl Created {
    fn unrecorded(mut self, unnoted: Option<CommandError>) -> Self {
        if let Some(e) = unnoted {
            self.problem = Some(format!("The board could not record it: {}", e.message));
        }
        self
    }
}

/// Why Create is not offered.
enum NotOffered {
    Unread(String),
    Absent(String),
}

const MOVED: &str = "The pull request is no longer as it was shown. Refresh and read it again.";

/// What the person was shown when they pressed Merge.
#[derive(Debug, Clone, Deserialize)]
pub struct MergeShown {
    pub repo: String,
    pub number: u32,
    pub head: String,
    pub base: String,
    /// The reason to merge over a failing Orbit verify that the Approve gave none for.
    #[serde(default)]
    pub orbit_override: Option<crate::orbit::Override>,
}

/// What the person was shown when they pressed Create.
#[derive(Debug, Clone, Deserialize)]
pub struct CreateDraft {
    pub title: String,
    pub body: String,
    pub repo: String,
    pub branch: String,
    pub base: String,
}

impl CreateDraft {
    /// The one command its Create runs, with the body on standard input.
    fn command(&self) -> Result<Vec<String>> {
        let title = self.title.trim();
        if title.is_empty() || title.contains(char::is_control) {
            return Err(CommandError::new(
                "pull_request_title",
                "A pull request needs a title of one line.",
            ));
        }
        Ok(create_args(&self.repo, &self.base, &self.branch, title))
    }
}

/// What [`PullRequests::merge`] did. `merged` is GitHub's word, read again afterwards: with a
/// merge queue, `gh` succeeds and nothing is merged yet.
#[derive(Debug, Clone, Serialize)]
pub struct Merged {
    pub merged: bool,
    pub problem: Option<String>,
}

impl PullRequests {
    async fn facts(&self, id: &TaskId) -> Result<Facts> {
        let (board, git, root, id) = (
            self.board.clone(),
            self.git.clone(),
            self.root.clone(),
            id.clone(),
        );
        blocking(move || {
            let task = task_row(&board, &project_key(&root), &id)?;
            let newest = board
                .verdicts(&id)
                .map_err(|e| CommandError::new("board_unreadable", e))?
                .pop()
                .map(|v| Approval {
                    verdict: v.verdict,
                    head: v.head,
                    base: v.base,
                });
            let repo_root = git.repo_root(&root).unwrap_or_else(|| root.clone());
            let place = match &task.branch {
                None => Err(
                    "This Task has no branch, so there is nothing to open a pull request from."
                        .to_string(),
                ),
                Some(branch) => on_github(git.remote_url(&repo_root).as_deref())
                    .map(|repo| (repo, branch.clone())),
            };
            let pushed_head = task.branch.as_ref().and_then(|branch| {
                git.resolve_commit(&repo_root, &format!("refs/remotes/origin/{branch}"))
                    .ok()
            });
            Ok(Facts {
                local_head: branch_tip(&git, &root, &task),
                task,
                place,
                pushed_head,
                newest,
            })
        })
        .await
    }

    fn gh(&self) -> std::result::Result<&Gh, String> {
        self.gh.as_ref().map_err(Clone::clone)
    }

    async fn listed(
        &self,
        repo: &str,
        branch: &str,
    ) -> std::result::Result<Option<Listed>, String> {
        listed(self.gh()?, repo, branch).await
    }

    async fn checks(&self, repo: &str, number: u32) -> std::result::Result<Vec<Check>, String> {
        let at = format!("github.com/{repo}");
        let number = number.to_string();
        let ran = self
            .gh()?
            .run(
                &args(&[
                    "pr",
                    "checks",
                    &number,
                    "--repo",
                    &at,
                    "--json",
                    "name,workflow,state,bucket,link,startedAt,completedAt",
                ]),
                b"",
                READ,
                MAX_ANSWER,
            )
            .await
            .map_err(|_| "gh did not answer about the checks.".to_string())?;
        // Its exit is 8 for a check still running and 1 for one that failed, so the answer is
        // what it printed. No checks at all is an error with these words.
        if let Ok(mut checks) = serde_json::from_slice::<Vec<Check>>(&ran.stdout) {
            for check in &mut checks {
                // Go's zero time, which is a moment that has not come.
                for at in [&mut check.started_at, &mut check.completed_at] {
                    *at = at.take().filter(|at| !at.starts_with("0001-"));
                }
            }
            return Ok(checks);
        }
        if plain(&ran.stderr).starts_with("no checks reported") {
            return Ok(Vec::new());
        }
        Err(refusal(&ran))
    }

    async fn reviews(&self, repo: &str, number: u32) -> std::result::Result<Reviews, String> {
        let (owner, name) = repo.split_once('/').unwrap_or((repo, ""));
        let found: Threads = self
            .gh()?
            .json(&args(&[
                "api",
                "graphql",
                "--hostname",
                "github.com",
                "-f",
                &format!("query={THREADS}"),
                "-f",
                &format!("owner={owner}"),
                "-f",
                &format!("name={name}"),
                "-F",
                &format!("number={number}"),
            ]))
            .await?;
        let found = found.data.repository.pull_request;
        Ok(Reviews {
            queue: found.is_merge_queue_enabled,
            unread: found.review_threads.unread(),
            threads: found
                .review_threads
                .nodes
                .into_iter()
                .map(Into::into)
                .collect(),
        })
    }

    /// Keep what GitHub said on the board, where Approve reads it.
    async fn note(&self, id: &TaskId, found: Option<TaskPullRequest>) -> Result<()> {
        let (board, id) = (self.board.clone(), id.clone());
        blocking(move || {
            board
                .note_pull_request(&id, found.as_ref())
                .map_err(|e| CommandError::new("board_unwritable", e))
        })
        .await
    }

    /// Read a Task's pull request. A `gh` that did not answer is `problem`, never an error: what
    /// this machine and the board know is still drawn.
    pub async fn status(&self, id: &TaskId) -> Result<PullRequestView> {
        let _one = ONE.lock().await;
        let facts = self.facts(id).await?;
        let mut view = PullRequestView {
            read_at: tervin_core::now(),
            repo: None,
            branch: facts.task.branch.clone(),
            local_head: facts.local_head.clone(),
            pushed_head: facts.pushed_head.clone(),
            recorded: None,
            absent: None,
            problem: None,
            create: None,
            pull_request: None,
            finished: false,
        };
        match &facts.place {
            Err(absent) => view.absent = Some(absent.clone()),
            Ok((repo, branch)) => {
                view.repo = Some(repo.clone());
                match self.listed(repo, branch).await {
                    Err(problem) => view.problem = Some(problem),
                    Ok(None) => {
                        self.note(id, None).await?;
                        self.offer_create(&mut view, repo, branch).await;
                    }
                    Ok(Some(pr)) => match pr.noted() {
                        Err(problem) => view.problem = Some(problem),
                        Ok(noted) => {
                            let state = noted.state;
                            // Merged, with commits here that GitHub did not merge.
                            let moved_on = state == PullRequestState::Merged
                                && facts.local_head.as_ref() != Some(&pr.head_ref_oid);
                            self.note(id, Some(noted)).await?;
                            view.pull_request =
                                Some(self.described(repo, pr, state, facts.newest.as_ref()).await);
                            if state == PullRequestState::Closed || moved_on {
                                self.offer_create(&mut view, repo, branch).await;
                            }
                        }
                    },
                }
            }
        }
        view.read_at = tervin_core::now();
        let (board, of) = (self.board.clone(), id.clone());
        view.recorded = blocking(move || {
            board
                .pull_request(&of)
                .map_err(|e| CommandError::new("board_unreadable", e))
        })
        .await?;
        Ok(view)
    }

    /// What Create would do, or why it is not offered.
    async fn offer(
        &self,
        repo: &str,
        branch: &str,
    ) -> std::result::Result<CreateOffer, NotOffered> {
        let at = format!("github.com/{repo}");
        let read: Repository = self
            .gh()
            .map_err(NotOffered::Unread)?
            .json(&args(&[
                "repo",
                "view",
                &at,
                "--json",
                "isFork,defaultBranchRef",
            ]))
            .await
            .map_err(NotOffered::Unread)?;
        if read.is_fork {
            return Err(NotOffered::Absent(format!(
                "{repo} is a fork. Tervin does not open a pull request from a fork; open it on GitHub."
            )));
        }
        let base = read.default_branch_ref.map(|b| b.name).ok_or_else(|| {
            NotOffered::Absent(format!(
                "{repo} has no default branch to open a pull request into."
            ))
        })?;
        Ok(CreateOffer {
            command: line(&create_args(repo, &base, branch, "the title above")),
            base,
        })
    }

    async fn offer_create(&self, view: &mut PullRequestView, repo: &str, branch: &str) {
        match self.offer(repo, branch).await {
            Ok(offer) => view.create = Some(offer),
            Err(NotOffered::Unread(why)) => view.problem = Some(why),
            Err(NotOffered::Absent(why)) => view.absent = Some(why),
        }
    }

    async fn described(
        &self,
        repo: &str,
        pr: Listed,
        state: PullRequestState,
        newest: Option<&Approval>,
    ) -> PullRequest {
        let open = state == PullRequestState::Open;
        // A finished pull request's checks and threads are nobody's work any more.
        let (checks, reviews) = if open {
            tokio::join!(self.checks(repo, pr.number), self.reviews(repo, pr.number))
        } else {
            (Ok(Vec::new()), Ok(Reviews::default()))
        };
        let refusal = merge_refusal(
            &pr,
            state,
            checks.as_deref().map_err(String::as_str),
            reviews.as_ref().map(|r| r.queue).map_err(String::as_str),
            newest,
        );
        let (checks, checks_problem) = or_problem(checks);
        let (reviews, threads_problem) = or_problem(reviews);
        PullRequest {
            merge: match refusal {
                Some(reason) => Merge::Absent { reason },
                None => Merge::Offered {
                    command: line(&merge_args(repo, pr.number, &pr.head_ref_oid)),
                },
            },
            number: pr.number,
            url: pr.url,
            title: pr.title,
            state,
            draft: pr.is_draft,
            head: pr.head_ref_oid,
            base: pr.base_ref_name,
            checks,
            checks_problem,
            threads: reviews.threads,
            threads_unread: reviews.unread,
            threads_problem,
        }
    }

    /// The tail of one failed job's log, for a check whose link GitHub Actions made.
    pub async fn check_log(&self, id: &TaskId, link: &str) -> Result<String> {
        let no = |why: String| CommandError::new("gh", why);
        let (repo, _) = self.facts(id).await?.place.map_err(no)?;
        let job = job_of(link, &repo).ok_or_else(|| {
            no("This check is not a GitHub Actions job, so Tervin has its link and no log.".into())
        })?;
        let at = format!("github.com/{repo}");
        let log = self
            .gh()
            .map_err(no)?
            .read(
                &args(&[
                    "run",
                    "view",
                    "--repo",
                    &at,
                    "--job",
                    &job.to_string(),
                    "--log-failed",
                ]),
                MAX_LOG,
            )
            .await
            .map_err(no)?;
        let log = plain(&log);
        let log = log.trim_end();
        if log.is_empty() {
            return Err(no("gh returned no log for this job.".into()));
        }
        let cut = log.len().saturating_sub(LOG_TAIL);
        let from = (cut..log.len())
            .find(|at| log.is_char_boundary(*at))
            .unwrap_or(0);
        // Whole lines, where the tail holds a line break to start after.
        let tail = &log[from..];
        Ok(match tail.split_once('\n') {
            Some((_, rest)) if from > 0 => rest.to_string(),
            _ => tail.to_string(),
        })
    }

    /// Where a write would go, and nothing unless the Task is in Review.
    async fn in_review(&self, id: &TaskId) -> Result<(Facts, String, String)> {
        let facts = self.facts(id).await?;
        if facts.task.status != TaskStatus::InReview || facts.task.archived_at.is_some() {
            return Err(CommandError::new(
                "pull_request_state",
                "Only an unarchived Task in Review opens or merges a pull request.",
            ));
        }
        let (repo, branch) = facts
            .place
            .clone()
            .map_err(|why| CommandError::new("pull_request_absent", why))?;
        Ok((facts, repo, branch))
    }

    /// Where the pull request the person was shown is, or why it cannot be merged.
    async fn mergeable(&self, id: &TaskId, shown: &MergeShown) -> Result<(String, String)> {
        let (facts, repo, branch) = self.in_review(id).await?;
        let gh = |why: String| CommandError::new("gh", why);
        let pr = self
            .listed(&repo, &branch)
            .await
            .map_err(gh)?
            .filter(|pr| {
                repo == shown.repo
                    && pr.number == shown.number
                    && pr.head_ref_oid == shown.head
                    && pr.base_ref_name == shown.base
            })
            .ok_or_else(|| CommandError::new("pull_request_moved", MOVED))?;
        let state = pr.state().map_err(gh)?;
        let (checks, reviews) = tokio::join!(
            self.checks(&repo, pr.number),
            self.reviews(&repo, pr.number)
        );
        match merge_refusal(
            &pr,
            state,
            checks.as_deref().map_err(String::as_str),
            reviews.as_ref().map(|r| r.queue).map_err(String::as_str),
            facts.newest.as_ref(),
        ) {
            Some(reason) => Err(CommandError::new("merge_refused", reason)),
            None => Ok((repo, branch)),
        }
    }

    /// publish-guard's scan of the title and the body this would publish (spec 026 US1).
    async fn scanned(&self, shown: &CreateDraft, at: &std::path::Path) -> Result<()> {
        let mut command = create_args(&shown.repo, &shown.base, &shown.branch, shown.title.trim());
        // Tervin sends the body on `gh`'s standard input, which a scan of the line cannot see.
        command.truncate(command.len() - 2);
        command.extend(["--body".to_string(), shown.body.clone()]);
        let input = serde_json::json!({ "command": line(&command) });
        let (guard, cwd) = (self.publish_guard.clone(), at.display().to_string());
        let refused = blocking(move || {
            Ok(guard().and_then(|guard| {
                guard
                    .check("Bash", &input, &cwd, crate::publish_guard::BUDGET)
                    .err()
            }))
        })
        .await?;
        match refused {
            None => Ok(()),
            Some(refused) => Err(CommandError::new(
                "publish_guard",
                format!(
                    "Stopped by {}, so nothing was sent: {}",
                    refused.authority, refused.reason
                ),
            )),
        }
    }

    async fn permitted(&self, command: String) -> Result<Gate> {
        let permit = self.permit.clone();
        blocking(move || permit(&command)).await
    }

    /// Run a write once, record it, and answer with what it printed.
    async fn write(
        &self,
        command: &[String],
        stdin: &[u8],
        intent: String,
        branch: &str,
        gate: Gate,
    ) -> Result<(Vec<u8>, Option<String>)> {
        let gh = self
            .gh()
            .map_err(|why| CommandError::new("gh_not_found", why))?;
        recorded_write(
            gh,
            &self.store,
            &self.root,
            command,
            stdin,
            intent,
            Some(branch),
            gate,
        )
        .await
    }

    /// Open the pull request the person was shown, once.
    ///
    /// `serial` is the lock every verdict takes: an Approve waiting on it finds the pull
    /// request open, rather than squashing a branch GitHub is being handed.
    pub async fn create(
        &self,
        id: &TaskId,
        shown: &CreateDraft,
        serial: &tokio::sync::Mutex<()>,
    ) -> Result<Created> {
        // Before any lock, because it can take a minute; what it read is what is sent, or the
        // comparison with what was shown below refuses.
        self.scanned(shown, &self.root).await?;
        let _serial = serial.lock().await;
        let _one = ONE.lock().await;
        let (_, repo, branch) = self.in_review(id).await?;
        let command = shown.command()?;
        let gh = |why: String| CommandError::new("gh", why);
        let already = self.listed(&repo, &branch).await.map_err(gh)?;
        let offer = self
            .offer(&repo, &branch)
            .await
            .map_err(|(NotOffered::Unread(why) | NotOffered::Absent(why))| gh(why))?;
        if already.is_some_and(|pr| pr.state == "OPEN")
            || (&repo, &branch, &offer.base) != (&shown.repo, &shown.branch, &shown.base)
        {
            return Err(CommandError::new("pull_request_moved", MOVED));
        }
        let gate = self.permitted(line(&command)).await?;
        let (made, noted) = self.opened(shown, &command, gate).await;
        let unnoted = match noted {
            Some(noted) => self.note(id, Some(noted)).await.err(),
            None => None,
        };
        made.map(|made| made.unrecorded(unnoted))
    }

    /// Run `command`, which is `shown`'s, once, and find which pull request is open afterwards:
    /// the one `gh` names, or where it names none, the one GitHub lists. A `gh` that failed can
    /// have opened it, and an Approve waiting on this would squash the same branch.
    async fn opened(
        &self,
        shown: &CreateDraft,
        command: &[String],
        gate: Gate,
    ) -> (Result<Created>, Option<TaskPullRequest>) {
        let CreateDraft {
            repo, branch, base, ..
        } = shown;
        let intent = format!(
            "Open a pull request on github.com/{repo} from {branch} into {base}, through gh"
        );
        let made = self
            .write(command, shown.body.as_bytes(), intent, branch, gate)
            .await;
        let mut noted = None;
        let made = made.map(|(printed, problem)| {
            let printed = plain(&printed);
            let url = printed
                .lines()
                .rev()
                .map(str::trim)
                .find(|l| l.starts_with("https://github.com/"));
            let number = url.and_then(|url| url.rsplit_once("/pull/")?.1.parse().ok());
            noted = url.zip(number).map(|(url, number)| TaskPullRequest {
                number,
                url: url.to_string(),
                state: PullRequestState::Open,
            });
            Created {
                url: url.unwrap_or_default().to_string(),
                problem: match noted {
                    Some(_) => problem,
                    None => Some(format!(
                        "gh printed no pull request address Tervin could read: {}",
                        printed.trim()
                    )),
                },
            }
        });
        if noted.is_none() {
            let listed = self.listed(repo, branch).await.ok().flatten();
            noted = listed
                .and_then(|pr| pr.noted().ok())
                .filter(|pr| pr.state == PullRequestState::Open);
        }
        (made, noted)
    }

    /// Merge the pull request the person was shown, at the commit they approved.
    ///
    /// The caller holds the lock every verdict takes, so the Approve read here is still the
    /// newest when `gh` runs.
    pub async fn merge(&self, id: &TaskId, shown: &MergeShown) -> Result<Merged> {
        let _one = ONE.lock().await;
        self.mergeable(id, shown).await?;
        let command = merge_args(&shown.repo, shown.number, &shown.head);
        let gate = self.permitted(line(&command)).await?;
        // Again, because a rule that asks for a fingerprint can wait minutes for one, and a
        // check can be run again meanwhile.
        let (repo, branch) = self.mergeable(id, shown).await?;
        let number = shown.number;
        let intent = format!(
            "Merge pull request #{number} on github.com/{repo} at {}, through gh",
            shown.head
        );
        let (_, unrecorded) = self.write(&command, b"", intent, &branch, gate).await?;
        // A success can mean "queued" where the branch has a merge queue, so it is asked again.
        match self.listed(&repo, &branch).await.and_then(|pr| match pr {
            // `gh` can be held to a commit and not to a branch, so one pointed elsewhere as it
            // merged is seen here, and is not what was approved.
            Some(pr) if pr.number == number && pr.base_ref_name != shown.base => Err(format!(
                "It is into {} now, and was approved into {}. Refresh Review to see where it is.",
                pr.base_ref_name, shown.base
            )),
            Some(pr) if pr.number == number => pr.noted(),
            _ => Err("GitHub no longer lists it.".into()),
        }) {
            Ok(noted) => {
                let merged = noted.state == PullRequestState::Merged;
                // GitHub has it either way, so a board that could not be written is said and
                // is not a failed merge.
                let unnoted = self.note(id, Some(noted)).await.err();
                Ok(Merged {
                    merged,
                    problem: unnoted
                        .map(|e| format!("The board could not record it: {}", e.message))
                        .or(unrecorded),
                })
            }
            Err(why) => Ok(Merged {
                merged: false,
                problem: Some(format!(
                    "gh reported success, and the Task was not finished: {why}"
                )),
            }),
        }
    }
}

/// Run a write once, record it as the person's Run, and answer with what it printed. The second
/// value is a Ledger row that could not be written, which is not a reason to say the write
/// failed.
#[allow(
    clippy::too_many_arguments,
    reason = "a pull request and an issue each hand in what their own host holds"
)]
pub(crate) async fn recorded_write(
    gh: &Gh,
    store: &Arc<block_engine::Store>,
    root: &std::path::Path,
    command: &[String],
    stdin: &[u8],
    intent: String,
    branch: Option<&str>,
    gate: Gate,
) -> Result<(Vec<u8>, Option<String>)> {
    let started_at = tervin_core::now();
    let ran = gh.run(command, stdin, WRITE, MAX_ANSWER).await;
    let (outcome, exit_code) = match &ran {
        Err(Unrun::NotStarted(why)) => {
            return Err(CommandError::new(
                "gh",
                format!("gh could not be started, so nothing was sent: {why}"),
            ))
        }
        Err(Unrun::TimedOut) => (Outcome::Unobserved, None),
        Ok(ran) if ran.code == Some(0) => (Outcome::Ok, Some(0)),
        // Only a missing sign-in says nothing was sent. Any other end can follow a request
        // GitHub took, whose answer was lost on the way back.
        Ok(ran) if ran.code == Some(UNSIGNED) => (Outcome::Failed, ran.code),
        Ok(ran) => (Outcome::Unobserved, ran.code),
    };
    let run = Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent,
        cwd: "/".into(),
        repo_root: Some(project_key(root)),
        worktree: None,
        branch: branch.map(str::to_string),
        started_at,
        ended_at: tervin_core::now(),
        exit_code,
        outcome,
        gate,
        thread_id: None,
        block_id: None,
        cost_json: None,
        // Not the Task: its newest Run is what a draft's trace and Review's runtime are
        // read from, and neither is about a press in Review.
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    let store = store.clone();
    let unrecorded = blocking(move || Ok(store.append_run(&run).err().map(|e| e.to_string())))
        .await?
        .map(|e| format!("The Ledger row could not be written: {e}"));
    match ran {
        Ok(ran) if ran.code == Some(0) => Ok((ran.stdout, unrecorded)),
        Ok(ran) => Err(CommandError::new("gh", refusal(&ran))),
        Err(_) => Err(CommandError::new(
            "gh",
            format!(
                "gh did not finish in {} s and was stopped, so Tervin does not know whether GitHub took it. Refresh reads what GitHub has.",
                WRITE.as_secs()
            ),
        )),
    }
}

fn or_problem<T: Default>(read: std::result::Result<T, String>) -> (T, Option<String>) {
    match read {
        Ok(value) => (value, None),
        Err(problem) => (T::default(), Some(problem)),
    }
}

/// The pull request a branch of `repo` is the head of, as GitHub lists it now.
async fn listed(gh: &Gh, repo: &str, branch: &str) -> std::result::Result<Option<Listed>, String> {
    let at = format!("github.com/{repo}");
    let found: Vec<Listed> = gh
        .json(&args(&[
            "pr",
            "list",
            "--repo",
            &at,
            "--head",
            branch,
            "--state",
            "all",
            // Its own bound is 30, past which an open one could be missed.
            "--limit",
            "1000",
            "--json",
            "number,url,title,state,isDraft,headRefOid,baseRefName,isCrossRepository",
        ]))
        .await?;
    Ok(the_one(found))
}

// ------------------------------------------------------------- a side tab's (#974)

/// The branch a side tab's folder is on and the pull request it is the head of. No title: a tab
/// draws the number and the state, and nothing more of GitHub's is handed to it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TabPullRequest {
    /// The checkout read, so the window never files one repository's answer under another's.
    pub root: Option<String>,
    pub branch: Option<String>,
    pub pull_request: Option<TabPull>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TabPull {
    pub number: u32,
    pub state: PullRequestState,
    pub draft: bool,
}

/// The `kv` row that switches a side tab's read on. A row of its own, because a window writes the
/// appearance record whole and would put back a yes another window had taken back.
pub const TAB_PULLS_KEY: &str = "tabs.pullRequests";

/// Whether the person has turned a side tab's read on. Read from the stored row and not taken from
/// the caller, so a window drawing an old copy of the switch sends nothing. Anything but `true`
/// is off.
fn side_tabs_may_ask(store: &block_engine::Store) -> Result<()> {
    if store.kv_get(TAB_PULLS_KEY).ok().flatten().as_deref() == Some("true") {
        return Ok(());
    }
    Err(CommandError::new(
        "switched_off",
        "Pull requests in side tabs are switched off in Settings, Layout.",
    ))
}

/// The number and the state of the pull request the branch in `path` is the head of.
#[tauri::command]
pub async fn tab_pull_request(
    state: tauri::State<'_, Arc<AppState>>,
    path: String,
) -> Result<TabPullRequest> {
    let (store, git) = (state.store.clone(), state.git.clone());
    let (root, worktrees) = (state.project_root(), state.thread_worktrees());
    read_for_tab(store, git, path, root, worktrees, Gh::find).await
}

/// All of [`tab_pull_request`] but the state lookup, so a test drives it with a recording `gh`.
/// `find` runs only once the switch is seen on: looking for `gh` may start a login shell.
pub async fn read_for_tab(
    store: Arc<block_engine::Store>,
    git: git_service::GitService,
    path: String,
    root: PathBuf,
    worktrees: Vec<ThreadWorktree>,
    find: impl FnOnce() -> std::result::Result<Gh, String> + Send + 'static,
) -> Result<TabPullRequest> {
    let refused = |why: String| CommandError::new("tab_pull_request", why);
    let (gh, repo, mut answer) = blocking(move || {
        side_tabs_may_ask(&store)?;
        // Tervin keeps the worktrees of every project it has cut one for, and a project that is
        // not open is not asked about.
        let ours: Vec<PathBuf> = worktrees
            .into_iter()
            .filter(|w| std::path::Path::new(&path).starts_with(&w.path))
            .filter(|w| {
                let shared = git.common_dir(&w.repo);
                shared.is_some() && shared == git.common_dir(&root)
            })
            .map(|w| w.path)
            .collect();
        // Git's branch and not one the caller names, in a folder the caller may ask about.
        let status = status_of(&git, Some(path), &root, &ours)?;
        let mut answer = TabPullRequest {
            root: None,
            branch: None,
            pull_request: None,
        };
        let Some((top, branch)) = status.and_then(|s| Some((s.root, s.branch?))) else {
            return Ok((None, String::new(), answer));
        };
        let at = PathBuf::from(&top);
        let origin = git.remote_url(&at);
        (answer.root, answer.branch) = (Some(top), Some(branch));
        match pr_destination(origin.as_deref()) {
            PrDestination::Github { repo } if is_repository(&repo) => {
                // The folder's own project, which need not be the one in front.
                let gh = Gh::for_project(&store, &at, find).map_err(refused)?;
                // Again, last: git and the search for `gh` take seconds a person can switch it off in.
                side_tabs_may_ask(&store)?;
                Ok((Some(gh), repo, answer))
            }
            _ => Ok((None, String::new(), answer)),
        }
    })
    .await?;
    if let (Some(gh), Some(branch)) = (&gh, &answer.branch) {
        if let Some(pr) = listed(gh, &repo, branch).await.map_err(refused)? {
            answer.pull_request = Some(TabPull {
                number: pr.number,
                state: pr.state().map_err(refused)?,
                draft: pr.is_draft,
            });
        }
    }
    Ok(answer)
}

/// The `owner/name` on github.com that `origin`'s address names, or why there is none.
fn on_github(origin: Option<&str>) -> std::result::Result<String, String> {
    match pr_destination(origin) {
        PrDestination::Github { repo } if is_repository(&repo) => Ok(repo),
        PrDestination::Github { .. } => Err("This repository's `origin` does not name a repository on github.com that Tervin can read.".into()),
        PrDestination::Local { .. } | PrDestination::Other { .. } => Err("This repository's `origin` is not on github.com, so Tervin has nowhere to open a pull request.".into()),
        PrDestination::None => Err("This repository has no `origin` remote, so there is nowhere to open a pull request.".into()),
    }
}

/// Whether `repo` is an `owner/name` GitHub could hold. It becomes part of an argument.
pub(crate) fn is_repository(repo: &str) -> bool {
    let word = |w: &str| {
        !w.is_empty()
            && !w.starts_with('-')
            && w.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    };
    repo.split_once('/')
        .is_some_and(|(o, n)| word(o) && word(n))
}

/// The job a GitHub Actions check links to, in `repo` and nowhere else.
fn job_of(link: &str, repo: &str) -> Option<u64> {
    let rest = link.strip_prefix("https://github.com/")?;
    let (at, rest) = rest.split_at_checked(repo.len())?;
    if !at.eq_ignore_ascii_case(repo) {
        return None;
    }
    let (_, job) = rest.strip_prefix("/actions/runs/")?.split_once("/job/")?;
    job.split(['?', '#', '/']).next()?.parse().ok()
}
