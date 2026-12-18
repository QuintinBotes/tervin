//! Outside reviewers (spec 043 US2): a program the person names in `reviewers.toml`, run on
//! the person's press with the change set the sheet showed on its standard input, its output
//! read into `tervin.findings/v1` by `tervin_work::findings`.
//!
//! Nothing is stored: a run, its findings and whether the person verified one live in the
//! window for the visit.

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
use tervin_work::findings::{read_findings, FindingsRead};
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReviewerList {
    pub file: String,
    pub reviewers: Vec<Reviewer>,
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

/// The file's shape: `[[reviewer]]` tables, each exactly a name and an argv.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    reviewer: Vec<Reviewer>,
}

/// Every reviewer `reviewers.toml` names, read again on each call; any problem lists none.
pub fn read_reviewers(file: &Path) -> ReviewerList {
    let (reviewers, problem) = match parse(file) {
        Ok(reviewers) => (reviewers, None),
        Err(problem) => (Vec::new(), Some(problem)),
    };
    ReviewerList {
        file: file.display().to_string(),
        reviewers,
        problem,
    }
}

fn parse(file: &Path) -> std::result::Result<Vec<Reviewer>, String> {
    let shown = file.display();
    match std::fs::metadata(file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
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
    for (i, r) in parsed.reviewer.iter().enumerate() {
        let n = i + 1;
        if r.name.is_empty() || r.name.chars().count() > 64 || r.name.chars().any(char::is_control)
        {
            return Err(format!(
                "Reviewer {n} needs a name of 1 to 64 characters with no control characters."
            ));
        }
        if !seen.insert(r.name.as_str()) {
            return Err(format!("Two reviewers are named {:?}.", r.name));
        }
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
    Ok(parsed.reviewer)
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

fn reviewers_file() -> PathBuf {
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
) -> Result<RunAnswer> {
    let project = state.project_root();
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
    run(&reviewers_file(), request).await
}

/// Ask a run to stop: `true` only where this is what ended it.
#[tauri::command]
pub async fn reviewer_stop(run_id: String) -> Result<bool> {
    Ok(stop(&run_id).await)
}
