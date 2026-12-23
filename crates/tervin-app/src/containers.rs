//! Container launches' records, and what may be released while one is open (spec 008,
//! A1 parts 3 and 6 to 9).
//!
//! A record is written before a container launch's docker client is spawned and removed
//! only after its cleanup was confirmed: the client gone and the container confirmed
//! absent on the socket it was started through. Until then nothing that container may
//! still be writing is released, which is the quarantine: no approve, no checkout
//! retirement, no claim release. Once cleanup is confirmed, the record's outcome alone
//! decides what happens to the Task.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use agent_runtime::isolation::{
    self, ClientState, ContainerRecord, KernelRead, Outcome, RecordEntry,
};
use parking_lot::Mutex;
use tervin_core::{TaskId, ThreadId, Timestamp};
use tervin_work::LaneOutcome;

use crate::commands::CommandError;

/// How often the reaper retries a cleanup that was not confirmed. A daemon that would not
/// answer is most often a VM restarting, which takes tens of seconds, and asking more
/// often only adds calls to a daemon that is not answering.
pub const REMOVE_RETRY: Duration = Duration::from_secs(60);

/// What the reaper last found for each record, by path, for the refusal and Settings.
static NOTES: LazyLock<Mutex<HashMap<PathBuf, String>>> = LazyLock::new(Mutex::default);

fn note(path: &Path, said: String) {
    NOTES.lock().insert(path.to_path_buf(), said);
}

/// Every record's last state, as the reaper found it.
pub fn notes() -> Vec<(PathBuf, String)> {
    NOTES
        .lock()
        .iter()
        .map(|(path, said)| (path.clone(), said.clone()))
        .collect()
}

/// What a lane's row says once the container of its failed launch is gone.
const LANE_FAILED: &str = "Its agent did not start, and its container is confirmed removed.";

fn refused(said: String) -> CommandError {
    CommandError::new("container_unconfirmed", said)
}

/// `Err` while a record names `task` and its cleanup is not confirmed, or while the
/// directory holds what Tervin cannot attribute and `task` holds a launch claim. Read at
/// the moment a release runs, so a record another build wrote since is seen. A cleaned
/// record is a mark and refuses nothing.
pub fn quarantine(dir: &Path, task: &TaskId, claimed: bool) -> Result<(), CommandError> {
    held(dir, task, None, claimed)
}

/// [`quarantine`] for one lane of an arena, whose container's record names its Thread. A lane is
/// claimed for as long as it is asked about.
pub fn lane_quarantine(dir: &Path, task: &TaskId, lane: &ThreadId) -> Result<(), CommandError> {
    held(dir, task, Some(lane), true)
}

fn held(
    dir: &Path,
    task: &TaskId,
    lane: Option<&ThreadId>,
    claimed: bool,
) -> Result<(), CommandError> {
    let entries = match isolation::read_records(dir) {
        Ok(entries) => entries,
        Err(why) if claimed => {
            return Err(refused(format!(
                "Tervin cannot read its container records ({why}), so whether a container is \
                 still running for this Task cannot be told. Its worktree, branch and launch \
                 claim are kept."
            )))
        }
        Err(_) => return Ok(()),
    };
    for entry in entries {
        match entry {
            RecordEntry::Record { path, record }
                if record.task == task.as_str()
                    && lane.is_none_or(|lane| record.thread == lane.as_str())
                    && record.cleaned_at.is_none() =>
            {
                let why = NOTES
                    .lock()
                    .get(&path)
                    .cloned()
                    .unwrap_or_else(|| "its cleanup has not been confirmed yet".into());
                return Err(refused(format!(
                    "Container {}, started for this Task through {}, has not been confirmed \
                     removed: {why}. Its worktree, branch and launch claim are kept until it \
                     is; Tervin retries every {} s. The record is {}.",
                    record.container,
                    record.socket,
                    REMOVE_RETRY.as_secs(),
                    path.display()
                )));
            }
            RecordEntry::Unreadable {
                path,
                task: named,
                why,
            } if named == task.as_str() => {
                return Err(refused(format!(
                    "The container record {} for this Task could not be read: {why}. Its \
                     worktree, branch and launch claim are kept until the file is read or \
                     removed by hand.",
                    path.display()
                )));
            }
            RecordEntry::Stray { path } if claimed => {
                return Err(refused(format!(
                    "{} is among Tervin's container records and is not a name Tervin writes, \
                     so whose container it stands for cannot be told. Nothing a launch claimed \
                     is released while it is there.",
                    path.display()
                )));
            }
            _ => {}
        }
    }
    Ok(())
}

/// `Err` while an open record names `worktree`: a checkout a container may still be
/// writing is never retired.
pub fn worktree_quarantine(dir: &Path, worktree: &Path) -> Result<(), String> {
    let Ok(entries) = isolation::read_records(dir) else {
        return Err(format!(
            "Tervin cannot read its container records, so whether a container still has {} \
             mounted cannot be told",
            worktree.display()
        ));
    };
    for entry in entries {
        if let RecordEntry::Record { path, record } = entry {
            if record.cleaned_at.is_none() && record.worktree == worktree {
                return Err(format!(
                    "container {} has not been confirmed removed and may still have {} mounted \
                     (the record is {})",
                    record.container,
                    worktree.display(),
                    path.display()
                ));
            }
        }
    }
    Ok(())
}

/// Remove the record of a launch whose session was just stopped with its cleanup
/// confirmed (`shutdown_and_wait` returned `Ok`). Absent is fine: most launches have none.
pub fn forget(dir: &Path, task: &TaskId, thread: &ThreadId) -> Result<(), CommandError> {
    let path = isolation::record_path(dir, task.as_str(), thread.as_str());
    if !path.exists() {
        return Ok(());
    }
    NOTES.lock().remove(&path);
    isolation::remove_record(&path).map_err(refused)
}

/// Whose a record is: this process's, another live Tervin's, or nobody's any more.
enum Owner {
    Mine,
    Alive(u32),
    Gone,
}

fn owner(record: &ContainerRecord) -> Owner {
    match isolation::read_process(record.owner_pid) {
        // A process started after the record was written reused the pid: the sweep's rule.
        KernelRead::Running(process) => {
            let started =
                Timestamp::from_timestamp(process.start_sec as i64, 0).unwrap_or_default();
            match (
                started <= record.written_at,
                record.owner_pid == std::process::id(),
            ) {
                (true, true) => Owner::Mine,
                (true, false) => Owner::Alive(record.owner_pid),
                (false, _) => Owner::Gone,
            }
        }
        // Cannot tell: left to whoever it is.
        KernelRead::Refused(_) => Owner::Alive(record.owner_pid),
        KernelRead::NoSuchProcess | KernelRead::Zombie => Owner::Gone,
    }
}

/// Owns the cleanup of every container whose removal was not confirmed when its launch or
/// session ended, in this process or in one that is gone (A1 parts 3, 6, 7 and 9).
pub struct Reaper {
    pub dir: PathBuf,
    board: Arc<tervin_work::Store>,
    git: git_service::GitService,
    /// Threads whose client this process has stopped and reaped: their records are this
    /// reaper's to clean, where a live session's are not.
    handed: Mutex<HashSet<String>>,
    /// Threads whose container this reaper confirmed removed after their session could not:
    /// that session's own stop still answers with the removal it saw fail.
    confirmed: Mutex<HashSet<String>>,
}

impl Reaper {
    pub fn new(dir: PathBuf, board: Arc<tervin_work::Store>, git: git_service::GitService) -> Self {
        Self {
            dir,
            board,
            git,
            handed: Mutex::default(),
            confirmed: Mutex::default(),
        }
    }

    /// A launch of this process whose client is stopped and whose container is this
    /// reaper's to confirm: `container_unconfirmed`, or an abandoned launch once finished.
    pub fn hand(&self, thread: &ThreadId) {
        self.handed.lock().insert(thread.as_str().to_string());
    }

    /// A session of this process whose stop did not confirm its container removed. When the
    /// record's docker client is gone by its kernel identity, the record is this reaper's to
    /// retry from now on and `true` is returned; a client still there, or one that cannot be
    /// told, is not handed, because the reaper's removal takes the client as reaped.
    pub fn take_after_failed_stop(&self, task: &TaskId, thread: &ThreadId) -> bool {
        let path = isolation::record_path(&self.dir, task.as_str(), thread.as_str());
        let Ok(record) = isolation::read_record(&path) else {
            return false;
        };
        let pid = record.client.as_ref().map_or(0, |c| c.pid);
        let gone = matches!(
            isolation::classify(record.client.as_ref(), &isolation::read_process(pid)),
            ClientState::Gone
        );
        if record.cleaned_at.is_none() && gone {
            self.hand(thread);
        }
        record.cleaned_at.is_none() && gone
    }

    /// Whether this reaper confirmed `thread`'s container removed after its session could not.
    pub fn confirmed(&self, thread: &ThreadId) -> bool {
        self.confirmed.lock().contains(thread.as_str())
    }

    /// One pass over every record. Blocking: it runs docker and reads the kernel.
    pub fn pass(&self) {
        let Ok(entries) = isolation::read_records(&self.dir) else {
            return;
        };
        for entry in entries {
            let RecordEntry::Record { path, record } = entry else {
                continue;
            };
            if record.cleaned_at.is_some() {
                self.clear_mark(&path, &record);
                continue;
            }
            let client_reaped = match owner(&record) {
                Owner::Alive(pid) => {
                    note(
                        &path,
                        format!("another Tervin, process {pid}, owns it and is cleaning it up"),
                    );
                    continue;
                }
                Owner::Mine if self.handed.lock().contains(&record.thread) => true,
                Owner::Mine => continue,
                Owner::Gone => false,
            };
            match clean(&path, &record, client_reaped) {
                Ok(()) => {
                    if let Err(why) = self.dispose(&path, &record) {
                        note(&path, why);
                    }
                }
                Err(why) => note(&path, why),
            }
        }
    }

    /// After a confirmed cleanup, the record's outcome decides, and nothing else does.
    fn dispose(&self, path: &Path, record: &ContainerRecord) -> Result<(), String> {
        match record.outcome {
            Some(Outcome::Launched) => {
                isolation::remove_record(path)?;
                NOTES.lock().remove(path);
            }
            Some(Outcome::Failed) => {
                // First, while the record still holds the lane: with neither, a person could pick
                // work whose checkout is about to go.
                let lane = self.lane(record)?;
                if lane.is_some() {
                    self.board
                        .fail_arena_lane(&ThreadId::from_external(&record.thread), LANE_FAILED)
                        .map_err(|e| format!("This lane's end could not be recorded: {e}"))?;
                }
                isolation::remove_record(path)?;
                NOTES.lock().remove(path);
                if let Some(kept) = self.retire(record, lane.is_some()) {
                    note(path, kept);
                }
            }
            None => {
                let mut cleaned = record.clone();
                cleaned.cleaned_at = Some(tervin_core::now());
                isolation::write_record(path, &cleaned)?;
                note(
                    path,
                    format!(
                        "Tervin stopped while launching this Task, before it recorded whether the \
                         launch succeeded. Container {} is confirmed removed. Its worktree {}, \
                         branch {} and launch claim are kept: look at the worktree and decide \
                         what to keep. The record is {}.",
                        record.container,
                        record.worktree.display(),
                        record.branch,
                        path.display()
                    ),
                );
            }
        }
        if self.handed.lock().remove(&record.thread) {
            self.confirmed.lock().insert(record.thread.clone());
        }
        Ok(())
    }

    /// The failed-launch retirement, as `attempt_launch`'s ordinary failure branch does
    /// it: the worktree without force, the branch unless Git refuses, the claim and port.
    /// What Git kept is said.
    ///
    /// A lane of an arena was already ended on its own row, and its Task's claim is not its.
    fn retire(&self, record: &ContainerRecord, lane: bool) -> Option<String> {
        let task = TaskId::from_external(&record.task);
        let thread = ThreadId::from_external(&record.thread);
        let mut kept = Vec::new();
        let repo = self
            .board
            .task(&task)
            .ok()
            .flatten()
            .and_then(|t| self.git.repo_root(Path::new(&t.project_root)));
        match repo {
            Some(repo) => {
                match crate::work::remove_thread_worktree(
                    &self.git,
                    &repo,
                    &record.worktree,
                    &self.dir,
                ) {
                    Err(e) => kept.push(format!(
                        "Worktree kept at {}: {e}",
                        record.worktree.display()
                    )),
                    Ok(()) => {
                        if let Err(e) = self.git.delete_branch(&repo, &record.branch) {
                            kept.push(format!("Branch kept: {e}"));
                        }
                    }
                }
            }
            None => kept.push("The repository could not be found; the worktree is kept.".into()),
        }
        if lane {
            if !kept.is_empty() {
                let said = format!("{LANE_FAILED} {}", kept.join(" "));
                if let Err(e) = self.board.note_arena_lane(&thread, &said) {
                    kept.push(format!("The lane does not say so: {e}"));
                }
            }
        } else if let Err(e) =
            self.board
                .release_task_launch(&task, &thread, record.port, record.handed_from.as_ref())
        {
            kept.push(format!("Launch claim could not be released: {e}"));
        }
        (!kept.is_empty()).then(|| kept.join(" "))
    }

    /// The arena lane a record's launch was, by its Thread. `Err` where the board cannot say.
    fn lane(&self, record: &ContainerRecord) -> Result<Option<LaneOutcome>, String> {
        let arena = self
            .board
            .arena(&TaskId::from_external(&record.task))
            .map_err(|e| format!("The Task's arena could not be read: {e}"))?;
        Ok(arena.and_then(|arena| {
            let lane = arena
                .lanes
                .into_iter()
                .find(|lane| lane.thread_id.as_str() == record.thread)?;
            // Nothing is claimed in an arena a verdict closed.
            Some(match arena.closed_at {
                Some(_) if lane.outcome == LaneOutcome::Claimed => LaneOutcome::Stopped,
                _ => lane.outcome,
            })
        }))
    }

    /// A mark is removed once its Task, or its lane of an arena, no longer holds the claim it
    /// names.
    fn clear_mark(&self, path: &Path, record: &ContainerRecord) {
        if !matches!(
            self.lane(record),
            Ok(None | Some(LaneOutcome::Failed | LaneOutcome::Stopped))
        ) {
            return;
        }
        let task = self
            .board
            .task(&TaskId::from_external(&record.task))
            .ok()
            .flatten();
        let moved_on = task.is_none_or(|t| {
            t.thread_id.as_ref().map(ThreadId::as_str) != Some(record.thread.as_str())
        });
        if moved_on && isolation::remove_record(path).is_ok() {
            NOTES.lock().remove(path);
        }
    }
}

/// The client gone, then the container confirmed absent on the recorded socket under the
/// recorded daemon `ID`. `client_reaped` is true when this process reaped it itself.
fn clean(path: &Path, record: &ContainerRecord, client_reaped: bool) -> Result<(), String> {
    let docker = record.pinned();
    if !client_reaped {
        let pid = record.client.as_ref().map_or(0, |c| c.pid);
        let read = isolation::read_process(pid);
        match isolation::classify(record.client.as_ref(), &read) {
            ClientState::Gone => {}
            ClientState::Recorded => {
                if let Some(client) = &record.client {
                    isolation::stop_recorded_client(client, isolation::REMOVE_LIMIT)?;
                }
            }
            ClientState::Ambiguous(why) => {
                // Removed anyway: the container is this launch's by name, label and daemon
                // `ID`, and removing it stops writes to the worktree. Not counted as cleanup,
                // because an unattributed client could still create it again.
                let _ = isolation::remove(
                    &docker,
                    &record.container,
                    Instant::now() + isolation::REMOVE_LIMIT,
                );
                let look = format!(
                    "a process running docker with --name {}; docker --host {} ps -a",
                    record.container, record.socket
                );
                return Err(match record.client {
                    Some(_) => format!(
                        "Tervin could not tell whether process {pid} is the docker client it \
                         started for container {}: {why}. Nothing was signalled. Its worktree, \
                         branch and launch claim are kept. The record is {}.",
                        record.container,
                        path.display()
                    ),
                    None => format!(
                        "Tervin stopped between writing the record for container {} and \
                         recording its docker client, so whether a client is still running \
                         cannot be told. Nothing was signalled. Look for {look}, and delete \
                         the record {} when satisfied; no command releases it.",
                        record.container,
                        path.display()
                    ),
                });
            }
        }
    }
    // Settled: a recorded client stopped here may have asked for a create the daemon is
    // still finishing.
    isolation::remove_settled(
        &docker,
        &record.container,
        Instant::now() + isolation::REMOVE_LIMIT,
    )
}

/// Run the reaper for the life of the process, on a thread of its own: the startup sweep
/// once, then a pass over the records at once and every [`REMOVE_RETRY`], and each launch
/// abandoned before hand-over finished as it arrives (A1 part 6).
pub fn start(reaper: Arc<Reaper>) {
    let spawned = std::thread::Builder::new()
        .name("container-reaper".into())
        .spawn(move || {
            let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            else {
                return;
            };
            runtime.block_on(async move {
                // The sweep reads only the current default socket, and only when it is
                // there: a socket that is absent means no daemon to ask.
                let probe = tokio::task::spawn_blocking(|| {
                    let deadline = Instant::now() + isolation::READ_DEADLINE;
                    let probe = isolation::probe(None, None, deadline);
                    if let Some(docker) = probe.pinned() {
                        for said in
                            isolation::sweep(&docker, Instant::now() + isolation::READ_DEADLINE)
                        {
                            tracing::info!(%said, "container sweep");
                        }
                    }
                });
                let _ = probe.await;
                loop {
                    for abandoned in isolation::take_abandoned() {
                        let thread = abandoned.container.thread.clone();
                        let _ = abandoned.finish().await;
                        reaper.hand(&thread);
                    }
                    let pass = reaper.clone();
                    let _ = tokio::task::spawn_blocking(move || pass.pass()).await;
                    tokio::select! {
                        _ = tokio::time::sleep(REMOVE_RETRY) => {}
                        _ = isolation::abandoned_notify().notified() => {}
                    }
                }
            });
        });
    if let Err(e) = spawned {
        tracing::warn!(error = %e, "the container reaper could not start");
    }
}
