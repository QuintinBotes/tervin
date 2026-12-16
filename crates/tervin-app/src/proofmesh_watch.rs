//! `proofmesh watch` as a sidecar Tervin starts, and how stale Proofmesh's snapshot is (#343).
//!
//! Spec 041's sidecar, built for one program Tervin names itself rather than one a cloned
//! `.tervin/sidecars.toml` declares, so there is no file to consent to: the person presses
//! Start for the project that is open, sees the full command line, and can stop it. It is
//! restarted with spec 041's backoff, stopped when the project closes or Tervin quits, and its
//! whole process group is ended with it. It speaks to no socket of Tervin's.
//!
//! **Offline, and none of the repository's programs.** Its environment is Proofmesh's cleared
//! one with `GIT_ALLOW_PROTOCOL=""`. A repository whose configuration names a diff program, or
//! that a person trusted Proofmesh to build (an index then runs the build and restores packages),
//! is refused before every start and every half minute while it runs, and so is one whose
//! registration moved to another checkout.
//!
//! **Staleness is read, never assumed.** [`freshness`] asks `proofmesh status`, which starts
//! nothing, and Tervin's own git for how many commits the snapshot is behind; it is drawn beside
//! every Proofmesh answer, with the sidecar on or off.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use git_service::GitService;
use parking_lot::Mutex;
use serde::Serialize;

use crate::proofmesh::{tidy, Program, Proofmesh, Status, LONGEST_CALL};

/// The first wait before a restart: a crash on start is usually a missing file, and an
/// immediate retry repeats it (spec 041 FR-004).
const RESTART_FIRST: Duration = Duration::from_secs(1);
/// The longest wait: a person watching will not wait longer to see a second attempt.
const RESTART_CEILING: Duration = Duration::from_secs(60);
/// Five exits inside ten minutes stop it: five separates a flaky start from a broken one, and
/// ten minutes is long enough for a slow dependency to have come up.
const FAILURE_LIMIT: usize = 5;
const FAILURE_WINDOW: Duration = Duration::from_secs(600);
/// How long a stopped watch has to end before its group is killed. On SIGTERM Proofmesh ends
/// the adapters it started in groups of their own; a SIGKILL would leave them running.
const GRACE: Duration = Duration::from_secs(3);
/// How often a running watch's repository is checked again: a trust grant or a diff program
/// added while it runs stops it within this.
const CHECK_EVERY: Duration = Duration::from_secs(30);
/// The most of one line it prints that is read at once. Its writer is another program.
const MAX_LINE_BYTES: u64 = 64 * 1024;

/// The watch sidecar, if one was started. One at a time: one project is open.
#[derive(Default)]
pub struct Watch {
    slot: Mutex<Option<Running>>,
    /// Watches told to stop that may not have ended yet: quitting ends them too.
    retiring: Mutex<Vec<Arc<Shared>>>,
    /// Shorter waits, for a test.
    timing: Option<(Duration, Duration)>,
}

struct Running {
    root: PathBuf,
    command: String,
    shared: Arc<Shared>,
}

#[derive(Default)]
struct Shared {
    stop: AtomicBool,
    /// The process group of the watch running now, or 0. Held while it is spawned, signalled
    /// and reaped, so a signal never reaches a group id the system gave to something else.
    group: Mutex<i32>,
    life: Mutex<Life>,
    /// The last line the current run printed, cleaned.
    last: Mutex<Option<String>>,
    /// Which run the readers write for: an earlier run's reader never overwrites a later one.
    run: AtomicU64,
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
    /// The project this is about; a Start names it back, and is refused if it is not open.
    pub project: String,
    /// `current`, `behind`, `indexing`, `failed` or `unknown`.
    pub state: &'static str,
    pub line: String,
    pub watch: WatchRow,
}

/// The open project's staleness, and the sidecar's row. Blocking: it runs `proofmesh`, and
/// never starts the login shell, since it is read without a press.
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
        .resolve(project, false)
        .ok()
        .map(|(program, _, repository)| command_line(&program, &repository));
    Freshness {
        project: canonical(project).display().to_string(),
        state,
        line,
        watch: watch.row(project, command),
    }
}

fn canonical(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// One line for `status`, with `behind` commits past its snapshot where git could count them.
/// It names the snapshot, so it can be told apart from the one an answer beside it read.
fn describe(status: &Status, behind: Option<u64>) -> (&'static str, String) {
    let at = match &status.commit {
        Some(c) => format!("{} at {}", status.snapshot, &c[..c.len().min(7)]),
        None => status.snapshot.clone(),
    };
    let plural = |n: u64, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    if let Some(indexing) = &status.indexing {
        return (
            "indexing",
            format!("Proofmesh: indexing ({indexing}). Until it ends, answers come from this project's snapshot {at}."),
        );
    }
    // A match with the working tree is what makes answers current, whatever failed before.
    if status.current {
        return (
            "current",
            format!("Proofmesh: this project's snapshot {at} is current."),
        );
    }
    if let Some(failed) = &status.failed {
        return (
            "failed",
            format!("Proofmesh: last index failed: {failed}. Answers come from this project's snapshot {at}, which is behind."),
        );
    }
    match behind {
        Some(n) if n > 0 => (
            "behind",
            format!(
                "Proofmesh: this project's snapshot {at} is {} behind.",
                plural(n, "commit", "commits")
            ),
        ),
        _ => (
            "behind",
            format!(
                "Proofmesh: this project's snapshot {at} is behind: {} differ.",
                plural(status.changed, "file", "files")
            ),
        ),
    }
}

fn command_line(program: &Program, repository: &str) -> String {
    format!("{} watch {repository}", program.path.display())
}

/// Proofmesh's default memory budget for one adapter process: half of this machine's memory,
/// 8 to 32 GB.
fn budget() -> String {
    let rest = "per adapter process (half of this Mac's memory, 8 to 32 GB). A repository can set another with proofmesh repo config, and one index can run several adapter processes at once, each with its own.";
    #[cfg(target_os = "macos")]
    let total = crate::system_load::memory_total();
    #[cfg(not(target_os = "macos"))]
    let total: Result<u64, String> = Err(String::new());
    match total {
        Ok(bytes) => {
            let gb = (bytes / 2 / (1 << 30)).clamp(8, 32);
            format!("Each index it runs may use Proofmesh's default memory budget, {gb} GB {rest}")
        }
        Err(_) => format!("Each index it runs may use Proofmesh's default memory budget {rest}"),
    }
}

impl Watch {
    #[cfg(test)]
    fn quick(first: Duration, check: Duration) -> Self {
        Self {
            timing: Some((first, check)),
            ..Self::default()
        }
    }

    fn row(&self, project: &Path, command: Option<String>) -> WatchRow {
        let root = canonical(project);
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

    /// Start `proofmesh watch` for `project`, on the person's press, if it is still the one
    /// `open` names once every check has passed: a project closed meanwhile is not started.
    pub fn start(
        &self,
        proofmesh: &Proofmesh,
        git: &GitService,
        project: &Path,
        open: impl Fn() -> PathBuf,
    ) -> Result<(), String> {
        let (program, root, repository) = proofmesh
            .resolve(project, true)
            .map_err(|e| e.to_string())?;
        check(&program, &root, &repository, git)?;
        let mut slot = self.slot.lock();
        if canonical(&open()) != root {
            return Err(
                "The project changed before the watch started, so nothing was started.".into(),
            );
        }
        if let Some(running) = slot.as_ref() {
            if running.root == root && !matches!(*running.shared.life.lock(), Life::Stopped(_)) {
                return Ok(());
            }
        }
        let mut retiring = self.retiring.lock();
        if let Some(old) = slot.take() {
            end(&old.shared, "Stopped.");
            retiring.push(old.shared);
        }
        retiring.retain(|shared| *shared.group.lock() != 0);
        if !retiring.is_empty() {
            return Err("The last watch is still stopping. Try again in a moment.".into());
        }
        drop(retiring);
        let shared = Arc::new(Shared::default());
        *slot = Some(Running {
            root: root.clone(),
            command: command_line(&program, &repository),
            shared: Arc::clone(&shared),
        });
        let timing = self.timing.unwrap_or((RESTART_FIRST, CHECK_EVERY));
        let git = git.clone();
        let kept = Arc::clone(&shared);
        let started = std::thread::Builder::new()
            .name("proofmesh-watch".into())
            .spawn(move || keep(&kept, &program, &repository, &root, &git, timing));
        if let Err(e) = started {
            let why = format!("Tervin could not start a thread for it ({e}).");
            end(&shared, &why);
            return Err(why);
        }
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
        let root = canonical(root);
        let mut slot = self.slot.lock();
        if slot.as_ref().is_some_and(|r| r.root != root) {
            if let Some(old) = slot.take() {
                end(&old.shared, "Stopped because the project closed.");
                self.retiring.lock().push(old.shared);
            }
        }
    }

    /// End every watch, for the way out: asked to stop, so Proofmesh ends the adapters it
    /// started, and killed with its group only if it has not ended within [`GRACE`].
    pub fn stop_all(&self) {
        let mut all: Vec<Arc<Shared>> = self.retiring.lock().clone();
        all.extend(self.slot.lock().as_ref().map(|r| Arc::clone(&r.shared)));
        for shared in &all {
            end(shared, "Stopped because Tervin quit.");
        }
        let deadline = Instant::now() + GRACE;
        while Instant::now() < deadline && all.iter().any(|s| *s.group.lock() != 0) {
            std::thread::sleep(Duration::from_millis(50));
        }
        for shared in &all {
            signal(shared, libc::SIGKILL);
        }
    }
}

/// Whether Tervin may run a watch of `repository` at `root` now, and why not.
fn check(program: &Program, root: &Path, repository: &str, git: &GitService) -> Result<(), String> {
    let (now, trusted) = program
        .registration(root, tokio::time::Instant::now() + LONGEST_CALL)
        .map_err(|e| format!("Stopped: {e}"))?;
    if now != repository {
        return Err("Proofmesh's registration of this project changed, so Tervin did not keep watching it. Start it again to watch the project as Proofmesh knows it now.".into());
    }
    if trusted {
        return Err("A person trusted Proofmesh to evaluate this repository's build (proofmesh repo trust), so its index runs the build and may restore packages over the network. Tervin keeps a watch only for an untrusted repository; revoke it with proofmesh repo untrust to keep the snapshot fresh here.".into());
    }
    let named = git.repository_diff_programs(root).map_err(|_| {
        "git could not read this repository's configuration, so Tervin did not run Proofmesh's watch."
            .to_string()
    })?;
    if named.is_empty() {
        return Ok(());
    }
    Err(tidy(&format!(
        "This repository's own configuration names a diff program ({}), and Proofmesh could run it while it indexes. Remove the setting to keep its snapshot fresh.",
        named.join(", ")
    )))
}

fn end(shared: &Shared, why: &str) {
    shared.stop.store(true, Ordering::SeqCst);
    {
        let mut life = shared.life.lock();
        if !matches!(*life, Life::Stopped(_)) {
            *life = Life::Stopped(why.to_string());
        }
    }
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
    let group = shared.group.lock();
    if *group > 0 {
        // SAFETY: kill(2) of the group whose leader this module spawned and, while the lock is
        // held, has not reaped, so the id is still that group's.
        unsafe { libc::kill(-*group, signal) };
    }
}

/// The restart loop: start it, wait for it, and start it again after a wait that doubles, until
/// it is stopped or has failed too often.
fn keep(
    shared: &Arc<Shared>,
    program: &Program,
    repository: &str,
    root: &Path,
    git: &GitService,
    (first, every): (Duration, Duration),
) {
    let mut exits: VecDeque<Instant> = VecDeque::new();
    let mut wait = first;
    while !shared.stop.load(Ordering::SeqCst) {
        if let Err(why) = check(program, root, repository, git) {
            end(shared, &why);
            return;
        }
        let started = Instant::now();
        run_once(
            shared,
            program,
            repository,
            &|| check(program, root, repository, git),
            every,
        );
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
            end(
                shared,
                "Stopped: it exited five times in ten minutes, so Tervin stopped restarting it.",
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

/// Whether the child `pid` has exited, without reaping it: until it is reaped, its group id
/// cannot be given to another process.
fn exited(pid: i32) -> bool {
    // SAFETY: siginfo_t is plain data, and waitid writes only into it.
    let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
    let answered = unsafe {
        libc::waitid(
            libc::P_PID,
            pid as libc::id_t,
            &mut info,
            libc::WEXITED | libc::WNOHANG | libc::WNOWAIT,
        )
    };
    #[cfg(target_os = "macos")]
    let found = info.si_pid;
    #[cfg(not(target_os = "macos"))]
    // SAFETY: waitid filled it for a child event, or left it zeroed.
    let found = unsafe { info.si_pid() };
    answered != 0 || found != 0
}

/// One run of `proofmesh watch`, in a process group of its own, until it exits, is stopped, or
/// `allowed` says it may run no longer.
fn run_once(
    shared: &Arc<Shared>,
    program: &Program,
    repository: &str,
    allowed: &dyn Fn() -> Result<(), String>,
    every: Duration,
) {
    let mut command = program.command();
    command
        .args(["watch", repository])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    let run = shared.run.fetch_add(1, Ordering::SeqCst) + 1;
    *shared.last.lock() = None;
    let mut child = {
        // A stop that came first spawns nothing; one that comes after finds the group.
        let mut group = shared.group.lock();
        if shared.stop.load(Ordering::SeqCst) {
            return;
        }
        match command.spawn() {
            Ok(child) => {
                *group = child.id() as i32;
                child
            }
            Err(e) => {
                *shared.last.lock() = Some(format!("Tervin could not start it ({e})."));
                return;
            }
        }
    };
    set(shared, Life::Running);
    let pipes = [
        child
            .stdout
            .take()
            .map(|o| Box::new(o) as Box<dyn Read + Send>),
        child
            .stderr
            .take()
            .map(|e| Box::new(e) as Box<dyn Read + Send>),
    ];
    for pipe in pipes.into_iter().flatten() {
        let mine = Arc::clone(shared);
        let reading = std::thread::Builder::new()
            .name("proofmesh-watch-output".into())
            .spawn(move || read_lines(pipe, &mine, run));
        // Unread, its pipe fills and it stalls; better stopped and said.
        if reading.is_err() {
            end(
                shared,
                "Stopped: Tervin could not start a thread to read what it prints.",
            );
        }
    }
    let pid = child.id() as i32;
    let mut stopping: Option<Instant> = None;
    let mut checked = Instant::now();
    while !exited(pid) {
        if shared.stop.load(Ordering::SeqCst) {
            let since = *stopping.get_or_insert_with(Instant::now);
            if since.elapsed() > GRACE {
                signal(shared, libc::SIGKILL);
            }
        } else if checked.elapsed() > every {
            checked = Instant::now();
            if let Err(why) = allowed() {
                end(shared, &why);
            }
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    // What its indexes started in its group goes with it, then it is reaped, under one lock.
    let mut group = shared.group.lock();
    if *group > 0 {
        // SAFETY: the leader has exited and is not reaped, so the id is still this group's.
        unsafe { libc::kill(-*group, libc::SIGKILL) };
    }
    *group = 0;
    let _ = child.wait();
}

/// Its output, a line at a time, kept as the last line while `run` is the current run. Not
/// joined: it ends at the end of its pipe, which something outside the group may still hold.
fn read_lines(pipe: Box<dyn Read + Send>, shared: &Shared, run: u64) {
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
                let text = tidy(&String::from_utf8_lossy(&line));
                if !text.is_empty() && shared.run.load(Ordering::SeqCst) == run {
                    *shared.last.lock() = Some(text);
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
  if [ -f detach ]; then
    # As Proofmesh starts an adapter: a group of its own, ended by its own SIGTERM handler.
    perl -e 'setpgrp(0, 0); exec "sleep", "30"' &
    echo $! > adapter
    trap 'kill -9 "$(cat adapter)"; exit 143' TERM
  fi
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
    fn staleness_is_one_line_from_proofmeshs_status_naming_its_snapshot() {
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
            (
                "current",
                "Proofmesh: this project's snapshot snap_1 at 0123456 is current.".into()
            )
        );
        assert_eq!(
            describe(&status, Some(1)),
            (
                "behind",
                "Proofmesh: this project's snapshot snap_1 at 0123456 is 1 commit behind.".into()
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
                "Proofmesh: this project's snapshot snap_1 at 0123456 is behind: 3 files differ."
                    .into()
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
            ("failed", "Proofmesh: last index failed: adapter died. Answers come from this project's snapshot snap_1, which is behind.".into())
        );
        // Review round 1, P2-13: a failure before a snapshot that matches the tree is past.
        let since = Status {
            current: true,
            ..failed
        };
        assert_eq!(describe(&since, None).0, "current");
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
                "Proofmesh: this project's snapshot snap_1 at {} is 1 commit behind.",
                &indexed[..7]
            )
        );
        assert_eq!(read.project, f.project.display().to_string());
        assert!(!read.watch.running);
        assert!(read
            .watch
            .command
            .unwrap()
            .ends_with("proofmesh watch repo_a"));
        assert_eq!(f.read("pids"), "", "reading started a watch");
        status(true);
        let read = freshness(&f.proofmesh, &watch, &f.git, &f.project);
        assert_eq!(read.state, "current");
    }

    #[test]
    fn a_started_watch_is_shown_and_stopping_it_ends_its_process_group() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        assert!(!f.row(&watch).running);
        watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap();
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
        let watch = Watch::quick(Duration::from_secs(2), Duration::from_secs(30));
        watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap();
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
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap();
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
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        let refused = watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap_err();
        assert!(refused.contains("diff.conv.textconv"), "{refused}");
        assert_eq!(f.read("pids"), "", "Proofmesh's watch was started");
        assert!(!f.row(&watch).running);
    }

    #[test]
    fn a_project_proofmesh_does_not_know_starts_nothing() {
        let f = fixture();
        std::fs::write(f.dir.path().join("repos"), "").unwrap();
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        assert!(watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .is_err());
        assert_eq!(f.read("pids"), "");
    }

    #[test]
    fn closing_the_project_stops_its_watch() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap();
        until("the watch", || !f.pids("kids").is_empty());
        watch.keep_only(&f.project);
        assert!(f.row(&watch).running, "the same project closed nothing");
        watch.keep_only(f.dir.path());
        let (leader, child) = (f.pids("pids")[0], f.pids("kids")[0]);
        until("the group to end", || !alive(leader) && !alive(child));
        // Its row is gone with it: the project now open has none.
        assert!(!f.row(&watch).running);
    }

    /// Review round 1, P1-1: Proofmesh starts adapters in groups of their own and ends them on
    /// SIGTERM, so quitting asks first and kills only what did not end.
    #[test]
    fn quitting_lets_proofmesh_end_the_adapters_it_started_outside_its_group() {
        let f = fixture();
        std::fs::write(f.dir.path().join("detach"), "").unwrap();
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_secs(30));
        watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap();
        until("the adapter", || {
            !f.read("adapter").trim().is_empty() && !f.pids("kids").is_empty()
        });
        let adapter: i32 = f.read("adapter").trim().parse().unwrap();
        watch.stop_all();
        until("the adapter to end", || !alive(adapter));
        assert!(!alive(f.pids("pids")[0]));
    }

    /// Review round 1, P1-2 and P1-5: a repository trusted for build evaluation could fetch
    /// packages while it indexes, and a moved registration names another checkout.
    #[test]
    fn a_trusted_or_moved_registration_is_refused_before_and_while_it_runs() {
        let f = fixture();
        let listed = |id: &str, suffix: &str| {
            std::fs::write(
                f.dir.path().join("repos"),
                format!("{id}  p  {}{suffix}\n", f.project.display()),
            )
            .unwrap()
        };
        let start =
            |watch: &Watch| watch.start(&f.proofmesh, &f.git, &f.project, || f.project.clone());
        listed("repo_a", "  trusted: build evaluation");
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        let refused = start(&watch).unwrap_err();
        assert!(refused.contains("proofmesh repo untrust"), "{refused}");
        assert_eq!(f.read("pids"), "");

        listed("repo_a", "");
        start(&watch).unwrap();
        until("the watch", || !f.pids("kids").is_empty());
        listed("repo_a", "  trusted: build evaluation");
        until("it to stop", || !f.row(&watch).running);
        assert!(f.row(&watch).note.contains("proofmesh repo untrust"));
        until("its group to end", || !alive(f.pids("pids")[0]));

        listed("repo_a", "");
        start(&watch).unwrap();
        until("a second watch", || f.pids("kids").len() == 2);
        listed("repo_b", "");
        until("it to stop", || !f.row(&watch).running);
        assert!(f
            .row(&watch)
            .note
            .contains("registration of this project changed"));
        until("its group to end", || !alive(f.pids("pids")[1]));
        assert_eq!(f.pids("pids").len(), 2, "it was started again");
    }

    /// Review round 1, P2-10: `diff.external` is a diff program too.
    #[test]
    fn diff_external_is_refused_like_a_driver() {
        let f = fixture();
        let set = std::process::Command::new("git")
            .args(["config", "--local", "diff.external", "./ext.sh"])
            .current_dir(&f.project)
            .status()
            .unwrap();
        assert!(set.success());
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        let refused = watch
            .start(&f.proofmesh, &f.git, &f.project, || f.project.clone())
            .unwrap_err();
        assert!(refused.contains("diff.external"), "{refused}");
        assert_eq!(f.read("pids"), "");
    }

    /// Review round 1, P1-4: a press whose project closed while it was checked starts nothing.
    #[test]
    fn a_start_for_a_project_closed_meanwhile_starts_nothing() {
        let f = fixture();
        let watch = Watch::quick(Duration::from_millis(10), Duration::from_millis(100));
        let refused = watch
            .start(&f.proofmesh, &f.git, &f.project, || {
                f.dir.path().to_path_buf()
            })
            .unwrap_err();
        assert!(refused.contains("project changed"), "{refused}");
        assert_eq!(f.read("pids"), "");
        assert!(!f.row(&watch).running);
    }
}
