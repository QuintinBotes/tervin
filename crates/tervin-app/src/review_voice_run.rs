//! One review of a branch's commits by review-voice, on a person's press (spec 020 US1).
//!
//! review-voice sends code to Claude through Claude Code, so a review is two presses.
//! [`prepare`] builds the [`Sheet`]: the exact diff, the convention documents and the files left
//! out, all printed by review-voice itself with no store opened. [`review`] then runs that sheet
//! and no other, once.
//!
//! ## What the sheet showed is what is reviewed
//!
//! review-voice reads `HEAD` of the repository it runs in, more than once, so a checkout an
//! agent is still committing to could be shown at one commit and reviewed at another. It is
//! therefore never run in the checkout. [`Snapshot`] is an empty repository of Tervin's own that
//! borrows the checkout's objects and has `HEAD` at the one commit; nothing moves it. It also
//! has no configuration, so no `textconv`, filter, hook or remote of the repository or of the
//! person runs while the sheet is built, and a partial clone, which would fetch from its remote
//! to be read, is refused.
//!
//! ## The process ends with its reason to run
//!
//! A review is bounded, can be stopped, and is stopped when Tervin quits. If Tervin dies without
//! quitting, [`WATCH`], a shell in the review's own process group, sees that and ends the group.
//! Each review is one Ledger Run (`ledger.rs`, the thirteenth moment); a marker written before
//! the process starts makes a review whose end was missed `Unobserved` at the next start.

use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use block_engine::run::{Actor, Gate, Outcome, Run};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tervin_core::binaries::{self, Located};
use tervin_core::{RunId, TaskId, Timestamp};

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::review_voice::{self, Bundle, Ended, Output};
use crate::state::AppState;

/// A review runs up to eight agents in turn and upstream measured most under twenty minutes.
/// Forty-five is past the slow ones and short of leaving a stuck one to spend for an evening.
pub const REVIEW_BOUND: Duration = Duration::from_secs(45 * 60);

/// One `git` or preview command over local objects. A minute is far past any measured (under a
/// second) and still an answer someone is waiting for.
const PREPARE_BOUND: Duration = Duration::from_secs(60);

/// What a review whose end nobody saw is found by at the next start.
pub(crate) const RUNNING_PREFIX: &str = "review_voice.running.";

/// `sh -c` script around the review: a watcher in the review's own process group, then `exec`,
/// so the pid Tervin started is still `node`. When Tervin is gone the watcher asks the group to
/// stop and then ends it. When the review ends first, Tervin kills the group, watcher included.
/// Two seconds is what review-voice gives its own agents after their driver dies, and ten is
/// [`review_voice::KILL_GRACE`].
const WATCH: &str = r#"parent=$1; shift; group=$$
(trap '' TERM; while kill -0 "$parent" 2>/dev/null; do /bin/sleep 2; done
kill -TERM -"$group"; /bin/sleep 10; kill -KILL -"$group") </dev/null >/dev/null 2>&1 &
exec "$@""#;

// ------------------------------------------------------------------ what it is run with

/// The programs a review uses, by absolute path, and its whole environment.
#[derive(Clone)]
pub struct Programs {
    pub git: PathBuf,
    pub claude: PathBuf,
    pub env: Vec<(String, OsString)>,
}

impl Programs {
    /// From this process, or the sentence for what is missing. Starts no login shell.
    fn found() -> Result<Self, String> {
        let find = |name: &str| -> Result<PathBuf, String> {
            let located = binaries::locate_cached(name, Instant::now() + review_voice::NODE_LOOKUP)
                .unwrap_or(Located::Unproven {
                    reason: "Tervin has not finished reading your login shell's PATH".into(),
                });
            match located.path() {
                Some(path) if path.is_absolute() => Ok(path.to_path_buf()),
                _ => Err(located
                    .note(name)
                    .unwrap_or_else(|| format!("`{name}` was not found."))),
            }
        };
        let path = std::env::join_paths(binaries::search_dirs_without_probe())
            .map_err(|e| format!("Your PATH cannot be handed on: {e}"))?;
        // What Claude Code needs to find its own sign-in, and nothing else of Tervin's: no API
        // key and no GitHub token is passed.
        let mut env: Vec<(String, OsString)> =
            ["HOME", "USER", "LOGNAME", "TMPDIR", "CLAUDE_CONFIG_DIR"]
                .into_iter()
                .filter_map(|name| std::env::var_os(name).map(|value| (name.to_string(), value)))
                .collect();
        env.push(("PATH".into(), path));
        Ok(Self {
            git: find("git")?,
            claude: find("claude")?,
            env,
        })
    }

    /// Every variable a child of this module gets, over a cleared environment.
    fn environment(&self) -> Vec<(String, OsString)> {
        let mut env = self.env.clone();
        for (name, value) in [
            ("GIT_CONFIG_GLOBAL", "/dev/null"),
            ("GIT_CONFIG_NOSYSTEM", "1"),
            ("GIT_NO_LAZY_FETCH", "1"),
            ("GIT_TERMINAL_PROMPT", "0"),
            // The repository's own test and lint commands, a second model family and any
            // configured runner are not run: the sheet names Claude and nothing else.
            ("REVIEW_VOICE_NO_COMMANDS", "1"),
        ] {
            env.push((name.into(), value.into()));
        }
        env.push((
            "REVIEW_VOICE_CLAUDE_BIN".into(),
            self.claude.clone().into_os_string(),
        ));
        env
    }

    fn command(&self, program: &Path, dir: &Path) -> Command {
        use std::os::unix::process::CommandExt;
        let mut command = Command::new(program);
        command
            .current_dir(dir)
            .env_clear()
            .envs(self.environment())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0);
        command
    }

    fn git(&self, dir: &Path, args: &[&str]) -> Result<String, String> {
        let mut command = self.command(&self.git, dir);
        command.args(args);
        let out = review_voice::run(command, PREPARE_BOUND, None);
        answered(&out)
            .map(|text| text.trim_end_matches('\n').to_string())
            .map_err(|why| format!("`git {}` {why}", args.join(" ")))
    }
}

/// Standard output, when the command ended with 0 and it is whole.
fn answered(out: &Output) -> Result<&str, String> {
    if out.exit == Some(0) && out.problem.is_none() && out.stopped_after_secs.is_none() {
        return Ok(&out.stdout);
    }
    Err(format!(
        "did not answer{}: {}",
        review_voice::ending(out),
        out.stderr.trim()
    ))
}

// ------------------------------------------------------------------ the snapshot

/// A repository of Tervin's own with `HEAD` at one commit, over the checkout's objects.
/// Removed when dropped.
struct Snapshot(PathBuf);

impl Drop for Snapshot {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl Snapshot {
    fn repo(&self) -> PathBuf {
        self.0.join("repo")
    }

    fn of(programs: &Programs, root: &Path, id: &RunId, head: &str) -> Result<Self, String> {
        use std::os::unix::fs::DirBuilderExt;
        let failed = |e: std::io::Error| format!("The snapshot could not be written: {e}");
        let dir = std::fs::canonicalize(std::env::temp_dir())
            .map_err(failed)?
            .join(format!("tervin-review-voice-{id}"));
        // Private to this user: it holds the diff.
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&dir)
            .map_err(failed)?;
        let snapshot = Self(dir);
        let repo = snapshot.repo();
        std::fs::create_dir(&repo).map_err(failed)?;

        let format = programs.git(root, &["rev-parse", "--show-object-format"])?;
        programs.git(
            &repo,
            &[
                "init",
                "--quiet",
                "--template=",
                &format!("--object-format={format}"),
            ],
        )?;
        let at = |what: &str| {
            programs.git(
                root,
                &["rev-parse", "--path-format=absolute", "--git-path", what],
            )
        };
        let info = repo.join(".git/objects/info");
        std::fs::create_dir_all(&info).map_err(failed)?;
        std::fs::write(info.join("alternates"), at("objects")? + "\n").map_err(failed)?;
        // Without it a shallow clone's oldest commit names a parent that is not there.
        let shallow = PathBuf::from(at("shallow")?);
        if shallow.is_file() {
            std::fs::copy(shallow, repo.join(".git/shallow")).map_err(failed)?;
        }
        programs.git(&repo, &["update-ref", "--no-deref", "HEAD", head])?;
        Ok(snapshot)
    }
}

// ------------------------------------------------------------------ the sheet

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetDocument {
    pub path: String,
    pub content: String,
    pub truncated: bool,
}

/// Everything the press is asked about.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub id: String,
    /// The line that will run, as the Ledger records it.
    pub command: String,
    pub version: String,
    pub claude: PathBuf,
    /// The Claude Code configuration it will use, when this process was given one.
    pub claude_config_dir: Option<String>,
    pub repository: String,
    pub base: String,
    pub merge_base: String,
    pub head: String,
    /// `diff.patch` as review-voice wrote it for this commit.
    pub diff: String,
    pub reviewed: Vec<String>,
    /// Changed files review-voice's own filter leaves out of the diff.
    pub left_out: Vec<String>,
    pub conventions: Vec<SheetDocument>,
    pub store: PathBuf,
}

/// A sheet with what it needs to run exactly as shown.
pub struct Prepared {
    pub sheet: Sheet,
    pub root: PathBuf,
    argv: Vec<String>,
    bundle: Bundle,
    programs: Programs,
    data_dir: PathBuf,
    branch: Option<String>,
    snapshot: Snapshot,
}

/// Build the sheet for `root`'s commits against `base`. Nothing is sent and no store is opened.
pub fn prepare(
    bundle: Bundle,
    programs: Programs,
    data_dir: PathBuf,
    root: &Path,
    base: &str,
) -> Result<Prepared, String> {
    let store = review_voice::store_present(&data_dir)?;
    let root = std::fs::canonicalize(root).map_err(|e| format!("{}: {e}", root.display()))?;
    let base = base.trim();
    if base.is_empty() {
        return Err("Name the branch or commit to review against.".into());
    }
    let top = programs.git(&root, &["rev-parse", "--show-toplevel"])?;
    if std::fs::canonicalize(&top).ok().as_deref() != Some(&root) {
        return Err(format!(
            "The repository's top is {top}, above the open project, so a review would read files \
             the project does not hold. Open that directory to review it."
        ));
    }
    // `git config` exits 1 for no match, which is the ordinary answer.
    let partial = r"^(remote\..*\.(promisor|partialclonefilter)|extensions\.partialclone)$";
    if programs
        .git(&root, &["config", "--get-regexp", partial])
        .is_ok()
    {
        return Err(
            "This is a partial clone: reading it would fetch from its remote, so Tervin does \
             not build a sheet for it."
                .into(),
        );
    }
    let commit = |reference: &str| {
        programs
            .git(
                &root,
                &[
                    "rev-parse",
                    "--verify",
                    "--end-of-options",
                    &format!("{reference}^{{commit}}"),
                ],
            )
            .map_err(|_| format!("{reference} does not name a commit in {}.", root.display()))
    };
    let head = commit("HEAD")?;
    let base_sha = commit(base)?;
    let branch = programs
        .git(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .ok();
    let repository = repository(&root);

    let id = RunId::new();
    let snapshot = Snapshot::of(&programs, &root, &id, &head)?;
    let repo = snapshot.repo();
    let merge_base = programs
        .git(&repo, &["merge-base", &base_sha, &head])
        .map_err(|_| format!("{base} and HEAD have no commit in common."))?;
    if merge_base == head {
        return Err(format!(
            "HEAD has no commit that {base} does not. A review reads commits, not uncommitted \
             changes."
        ));
    }

    // The two previews read the configuration the review itself reads: the merge base's, or
    // review-voice's defaults where that commit has none. Without this they would look for a
    // file in the snapshot, which has no files.
    let config = snapshot.0.join("config.yaml");
    if let Ok(text) = programs.git(
        &repo,
        &["show", &format!("{merge_base}:.review-voice/config.yaml")],
    ) {
        std::fs::write(&config, text).map_err(|e| format!("{}: {e}", config.display()))?;
    }
    let preview = snapshot.0.join("preview");
    let ask = |args: &[&str]| -> Result<serde_json::Value, String> {
        let mut command = programs.command(&bundle.node, &repo);
        command
            .arg(&bundle.path)
            .args(args)
            .env("REVIEW_VOICE_CONFIG", &config)
            // Neither verb opens a store; one that did would get an empty place, not theirs.
            .env("REVIEW_VOICE_DATA_DIR", snapshot.0.join("no-store"));
        let out = review_voice::run(command, PREPARE_BOUND, None);
        let text = answered(&out).map_err(|why| format!("`review-voice {}` {why}", args[0]))?;
        serde_json::from_str(text)
            .map_err(|e| format!("`review-voice {}` did not print JSON: {e}", args[0]))
    };
    let preview_arg = preview.to_string_lossy();
    ask(&["diff", "--base", &base_sha, "--out", &preview_arg])?;
    let read = |name: &str| {
        std::fs::read(preview.join(name))
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .map_err(|e| format!("review-voice wrote no {name}: {e}"))
    };
    let diff = read("diff.patch")?;
    let files: Files = serde_json::from_str(&read("files.json")?)
        .map_err(|e| format!("review-voice's files.json could not be read: {e}"))?;
    if diff.trim().is_empty() {
        return Err(
            "review-voice leaves every changed file out, so there is nothing to review.".into(),
        );
    }
    let files_arg = preview.join("files.json");
    let conventions: Conventions = serde_json::from_value(ask(&[
        "conventions",
        "--files",
        &files_arg.to_string_lossy(),
        "--ref",
        &merge_base,
    ])?)
    .map_err(|e| format!("review-voice's conventions could not be read: {e}"))?;
    if bundle.changed() {
        return Err(format!(
            "{} changed while the sheet was built.",
            bundle.path.display()
        ));
    }

    let argv: Vec<String> = [
        "review",
        "--base",
        &base_sha,
        "--expect-head",
        &head,
        "--repository",
        &repository,
        "--mode",
        "auto",
        "--out",
        &snapshot.0.join("run").to_string_lossy(),
        "--json",
    ]
    .map(String::from)
    .to_vec();
    let line: Vec<String> = [&bundle.node, &bundle.path]
        .iter()
        .map(|p| p.display().to_string())
        .chain(argv.iter().cloned())
        .map(|word| block_engine::sidecar_file::quote(&word))
        .collect();
    let (reviewed, left_out): (Vec<_>, Vec<_>) = files.files.into_iter().partition(|f| f.reviewed);
    let paths = |files: Vec<File>| files.into_iter().map(|f| f.path).collect();
    Ok(Prepared {
        sheet: Sheet {
            id: id.to_string(),
            command: line.join(" "),
            version: bundle.version.clone(),
            claude: programs.claude.clone(),
            claude_config_dir: programs
                .env
                .iter()
                .find(|(name, _)| name == "CLAUDE_CONFIG_DIR")
                .map(|(_, value)| value.to_string_lossy().into_owned()),
            repository,
            base: base.to_string(),
            merge_base,
            head,
            diff,
            reviewed: paths(reviewed),
            left_out: paths(left_out),
            conventions: conventions.documents,
            store,
        },
        root,
        argv,
        bundle,
        programs,
        data_dir,
        branch,
        snapshot,
    })
}

#[derive(Deserialize)]
struct Files {
    files: Vec<File>,
}

#[derive(Deserialize)]
struct File {
    path: String,
    reviewed: bool,
}

#[derive(Deserialize)]
struct Conventions {
    documents: Vec<SheetDocument>,
}

/// The name review-voice files the run under: `origin`'s on github.com, else one of the folder.
/// It chooses which of the person's own precedents apply; nothing is read from GitHub by it.
fn repository(root: &Path) -> String {
    let github = git_service::GitService::new()
        .remote_web_url(root)
        .and_then(|url| tervin_connect::github::repository(&url));
    let (owner, name) = github.unwrap_or_else(|| {
        let name = root.file_name().unwrap_or_default().to_string_lossy();
        let name = name.replace(
            |c: char| !c.is_ascii_alphanumeric() && !"-_.".contains(c),
            "-",
        );
        ("local".into(), name)
    });
    format!("{owner}/{name}")
}

// ------------------------------------------------------------------ the review

/// What a review left, its report still as review-voice printed it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reviewed {
    pub output: Output,
    /// Whether the diff review-voice took for the run is the one on the sheet, byte for byte.
    /// `None` when it left none to compare.
    pub as_shown: Option<bool>,
    /// Set when the Ledger has no row for it.
    pub ledger: Option<String>,
}

/// Run a prepared review to its end, its stop or its bound, and record it.
///
/// `Err` means nothing was started.
pub fn review(
    prepared: Prepared,
    store: &block_engine::Store,
    task: Option<TaskId>,
    stop: &AtomicBool,
    bound: Duration,
) -> Result<Reviewed, String> {
    if prepared.bundle.changed() {
        return Err(format!(
            "{} is not the file the sheet named any more, so nothing was run. Open the sheet again.",
            prepared.bundle.path.display()
        ));
    }
    let started_at = tervin_core::now();
    let mut row = ledger_row(&prepared, task, started_at);
    let marker = format!("{RUNNING_PREFIX}{}", prepared.sheet.id);
    serde_json::to_string(&row)
        .map_err(|e| e.to_string())
        .and_then(|json| store.kv_set(&marker, &json).map_err(|e| e.to_string()))
        .map_err(|e| format!("The review could not be recorded, so nothing was run: {e}"))?;

    let mut command = prepared
        .programs
        .command(Path::new("/bin/sh"), &prepared.snapshot.repo());
    command
        .args(["-c", WATCH, "review-voice", &std::process::id().to_string()])
        .arg(&prepared.bundle.node)
        .arg(&prepared.bundle.path)
        .args(&prepared.argv)
        .env("REVIEW_VOICE_DATA_DIR", &prepared.data_dir);
    let output = review_voice::run(command, bound, Some(stop));

    if output.ended == Ended::NotStarted {
        let _ = store.kv_delete(&marker);
        return Err(format!(
            "review-voice {}",
            output.problem.unwrap_or_else(|| "was not started".into())
        ));
    }
    row.ended_at = tervin_core::now();
    row.exit_code = output.exit;
    row.outcome = match (output.ended, output.stopped_after_secs, output.exit) {
        (Ended::Unobserved, ..) => Outcome::Unobserved,
        (_, None, Some(0)) => Outcome::Ok,
        (_, None, Some(_)) => Outcome::Failed,
        _ => Outcome::Interrupted,
    };
    let ledger = match store.append_run(&row) {
        Ok(_) => {
            let _ = store.kv_delete(&marker);
            None
        }
        Err(e) => Some(format!("The Ledger has no row for this review: {e}")),
    };
    let as_shown = std::fs::read(prepared.snapshot.0.join("run/diff.patch"))
        .ok()
        .map(|sent| String::from_utf8_lossy(&sent) == prepared.sheet.diff);
    Ok(Reviewed {
        output,
        as_shown,
        ledger,
    })
}

/// The row as it stands before the end is known: `Unobserved`, which is what it stays if nobody
/// sees one.
fn ledger_row(prepared: &Prepared, task: Option<TaskId>, started_at: Timestamp) -> Run {
    let root = prepared.root.display().to_string();
    Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent: prepared.sheet.command.clone(),
        cwd: prepared.snapshot.repo().display().to_string(),
        repo_root: Some(root.clone()),
        worktree: Some(root),
        branch: prepared.branch.clone(),
        started_at,
        ended_at: started_at,
        exit_code: None,
        outcome: Outcome::Unobserved,
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: task,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
}

/// At start: an `Unobserved` Ledger Run for each review Tervin did not see the end of.
pub fn reconcile(store: &block_engine::Store) {
    for (key, json) in store
        .kv_under(RUNNING_PREFIX)
        .into_iter()
        .flatten()
        .flatten()
    {
        let Ok(mut row) = serde_json::from_str::<Run>(&json) else {
            tracing::warn!("{key} does not hold a review, so no row was written for it");
            continue;
        };
        row.ended_at = tervin_core::now();
        match store.append_run(&row) {
            Ok(_) => {
                let _ = store.kv_delete(&key);
            }
            Err(e) => tracing::warn!("a review Tervin missed the end of was not recorded: {e}"),
        }
    }
}

// ------------------------------------------------------------------ IPC

/// The one sheet a press may answer: opening another replaces it.
static SHEET: Mutex<Option<Prepared>> = Mutex::new(None);

/// The reviews running, by the checkout they are of, each with its stop.
static RUNNING: LazyLock<Mutex<HashMap<PathBuf, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

/// On quit: stop each review and wait, up to `limit`, for its Ledger row; then kill whatever
/// review-voice child is left and start no other.
pub fn stop_all(limit: Duration) {
    let ended = |until: Instant| {
        while !RUNNING.lock().is_empty() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(25));
        }
    };
    for stop in RUNNING.lock().values() {
        stop.store(true, Ordering::SeqCst);
    }
    ended(Instant::now() + limit);
    review_voice::stop_all();
    // A killed child is reaped and recorded in milliseconds; one that is not is `Unobserved`
    // at the next start.
    ended(Instant::now() + Duration::from_secs(1));
}

fn refused(why: String) -> CommandError {
    CommandError::new("review_voice", why)
}

/// The sheet for a review of `root` (the project, or one of its Threads' checkouts) against
/// `base`. Reads local objects and sends nothing.
#[tauri::command]
pub async fn review_voice_prepare(
    state: tauri::State<'_, Arc<AppState>>,
    root: Option<String>,
    base: String,
) -> CommandResult<Sheet> {
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    review_voice::press(&state, move |configured| {
        let root = crate::commands::confined_to_project(root, &project, &worktrees)
            .map_err(|e| e.message)?;
        let bundle = review_voice::resolve(configured.setting.as_deref())?;
        prepare(
            bundle,
            Programs::found()?,
            configured.data_dir()?,
            &root,
            &base,
        )
    })
    .await?
    .map(|prepared| {
        let sheet = prepared.sheet.clone();
        *SHEET.lock() = Some(prepared);
        sheet
    })
    .map_err(refused)
}

/// Run the sheet `id` names, which the person has just read, and answer when it ends.
#[tauri::command]
pub async fn review_voice_run(
    state: tauri::State<'_, Arc<AppState>>,
    id: String,
) -> CommandResult<Reviewed> {
    let stop = Arc::new(AtomicBool::new(false));
    let prepared = {
        let mut sheet = SHEET.lock();
        let Some(prepared) = sheet.take_if(|p| p.sheet.id == id) else {
            return Err(refused(
                "That sheet has been replaced or already used, so nothing was run. Open it again."
                    .into(),
            ));
        };
        let mut running = RUNNING.lock();
        if running.contains_key(&prepared.root) {
            *sheet = Some(prepared);
            return Err(refused(
                "A review of this checkout is already running.".into(),
            ));
        }
        running.insert(prepared.root.clone(), stop.clone());
        prepared
    };
    let (board, store) = (state.work.clone(), state.store.clone());
    let project = crate::work::project_key(&state.project_root());
    let root = prepared.root.clone();
    let done = Registered(root.clone());
    blocking(move || {
        let _done = done;
        let task = crate::work::list_comments(&board, &project, &root.to_string_lossy())
            .ok()
            .flatten()
            .map(|held| held.task_id);
        review(prepared, &store, task, &stop, REVIEW_BOUND).map_err(refused)
    })
    .await
}

/// Takes a review off [`RUNNING`] however it ends.
struct Registered(PathBuf);

impl Drop for Registered {
    fn drop(&mut self) {
        RUNNING.lock().remove(&self.0);
    }
}

/// Ask the review of a checkout to stop; whether there was one.
#[tauri::command]
pub async fn review_voice_stop(
    state: tauri::State<'_, Arc<AppState>>,
    root: Option<String>,
) -> CommandResult<bool> {
    let project = state.project_root();
    let worktrees = state.worktree_roots();
    blocking(move || {
        let root = crate::commands::confined_to_project(root, &project, &worktrees)?;
        let root = std::fs::canonicalize(&root).unwrap_or(root);
        let running = RUNNING.lock();
        let stop = running.get(&root);
        if let Some(stop) = stop {
            stop.store(true, Ordering::SeqCst);
        }
        Ok(stop.is_some())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_review_ends_when_tervin_dies_without_quitting() {
        use std::os::unix::process::CommandExt;
        // A process standing in for Tervin, and the review's command line around a long child.
        let mut tervin = Command::new("/bin/sleep").arg("60").spawn().unwrap();
        let mut review = Command::new("/bin/sh")
            .args(["-c", WATCH, "review-voice", &tervin.id().to_string()])
            .args(["/bin/sleep", "60"])
            .process_group(0)
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_secs(3));
        assert!(
            review.try_wait().unwrap().is_none(),
            "it runs while Tervin does"
        );
        tervin.kill().unwrap();
        tervin.wait().unwrap();
        let until = Instant::now() + Duration::from_secs(20);
        while review.try_wait().unwrap().is_none() {
            assert!(Instant::now() < until, "the review outlived Tervin");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn a_folder_with_no_github_remote_is_filed_under_its_own_name() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("my project");
        std::fs::create_dir(&dir).unwrap();
        assert_eq!(repository(&dir), "local/my-project");
    }
}
