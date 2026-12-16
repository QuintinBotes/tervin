//! `proofmesh watch` as a sidecar Tervin starts, and how stale Proofmesh's snapshot is (#343).
//!
//! Spec 041's sidecar, built for one program Tervin names itself rather than one a cloned
//! `.tervin/sidecars.toml` declares, so there is no file to consent to: the person presses
//! Start for the project that is open, sees the full command line, and can stop it. It is
//! restarted with spec 041's backoff, stopped when the project closes or Tervin quits, and its
//! whole process group is ended with it. It speaks to no socket of Tervin's.
//!
//! **Staleness is read, never assumed.** [`freshness`] asks `proofmesh status`, which starts
//! nothing, and Tervin's own git for how many commits the snapshot is behind; it is drawn beside
//! every Proofmesh answer, with the sidecar on or off.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use git_service::GitService;
use parking_lot::Mutex;
use serde::Serialize;

use crate::proofmesh::{Program, Proofmesh, Status};

/// The first wait before a restart: a crash on start is usually a missing file, and an
/// immediate retry repeats it (spec 041 FR-004).
const RESTART_FIRST: Duration = Duration::from_secs(1);
/// The longest wait: a person watching will not wait longer to see a second attempt.
const RESTART_CEILING: Duration = Duration::from_secs(60);
/// Five exits inside ten minutes stop it: five separates a flaky start from a broken one, and
/// ten minutes is long enough for a slow dependency to have come up.
const FAILURE_LIMIT: usize = 5;
const FAILURE_WINDOW: Duration = Duration::from_secs(600);
/// How long a stopped watch has to end before its group is killed: it finishes the file it is
/// writing on SIGTERM.
const GRACE: Duration = Duration::from_secs(3);
/// The most of one line it prints that is read at once. Its writer is another program.
const MAX_LINE_BYTES: u64 = 64 * 1024;

/// The watch sidecar, if one was started. One at a time: one project is open.
#[derive(Default)]
pub struct Watch {
    slot: Mutex<Option<Running>>,
    /// Shorter waits, for a test.
    first: Option<Duration>,
}

struct Running {
    root: PathBuf,
    command: String,
    shared: Arc<Shared>,
}

#[derive(Default)]
struct Shared {
    stop: AtomicBool,
    /// The process group of the watch running now, or 0.
    group: AtomicI32,
    life: Mutex<Life>,
    /// The last line it printed, cleaned.
    last: Arc<Mutex<Option<String>>>,
}

#[derive(Default, Clone)]
enum Life {
    #[default]
    Starting,
    Running,
    Restarting(Instant),
    Stopped(String),
}

/// The sidecar's row, drawn beside every staleness line.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct WatchRow {
    /// The command line it runs, or would run: the program's full path and the repository.
    pub command: Option<String>,
    pub running: bool,
    /// Where it stands, in Tervin's words.
    pub note: String,
    /// The last line it printed, as its own words.
    pub last: Option<String>,
    /// What an index it starts may hold in memory, so the person knows before starting it.
    pub budget: String,
}

/// How stale Proofmesh's snapshot of the open project is.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Freshness {
    /// `current`, `behind`, `indexing`, `failed` or `unknown`.
    pub state: &'static str,
    pub line: String,
    pub watch: WatchRow,
}

/// The open project's staleness, and the sidecar's row. Blocking: it runs `proofmesh` twice.
pub fn freshness(
    proofmesh: &Proofmesh,
    watch: &Watch,
    git: &GitService,
    project: &Path,
) -> Freshness {
    let status = proofmesh.status(project);
    let behind = status
        .as_ref()
        .ok()
        .and_then(|s| s.commit.as_deref())
        .and_then(|c| git.commits_since(project, c).ok());
    let (state, line) = match &status {
        Ok(status) => describe(status, behind),
        Err(why) => ("unknown", format!("Proofmesh: {why}")),
    };
    let command = proofmesh
        .resolve(project)
        .ok()
        .map(|(program, _, repository)| command_line(&program, &repository));
    Freshness {
        state,
        line,
        watch: watch.row(project, command),
    }
}

/// One line for `status`, with `behind` commits past its snapshot where git could count them.
fn describe(status: &Status, behind: Option<u64>) -> (&'static str, String) {
    let at = status
        .commit
        .as_deref()
        .map_or_else(|| status.snapshot.clone(), |c| c.chars().take(7).collect());
    let plural = |n: u64, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    if let Some(failed) = &status.failed {
        return (
            "failed",
            format!(
                "Proofmesh: last index failed: {failed}. Answers are from the snapshot at {at}."
            ),
        );
    }
    if let Some(indexing) = &status.indexing {
        return ("indexing", format!("Proofmesh: indexing ({indexing}). Answers are from the snapshot at {at} until it ends."));
    }
    if status.current {
        return ("current", format!("Proofmesh: current at {at}."));
    }
    match behind {
        Some(n) if n > 0 => (
            "behind",
            format!(
                "Proofmesh: {} behind (snapshot at {at}).",
                plural(n, "commit", "commits")
            ),
        ),
        _ => (
            "behind",
            format!(
                "Proofmesh: {} differ from the snapshot at {at}.",
                plural(status.changed, "file", "files")
            ),
        ),
    }
}

fn command_line(program: &Program, repository: &str) -> String {
    format!("{} watch {repository}", program.path.display())
}

/// Proofmesh's own rule for an adapter's memory: half of this machine's, 8 to 32 GB.
fn budget() -> String {
    let rule = "half of this Mac's memory, at least 8 and at most 32 GB, unless `proofmesh repo config` sets another";
    #[cfg(target_os = "macos")]
    let total = crate::system_load::memory_total();
    #[cfg(not(target_os = "macos"))]
    let total: Result<u64, String> = Err(String::new());
    match total {
        Ok(bytes) => {
            let gb = (bytes / 2 / (1 << 30)).clamp(8, 32);
            format!("Each index it runs may hold up to {gb} GB per language adapter ({rule}).")
        }
        Err(_) => format!("Each index it runs may hold, per language adapter, {rule}."),
    }
}

impl Watch {
    #[cfg(test)]
    fn quick(first: Duration) -> Self {
        Self {
            first: Some(first),
            ..Self::default()
        }
    }

    fn row(&self, project: &Path, command: Option<String>) -> WatchRow {
        let root = std::fs::canonicalize(project).unwrap_or_else(|_| project.to_path_buf());
        let slot = self.slot.lock();
        let mine = slot.as_ref().filter(|r| r.root == root);
        let (running, note) = match mine.map(|r| r.shared.life.lock().clone()) {
            None => (
                false,
                "Off. Tervin does not keep this project's snapshot fresh until you start it."
                    .to_string(),
            ),
            Some(Life::Starting) => (true, "Starting.".into()),
            Some(Life::Running) => (
                true,
                "Running: it indexes again when the working tree changes.".into(),
            ),
            Some(Life::Restarting(at)) => (
                true,
                format!(
                    "Stopped, restarting in {} s.",
                    at.saturating_duration_since(Instant::now())
                        .as_secs()
                        .max(1)
                ),
            ),
            Some(Life::Stopped(why)) => (false, why),
        };
        WatchRow {
            command: mine.map(|r| r.command.clone()).or(command),
            running,
            note,
            last: mine.and_then(|r| r.shared.last.lock().clone()),
            budget: budget(),
        }
    }

    /// Start `proofmesh watch` for the open project, on the person's press. Refused where
    /// Proofmesh does not know it, or where the repository names its own diff program.
    pub fn start(
        &self,
        proofmesh: &Proofmesh,
        git: &GitService,
        project: &Path,
    ) -> Result<(), String> {
        let (program, root, repository) = proofmesh.resolve(project).map_err(|e| e.to_string())?;
        refuse_repository_programs(git, &root)?;
        let mut slot = self.slot.lock();
        if let Some(running) = slot.as_ref() {
            if running.root == root && !matches!(*running.shared.life.lock(), Life::Stopped(_)) {
                return Ok(());
            }
        }
        if let Some(old) = slot.take() {
            end(&old.shared, "Stopped.");
        }
        let shared = Arc::new(Shared::default());
        *slot = Some(Running {
            root: root.clone(),
            command: command_line(&program, &repository),
            shared: Arc::clone(&shared),
        });
        let first = self.first.unwrap_or(RESTART_FIRST);
        let git = git.clone();
        std::thread::Builder::new()
            .name("proofmesh-watch".into())
            .spawn(move || keep(&shared, &program, &repository, &root, &git, first))
            .map_err(|e| format!("Tervin could not start a thread for it ({e})."))?;
        Ok(())
    }

    /// Stop it, saying `why`. Its process group is ended; the row keeps the reason.
    pub fn stop(&self, why: &str) {
        if let Some(running) = self.slot.lock().as_ref() {
            end(&running.shared, why);
        }
    }

    /// Stop it unless it is for `root`: the project it was started for has closed.
    pub fn keep_only(&self, root: &Path) {
        let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        let mut slot = self.slot.lock();
        if slot.as_ref().is_some_and(|r| r.root != root) {
            if let Some(old) = slot.take() {
                end(&old.shared, "Stopped because the project closed.");
            }
        }
    }

    /// End it at once, for the way out.
    pub fn stop_all(&self) {
        if let Some(running) = self.slot.lock().as_ref() {
            running.shared.stop.store(true, Ordering::SeqCst);
            signal(&running.shared, libc::SIGKILL);
        }
    }
}

fn refuse_repository_programs(git: &GitService, root: &Path) -> Result<(), String> {
    let named = git
        .repository_diff_programs(root)
        .map_err(|_| "git could not read this repository's configuration, so Tervin did not start Proofmesh's watch.".to_string())?;
    if named.is_empty() {
        return Ok(());
    }
    Err(format!(
        "This repository's own configuration names a diff program ({}), and Proofmesh could run it while it indexes. Remove the setting to keep its snapshot fresh.",
        named.join(", ")
    ))
}

fn end(shared: &Shared, why: &str) {
    shared.stop.store(true, Ordering::SeqCst);
    *shared.life.lock() = Life::Stopped(why.to_string());
    signal(shared, libc::SIGTERM);
}

/// `life`, unless it was stopped: a stop is never overwritten by the loop it ended.
fn set(shared: &Shared, life: Life) {
    let mut now = shared.life.lock();
    if !matches!(*now, Life::Stopped(_)) {
        *now = life;
    }
}

fn signal(shared: &Shared, signal: i32) {
    let group = shared.group.load(Ordering::SeqCst);
    if group > 0 {
        // SAFETY: a plain kill(2) of a process group this module started and has not reaped.
        unsafe { libc::kill(-group, signal) };
    }
}

/// The restart loop: start it, wait for it, and start it again after a wait that doubles, until
/// it is stopped or has failed too often.
fn keep(
    shared: &Shared,
    program: &Program,
    repository: &str,
    root: &Path,
    git: &GitService,
    first: Duration,
) {
    let mut exits: VecDeque<Instant> = VecDeque::new();
    let mut wait = first;
    while !shared.stop.load(Ordering::SeqCst) {
        // Again at every start: the configuration can change while it runs.
        if let Err(why) = refuse_repository_programs(git, root) {
            *shared.life.lock() = Life::Stopped(why);
            return;
        }
        let started = Instant::now();
        run_once(shared, program, repository);
        if shared.stop.load(Ordering::SeqCst) {
            return;
        }
        // A run that lasted past the longest wait was not a failed start.
        if started.elapsed() > RESTART_CEILING {
            wait = first;
        }
        let now = Instant::now();
        exits.push_back(now);
        while exits
            .front()
            .is_some_and(|t| now.duration_since(*t) > FAILURE_WINDOW)
        {
            exits.pop_front();
        }
        if exits.len() >= FAILURE_LIMIT {
            *shared.life.lock() = Life::Stopped(
                "Stopped: it exited five times in ten minutes, so Tervin stopped restarting it."
                    .into(),
            );
            return;
        }
        let until = now + wait;
        set(shared, Life::Restarting(until));
        while Instant::now() < until && !shared.stop.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(50));
        }
        wait = (wait * 2).min(RESTART_CEILING);
    }
}

/// One run of `proofmesh watch`, in a process group of its own, until it exits or is stopped.
fn run_once(shared: &Shared, program: &Program, repository: &str) {
    let mut command = program.command();
    command
        .args(["watch", repository])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(e) => {
            *shared.last.lock() = Some(format!("Tervin could not start it ({e})."));
            return;
        }
    };
    shared.group.store(child.id() as i32, Ordering::SeqCst);
    set(shared, Life::Running);
    let readers: Vec<_> = [
        child
            .stdout
            .take()
            .map(|o| Box::new(o) as Box<dyn Read + Send>),
        child
            .stderr
            .take()
            .map(|e| Box::new(e) as Box<dyn Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|pipe| {
        let last = Arc::clone(&shared.last);
        std::thread::spawn(move || read_lines(pipe, &last))
    })
    .collect();
    let mut stopping: Option<Instant> = None;
    loop {
        match child.try_wait() {
            Ok(Some(_)) | Err(_) => break,
            Ok(None) => {}
        }
        if shared.stop.load(Ordering::SeqCst) {
            let since = *stopping.get_or_insert_with(Instant::now);
            if since.elapsed() > GRACE {
                signal(shared, libc::SIGKILL);
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    // What its indexes started is in its group and goes with it.
    signal(shared, libc::SIGKILL);
    shared.group.store(0, Ordering::SeqCst);
    let _ = child.wait();
    // Not joined: they end at the end of their pipes, which something outside the group may
    // still hold.
    drop(readers);
}

fn read_lines(pipe: Box<dyn Read + Send>, last: &Mutex<Option<String>>) {
    let mut reader = BufReader::new(pipe);
    let mut line = Vec::new();
    loop {
        line.clear();
        match (&mut reader)
            .take(MAX_LINE_BYTES)
            .read_until(b'\n', &mut line)
        {
            Ok(0) | Err(_) => return,
            Ok(_) => {
                let text = crate::proofmesh::tidy(&String::from_utf8_lossy(&line));
                if !text.is_empty() {
                    *last.lock() = Some(text);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// A `proofmesh` in sh: `watch` records its pid and its child's, and runs until signalled,
    /// or exits at once while a file `fail` exists.
    const SCRIPT: &str = r#"#!/bin/sh
cd "$(dirname "$0")" || exit 9
if [ "$1" = repo ]; then cat repos; exit 0; fi
if [ "$1" = status ]; then cat "status$3.json"; exit 0; fi
if [ "$1" = watch ]; then
  echo $$ >> pids
  echo "env GIT_ALLOW_PROTOCOL=[$GIT_ALLOW_PROTOCOL] $*" > seen
  if [ -f fail ]; then echo "INVALID_ARGUMENT: broken"; exit 1; fi
  echo "current snap_1"
  sleep 30 &
  echo $! >> kids
  wait
fi
exit 2
"#;

    struct Fixture {
        dir: tempfile::TempDir,
        project: PathBuf,
        proofmesh: Proofmesh,
        git: GitService,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("p");
        std::fs::create_dir(&project).unwrap();
        let ok = std::process::Command::new("git")
            .args(["init", "-q"])
            .current_dir(&project)
            .status()
            .unwrap();
        assert!(ok.success());
        let project = project.canonicalize().unwrap();
        let program = dir.path().join("proofmesh");
        std::fs::write(&program, SCRIPT).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::write(
            dir.path().join("repos"),
            format!("repo_a  p  {}\n", project.display()),
        )
        .unwrap();
        Fixture {
            proofmesh: Proofmesh::scripted(program),
            dir,
            project,
            git: GitService::new(),
        }
    }

    impl Fixture {
        fn read(&self, name: &str) -> String {
            std::fs::read_to_string(self.dir.path().join(name)).unwrap_or_default()
        }
        fn pids(&self, name: &str) -> Vec<i32> {
            self.read(name)
                .lines()
                .filter_map(|l| l.parse().ok())
                .collect()
        }
        fn row(&self, watch: &Watch) -> WatchRow {
            watch.row(&self.project, None)
        }
    }

    fn alive(pid: i32) -> bool {
        // SAFETY: signal 0 only asks whether the process exists.
        unsafe { libc::kill(pid, 0) == 0 }
    }

    fn until(what: &str, mut done: impl FnMut() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(10);
        while !done() {
            assert!(Instant::now() < deadline, "timed out waiting for {what}");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn staleness_is_one_line_from_proofmeshs_status() {
        let status = Status {
            snapshot: "snap_1".into(),
            commit: Some("0123456789abcdef".into()),
            ..Status::default()
        };
        let current = Status {
            current: true,
            ..status.clone()
        };
        assert_eq!(
            describe(&current, Some(0)),
            ("current", "Proofmesh: current at 0123456.".into())
        );
        assert_eq!(
            describe(&status, Some(1)),
            (
                "behind",
                "Proofmesh: 1 commit behind (snapshot at 0123456).".into()
            )
        );
        let edited = Status {
            changed: 3,
            ..status.clone()
        };
        assert_eq!(
            describe(&edited, Some(0)),
            (
                "behind",
                "Proofmesh: 3 files differ from the snapshot at 0123456.".into()
            )
        );
        let indexing = Status {
            indexing: Some("analyze typescript 400/2800".into()),
            ..status.clone()
        };
        assert_eq!(describe(&indexing, Some(1)).0, "indexing");
        assert!(describe(&indexing, Some(1))
            .1
            .contains("indexing (analyze typescript 400/2800)"));
        let failed = Status {
            failed: Some("adapter died".into()),
            commit: None,
            ..status
        };
        assert_eq!(
            describe(&failed, None),
            ("failed", "Proofmesh: last index failed: adapter died. Answers are from the snapshot at snap_1.".into())
        );
    }

    /// #343's "done when": a commit past the snapshot reads "1 commit behind", and an index of
    /// it reads "current", with the sidecar off.
    #[test]
    fn the_line_counts_commits_past_the_snapshot_and_reads_current_once_indexed() {
        let f = fixture();
        let commit = |message: &str| {
            let ok = std::process::Command::new("git")
                .args([
                    "-c",
                    "user.name=t",
                    "-c",
                    "user.email=t@t",
                    "-c",
                    "commit.gpgsign=false",
                ])
                .args(["commit", "-q", "--allow-empty", "-m", message])
                .current_dir(&f.project)
                .status()
                .unwrap();
            assert!(ok.success());
            f.git.resolve_commit(&f.project, "HEAD").unwrap()
        };
        let indexed = commit("one");
        commit("two");
        let status = |current: bool| {
            std::fs::write(
                f.dir.path().join("status--fresh.json"),
                format!(r#"{{"repository_id":"repo_a","snapshot_id":"snap_1","current":{current},"changed_count":0}}"#),
            )
            .unwrap();
            std::fs::write(
                f.dir.path().join("status--json.json"),
                format!(r#"{{"snapshot":{{"id":"snap_1","repository_id":"repo_a","commit":"{indexed}"}},"data":{{"jobs":[]}}}}"#),
            )
            .unwrap();
        };
        status(false);
        let watch = Watch::default();
        let read = freshness(&f.proofmesh, &watch, &f.git, &f.project);
        assert_eq!(read.state, "behind");
        assert_eq!(
            read.line,
            format!(
                "Proofmesh: 1 commit behind (snapshot at {}).",
                &indexed[..7]
            )
        );
        assert!(!read.watch.running);
        assert!(read
            .watch
            .command
            .unwrap()
            .ends_with("proofmesh watch repo_a"));
        assert_eq!(f.read("pids"), "", "reading started a watch");
        status(true);
        let read = freshness(&f.proofmesh, &watch, &f.git, &f.project);
        assert_eq!(
            (read.state, read.line.as_str()),
            (
                "current",
                format!("Proofmesh: current at {}.", &indexed[..7]).as_str()
            )
        );
    }

    #[test]
    fn a_started_watch_is_shown_and_stopping_it_ends_its_process_group() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_millis(10));
        assert!(!f.row(&watch).running);
        watch.start(&f.proofmesh, &f.git, &f.project).unwrap();
        until("the watch and its child", || !f.pids("kids").is_empty());
        let row = f.row(&watch);
        assert!(row.running, "{row:?}");
        assert!(
            row.command
                .as_deref()
                .unwrap()
                .ends_with("proofmesh watch repo_a"),
            "{row:?}"
        );
        assert!(
            f.read("seen").contains("GIT_ALLOW_PROTOCOL=[]"),
            "{}",
            f.read("seen")
        );
        until("its last line", || {
            f.row(&watch).last.as_deref() == Some("current snap_1")
        });

        watch.stop("Stopped by you.");
        let (leader, child) = (f.pids("pids")[0], f.pids("kids")[0]);
        until("the group to end", || !alive(leader) && !alive(child));
        let row = f.row(&watch);
        assert_eq!((row.running, row.note.as_str()), (false, "Stopped by you."));
        assert_eq!(f.pids("pids").len(), 1, "it was started again");
    }

    #[test]
    fn a_killed_watch_says_it_is_restarting_and_comes_back() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_secs(2));
        watch.start(&f.proofmesh, &f.git, &f.project).unwrap();
        until("the first run", || !f.pids("kids").is_empty());
        // SAFETY: the leader the script recorded, which this test started.
        unsafe { libc::kill(f.pids("pids")[0], libc::SIGKILL) };
        until("the restart note", || {
            f.row(&watch).note.starts_with("Stopped, restarting in ")
        });
        until("a second run", || f.pids("pids").len() == 2);
        assert!(f.row(&watch).running);
        watch.stop_all();
        until("the second run to end", || !alive(f.pids("pids")[1]));
    }

    #[test]
    fn a_watch_that_keeps_exiting_is_stopped_and_says_so() {
        let f = fixture();
        std::fs::write(f.dir.path().join("fail"), "").unwrap();
        let watch = Watch::quick(Duration::from_millis(10));
        watch.start(&f.proofmesh, &f.git, &f.project).unwrap();
        until("it to give up", || !f.row(&watch).running);
        assert_eq!(f.pids("pids").len(), FAILURE_LIMIT);
        let row = f.row(&watch);
        assert!(row.note.contains("five times in ten minutes"), "{row:?}");
        assert_eq!(row.last.as_deref(), Some("INVALID_ARGUMENT: broken"));
    }

    #[test]
    fn a_repository_naming_its_own_diff_program_starts_nothing() {
        let f = fixture();
        let set = std::process::Command::new("git")
            .args(["config", "--local", "diff.conv.textconv", "./conv.sh"])
            .current_dir(&f.project)
            .status()
            .unwrap();
        assert!(set.success());
        let watch = Watch::quick(Duration::from_millis(10));
        let refused = watch.start(&f.proofmesh, &f.git, &f.project).unwrap_err();
        assert!(refused.contains("diff.conv.textconv"), "{refused}");
        assert_eq!(f.read("pids"), "", "Proofmesh's watch was started");
        assert!(!f.row(&watch).running);
    }

    #[test]
    fn a_project_proofmesh_does_not_know_starts_nothing() {
        let f = fixture();
        std::fs::write(f.dir.path().join("repos"), "").unwrap();
        let watch = Watch::quick(Duration::from_millis(10));
        assert!(watch.start(&f.proofmesh, &f.git, &f.project).is_err());
        assert_eq!(f.read("pids"), "");
    }

    #[test]
    fn closing_the_project_stops_its_watch() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_millis(10));
        watch.start(&f.proofmesh, &f.git, &f.project).unwrap();
        until("the watch", || !f.pids("kids").is_empty());
        watch.keep_only(&f.project);
        assert!(f.row(&watch).running, "the same project closed nothing");
        watch.keep_only(f.dir.path());
        let (leader, child) = (f.pids("pids")[0], f.pids("kids")[0]);
        until("the group to end", || !alive(leader) && !alive(child));
        // Its row is gone with it: the project now open has none.
        assert!(!f.row(&watch).running);
    }
}
