//! Container records against SQLite, real Git worktrees and real processes (spec 008, A1
//! parts 3 and 7 to 9). The docker the reaper removes through is a stand-in script that
//! answers like one, except where a test says it needs the real one and returns early
//! without it. The decoy and the clients are real processes, read through the kernel.

#[path = "support/shown.rs"]
mod shown;
use shown::shown;

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

use agent_runtime::isolation::{self, ClientIdentity, ContainerRecord, KernelRead, Outcome};
use agent_runtime::runtime::{AgentRuntime, AgentSession, LaunchConfig};
use parking_lot::RwLock;
use tervin_app::containers::{self, Reaper};
use tervin_app::work::{self, TaskDraft, VerdictHost};
use tervin_core::{ThreadId, Verdict};
use tervin_work::{LaneOutcome, Store, Task, TaskStatus};

fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(root)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim().into()
}

struct Fixture {
    dir: tempfile::TempDir,
    board: Arc<Store>,
    git: git_service::GitService,
    threads: RwLock<std::collections::HashMap<ThreadId, tervin_app::state::ThreadRuntime>>,
    worktrees: RwLock<std::collections::HashMap<ThreadId, tervin_app::state::ThreadWorktree>>,
    serial: tokio::sync::Mutex<()>,
    /// The reaper the host's Stop and verdicts hand to, as `AppState.containers` is.
    containers: Reaper,
}

const PORT: u16 = 50123;

impl Fixture {
    fn new() -> Option<Self> {
        if !git_service::GitService::new().is_available() {
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("project");
        std::fs::create_dir(&root).unwrap();
        git(&root, &["init", "-b", "main"]);
        git(&root, &["config", "user.name", "Fixture"]);
        git(&root, &["config", "user.email", "fixture@localhost"]);
        git(&root, &["config", "commit.gpgsign", "false"]);
        std::fs::write(root.join("source"), "base\n").unwrap();
        git(&root, &["add", "source"]);
        git(&root, &["commit", "-m", "base"]);
        let board = Arc::new(Store::open(&dir.path().join("board.sqlite3")).unwrap());
        let containers = Reaper::new(
            dir.path().join("records"),
            board.clone(),
            git_service::GitService::new(),
        );
        Some(Self {
            board,
            dir,
            git: git_service::GitService::new(),
            threads: RwLock::default(),
            worktrees: RwLock::default(),
            serial: tokio::sync::Mutex::new(()),
            containers,
        })
    }
    fn root(&self) -> PathBuf {
        self.dir.path().join("project").canonicalize().unwrap()
    }
    fn records(&self) -> PathBuf {
        self.dir.path().join("records")
    }
    fn host(&self) -> VerdictHost<'_> {
        VerdictHost {
            board: self.board.clone(),
            git: self.git.clone(),
            root: self.root(),
            threads: &self.threads,
            worktrees: &self.worktrees,
            serial: &self.serial,
            containers: &self.containers,
            orbit: self.dir.path().join("orbit"),
        }
    }
    fn reaper(&self) -> Reaper {
        Reaper::new(self.records(), self.board.clone(), self.git.clone())
    }
    /// A launched Task in Review: a thread's claim, a worktree with a committed change, a
    /// branch and an allocated port, as a launch leaves them.
    fn launched(&self) -> Task {
        self.launched_with(true)
    }
    /// As [`launched`], with the agent's commit or without it: a failed launch made none.
    ///
    /// [`launched`]: Fixture::launched
    fn launched_with(&self, committed: bool) -> Task {
        let mut task = work::create_task(
            &self.board,
            self.root().to_str().unwrap(),
            &TaskDraft {
                spec_id: None,
                title: "Change the source".into(),
                body: "not a prompt".into(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        let thread = ThreadId::new();
        let path = self.dir.path().join(thread.as_str());
        let branch = format!("task/{}", task.key.to_lowercase());
        self.git
            .add_worktree_from(&self.root(), &path, &branch, "HEAD")
            .unwrap();
        if committed {
            std::fs::write(path.join("source"), "agent change\n").unwrap();
            git(&path, &["add", "source"]);
            git(&path, &["commit", "-m", "agent change"]);
        }
        task.thread_id = Some(thread);
        task.branch = Some(branch);
        task.worktree = Some(path.canonicalize().unwrap().display().to_string());
        task.port = Some(PORT);
        self.board.update_task(&task).unwrap();
        for status in [TaskStatus::InProgress, TaskStatus::InReview] {
            work::move_task(
                &self.board,
                self.root().to_str().unwrap(),
                &task.id,
                status,
                None,
            )
            .unwrap();
        }
        self.board.task(&task.id).unwrap().unwrap()
    }
    fn now(&self, task: &Task) -> Task {
        self.board.task(&task.id).unwrap().unwrap()
    }
    /// A stand-in docker that answers as daemon `daemon-a`, or not at all while `down`
    /// exists beside it, and logs every call. `--host <socket> run <program> ...` starts the
    /// program in its own place, standing for a container's agent; it is not a container.
    fn docker(&self) -> PathBuf {
        let path = self.dir.path().join("docker");
        let down = self.dir.path().join("down");
        let log = self.dir.path().join("docker.log");
        std::fs::write(
            &path,
            format!(
                "#!/bin/sh\necho \"$*\" >> '{log}'\n[ \"$3\" = run ] && shift 3 && exec \"$@\"\n[ -e '{down}' ] && exit 1\ncase \"$*\" in *info*) echo '{{\"ServerVersion\":\"1\",\"ID\":\"daemon-a\"}}' ;; esac\n",
                log = log.display(),
                down = down.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }
    fn docker_down(&self, down: bool) {
        let flag = self.dir.path().join("down");
        if down {
            std::fs::write(flag, "").unwrap();
        } else {
            let _ = std::fs::remove_file(flag);
        }
    }
    fn record(
        &self,
        task: &Task,
        outcome: Option<Outcome>,
        client: Option<ClientIdentity>,
    ) -> (PathBuf, ContainerRecord) {
        let thread = task.thread_id.clone().unwrap();
        let record = ContainerRecord {
            container: format!("tervin-launch-{}", thread.as_str()),
            docker: self.docker(),
            socket: "unix:///tmp/tervin-test-a.sock".into(),
            daemon_id: "daemon-a".into(),
            task: task.id.as_str().into(),
            thread: thread.as_str().into(),
            worktree: PathBuf::from(task.worktree.clone().unwrap()),
            branch: task.branch.clone().unwrap(),
            port: Some(PORT),
            owner_pid: dead_pid(),
            written_at: tervin_core::now(),
            outcome,
            error_code: None,
            cleaned_at: None,
            client,
            handed_from: None,
        };
        let path = isolation::record_path(&self.records(), task.id.as_str(), thread.as_str());
        isolation::write_record(&path, &record).unwrap();
        (path, record)
    }
}

/// The pid of a process that has exited and been reaped.
fn dead_pid() -> u32 {
    let mut child = Command::new("/usr/bin/true").spawn().unwrap();
    let pid = child.id();
    child.wait().unwrap();
    pid
}

fn kernel(pid: u32) -> ClientIdentity {
    match isolation::read_process(pid) {
        KernelRead::Running(identity) => identity,
        other => panic!("process {pid} could not be read: {other:?}"),
    }
}

async fn verdict(f: &Fixture, task: &Task, verdict: Verdict) -> Result<Task, String> {
    let note = (verdict != Verdict::Approve).then_some("a note");
    let drawn = shown(&f.host(), &task.id);
    work::give_verdict_on(
        f.host(),
        &task.id,
        None,
        verdict,
        note,
        None,
        drawn.as_ref(),
    )
    .await
    .map_err(|e| e.message)
}

/// Every release path, each refused, and nothing on the board or on disk moved.
async fn every_release_refuses(f: &Fixture, task: &Task) -> String {
    let mut said = String::new();
    for v in [Verdict::Approve, Verdict::Reject, Verdict::SendBack] {
        let refused = verdict(f, task, v)
            .await
            .expect_err("a verdict was recorded");
        said = refused.clone();
        let now = f.now(task);
        assert_eq!(now.status, TaskStatus::InReview, "{v:?}: {refused}");
        assert_eq!(now.thread_id, task.thread_id, "{v:?} released the claim");
    }
    let deleted = work::delete_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        &Default::default(),
        &f.records(),
    );
    assert!(deleted.is_err(), "the Task was deleted");
    assert!(
        containers::worktree_quarantine(&f.records(), Path::new(task.worktree.as_ref().unwrap()))
            .is_err(),
        "the checkout could be retired"
    );
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
    said
}

#[tokio::test(flavor = "multi_thread")]
async fn the_release_paths_refuse_while_a_container_for_that_thread_is_unconfirmed() {
    // The callers, from `git grep` of the primitives: `give_verdict` (Approve, Reject, and
    // Send back when it releases, whose stops are `work.rs` 1385, 1447 and 1465), Approve's
    // `cleanup_approved`, `delete_task`, `remove_thread_worktree` (four callers, all through
    // its own first check, `worktree_quarantine`), and `release_task_launch` (the failed
    // launch, which removes its own record first, and the reaper's retirement).
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    f.record(&task, None, None);
    let said = every_release_refuses(&f, &task).await;
    assert!(said.contains("has not been confirmed removed"), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_recorded_task_is_quarantined_after_a_restart_onto_another_socket() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    // Socket A, recorded, does not answer; whatever the default is now is never asked.
    let (path, _) = f.record(
        &task,
        Some(Outcome::Launched),
        Some(kernel(std::process::id())),
    );
    let mut gone = kernel(std::process::id());
    gone.pid = dead_pid();
    let mut record = isolation::read_record(&path).unwrap();
    record.client = Some(gone);
    f.docker_down(true);
    isolation::write_record(&path, &record).unwrap();
    f.reaper().pass();
    assert!(
        path.exists(),
        "a cleanup nobody confirmed removed the record"
    );
    let said = every_release_refuses(&f, &task).await;
    assert!(said.contains("unix:///tmp/tervin-test-a.sock"), "{said}");
    let log = std::fs::read_to_string(f.dir.path().join("docker.log")).unwrap();
    assert!(
        log.lines()
            .all(|l| l.starts_with("--host unix:///tmp/tervin-test-a.sock")),
        "{log}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unreadable_record_quarantines_its_task_and_a_stray_file_quarantines_every_claimed_task()
{
    let Some(f) = Fixture::new() else { return };
    let records = f.records();
    std::fs::create_dir_all(&records).unwrap();
    type Spoil = Box<dyn Fn(&Path, &Task)>;
    let unreadable: [(&str, Spoil); 4] = [
        (
            "malformed",
            Box::new(|p, _| std::fs::write(p, "container = ").unwrap()),
        ),
        (
            "closed",
            Box::new(|p, _| {
                std::fs::write(p, "x").unwrap();
                std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o000)).unwrap();
            }),
        ),
        (
            "large",
            Box::new(|p, _| std::fs::write(p, "#".repeat(9 * 1024)).unwrap()),
        ),
        (
            "another task",
            Box::new(|p, _| {
                let mut record = isolation::read_record(p).unwrap();
                record.task = "task_someone_else".into();
                isolation::write_record(p, &record).unwrap();
            }),
        ),
    ];
    for (what, spoil) in unreadable {
        let task = f.launched();
        let (path, _) = f.record(&task, None, None);
        spoil(&path, &task);
        let refused = containers::quarantine(&records, &task.id, true).expect_err(what);
        assert!(
            refused.message.contains("could not be read"),
            "{what}: {}",
            refused.message
        );
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        std::fs::remove_file(&path).unwrap();
    }
    std::fs::write(records.join("notes.txt"), "mine").unwrap();
    let claimed = f.launched();
    let refused = containers::quarantine(&records, &claimed.id, true).expect_err("a stray file");
    assert!(refused.message.contains("notes.txt"), "{}", refused.message);
    // A Task holding no launch claim has nothing a container could be writing.
    assert!(containers::quarantine(&records, &claimed.id, false).is_ok());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_record_another_live_build_owns_is_quarantined_and_left_alone() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let (path, _) = f.record(&task, Some(Outcome::Failed), None);
    let mut record = isolation::read_record(&path).unwrap();
    // SAFETY: `getppid` takes nothing and cannot fail.
    record.owner_pid = unsafe { libc::getppid() } as u32;
    isolation::write_record(&path, &record).unwrap();
    let before = std::fs::read(&path).unwrap();
    f.reaper().pass();
    assert_eq!(
        std::fs::read(&path).unwrap(),
        before,
        "another build's record was touched"
    );
    assert!(
        !f.dir.path().join("docker.log").exists(),
        "its container was asked about"
    );
    every_release_refuses(&f, &task).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_listing_keeps_the_quarantine_and_says_why() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let mut gone = kernel(std::process::id());
    gone.pid = dead_pid();
    // A socket that does not answer.
    let (path, _) = f.record(&task, Some(Outcome::Launched), Some(gone.clone()));
    f.docker_down(true);
    f.reaper().pass();
    let said = every_release_refuses(&f, &task).await;
    assert!(said.contains("exited with 1"), "{said}");
    // One whose daemon `ID` differs.
    f.docker_down(false);
    let mut record = isolation::read_record(&path).unwrap();
    record.daemon_id = "daemon-b".into();
    isolation::write_record(&path, &record).unwrap();
    f.reaper().pass();
    let said = every_release_refuses(&f, &task).await;
    assert!(said.contains("not the one the launch used"), "{said}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unrelated_process_carrying_the_container_name_is_never_signalled() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let name = format!(
        "tervin-launch-{}",
        task.thread_id.as_ref().unwrap().as_str()
    );
    // The owner's own process, its arguments ending with the container's name. Bash and
    // not `/bin/sh`, which on macOS re-executes bash and so changes its path once started.
    let mut decoy = Command::new("/bin/bash")
        .args(["-c", "sleep 300; :", "bash", "--name", &name])
        .spawn()
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(200));
    let seen = kernel(decoy.id());
    let exited = ClientIdentity {
        pid: dead_pid(),
        ..seen.clone()
    };
    let reissued = ClientIdentity {
        start_usec: seen.start_usec.wrapping_add(1),
        ..seen.clone()
    };
    let dockers_path = ClientIdentity {
        path: "/usr/local/bin/docker".into(),
        ..seen.clone()
    };
    for (client, quarantined) in [
        (Some(exited), false),
        (Some(reissued), false),
        (Some(dockers_path), true),
        (None, true),
    ] {
        let (path, _) = f.record(&task, Some(Outcome::Launched), client.clone());
        f.reaper().pass();
        assert_eq!(
            kernel(decoy.id()),
            seen,
            "the decoy was signalled for {client:?}"
        );
        assert_eq!(path.exists(), quarantined, "{client:?}");
        if quarantined {
            let refused = containers::quarantine(&f.records(), &task.id, true).unwrap_err();
            assert!(
                refused.message.contains("Nothing was signalled"),
                "{}",
                refused.message
            );
            std::fs::remove_file(&path).unwrap();
        }
    }
    let _ = decoy.kill();
    let _ = decoy.wait();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_successful_launch_recovered_after_a_crash_keeps_its_checkout_for_its_verdict() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let mut gone = kernel(std::process::id());
    gone.pid = dead_pid();
    let (path, _) = f.record(&task, Some(Outcome::Launched), Some(gone));
    f.reaper().pass();
    assert!(!path.exists(), "a confirmed cleanup kept the record");
    let now = f.now(&task);
    assert_eq!(now.thread_id, task.thread_id);
    assert_eq!(now.port, Some(PORT));
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
    let approved = verdict(&f, &task, Verdict::Approve)
        .await
        .expect("approved");
    assert_eq!(approved.status, TaskStatus::Done);
    assert_eq!(
        std::fs::read_to_string(f.root().join("source")).unwrap(),
        "agent change\n"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_crash_before_the_outcome_was_recorded_keeps_the_checkout_and_claim_and_marks_the_task() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let mut gone = kernel(std::process::id());
    gone.pid = dead_pid();
    let (path, _) = f.record(&task, None, Some(gone));
    // A second record, standing for a dropped launch: owned by this process and handed to
    // its reaper after the client was stopped, with no outcome written.
    let dropped = f.launched();
    let (dropped_path, _) = f.record(&dropped, None, None);
    let mut mine = isolation::read_record(&dropped_path).unwrap();
    mine.owner_pid = std::process::id();
    isolation::write_record(&dropped_path, &mine).unwrap();
    let reaper = f.reaper();
    reaper.hand(dropped.thread_id.as_ref().unwrap());
    for _ in 0..3 {
        reaper.pass();
    }
    for (task, path) in [(&task, &path), (&dropped, &dropped_path)] {
        let record = isolation::read_record(path).unwrap();
        assert!(record.cleaned_at.is_some(), "not marked");
        let now = f.now(task);
        assert_eq!(now.thread_id, task.thread_id, "the claim moved");
        assert_eq!(now.port, Some(PORT));
        assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
        assert!(containers::quarantine(&f.records(), &task.id, true).is_ok());
        let noted = containers::notes()
            .into_iter()
            .find(|(p, _)| p == path)
            .unwrap()
            .1;
        assert!(
            noted.contains("before it recorded whether the launch succeeded"),
            "{noted}"
        );
    }
    work::delete_task(
        &f.board,
        f.root().to_str().unwrap(),
        &task.id,
        &Default::default(),
        &f.records(),
    )
    .expect("a marked Task can be deleted");
    reaper.pass();
    assert!(!path.exists(), "the mark outlived its Task");
}

#[tokio::test(flavor = "multi_thread")]
async fn only_a_record_that_says_the_launch_failed_takes_the_failed_launch_retirement() {
    let Some(f) = Fixture::new() else { return };
    let gone = || {
        let mut gone = kernel(std::process::id());
        gone.pid = dead_pid();
        Some(gone)
    };
    let failed = f.launched_with(false);
    let (failed_path, _) = f.record(&failed, Some(Outcome::Failed), gone());
    let dirty = f.launched_with(false);
    std::fs::write(
        Path::new(dirty.worktree.as_ref().unwrap()).join("untracked"),
        "x",
    )
    .unwrap();
    let (dirty_path, _) = f.record(&dirty, Some(Outcome::Failed), gone());
    let launched = f.launched();
    f.record(&launched, Some(Outcome::Launched), gone());
    let uncertain = f.launched();
    f.record(&uncertain, None, gone());
    f.reaper().pass();

    assert!(!failed_path.exists());
    assert!(!Path::new(failed.worktree.as_ref().unwrap()).exists());
    assert!(git(
        &f.root(),
        &["branch", "--list", failed.branch.as_ref().unwrap()]
    )
    .is_empty());
    let now = f.now(&failed);
    assert_eq!((now.thread_id, now.port), (None, None));

    assert!(!dirty_path.exists());
    assert!(
        Path::new(dirty.worktree.as_ref().unwrap()).exists(),
        "Git's refusal was overridden"
    );
    let noted = containers::notes()
        .into_iter()
        .find(|(p, _)| p == &dirty_path)
        .map(|(_, said)| said)
        .unwrap_or_default();
    assert!(noted.contains("Worktree kept"), "{noted}");

    for kept in [&launched, &uncertain] {
        let now = f.now(kept);
        assert_eq!(now.thread_id, kept.thread_id);
        assert!(Path::new(kept.worktree.as_ref().unwrap()).exists());
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_reaper_finishes_a_failed_launch_once_removal_is_observed() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let (path, _) = f.record(&task, Some(Outcome::Failed), None);
    let mut mine = isolation::read_record(&path).unwrap();
    mine.owner_pid = std::process::id();
    // A handoff's launch: the Task goes back to the Thread it was taken from, checkout and all.
    let maker = tervin_core::work::Holder {
        thread: ThreadId::new(),
        branch: Some("task/made".into()),
        worktree: Some("/w/made".into()),
    };
    mine.handed_from = Some(maker.clone());
    isolation::write_record(&path, &mine).unwrap();
    let reaper = f.reaper();
    reaper.hand(task.thread_id.as_ref().unwrap());
    f.docker_down(true);
    reaper.pass();
    assert!(path.exists());
    assert_eq!(
        f.now(&task).thread_id,
        task.thread_id,
        "released before removal was seen"
    );
    assert!(Path::new(task.worktree.as_ref().unwrap()).exists());
    f.docker_down(false);
    reaper.pass();
    assert!(!path.exists());
    assert!(!Path::new(task.worktree.as_ref().unwrap()).exists());
    let now = f.now(&task);
    assert_eq!(now.port, None);
    assert_eq!(
        (now.thread_id, now.branch, now.worktree),
        (Some(maker.thread), maker.branch, maker.worktree)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_that_outlived_its_tervin_is_stopped_before_the_container_is_removed() {
    let Some(f) = Fixture::new() else { return };
    let located = tervin_core::binaries::locate("docker");
    let probe = isolation::probe_with(
        located,
        &|name| std::env::var_os(name),
        Some("alpine:3.20.3"),
        None,
        std::time::Instant::now() + isolation::READ_DEADLINE,
    );
    let (Some(docker), Some(image)) = (probe.pinned(), probe.image.clone()) else {
        eprintln!(
            "skipped: docker or a local alpine:3.20.3 is absent ({:?})",
            probe.destination_unmet
        );
        return;
    };
    let task = f.launched();
    let name = format!(
        "tervin-launch-{}",
        task.thread_id.as_ref().unwrap().as_str()
    );
    // A docker client started outside this process's tree, as a crashed Tervin's is: the
    // shell that starts it exits at once, so launchd becomes its parent.
    let pidfile = f.dir.path().join("client.pid");
    let started = Command::new("/bin/sh")
        .arg("-c")
        .arg(format!(
            "'{docker}' --host '{socket}' run --rm -i --name {name} --entrypoint sleep {image} 300 </dev/null >/dev/null 2>&1 & echo $! > '{pidfile}'",
            docker = docker.path.display(),
            socket = docker.destination.socket,
            image = image.digest,
            pidfile = pidfile.display()
        ))
        .status()
        .unwrap();
    assert!(started.success());
    std::thread::sleep(std::time::Duration::from_secs(3));
    let pid: u32 = std::fs::read_to_string(&pidfile)
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    let (path, _) = f.record(&task, Some(Outcome::Launched), None);
    let mut record = isolation::read_record(&path).unwrap();
    record.docker = docker.path.clone();
    record.socket = docker.destination.socket.clone();
    record.daemon_id = docker.destination.daemon_id.clone();
    isolation::write_record(&path, &record).unwrap();
    isolation::record_client(&path, pid).unwrap();

    f.reaper().pass();
    assert!(
        matches!(
            isolation::read_process(pid),
            KernelRead::NoSuchProcess | KernelRead::Zombie
        ),
        "the client is still running"
    );
    assert!(!path.exists(), "{:?}", containers::notes());
    let listed = docker
        .command()
        .args([
            "container",
            "ls",
            "-a",
            "--format",
            "{{.Names}}",
            "--filter",
        ])
        .arg(format!("name=^/{name}$"))
        .output()
        .unwrap();
    assert!(String::from_utf8_lossy(&listed.stdout).trim().is_empty());
}

// --------------------------------- a live container session (code review findings 5 and 6)

/// The ACP peer behind the stand-in docker client: it answers the handshake and leaves at
/// end of input, as an agent asked to stop does.
const PEER: &str = r#"import sys, json
for line in sys.stdin:
    r = json.loads(line)
    m = r.get("method")
    if m == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": {}}
    elif m == "session/new":
        result = {"sessionId": "fixture"}
    else:
        result = {}
    if "id" in r:
        print(json.dumps({"jsonrpc": "2.0", "id": r["id"], "result": result}), flush=True)
"#;

/// The interpreter's own path, or `None` without one: the tests below then return early.
fn python() -> Option<PathBuf> {
    let located = tervin_core::binaries::locate("python3")
        .path()
        .map(Path::to_path_buf)?;
    let out = Command::new(located)
        .args(["-c", "import sys; print(sys.executable)"])
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| PathBuf::from(String::from_utf8_lossy(&out.stdout).trim()))
}

/// A live session for `task`'s Thread, launched as a container launch is: its record written
/// first and owned by this process, the ACP adapter's client the stand-in docker, whose `run`
/// starts the peer in place of a container, and the session registered as the window does.
/// The stand-in is not a container, and nothing here is read as one observed.
async fn container_session(
    f: &Fixture,
    task: &Task,
) -> Option<(
    Arc<dyn AgentSession>,
    PathBuf,
    tokio::sync::mpsc::UnboundedReceiver<tervin_core::TervinEvent>,
)> {
    let python = python()?;
    let script = f.dir.path().join("peer.py");
    std::fs::write(&script, PEER).unwrap();
    let thread = task.thread_id.clone().unwrap();
    let (path, mut record) = f.record(task, Some(Outcome::Launched), None);
    record.owner_pid = std::process::id();
    isolation::write_record(&path, &record).unwrap();
    let runtime = agent_runtime::acp::AcpRuntime::custom(
        "fixture",
        "Fixture",
        python.display().to_string(),
        vec![script.display().to_string()],
    );
    let mut config = LaunchConfig::new(thread.clone(), task.worktree.clone().unwrap());
    config.isolation = tervin_core::Isolation::Container;
    config.binary = Some(record.docker.display().to_string());
    config.extra_args = vec![
        "--host".into(),
        record.socket.clone(),
        "run".into(),
        python.display().to_string(),
    ];
    config.container = Some(isolation::ContainerIdentity {
        name: record.container.clone(),
        thread: thread.clone(),
        docker: record.pinned(),
        record: path.clone(),
    });
    let launched = runtime.launch(config).await.unwrap();
    let session: Arc<dyn AgentSession> = launched.session.into();
    f.threads.write().insert(
        thread,
        tervin_app::state::ThreadRuntime {
            session: session.clone(),
            profile_id: "fixture".into(),
            runtime_id: "fixture".into(),
            identity: tervin_core::AgentIdentity::new(
                "fixture",
                "Fixture",
                tervin_core::Tier::Structured,
            ),
            placement: tervin_app::commands::ThreadPlacement::Shared {
                path: PathBuf::from(task.worktree.as_ref().unwrap()),
                reason: "fixture".into(),
            },
            task_hold: None,
        },
    );
    Some((session, path, launched.events))
}

/// Whether the stand-in was asked to remove `task`'s container.
fn removal_asked(f: &Fixture, task: &Task) -> bool {
    let name = format!(
        "rm -f tervin-launch-{}",
        task.thread_id.as_ref().unwrap().as_str()
    );
    std::fs::read_to_string(f.dir.path().join("docker.log"))
        .unwrap_or_default()
        .contains(&name)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_container_session_stopped_with_its_removal_confirmed_can_then_be_approved() {
    // The review's input: Stop a container Task's Thread, docker removing the container,
    // then Approve.
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let Some((session, record, _events)) = container_session(&f, &task).await else {
        return;
    };
    let thread = task.thread_id.clone().unwrap();
    work::stop_before_retirement(f.host(), &thread)
        .await
        .expect("stopped");
    assert!(!session.is_running());
    assert!(removal_asked(&f, &task));
    assert!(
        !record.exists(),
        "the record of a confirmed cleanup was kept"
    );
    let approved = verdict(&f, &task, Verdict::Approve)
        .await
        .expect("approved");
    assert_eq!(approved.status, TaskStatus::Done);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_removal_that_fails_once_is_retried_by_the_reaper_and_recovered_without_a_restart() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let Some((_session, record, _events)) = container_session(&f, &task).await else {
        return;
    };
    let thread = task.thread_id.clone().unwrap();
    f.docker_down(true);
    let refused = work::stop_before_retirement(f.host(), &thread)
        .await
        .expect_err("a stop whose removal failed was reported stopped");
    assert!(
        refused.message.contains("could not be removed"),
        "{}",
        refused.message
    );
    assert!(
        record.exists(),
        "the record of an unconfirmed removal was dropped"
    );
    assert!(
        f.threads.read().contains_key(&thread),
        "A1: the registration is kept"
    );
    let held = verdict(&f, &task, Verdict::Approve)
        .await
        .expect_err("approved over an unconfirmed container");
    assert!(held.contains("could not be"), "{held}");

    // The reaper this process runs retries while docker still does not answer, and then
    // once it does: no restart in between.
    f.containers.pass();
    assert!(record.exists());
    f.docker_down(false);
    f.containers.pass();
    assert!(!record.exists(), "{:?}", containers::notes());
    let approved = verdict(&f, &task, Verdict::Approve)
        .await
        .expect("approved");
    assert_eq!(approved.status, TaskStatus::Done);
}

#[tokio::test(flavor = "multi_thread")]
async fn reject_stops_a_live_container_session_and_confirms_its_cleanup_before_it_is_recorded() {
    // The review's input: a container Task in Review with its session live, then Reject.
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let Some((session, record, _events)) = container_session(&f, &task).await else {
        return;
    };
    let rejected = verdict(&f, &task, Verdict::Reject).await.expect("rejected");
    assert_eq!(rejected.status, TaskStatus::Cancelled);
    assert!(!session.is_running());
    assert!(removal_asked(&f, &task));
    assert!(!record.exists());
    assert!(!f
        .threads
        .read()
        .contains_key(task.thread_id.as_ref().unwrap()));

    // When the cleanup cannot be confirmed, Reject keeps its refusal and records nothing.
    let other = f.launched();
    let (_session, record, _events) = container_session(&f, &other).await.expect("python");
    f.docker_down(true);
    let refused = verdict(&f, &other, Verdict::Reject)
        .await
        .expect_err("a Reject was recorded over an unconfirmed container");
    assert!(refused.contains("no verdict was recorded"), "{refused}");
    assert_eq!(f.now(&other).status, TaskStatus::InReview);
    assert!(record.exists());
    assert!(f.board.verdicts(&other.id).unwrap().is_empty());
}

// ------------------------- a linked records directory (code review round 2, N2)

/// Round 2's N2 input, after a launch: the records directory moved aside and a link to the
/// owner's archive put in its place, the archive holding a regular file with the launch's
/// record name. The file is a copy of the real record, so read through the link it would be
/// taken for this Thread's. Returns the archived file and what it holds.
fn link_the_records_directory(f: &Fixture, record: &Path) -> (PathBuf, String) {
    let archive = f.dir.path().join("owner").join("records-archive");
    std::fs::create_dir_all(&archive).unwrap();
    let kept = archive.join(record.file_name().unwrap());
    let text = std::fs::read_to_string(record).unwrap();
    std::fs::write(&kept, &text).unwrap();
    std::fs::rename(f.records(), f.dir.path().join("records-aside")).unwrap();
    std::os::unix::fs::symlink(&archive, f.records()).unwrap();
    (kept, text)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stop_with_a_linked_records_directory_removes_nothing_through_it_and_says_why() {
    // The review's input: Stop the Thread, docker confirming the container removed.
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let Some((session, record, _events)) = container_session(&f, &task).await else {
        return;
    };
    let thread = task.thread_id.clone().unwrap();
    let (kept, text) = link_the_records_directory(&f, &record);
    let refused = work::stop_before_retirement(f.host(), &thread)
        .await
        .expect_err("a stop that could not remove its record was reported stopped");
    assert!(!session.is_running());
    assert!(removal_asked(&f, &task));
    assert_eq!(
        std::fs::read_to_string(&kept).ok().as_deref(),
        Some(text.as_str()),
        "a file in the owner's archive was removed through the link"
    );
    assert!(
        refused.message.contains("symbolic link"),
        "{}",
        refused.message
    );
    assert!(f.threads.read().contains_key(&thread));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_stop_with_a_linked_records_directory_reads_no_record_through_it_and_hands_nothing_on(
) {
    // The same input with docker's removal failing: the handoff reads the record first.
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let Some((_session, record, _events)) = container_session(&f, &task).await else {
        return;
    };
    let thread = task.thread_id.clone().unwrap();
    let (kept, text) = link_the_records_directory(&f, &record);
    f.docker_down(true);
    let refused = work::stop_before_retirement(f.host(), &thread)
        .await
        .expect_err("a stop whose removal failed was reported stopped");
    assert!(
        refused.message.contains("could not be removed"),
        "{}",
        refused.message
    );
    // Read through the link, the archived copy names this Thread and a client that is gone,
    // so it was handed to the reaper and the stop promised a retry the reaper, which lists no
    // linked directory, never makes.
    assert!(
        !refused.message.contains("retries"),
        "a record was read through the link: {}",
        refused.message
    );
    assert_eq!(std::fs::read_to_string(&kept).unwrap(), text);
    assert!(
        f.threads.read().contains_key(&thread),
        "A1: the registration is kept"
    );
}

// ------------------------------------------------------- An arena's lanes (spec 031 T050)

/// A Task in Review with an open arena of two lanes, each with a real checkout. Lane A's agent
/// started; lane B's launch wrote a container record and nothing more is known of it.
fn arena(f: &Fixture) -> (Task, [Task; 2]) {
    let root = f.root();
    let draft = TaskDraft {
        spec_id: None,
        title: "Compare".into(),
        body: String::new(),
        role_id: None,
        execution_mode: None,
        isolation: None,
    };
    let task = work::create_task(&f.board, root.to_str().unwrap(), &draft)
        .unwrap()
        .task;
    let lanes = ["a", "b"].map(|letter| {
        let thread = ThreadId::new();
        let path = f.dir.path().join(thread.as_str());
        let branch = format!("task/{}-{letter}", task.key.to_lowercase());
        f.git
            .add_worktree_from(&root, &path, &branch, "HEAD")
            .unwrap();
        tervin_work::ArenaLane {
            letter: letter.into(),
            thread_id: thread,
            profile_id: "fixture".into(),
            profile_name: "Fixture".into(),
            runtime_id: "fixture".into(),
            model: None,
            effort: None,
            branch,
            worktree: path.canonicalize().unwrap().display().to_string(),
            port: None,
            prompt_sha256: "0".repeat(64),
            outcome: LaneOutcome::Claimed,
            claimed_at: tervin_core::now(),
            ended_at: None,
            note: None,
        }
    });
    let base = git(&root, &["rev-parse", "HEAD"]);
    f.board
        .reserve_arena(&task, &[], None, None, &base, &lanes, None)
        .unwrap();
    for lane in &lanes {
        f.board
            .allocate_arena_lane_port(&lane.thread_id, 50200..=50299)
            .unwrap();
    }
    f.board
        .finish_arena_lane(
            &lanes[0].thread_id,
            &lanes[0].worktree,
            None,
            tervin_core::Isolation::Container,
        )
        .unwrap();
    work::move_task(
        &f.board,
        root.to_str().unwrap(),
        &task.id,
        TaskStatus::InReview,
        None,
    )
    .unwrap();
    // As `record` reads a launch: the Task with the lane's own columns.
    let as_task = lanes.map(|lane| Task {
        thread_id: Some(lane.thread_id),
        branch: Some(lane.branch),
        worktree: Some(lane.worktree),
        ..task.clone()
    });
    (f.now(&task), as_task)
}

fn outcomes(f: &Fixture, task: &Task) -> Vec<LaneOutcome> {
    let arena = f.board.arena(&task.id).unwrap().unwrap();
    arena.lanes.iter().map(|lane| lane.outcome).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_whose_container_is_unconfirmed_cannot_be_picked_and_holds_every_verdict() {
    let Some(f) = Fixture::new() else { return };
    let (task, [a, b]) = arena(&f);
    assert_eq!(task.isolation, tervin_core::Isolation::Container);
    f.record(&b, Some(Outcome::Failed), None);
    let refused = work::arena::pick_lane(f.host(), &task.id, "b")
        .await
        .unwrap_err();
    assert_eq!(refused.code, "container_unconfirmed", "{refused:?}");
    assert!(verdict(&f, &task, Verdict::Reject).await.is_err());

    // Lane A is picked and its agent can still take a prompt: a Send back reads no container of
    // the Task's own, and the arena it closes has this one.
    work::arena::pick_lane(f.host(), &task.id, "a")
        .await
        .unwrap();
    let Some((session, record, _events)) = container_session(&f, &a).await else {
        return;
    };
    let lane_b = b.thread_id.as_ref().unwrap().as_str();
    let tip = git(&f.root(), &["rev-parse", a.branch.as_ref().unwrap()]);
    for (v, head) in [
        (Verdict::SendBack, None),
        (Verdict::Approve, Some(tip.as_str())),
    ] {
        let drawn = shown(&f.host(), &task.id);
        let note = head.is_none().then_some("a note");
        let said = work::give_verdict_on(f.host(), &task.id, None, v, note, head, drawn.as_ref())
            .await
            .unwrap_err()
            .message;
        assert!(said.contains(lane_b), "{v:?}: {said}");
        assert_eq!(f.now(&task).status, TaskStatus::InReview);
    }
    session.shutdown_and_wait().await.unwrap();
    std::fs::remove_file(record).unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_reaper_ends_a_failed_lane_on_its_own_row_and_leaves_the_tasks_claim_alone() {
    let Some(f) = Fixture::new() else { return };
    let (task, [a, b]) = arena(&f);
    let (path, _) = f.record(&b, Some(Outcome::Failed), None);
    let mut mine = isolation::read_record(&path).unwrap();
    mine.owner_pid = std::process::id();
    isolation::write_record(&path, &mine).unwrap();
    work::arena::pick_lane(f.host(), &task.id, "a")
        .await
        .unwrap();
    let reaper = f.reaper();
    reaper.hand(b.thread_id.as_ref().unwrap());
    f.docker_down(true);
    reaper.pass();
    assert_eq!(
        outcomes(&f, &task),
        [LaneOutcome::Running, LaneOutcome::Claimed],
        "ended before its container was seen gone"
    );
    f.docker_down(false);
    // Work the failed launch left behind: git keeps the checkout, and the lane says so.
    std::fs::write(
        Path::new(b.worktree.as_ref().unwrap()).join("untracked"),
        "x",
    )
    .unwrap();
    reaper.pass();
    assert!(!path.exists());
    assert_eq!(
        outcomes(&f, &task),
        [LaneOutcome::Running, LaneOutcome::Failed]
    );
    assert!(Path::new(b.worktree.as_ref().unwrap()).exists());
    let lanes = f.board.arena(&task.id).unwrap().unwrap().lanes;
    let said = lanes[1].note.as_deref().unwrap();
    assert!(
        said.contains("confirmed removed") && said.contains("Worktree kept"),
        "{said}"
    );
    let now = f.now(&task);
    assert_eq!((now.thread_id, now.branch), (a.thread_id, a.branch));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_lane_that_may_have_started_keeps_its_mark_until_its_arena_is_decided() {
    let Some(f) = Fixture::new() else { return };
    let (task, [a, b]) = arena(&f);
    let mut gone = kernel(std::process::id());
    gone.pid = dead_pid();
    let (path, _) = f.record(&b, None, Some(gone.clone()));
    // And one whose row says running, from a Tervin that ended with it.
    let (ran, _) = f.record(&a, None, Some(gone));
    let reaper = f.reaper();
    for _ in 0..3 {
        reaper.pass();
    }
    assert!(
        path.exists() && ran.exists(),
        "a mark went while its lane was claimed"
    );
    assert_eq!(outcomes(&f, &task)[1], LaneOutcome::Claimed);
    assert!(Path::new(b.worktree.as_ref().unwrap()).exists());
    verdict(&f, &task, Verdict::Reject).await.unwrap();
    reaper.pass();
    assert!(!path.exists() && !ran.exists(), "a mark outlived its arena");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_first_turn_whose_container_was_not_seen_to_go_still_refuses_a_stop() {
    let Some(f) = Fixture::new() else { return };
    let task = f.launched();
    let (path, record) = f.record(&task, Some(Outcome::Launched), None);
    f.docker_down(true);
    // Its path holds a tab, which a record refuses, so the turn fails after its client started.
    let client = f.dir.path().join("client\there");
    std::fs::copy(std::env::current_exe().unwrap(), &client).unwrap();
    let thread = task.thread_id.clone().unwrap();
    let mut config = LaunchConfig::new(thread.clone(), task.worktree.clone().unwrap());
    config.binary = Some(client.display().to_string());
    config.permission_mode = Some("exec".into());
    config.container = Some(isolation::ContainerIdentity {
        name: record.container.clone(),
        thread,
        docker: record.pinned(),
        record: path,
    });
    // As a handoff starts: the first prompt comes once the Thread is registered.
    let launched = agent_runtime::codex::CodexRuntime::new()
        .launch(config)
        .await
        .unwrap();
    let sent = launched.session.send_input("go".into(), Vec::new()).await;
    let Err(refused) = sent else {
        panic!("the turn ran");
    };
    assert!(
        refused.to_string().contains("could not be recorded"),
        "{refused}"
    );
    let stopped = launched.session.shutdown_and_wait().await;
    assert!(stopped.is_err(), "a Stop said the container is gone");
}
