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
//! Each review is one Ledger Run (`ledger.rs`, the fourteenth moment); a marker written before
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
use serde_json::Value;
use tauri::Emitter;
use tervin_core::binaries::{self, Located};
use tervin_core::requests::{asked, Feature, To};
use tervin_core::{RunId, TaskId, Timestamp};
use tervin_work::findings::{read_findings, FindingsRead};
use tervin_work::{KeptFinding, QueuedMerge};

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::review_voice::{self, Bundle, Ended, Identity, Output};
use crate::reviewers::{self, KeepOn};
use crate::state::{AppState, ThreadWorktree};

/// A review runs up to eight agents in turn and upstream measured most under twenty minutes.
/// Forty-five is past the slow ones and short of leaving a stuck one to spend for an evening.
pub const REVIEW_BOUND: Duration = Duration::from_secs(45 * 60);

/// One `git` or preview command over local objects. A minute is far past any measured (under a
/// second) and still an answer someone is waiting for.
const PREPARE_BOUND: Duration = Duration::from_secs(60);

/// What a review whose end nobody saw is found by at the next start.
pub(crate) const RUNNING_PREFIX: &str = "review_voice.running.";

/// The largest `.review-voice/config.yaml` a sheet is built from. Any real one is a few
/// kilobytes, and review-voice falls back to its defaults past a limit of its own, so a huge one
/// could be read one way for the sheet and another for the review.
const CONFIG_LIMIT: usize = 1024 * 1024;

/// `sh -c` script around the review: a watcher in the review's own process group, then `exec`,
/// so the pid Tervin started is still `node`. While Tervin lives it is that pid's parent; when
/// the parent is another, Tervin is gone, and the watcher asks the group to stop and then ends
/// it. The parent is compared and not only looked for, because a dead Tervin's pid can be given
/// to another process. When the review ends first, Tervin kills the group, watcher included.
/// Two seconds is what review-voice gives its own agents after their driver dies, and ten is
/// [`review_voice::KILL_GRACE`].
const WATCH: &str = r#"parent=$1; shift; group=$$
(trap '' TERM
while kill -0 "$group" 2>/dev/null; do
  now=$(/bin/ps -o ppid= -p "$group" 2>/dev/null)
  [ -n "$now" ] && [ "$now" -ne "$parent" ] && break
  /bin/sleep 2
done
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
    /// Convention documents review-voice found and does not list whole, each with its reason.
    pub unread: Vec<String>,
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
    /// The programs and the store as they were when the sheet named them.
    named: Vec<(PathBuf, Option<Identity>)>,
    store_file: Option<(u64, u64)>,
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
    // Read apart from the commit, so it is kept only where it names that commit.
    let branch = programs
        .git(&root, &["symbolic-ref", "--quiet", "--short", "HEAD"])
        .ok()
        .filter(|branch| commit(&format!("refs/heads/{branch}")).as_ref() == Ok(&head));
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
        if text.len() > CONFIG_LIMIT {
            return Err(format!(
                "`.review-voice/config.yaml` at {merge_base} is larger than {CONFIG_LIMIT} bytes, \
                 and review-voice may not read it the same way twice."
            ));
        }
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
            unread: conventions
                .skipped
                .into_iter()
                .map(|s| format!("{}: {}", s.path, s.reason))
                .collect(),
            store: store.clone(),
        },
        root,
        argv,
        named: [&bundle.node, &programs.claude, &programs.git]
            .map(|path| (path.clone(), review_voice::identity(path)))
            .to_vec(),
        store_file: review_voice::store_file(&store),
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
struct Skipped {
    path: String,
    reason: String,
}

#[derive(Deserialize)]
struct Conventions {
    documents: Vec<SheetDocument>,
    skipped: Vec<Skipped>,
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
    /// What was kept of it on the Task that held the commits, or why nothing could be.
    pub kept: Option<String>,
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
    for (path, was) in &prepared.named {
        if review_voice::identity(path) != *was {
            return Err(format!(
                "{} is not the file the sheet named any more, so nothing was run. Open the sheet \
                 again.",
                path.display()
            ));
        }
    }
    let database = review_voice::store_present(&prepared.data_dir)?;
    if review_voice::store_file(&database) != prepared.store_file {
        return Err(format!(
            "{} is not the store the sheet named any more, so nothing was run. Open the sheet \
             again.",
            database.display()
        ));
    }
    let started_at = tervin_core::now();
    let mut row = ledger_row(&prepared, task, started_at);
    let marker = format!("{RUNNING_PREFIX}{}", prepared.sheet.id);
    mark(store, &marker, &row)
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
    let listed = asked(Feature::ReviewVoice, "review-voice", To::Unknown);
    let output = review_voice::run(command, bound, Some(stop));

    if output.ended == Ended::NotStarted {
        listed.ended(tervin_core::requests::Ended::NoConnection);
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
    // The end that was seen, for the next start to record if the row below cannot be written.
    let _ = mark(store, &marker, &row);
    let ledger = match store.append_run(&row) {
        Ok(_) => {
            let _ = store.kv_delete(&marker);
            None
        }
        Err(e) => Some(format!(
            "The Ledger has no row for this review yet; Tervin tries again at its next start: {e}"
        )),
    };
    let as_shown = std::fs::read(prepared.snapshot.0.join("run/diff.patch"))
        .ok()
        .map(|sent| String::from_utf8_lossy(&sent) == prepared.sheet.diff);
    Ok(Reviewed {
        output,
        as_shown,
        ledger,
        kept: None,
    })
}

/// A row not yet in the Ledger, and the Tervin that has it in hand.
#[derive(Serialize, Deserialize)]
struct Marker {
    tervin: u32,
    row: Run,
}

fn mark(store: &block_engine::Store, key: &str, row: &Run) -> Result<(), String> {
    let marker = Marker {
        tervin: std::process::id(),
        row: row.clone(),
    };
    let json = serde_json::to_string(&marker).map_err(|e| e.to_string())?;
    store.kv_set(key, &json).map_err(|e| e.to_string())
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

/// At start: a Ledger Run for each review an earlier Tervin left without one, `Unobserved`
/// unless its end was seen. A review another running Tervin has in hand is left to it.
pub fn reconcile(store: &block_engine::Store) {
    for (key, json) in store
        .kv_under(RUNNING_PREFIX)
        .into_iter()
        .flatten()
        .flatten()
    {
        let Ok(Marker { tervin, mut row }) = serde_json::from_str(&json) else {
            tracing::warn!("{key} does not hold a review, so no row was written for it");
            continue;
        };
        // SAFETY: signal 0 sends nothing; it asks whether the process is there.
        if tervin != std::process::id() && unsafe { libc::kill(tervin as i32, 0) } == 0 {
            continue;
        }
        if row.outcome == Outcome::Unobserved {
            row.ended_at = tervin_core::now();
        }
        // Tervin may have died between writing the row and dropping the marker.
        let written = matches!(store.get_run(&row.marked_id()), Ok(Some(_)));
        let recorded = if written {
            Ok(())
        } else {
            store.append_run(&row).map(|_| ())
        };
        match recorded {
            Ok(()) => {
                let _ = store.kv_delete(&key);
            }
            Err(e) => tracing::warn!("a review Tervin missed the end of was not recorded: {e}"),
        }
    }
}

// ------------------------------------------------------------------ what is kept on the Task

/// What a review's findings are filed under on a Task.
pub const REVIEWER: &str = "review-voice";

/// review-voice's own word for a finding that should stop a merge.
const BLOCKING: &str = "blocking";

/// Where the last whole review of a Task's commits is found, for the merge queue.
const LAST_PREFIX: &str = "review_voice.last.";

/// Where the merge queue keeps which commits one approval is of.
const APPROVED_PREFIX: &str = "review_voice.approved.";

/// A review that ended with a whole report of the commit and the diff its sheet named.
#[derive(Serialize, Deserialize)]
struct Last {
    head: String,
    merge_base: String,
    raised: usize,
    /// Changed files its own filter left out of the diff.
    left_out: usize,
    /// Blocking findings past the ones a Task keeps, so nobody can read or drop them there.
    unkept: usize,
}

/// A report review-voice's own contract calls whole, its blocking findings first and counted, so
/// what a Task keeps of a long one is what can stop a merge.
fn whole_report(printed: &str) -> Option<(Value, usize)> {
    let mut report: Value = serde_json::from_str(printed).ok()?;
    if report["exitCode"] != 0 || !report["held"].is_array() || !report["error"].is_null() {
        return None;
    }
    let findings = report["findings"].as_array_mut()?;
    findings.sort_by_key(|found| found["severity"] != BLOCKING);
    let blocking = findings.partition_point(|found| found["severity"] == BLOCKING);
    Some((report, blocking))
}

/// Keep what a whole review found on the Task that held the commits, each finding a candidate, and
/// answer with what to say of it. `None` for a review that was not whole: nothing is kept of it
/// and an earlier one stands.
pub fn keep(
    board: &tervin_work::Store,
    store: &block_engine::Store,
    task: &TaskId,
    sheet: &Sheet,
    done: &Reviewed,
) -> Option<String> {
    let (report, blocking) = whole_report(answered(&done.output).ok()?)?;
    let read = read_findings(report.to_string().as_bytes());
    let FindingsRead::Findings {
        reviewer,
        head,
        findings,
        not_drawn,
    } = &read
    else {
        return None;
    };
    if done.as_shown != Some(true) || head.as_ref() != Some(&sheet.head) {
        return None;
    }
    let raised = findings.len() + not_drawn;
    let run = reviewer.run_id.as_deref().unwrap_or(&sheet.id);
    let on = KeepOn {
        task_id: task.clone(),
        // The window has a mark of its own diff only, and this review read another.
        diff_mark: String::new(),
    };
    let last = Last {
        head: sheet.head.clone(),
        merge_base: sheet.merge_base.clone(),
        raised,
        left_out: sheet.left_out.len(),
        unkept: blocking.saturating_sub(findings.len()),
    };
    let kept = reviewers::keep(
        board,
        &on,
        &sheet.diff,
        run,
        REVIEWER,
        &read,
        tervin_core::now(),
    )
    .map_err(|e| e.message)
    .and_then(|kept| {
        let last = serde_json::to_string(&last).map_err(|e| e.to_string())?;
        store
            .kv_set(&format!("{LAST_PREFIX}{task}"), &last)
            .map_err(|e| e.to_string())?;
        Ok(kept.len())
    });
    Some(match kept {
        Ok(0) => "The merge queue will name this review of the commit.".into(),
        Ok(1) => "The finding is kept on the Task, a candidate under From reviewers.".into(),
        Ok(n) if n < raised => format!(
            "{n} of {raised} findings are kept on the Task, blocking ones first, each a candidate under From reviewers."
        ),
        Ok(n) => format!("The {n} findings are kept on the Task, each a candidate under From reviewers."),
        Err(e) => format!("This review could not be kept on the Task: {e}"),
    })
}

/// The commits one approval is of: the one approved, then what each step's rebase made of it.
#[derive(Serialize, Deserialize)]
struct Line {
    /// The approval's own time, so one given again starts a line of its own.
    at: Timestamp,
    commits: Vec<String>,
}

/// Every commit `row`'s approval is of, `tip` among them, kept before git is written: a step that
/// ends between its rebase and its squash leaves only the rebased commit on the row.
pub(crate) fn approved_line(
    store: &block_engine::Store,
    row: &QueuedMerge,
    tip: &str,
) -> Result<Vec<String>, String> {
    let key = format!("{APPROVED_PREFIX}{}", row.task_id);
    let kept = store
        .kv_get(&key)
        .map_err(|e| format!("Which commit was approved could not be read: {e}"))?;
    let mut line = kept
        .and_then(|json| serde_json::from_str::<Line>(&json).ok())
        .filter(|line| line.at == row.approved_at)
        .unwrap_or_else(|| Line {
            at: row.approved_at,
            commits: vec![row.tip.clone()],
        });
    for commit in [row.tip.as_str(), tip] {
        if !line.commits.iter().any(|had| had == commit) {
            line.commits.push(commit.to_string());
        }
    }
    serde_json::to_string(&line)
        .map_err(|e| e.to_string())
        .and_then(|json| store.kv_set(&key, &json).map_err(|e| e.to_string()))
        .map_err(|e| format!("Which commit was approved could not be kept: {e}"))?;
    Ok(line.commits)
}

/// Refuse where one of `findings` is a blocking one of a commit in `line`, an approval's
/// [`approved_line`]. The part of [`standing`] that stops a merge, asked again of what the
/// transaction that lands it read: a review can end after `standing` answered.
pub(crate) fn unblocked(line: &[String], findings: &[KeptFinding]) -> Result<(), String> {
    let blocking = findings.iter().find_map(|f| {
        let head = line.iter().find(|commit| f.head.as_ref() == Some(commit))?;
        (f.reviewer == REVIEWER && f.finding.severity.as_deref() == Some(BLOCKING))
            .then_some((head, &f.finding))
    });
    let Some((head, found)) = blocking else {
        return Ok(());
    };
    Err(format!(
        "review-voice has a blocking finding on the approved work, read at {}, at {}:{}. Have it fixed and approve the new commit, or drop the finding under From reviewers and press Merge next.",
        head.chars().take(8).collect::<String>(), found.path, found.line
    ))
}

/// What is on record of review-voice about the commit `tip` of `row`'s approval, which `onto` is
/// under or is about to be. An `Err` stops the merge: a blocking finding of it that nobody dropped,
/// or Tervin could not keep which commit was approved.
///
/// It starts no review: one sends code to Claude and is billed, so only a press on its sheet does.
/// Having none is said and is never a pass, and so is not being able to read what there is.
pub(crate) fn standing(
    store: &block_engine::Store,
    board: &tervin_work::Store,
    git: &git_service::GitService,
    repo: &Path,
    row: &QueuedMerge,
    tip: &str,
    onto: &str,
) -> Result<String, String> {
    let short = |sha: &str| sha.chars().take(8).collect::<String>();
    let line = approved_line(store, row, tip)?;
    let approved = line[0].as_str();
    let findings = match board.findings(&row.task_id) {
        Ok(findings) => findings,
        Err(e) => return Ok(format!("not read: {e}")),
    };
    unblocked(&line, &findings)?;
    let last = match store.kv_get(&format!("{LAST_PREFIX}{}", row.task_id)) {
        Ok(None) => None,
        Ok(Some(json)) => match serde_json::from_str::<Last>(&json) {
            Ok(last) => Some(last),
            Err(e) => return Ok(format!("not read: {e}")),
        },
        Err(e) => return Ok(format!("not read: {e}")),
    };
    let none = format!(
        "no whole review of the approved commit {} is on record, and the queue starts none",
        short(approved)
    );
    let Some(last) = last else {
        return Ok(none);
    };
    if !line.contains(&last.head) {
        return Ok(format!("{none}; the last was of {}", short(&last.head)));
    }
    if last.unkept > 0 {
        return Err(format!(
            "review-voice's review of {} has {} more blocking than a Task keeps, so they cannot be read or dropped here. Have them fixed and approve the new commit.",
            short(&last.head), last.unkept
        ));
    }
    let raised = match last.raised {
        0 => "raised no finding".to_string(),
        1 => "raised 1 finding, not a blocking one that stands".to_string(),
        n => format!("raised {n} findings, none a blocking one that stands"),
    };
    // The person names what a review is against. From a later commit it read less than this
    // merges, and from an earlier one its diff can hide a change this merge makes.
    let mut part = match git.merge_base(repo, onto, &last.head) {
        Ok(from) if from == last.merge_base => String::new(),
        _ => format!(
            ", of only what changed since {}, which is not where this merge starts",
            short(&last.merge_base)
        ),
    };
    if last.left_out > 0 {
        part.push_str(&format!(", without {} of the changed files", last.left_out));
    }
    let read = short(&last.head);
    Ok(match last.head == approved {
        true => {
            format!("its review of the approved commit {read}{part}, before the merge, {raised}")
        }
        false => format!(
            "its review of {read}{part}, which the rebase made of the approved commit {}, {raised}",
            short(approved)
        ),
    })
}

// ------------------------------------------------------------------ IPC

/// The sheets a press may answer, one for each checkout: opening another replaces its own.
static SHEETS: Mutex<Vec<Prepared>> = Mutex::new(Vec::new());

/// The reviews running, by the checkout they are of.
static RUNNING: LazyLock<Mutex<Reviews>> = LazyLock::new(Mutex::default);

#[derive(Default)]
struct Reviews {
    /// Set by [`stop_all`]; no review starts after it.
    closing: bool,
    /// The sheet's id, which is what a Stop names, and the review's stop.
    of: HashMap<PathBuf, (String, Arc<AtomicBool>)>,
}

impl Reviews {
    fn admit(&mut self, root: &Path, id: &str) -> Result<Arc<AtomicBool>, String> {
        if self.closing {
            return Err("Tervin is quitting, so nothing was run.".into());
        }
        if self.of.contains_key(root) {
            return Err("A review of this checkout is already running.".into());
        }
        let stop = Arc::new(AtomicBool::new(false));
        self.of
            .insert(root.to_path_buf(), (id.to_string(), stop.clone()));
        Ok(stop)
    }

    /// Stop the review `id` names and no later one of the same checkout.
    fn stop(&self, id: &str) -> bool {
        let found = self.of.values().find(|(running, _)| running == id);
        if let Some((_, stop)) = found {
            stop.store(true, Ordering::SeqCst);
        }
        found.is_some()
    }

    fn close(&mut self) {
        self.closing = true;
        for (_, stop) in self.of.values() {
            stop.store(true, Ordering::SeqCst);
        }
    }
}

/// What the question before quitting calls each review running now (#976).
pub fn running_names() -> Vec<String> {
    vec!["a review-voice review".to_string(); RUNNING.lock().of.len()]
}

/// On quit: stop each review and wait, up to `limit`, for its Ledger row; then kill whatever
/// review-voice child is left and start no other.
pub fn stop_all(limit: Duration) {
    let ended = |until: Instant| {
        while !RUNNING.lock().of.is_empty() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(25));
        }
    };
    RUNNING.lock().close();
    // Each holds a snapshot on disk.
    SHEETS.lock().clear();
    ended(Instant::now() + limit);
    review_voice::stop_all();
    // A killed child is reaped and recorded in milliseconds; one that is not is `Unobserved`
    // at the next start.
    ended(Instant::now() + Duration::from_secs(1));
}

/// The checkout a request names, narrowed to the open project's place in it as every other
/// reader of Review narrows it (#672). [`prepare`] then refuses one that is less than a whole
/// repository, because a review reads the whole of its commit.
fn checkout(
    requested: Option<String>,
    project: &Path,
    worktrees: &[ThreadWorktree],
) -> Result<PathBuf, String> {
    crate::commands::review_root(requested, project, worktrees).map_err(|e| e.message)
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
    let worktrees = state.thread_worktrees();
    review_voice::press(&state, move |configured| {
        let root = checkout(root, &project, &worktrees)?;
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
        let mut sheets = SHEETS.lock();
        sheets.retain(|held| held.root != prepared.root);
        sheets.push(prepared);
        sheet
    })
    .map_err(refused)
}

/// Run the sheet `id` names, which the person has just read, and answer when it ends.
#[tauri::command]
pub async fn review_voice_run(
    state: tauri::State<'_, Arc<AppState>>,
    app: tauri::AppHandle,
    id: String,
) -> CommandResult<Reviewed> {
    let (open, worktrees) = (state.project_root(), state.thread_worktrees());
    let (prepared, stop) = {
        let mut sheets = SHEETS.lock();
        let Some(at) = sheets.iter().position(|p| p.sheet.id == id) else {
            return Err(refused(
                "That sheet has been replaced or already used, so nothing was run. Open it again."
                    .into(),
            ));
        };
        // The window may have moved to another project since the sheet was built.
        let root = sheets[at].root.clone();
        let named = root.to_string_lossy().into_owned();
        if checkout(Some(named), &open, &worktrees).as_ref() != Ok(&root) {
            return Err(refused(format!(
                "{} is not a checkout of the open project any more, so nothing was run.",
                root.display()
            )));
        }
        let stop = RUNNING.lock().admit(&root, &id).map_err(refused)?;
        (sheets.remove(at), stop)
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
        let sheet = prepared.sheet.clone();
        let mut reviewed =
            review(prepared, &store, task.clone(), &stop, REVIEW_BOUND).map_err(refused)?;
        reviewed.kept = task.and_then(|task| keep(&board, &store, &task, &sheet, &reviewed));
        if reviewed.kept.is_some() {
            // What tells Review to read the kept findings again.
            let _ = app.emit("partner://changed", ());
        }
        Ok(reviewed)
    })
    .await
}

/// Takes a review off [`RUNNING`] however it ends.
struct Registered(PathBuf);

impl Drop for Registered {
    fn drop(&mut self) {
        RUNNING.lock().of.remove(&self.0);
    }
}

/// Ask the review a sheet started to stop; whether it was still running.
#[tauri::command]
pub async fn review_voice_stop(id: String) -> CommandResult<bool> {
    Ok(RUNNING.lock().stop(&id))
}

/// Forget a sheet the person cancelled, and its snapshot with it.
#[tauri::command]
pub async fn review_voice_discard(id: String) -> CommandResult<()> {
    blocking(move || {
        SHEETS.lock().retain(|held| held.sheet.id != id);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_review_ends_when_tervin_dies_without_quitting() {
        use std::io::BufRead as _;
        // A shell standing in for Tervin, whose child, in a group of its own, is the review's
        // command line around a long child.
        let mut tervin = Command::new("/bin/sh")
            .args([
                "-c",
                r#"set -m; /bin/sh -c "$1" review-voice $$ /bin/sleep 60 & echo $!; wait"#,
            ])
            .args(["tervin", WATCH])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut line = String::new();
        std::io::BufReader::new(tervin.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let review: i32 = line.trim().parse().unwrap();
        // SAFETY: signal 0 sends nothing; the pid is one this test had started.
        let running = || unsafe { libc::kill(review, 0) } == 0;
        std::thread::sleep(Duration::from_secs(5));
        assert!(running(), "it runs while Tervin does");
        tervin.kill().unwrap();
        tervin.wait().unwrap();
        let until = Instant::now() + Duration::from_secs(20);
        while running() {
            assert!(Instant::now() < until, "the review outlived Tervin");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn a_stop_names_one_review_and_quitting_admits_no_other() {
        let mut reviews = Reviews::default();
        let root = Path::new("/project");
        let first = reviews.admit(root, "a").unwrap();
        assert!(reviews
            .admit(root, "b")
            .unwrap_err()
            .contains("already running"));
        reviews.of.remove(root);
        let second = reviews.admit(root, "b").unwrap();
        // The Stop pressed for the first arrives late.
        assert!(!reviews.stop("a"));
        assert!(!second.load(Ordering::SeqCst) && !first.load(Ordering::SeqCst));
        reviews.close();
        assert!(second.load(Ordering::SeqCst));
        let other = reviews.admit(Path::new("/other"), "c").unwrap_err();
        assert!(other.contains("quitting"), "{other}");
    }

    #[test]
    fn a_threads_worktree_is_narrowed_to_the_open_projects_place_in_it() {
        let tmp = tempfile::tempdir().unwrap();
        let tmp = std::fs::canonicalize(tmp.path()).unwrap();
        for dir in ["repo/frontend", "wt/frontend", "wt/backend"] {
            std::fs::create_dir_all(tmp.join(dir)).unwrap();
        }
        let git = Command::new("git")
            .args(["init", "-q"])
            .current_dir(tmp.join("repo"))
            .status();
        if !git.is_ok_and(|s| s.success()) {
            return;
        }
        let worktree = ThreadWorktree {
            path: tmp.join("wt"),
            cwd: tmp.join("wt/frontend"),
            repo: tmp.join("repo"),
            branch: "b".into(),
        };
        // `prepare` refuses this directory, whose git top level is above it.
        let named = Some(tmp.join("wt").to_string_lossy().into_owned());
        assert_eq!(
            checkout(named, &tmp.join("repo/frontend"), &[worktree]),
            Ok(tmp.join("wt/frontend"))
        );
    }

    #[test]
    fn a_missed_review_is_recorded_once_with_what_was_seen_of_its_end() {
        let row = |outcome| Run {
            id: RunId::new(),
            parent_id: None,
            actor: Actor::Human,
            intent: "review".into(),
            cwd: "/".into(),
            repo_root: None,
            worktree: None,
            branch: None,
            started_at: tervin_core::now(),
            ended_at: tervin_core::now(),
            exit_code: (outcome == Outcome::Ok).then_some(0),
            outcome,
            gate: Gate::Ungated,
            thread_id: None,
            block_id: None,
            cost_json: None,
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        };
        let store = block_engine::Store::open_in_memory().unwrap();
        let left = |id: &str| store.kv_get(&format!("{RUNNING_PREFIX}{id}")).unwrap();
        // One whose end was seen, one already in the Ledger, and one another Tervin holds.
        let (seen, written, live) = (row(Outcome::Ok), row(Outcome::Ok), row(Outcome::Unobserved));
        store.append_run(&written).unwrap();
        for (id, row) in [("seen", &seen), ("written", &written)] {
            mark(&store, &format!("{RUNNING_PREFIX}{id}"), row).unwrap();
        }
        let mut other = Command::new("/bin/sleep").arg("60").spawn().unwrap();
        let held = serde_json::to_string(&Marker {
            tervin: other.id(),
            row: live.clone(),
        })
        .unwrap();
        store
            .kv_set(&format!("{RUNNING_PREFIX}live"), &held)
            .unwrap();
        reconcile(&store);
        assert_eq!(
            store
                .get_run(&seen.marked_id())
                .unwrap()
                .unwrap()
                .run
                .outcome,
            Outcome::Ok
        );
        assert_eq!((left("seen"), left("written")), (None, None));
        assert!(store.get_run(&live.marked_id()).unwrap().is_none() && left("live").is_some());
        other.kill().unwrap();
        other.wait().unwrap();
        reconcile(&store);
        assert_eq!(
            store
                .get_run(&live.marked_id())
                .unwrap()
                .unwrap()
                .run
                .outcome,
            Outcome::Unobserved
        );
    }

    #[test]
    fn a_folder_with_no_github_remote_is_filed_under_its_own_name() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("my project");
        std::fs::create_dir(&dir).unwrap();
        assert_eq!(repository(&dir), "local/my-project");
    }
}
