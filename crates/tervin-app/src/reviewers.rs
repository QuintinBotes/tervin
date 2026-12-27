//! Outside reviewers (spec 043 US2): a program the person names in `reviewers.toml`, run on
//! the person's press with the change set the sheet showed on its standard input, its output
//! read into `tervin.findings/v1` by `tervin_work::findings`.
//!
//! A run's findings are kept on the Task holding the change set it read, each a candidate until
//! the person verifies or drops it. A change set no Task holds keeps them in the window, for the
//! visit, and the answer says so. The run itself is never stored.

use std::collections::HashMap;
use std::io::Read as _;
use std::os::unix::process::ExitStatusExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tervin_core::{TaskId, Timestamp};
use tervin_work::findings::{read_findings, FindingsRead, ReviewFinding, Side};
use tervin_work::{FindingState, KeptFinding, Store as Board};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{mpsc, oneshot};

use crate::commands::{CommandError, Result};

/// `reviewers.toml` past this is refused rather than read.
pub const MAX_FILE_BYTES: usize = 64 * 1024;
/// What is kept of a reviewer's standard output; one more byte ends the run as `overflow`.
pub const MAX_OUTPUT_BYTES: usize = 1024 * 1024;
/// What is kept of a reviewer's standard error: its last bytes.
pub const STDERR_TAIL_BYTES: usize = 4 * 1024;
/// launchd's `PATH`, stated as such: Tervin's own is not handed on.
pub const LAUNCHD_PATH: &str = "/usr/bin:/bin:/usr/sbin:/sbin";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reviewer {
    pub name: String,
    pub command: Vec<String>,
}

/// A reviewer that is a tool of an MCP server the person's Claude Code has. Tervin is not an MCP
/// client: an agent calls it, in the check `lane_findings` starts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ToolReviewer {
    pub name: String,
    /// The tool as Claude Code names it, `mcp__<server>__<tool>`.
    pub tool: String,
}

/// Past every name a server and a tool are given in practice, and short enough to read whole in
/// the sheet's message.
const MAX_TOOL_BYTES: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReviewerList {
    pub file: String,
    pub reviewers: Vec<Reviewer>,
    pub tools: Vec<ToolReviewer>,
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct RunRequest {
    pub run_id: String,
    pub name: String,
    pub command: Vec<String>,
    /// Already confined to the project by the caller.
    pub cwd: PathBuf,
    pub input: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Completed,
    Overflow,
    Failed,
    Stopped,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InputWritten {
    pub complete: bool,
    pub bytes: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Exit {
    pub code: Option<i32>,
    pub signal: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RunAnswer {
    pub run_id: String,
    pub reviewer: String,
    pub command: Vec<String>,
    pub input_written: InputWritten,
    pub exit: Exit,
    pub outcome: Outcome,
    pub stderr_tail: String,
    pub read: Option<FindingsRead>,
}

/// A run's answer, and what was kept of it on a Task.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeptRun {
    #[serde(flatten)]
    pub answer: RunAnswer,
    pub kept: Vec<KeptFinding>,
    /// Why findings the answer holds were not kept. `None` where they were, or there are none.
    pub not_kept: Option<String>,
}

/// The file's shape: `[[reviewer]]` tables, each exactly a name and an argv, and
/// `[[mcp_reviewer]]` tables, each exactly a name and a tool.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    reviewer: Vec<Reviewer>,
    #[serde(default)]
    mcp_reviewer: Vec<ToolReviewer>,
}

/// Every reviewer `reviewers.toml` names, read again on each call; any problem lists none.
pub fn read_reviewers(file: &Path) -> ReviewerList {
    let (named, problem) = match parse(file) {
        Ok(named) => (named, None),
        Err(problem) => (File::default(), Some(problem)),
    };
    ReviewerList {
        file: file.display().to_string(),
        reviewers: named.reviewer,
        tools: named.mcp_reviewer,
        problem,
    }
}

fn parse(file: &Path) -> std::result::Result<File, String> {
    let shown = file.display();
    match std::fs::metadata(file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(File::default()),
        Err(e) => return Err(format!("{shown} could not be read: {e}.")),
        // A pipe or a device could hold the read open, or never end it.
        Ok(meta) if !meta.is_file() => return Err(format!("{shown} is not a regular file.")),
        Ok(_) => {}
    }
    let mut bytes = Vec::new();
    std::fs::File::open(file)
        .and_then(|f| f.take(MAX_FILE_BYTES as u64 + 1).read_to_end(&mut bytes))
        .map_err(|e| format!("{shown} could not be read: {e}."))?;
    let Some(bytes) = Some(bytes).filter(|b| b.len() <= MAX_FILE_BYTES) else {
        return Err(format!(
            "{shown} is larger than {MAX_FILE_BYTES} bytes, so it was not read."
        ));
    };
    let text = std::str::from_utf8(&bytes).map_err(|_| format!("{shown} is not UTF-8."))?;
    let parsed: File =
        toml::from_str(text).map_err(|e| format!("{shown} is not a list of reviewers: {e}"))?;
    let mut seen = std::collections::HashSet::new();
    let names = parsed.reviewer.iter().map(|r| &r.name);
    for (i, name) in names
        .chain(parsed.mcp_reviewer.iter().map(|r| &r.name))
        .enumerate()
    {
        let n = i + 1;
        if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
            return Err(format!(
                "Reviewer {n} needs a name of 1 to 64 characters with no control characters."
            ));
        }
        if !seen.insert(name.as_str()) {
            return Err(format!("Two reviewers are named {name:?}."));
        }
        // What findings are filed under is what one check's are told from another's by, and
        // review-voice's can stop a merge.
        if name == crate::lane_findings::PONYTAIL
            || name == crate::review_voice_run::REVIEWER
            || name.starts_with(crate::lane_findings::PARTNER_PREFIX)
            || name.starts_with(crate::sidecar::ACTOR_PREFIX)
        {
            return Err(format!(
                "Reviewer {name:?} has the name of a check of Tervin's own; give it another."
            ));
        }
    }
    for r in &parsed.mcp_reviewer {
        let named = r
            .tool
            .strip_prefix("mcp__")
            .and_then(|rest| rest.split_once("__"))
            .is_some_and(|(server, tool)| !server.is_empty() && !tool.is_empty());
        // It is written into the message an agent is sent, so it holds nothing but a name.
        let plain = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-');
        if !named || r.tool.len() > MAX_TOOL_BYTES || !r.tool.chars().all(plain) {
            return Err(format!(
                "Reviewer {:?} needs a tool as Claude Code names it: mcp__, the server, __ and the tool, in letters, digits, _ and -.",
                r.name
            ));
        }
    }
    for r in &parsed.reviewer {
        if r.command.is_empty() || r.command.iter().any(|a| a.is_empty() || a.contains('\0')) {
            return Err(format!(
                "Reviewer {:?} needs a command of non-empty arguments.",
                r.name
            ));
        }
        if !Path::new(&r.command[0]).is_absolute() {
            return Err(format!(
                "Reviewer {:?} names {:?}, which is not an absolute path; Tervin looks nothing up on a PATH.",
                r.name, r.command[0]
            ));
        }
    }
    Ok(parsed)
}

/// A Stop request carries where to answer whether it was the one that ended the run.
type StopRequest = oneshot::Sender<bool>;

static RUNS: LazyLock<Mutex<HashMap<String, mpsc::UnboundedSender<StopRequest>>>> =
    LazyLock::new(Default::default);

/// Takes a run's id out of the registry however the run ends.
struct Registered(String);

impl Drop for Registered {
    fn drop(&mut self) {
        RUNS.lock().remove(&self.0);
    }
}

/// Run one reviewer the file names, exactly as it names it, on `request.input`.
pub async fn run(file: &Path, request: RunRequest) -> Result<RunAnswer> {
    let RunRequest {
        run_id,
        name,
        command,
        cwd,
        input,
    } = request;
    if run_id.is_empty()
        || run_id.len() > 64
        || !run_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(CommandError::new(
            "reviewer_invalid",
            "A run's id is 1 to 64 letters, digits or dashes.",
        ));
    }
    // Registered before anything else, so a Stop pressed while the file is read is not lost.
    let (stops, mut stop_requests) = mpsc::unbounded_channel();
    {
        let mut runs = RUNS.lock();
        if runs.contains_key(&run_id) {
            return Err(CommandError::new(
                "reviewer_running",
                format!("Run {run_id} is already running."),
            ));
        }
        runs.insert(run_id.clone(), stops);
    }
    let _registered = Registered(run_id.clone());
    let path = file.to_path_buf();
    let listed = crate::commands::blocking(move || Ok(read_reviewers(&path))).await?;
    if let Some(problem) = listed.problem {
        return Err(CommandError::new("reviewer_not_configured", problem));
    }
    if !listed
        .reviewers
        .iter()
        .any(|r| r.name == name && r.command == command)
    {
        return Err(CommandError::new(
            "reviewer_not_configured",
            format!(
                "{} names no reviewer {name:?} with that command. Read the file again.",
                listed.file
            ),
        ));
    }
    // A Stop that arrived while the file was read ends the run before it starts.
    if let Ok(reply) = stop_requests.try_recv() {
        let _ = reply.send(true);
        return Ok(RunAnswer {
            run_id,
            reviewer: name,
            command,
            input_written: InputWritten {
                complete: false,
                bytes: 0,
            },
            exit: Exit::default(),
            outcome: Outcome::Stopped,
            stderr_tail: String::new(),
            read: None,
        });
    }

    let mut process = tokio::process::Command::new(&command[0]);
    process
        .args(&command[1..])
        .current_dir(&cwd)
        .env_clear()
        .env("PATH", LAUNCHD_PATH)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(home) = dirs::home_dir() {
        process.env("HOME", home);
    }
    let mut child = process.spawn().map_err(|e| {
        CommandError::new(
            "reviewer_spawn",
            format!("{} could not be started: {e}", command[0]),
        )
    })?;
    let (Some(mut stdin), Some(mut stdout), Some(mut stderr)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(CommandError::new(
            "reviewer_spawn",
            "The reviewer's pipes were not opened.",
        ));
    };

    let tail = Arc::new(Mutex::new(Vec::new()));
    // Not awaited at the end: a process the reviewer started can hold stderr open for ever,
    // so the tail is what had arrived when the outcome was decided.
    let mut errors = tokio::spawn({
        let tail = tail.clone();
        async move {
            let mut chunk = [0u8; 4096];
            while let Ok(n @ 1..) = stderr.read(&mut chunk).await {
                let mut kept = tail.lock();
                kept.extend_from_slice(&chunk[..n]);
                let over = kept.len().saturating_sub(STDERR_TAIL_BYTES);
                kept.drain(..over);
            }
        }
    });
    // Counted as it goes, so a write still blocked when the run ends reports what it got to.
    let written = Arc::new(AtomicU64::new(0));
    let mut writing = tokio::spawn({
        let written = written.clone();
        async move {
            // Each write counted as it lands: one that is cut short still put bytes in the pipe.
            let mut rest = input.as_bytes();
            while !rest.is_empty() {
                match stdin.write(rest).await {
                    Ok(0) | Err(_) => return false,
                    Ok(n) => {
                        written.fetch_add(n as u64, Ordering::Relaxed);
                        rest = &rest[n..];
                    }
                }
            }
            stdin.shutdown().await.is_ok()
        }
    });

    let mut output = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    let mut stdout_open = true;
    let mut status = None;
    let outcome = loop {
        if !stdout_open && status.is_some() {
            break Outcome::Completed;
        }
        tokio::select! {
            // Never more room than one byte past the bound: the probe is one byte, as said.
            read = stdout.read(&mut chunk[..(MAX_OUTPUT_BYTES + 1 - output.len()).min(64 * 1024)]), if stdout_open => match read {
                Ok(0) => stdout_open = false,
                Ok(n) if output.len() + n > MAX_OUTPUT_BYTES => break Outcome::Overflow,
                Ok(n) => output.extend_from_slice(&chunk[..n]),
                Err(_) => break Outcome::Failed,
            },
            exited = child.wait(), if status.is_none() => match exited {
                Ok(exited) => status = Some(exited),
                Err(_) => break Outcome::Failed,
            },
            Some(reply) = stop_requests.recv() => {
                // After the process exited there is nothing to signal: Stop ends the wait for
                // output something it started still holds, and the answer's exit says so.
                if status.is_none() {
                    let _ = child.start_kill();
                }
                let _ = reply.send(true);
                break Outcome::Stopped;
            }
        }
    };
    // Decided: a Stop from here on finds no run, or a dropped reply, and answers false.
    drop(stop_requests);
    if outcome != Outcome::Completed {
        let _ = child.start_kill();
        // Bounded only after a kill: a reviewer itself has no timeout (FR-005).
        status = tokio::time::timeout(Duration::from_secs(5), child.wait())
            .await
            .ok()
            .and_then(|exited| exited.ok());
    }
    // A moment for the pipes to drain, then the tail and the count are what was observed.
    let settle = Duration::from_secs(1);
    let complete = matches!(
        tokio::time::timeout(settle, &mut writing).await,
        Ok(Ok(true))
    );
    writing.abort();
    if tokio::time::timeout(settle, &mut errors).await.is_err() {
        errors.abort();
    }
    let input_written = InputWritten {
        complete,
        bytes: written.load(Ordering::Relaxed),
    };
    let exit = status.map_or_else(Exit::default, |s| Exit {
        code: s.code(),
        signal: s.signal(),
    });
    let read = (outcome == Outcome::Completed && exit.code == Some(0) && input_written.complete)
        .then(|| read_findings(&output));
    let stderr_tail = String::from_utf8_lossy(&tail.lock()).into_owned();
    Ok(RunAnswer {
        run_id,
        reviewer: name,
        command,
        input_written,
        exit,
        outcome,
        stderr_tail,
        read,
    })
}

/// Ask a run to stop. `true` only where this request is what ended it.
pub async fn stop(run_id: &str) -> bool {
    let Some(stops) = RUNS.lock().get(run_id).cloned() else {
        return false;
    };
    let (reply, answer) = oneshot::channel();
    if stops.send(reply).is_err() {
        return false;
    }
    answer.await.unwrap_or(false)
}

/// The hunk of `files` a finding's line is on, as git wrote it from its `@@` header.
pub(crate) fn hunk_of(files: &[git_service::FileDiff], finding: &ReviewFinding) -> Option<String> {
    let path = finding.path.as_str();
    let file = files
        .iter()
        .find(|f| f.path == path || f.old_path.as_deref() == Some(path))?;
    let hunk = file.hunks.iter().find(|hunk| {
        hunk.lines.iter().any(|line| {
            let number = match finding.side {
                Side::New => line.new_lineno,
                Side::Old => line.old_lineno,
            };
            number.map(u64::from) == Some(finding.line)
        })
    })?;
    // The window compares this with its own text of a hunk, which ends at its last line and holds
    // no line's `\r`: `parse_unified_diff` shows a CRLF file's lines without it.
    let raw = hunk.raw.strip_suffix(b"\n").unwrap_or(&hunk.raw);
    // A comment is refused past the same bound, so a longer hunk could not be commented on.
    (raw.len() <= crate::work::MAX_COMMENT_PATCH_BYTES).then(|| {
        let text = String::from_utf8_lossy(raw);
        let lines: Vec<&str> = text
            .split('\n')
            .map(|line| line.strip_suffix('\r').unwrap_or(line))
            .collect();
        lines.join("\n")
    })
}

/// The Task Review drew the change set under when its sheet opened, and the window's mark of the
/// diff on that sheet.
#[derive(Debug, Clone, Deserialize)]
pub struct KeepOn {
    pub task_id: TaskId,
    pub diff_mark: String,
}

/// [`run`], its findings kept on the Task the person saw the change set under, where that Task
/// still holds `worktree` as the reviewer starts. Nothing about keeping them can lose the answer.
pub async fn run_and_keep(
    file: &Path,
    request: RunRequest,
    board: Arc<Board>,
    project: String,
    worktree: Option<String>,
    keep_on: Option<KeepOn>,
) -> Result<KeptRun> {
    let input = request.input.clone();
    let holding = {
        let board = board.clone();
        crate::commands::blocking(move || match worktree {
            Some(worktree) => crate::work::task_holding(&board, &project, &worktree),
            None => Ok(None),
        })
    };
    // Beside the run and not before it: a board that is slow to answer must not hold back the
    // run's registration, which is what a Stop reaches.
    let (answer, holding) = tokio::join!(run(file, request), holding);
    let answer = answer?;
    let nothing_to_keep = !matches!(&answer.read, Some(FindingsRead::Findings { findings, .. }) if !findings.is_empty());
    let kept = match (holding, keep_on) {
        _ if nothing_to_keep => Ok(Vec::new()),
        (Ok(Some(task)), Some(on)) if task.id == on.task_id => {
            let answer = answer.clone();
            crate::commands::blocking(move || {
                let Some(read) = &answer.read else {
                    return Ok(Vec::new());
                };
                let (run, by) = (&answer.run_id, &answer.reviewer);
                keep(&board, &on, &input, run, by, read, tervin_core::now())
            })
            .await
            .map_err(|e| format!("The board could not keep these findings: {}", e.message))
        }
        (Ok(_), Some(_)) => Err(
            "The Task this change set was drawn under no longer held it when the reviewer \
             started, so these findings are held for this visit only."
                .to_string(),
        ),
        (Ok(_), None) => Err(
            "Review saw no one unfinished Task holding this change set, so these findings are \
             held for this visit only."
                .to_string(),
        ),
        (Err(e), _) => Err(format!(
            "The board could not be read, so these findings are held for this visit only: {}",
            e.message
        )),
    };
    let (kept, not_kept) = match kept {
        Ok(kept) => (kept, None),
        Err(why) => (Vec::new(), Some(why)),
    };
    Ok(KeptRun {
        answer,
        kept,
        not_kept,
    })
}

/// Save what `reviewer` found of `input` in `run_id`, every one a candidate.
pub(crate) fn keep(
    board: &Board,
    on: &KeepOn,
    input: &str,
    run_id: &str,
    reviewer: &str,
    read: &FindingsRead,
    now: Timestamp,
) -> Result<Vec<KeptFinding>> {
    let FindingsRead::Findings {
        head,
        findings,
        not_drawn,
        ..
    } = read
    else {
        return Ok(Vec::new());
    };
    // A diff that does not parse places nothing; its findings are still the reviewer's.
    let files = git_service::parse_unified_diff(input.as_bytes()).unwrap_or_default();
    let kept: Vec<KeptFinding> = findings
        .iter()
        .map(|finding| KeptFinding {
            id: tervin_work::mint_id("fnd"),
            task_id: on.task_id.clone(),
            run_id: run_id.to_string(),
            reviewer: reviewer.to_string(),
            head: head.clone(),
            patch: hunk_of(&files, finding),
            finding: finding.clone(),
            diff_mark: on.diff_mark.clone(),
            not_drawn: *not_drawn,
            state: FindingState::Candidate,
            judged_by: None,
            judged_at: None,
            created_at: now,
        })
        .collect();
    board.save_findings(&kept).map_err(unreadable)?;
    Ok(kept)
}

fn unreadable(e: tervin_work::WorkError) -> CommandError {
    CommandError::new("board_unreadable", e)
}

/// A Task's findings, with the Task they are on, so the window draws them under no other.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TaskFindings {
    pub task_id: TaskId,
    pub findings: Vec<KeptFinding>,
}

/// The findings kept on the Task holding `worktree`, less the dropped ones, or `None` where no
/// one unfinished Task of this project holds it.
pub fn list_findings(board: &Board, project: &str, worktree: &str) -> Result<Option<TaskFindings>> {
    let Some(task) = crate::work::task_holding(board, project, worktree)? else {
        return Ok(None);
    };
    let findings = board.findings(&task.id).map_err(unreadable)?;
    Ok(Some(TaskFindings {
        task_id: task.id,
        findings,
    }))
}

/// What a person can make of a finding. There is no way back to a candidate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Judgement {
    Verified,
    Dropped,
}

/// Verify or drop a finding of the Task holding `worktree`, as the person, answering it as it
/// then stands.
pub fn judge_finding(
    board: &Board,
    project: &str,
    worktree: &str,
    id: &str,
    judgement: Judgement,
    now: Timestamp,
) -> Result<KeptFinding> {
    let state = match judgement {
        Judgement::Verified => FindingState::Verified,
        Judgement::Dropped => FindingState::Dropped,
    };
    let judged = match crate::work::task_holding(board, project, worktree)? {
        Some(task) => board
            .judge_finding(&task.id, id, state, "person", now)
            .map_err(unreadable)?,
        None => None,
    };
    judged.ok_or_else(|| {
        CommandError::new(
            "no_finding",
            "No unfinished Task holding this change set has that finding, so nothing was recorded.",
        )
    })
}

pub(crate) fn reviewers_file() -> PathBuf {
    tervin_core::paths::config_dir().join("reviewers.toml")
}

/// The reviewers `reviewers.toml` names. Read on every call: there is no watcher and no cache.
#[tauri::command]
pub async fn reviewer_list() -> Result<ReviewerList> {
    crate::commands::blocking(|| Ok(read_reviewers(&reviewers_file()))).await
}

/// Run a reviewer on the person's press, with the change set the sheet showed as `input`, in
/// `root` (the project, or one of its Threads' checkouts).
#[tauri::command]
pub async fn reviewer_run(
    state: tauri::State<'_, Arc<crate::state::AppState>>,
    run_id: String,
    name: String,
    command: Vec<String>,
    root: Option<String>,
    input: String,
    keep_on: Option<KeepOn>,
) -> Result<KeptRun> {
    let project = state.project_root();
    let key = crate::work::project_key(&project);
    let worktree = root.clone();
    let worktrees = state.worktree_roots();
    let cwd = crate::commands::blocking(move || {
        crate::commands::confined_to_project(root, &project, &worktrees)
    })
    .await?;
    let request = RunRequest {
        run_id,
        name,
        command,
        cwd,
        input,
    };
    run_and_keep(
        &reviewers_file(),
        request,
        state.work.clone(),
        key,
        worktree,
        keep_on,
    )
    .await
}

/// The findings kept on the Task holding a checkout. The project is read here, never sent. A
/// candidate whose failing case a Block has since seen fail is verified by that Block first.
#[tauri::command]
pub async fn finding_list(
    state: tauri::State<'_, Arc<crate::state::AppState>>,
    worktree: String,
) -> Result<Option<TaskFindings>> {
    let board = state.work.clone();
    let blocks = state.store.clone();
    let project = crate::work::project_key(&state.project_root());
    crate::commands::blocking(move || {
        let mut found = list_findings(&board, &project, &worktree)?;
        if let Some(found) = &mut found {
            let tree = Path::new(&worktree);
            // The findings are the person's to read whether or not a Block could be asked about.
            if let Err(e) =
                crate::lane_findings::join_blocks(&board, &blocks, tree, &mut found.findings)
            {
                tracing::warn!("the Block join on a Task's findings failed: {}", e.message);
            }
        }
        Ok(found)
    })
    .await
}

/// The person's Verify or Drop on one of those findings.
#[tauri::command]
pub async fn finding_judge(
    state: tauri::State<'_, Arc<crate::state::AppState>>,
    worktree: String,
    id: String,
    judgement: Judgement,
) -> Result<KeptFinding> {
    let board = state.work.clone();
    let project = crate::work::project_key(&state.project_root());
    crate::commands::blocking(move || {
        judge_finding(
            &board,
            &project,
            &worktree,
            &id,
            judgement,
            tervin_core::now(),
        )
    })
    .await
}

/// Ask a run to stop: `true` only where this is what ended it.
#[tauri::command]
pub async fn reviewer_stop(run_id: String) -> Result<bool> {
    Ok(stop(&run_id).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_finding_on_a_crlf_file_is_kept_with_the_hunk_the_window_draws() {
        let diff = b"diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n\
                     @@ -1,2 +1,2 @@\n one\r\n-two\r\n+three\r\n";
        let files = git_service::parse_unified_diff(diff).unwrap();
        let finding: ReviewFinding = serde_json::from_value(serde_json::json!({
            "path": "a.txt", "line": 2, "end_line": null, "side": "new",
            "severity": "blocking", "text": "wrong", "failing_case": null,
            "evidence": null, "cut": [],
        }))
        .unwrap();
        // As `hunkPatch` in `useComments.ts` writes it, from the lines the window is sent.
        assert_eq!(
            hunk_of(&files, &finding).as_deref(),
            Some("@@ -1,2 +1,2 @@\n one\n-two\n+three")
        );
    }
}
