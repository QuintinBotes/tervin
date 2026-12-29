//! The task registry, and the two things in Tervin that produce a task today.
//!
//! [`tervin_core::task`] holds the model and the argument behind its shape. This is
//! where tasks are kept while the process runs, announced to the window, and made.
//!
//! ## Two producers, both real
//!
//! [`index_project`] and [`prune_history`] wrap work Tervin already did silently:
//! the project walk behind `@path` completion, and the retention prune at startup.
//! Neither is invented for the sake of having a row. The spec also calls a workflow
//! a task, and now that spec 06 has run and workflows do run, a `Workflow` variant
//! here is still wrong for a different reason than before: a step runs in a pane,
//! through the gate, and reports as a Block, so a row here would be a second and
//! weaker account of what the pane and its Blocks already show. The sequence's own
//! progress is held where the surface that started it is, in the UI store.
//!
//! Both count, and neither has a denominator: the walk does not know how many files
//! it will find until it has found them, and `prune_events` reports rows deleted.
//! That is the whole reason [`tervin_core::task::TaskProgress`] carries no total.
//!
//! ## What a running task cannot tell you yet
//!
//! Both sources count only when they are done, because neither offers a way to be
//! asked partway through: `FileIndex::rebuild` returns one snapshot at the end, and
//! a `DELETE` reports its row count when it commits. So a task in this registry is
//! `Running` with no number and then finished with one. Said here rather than
//! papered over with an estimate — an estimated count is the same fake as an
//! invented total, one field along.

use block_engine::{Store, StoreError};
use file_index::{FileIndex, Snapshot};
use parking_lot::{Mutex, RwLock};
use std::collections::VecDeque;
use std::path::Path;
use std::sync::Arc;
use tervin_core::task::{Task, TaskKind, TaskProgress, TaskState};
use tervin_core::BackgroundTaskId;

/// The event a task change arrives on.
///
/// One name for started, finished and everything between, carrying the whole
/// [`Task`] each time. A listener that re-renders from the payload cannot end up
/// showing half of an update, which a `task://started` / `task://finished` pair
/// would allow the moment one of them was missed.
pub const TASK_EVENT: &str = "task://changed";

/// How many tasks the registry holds.
///
/// Tervin makes one retention task per launch and one index task per rebuild —
/// one at startup, then one for each press of Rebuild in Settings. Sixty-four is
/// far more than a session produces and is bounded work at every touch: the whole
/// registry is a few kilobytes, and `list()` clones it on each call from the UI.
/// The number exists because "in-memory and small" is not a bound, and an
/// unbounded registry is one runaway producer away from being the largest thing
/// in the process.
const MAX_TASKS: usize = 64;

/// Where a task change goes once there is a window to send it to.
type Sink = Box<dyn Fn(&Task) + Send + Sync>;

/// Background work this session, oldest first.
///
/// Not persisted. A task is a record of something Tervin did while it was running,
/// and the durable half of that — the Blocks, the events — is already in the store.
/// Reopening Tervin and finding last week's index walk in the rail would be a list
/// of things that are no longer happening.
#[derive(Default)]
pub struct Tasks {
    tasks: Mutex<VecDeque<Task>>,
    /// Where a change is announced, once there is a window to announce it to.
    ///
    /// A closure rather than a `tauri::AppHandle`, for the reason
    /// [`crate::config_watch::spawn`] takes one: an `AppHandle` cannot exist without
    /// a running app, and both producers run inside `AppState::new`, before there is
    /// one. A task recorded before the sink is installed is not announced — it is in
    /// [`Tasks::list`], which is what the UI reads when it mounts, so the startup
    /// walk is visible without either half pretending it was live.
    sink: RwLock<Option<Sink>>,
}

impl Tasks {
    pub fn new() -> Self {
        Self::default()
    }

    /// Send every change from here on to `sink`.
    pub fn announce_to(&self, sink: impl Fn(&Task) + Send + Sync + 'static) {
        *self.sink.write() = Some(Box::new(sink));
    }

    /// Record work that has started, returning the handle to finish it with.
    pub fn start(&self, kind: TaskKind, title: impl Into<String>) -> BackgroundTaskId {
        let task = Task::new(kind, title);
        let id = task.id.clone();
        {
            let mut tasks = self.tasks.lock();
            if tasks.len() >= MAX_TASKS {
                make_room(&mut tasks);
            }
            tasks.push_back(task.clone());
        }
        // Announced with the registry lock released. The sink reaches the webview and
        // a listener answering with `tasks_list` would otherwise deadlock against the
        // producer that told it.
        self.announce(&task);
        id
    }

    /// Finish a task that did what it was asked.
    ///
    /// `progress` is the count the source reported, and `detail` is the caveat on a
    /// success that was not complete — a walk that hit its size cap succeeded and is
    /// still missing part of the project.
    pub fn succeeded(
        &self,
        id: &BackgroundTaskId,
        progress: Option<TaskProgress>,
        detail: Option<String>,
    ) {
        self.finish(id, TaskState::Succeeded, progress, detail);
    }

    /// Finish a task that did not, in the words of whatever refused it.
    pub fn failed(&self, id: &BackgroundTaskId, reason: impl std::fmt::Display) {
        self.finish(id, TaskState::Failed, None, Some(reason.to_string()));
    }

    /// Stamp an outcome on a task and announce it.
    ///
    /// Finishing an id the registry no longer holds is a no-op rather than an error:
    /// the bound can evict a task while its work is still in flight, and a producer
    /// cannot be asked to care whether it was still on the list.
    pub fn finish(
        &self,
        id: &BackgroundTaskId,
        state: TaskState,
        progress: Option<TaskProgress>,
        detail: Option<String>,
    ) {
        let finished = {
            let mut tasks = self.tasks.lock();
            let Some(task) = tasks.iter_mut().find(|t| &t.id == id) else {
                return;
            };
            task.state = state;
            task.ended_at = Some(tervin_core::now());
            if progress.is_some() {
                task.progress = progress;
            }
            if detail.is_some() {
                task.detail = detail;
            }
            task.clone()
        };
        self.announce(&finished);
    }

    /// Every task held, newest first — the order a rail shows them in.
    pub fn list(&self) -> Vec<Task> {
        self.tasks.lock().iter().rev().cloned().collect()
    }

    /// One task, by id.
    pub fn get(&self, id: &BackgroundTaskId) -> Option<Task> {
        self.tasks.lock().iter().find(|t| &t.id == id).cloned()
    }

    /// How many tasks are held. Exposed so the bound is observable rather than
    /// inferred from a list that happens to be short.
    pub fn count(&self) -> usize {
        self.tasks.lock().len()
    }

    fn announce(&self, task: &Task) {
        if let Some(sink) = self.sink.read().as_ref() {
            sink(task);
        }
    }
}

/// Make room for one more task.
///
/// The oldest *finished* task goes first. It is a record of something that has
/// already happened, where evicting a running one would take work off the rail
/// while it carried on in the background — and a task the user can no longer see is
/// worse than one they can no longer scroll back to.
///
/// If everything held is still running, the oldest goes. A registry of sixty-four
/// unfinished tasks means something is starting work without ever finishing it, and
/// the front of the queue is the entry least likely to still be true.
fn make_room(tasks: &mut VecDeque<Task>) {
    if let Some(index) = tasks.iter().position(|t| t.state.is_terminal()) {
        tasks.remove(index);
        return;
    }
    tasks.pop_front();
}

/// Walk the project and replace the file index, as a task.
///
/// Both callers come through here — the startup walk in `AppState::new` and the
/// `path_index_rebuild` command — so the rail shows the same row whichever asked
/// for it.
///
/// The counts on the row are this walk's own, which is what it found under the root the
/// row names. They are the index in force unless a newer rebuild was asked for while
/// this walk was running, in which case [`FileIndex::rebuild`] declines to install and
/// the newer one answers for the index — see the ordering rule written down there.
pub fn index_project(tasks: &Tasks, files: &FileIndex, root: &Path) -> Arc<Snapshot> {
    index_project_with(tasks, files, root, files.ticket())
}

/// [`index_project`] in a place in the order of rebuilds taken earlier, for a walk that
/// runs on a thread of its own and may start after a later request (the startup walk).
pub fn index_project_with(
    tasks: &Tasks,
    files: &FileIndex,
    root: &Path,
    ticket: file_index::Ticket,
) -> Arc<Snapshot> {
    let id = tasks.start(TaskKind::ProjectIndex, format!("Index {}", root.display()));

    // Asked before the walk rather than read off the result. `FileIndex::rebuild`
    // returns an empty snapshot for a root that is not a directory and reports no
    // error at all, so a project that has been deleted or moved is indistinguishable
    // afterwards from one with nothing in it — and calling that success is the fake
    // this slice exists to refuse.
    let missing = !root.is_dir();
    let snapshot = files.rebuild_with(ticket, root);

    if missing {
        tasks.failed(
            &id,
            format!(
                "{} is not a directory. The file index is now empty, so path completion and file search will find nothing.",
                root.display()
            ),
        );
        return snapshot;
    }

    tasks.succeeded(
        &id,
        Some(TaskProgress::new(snapshot.file_count() as u64, "files")),
        snapshot.truncated.then(|| {
            "The walk stopped at its size or depth cap, so part of the project is not in the index."
                .to_string()
        }),
    );
    snapshot
}

/// Delete agent history past the retention window, as a task.
///
/// Returns what `prune_events` returned so the caller still decides what to say to
/// the user. A task row records that the work happened; it does not replace the
/// startup notice that says something could not be done.
pub fn prune_history(
    tasks: &Tasks,
    store: &Store,
    snapshots: &crate::handoff_snapshots::HandoffSnapshots,
    days: u32,
    held: &[tervin_core::ThreadId],
) -> std::result::Result<usize, StoreError> {
    let id = tasks.start(
        TaskKind::HistoryRetention,
        format!("Prune agent history older than {days} days"),
    );
    // At startup, before this process has launched anything, so no session is held here.
    let none = RwLock::new(std::collections::HashMap::<tervin_core::ThreadId, ()>::new());
    match snapshots.prune(store, days, &none, held) {
        Ok(removed) => {
            tasks.succeeded(&id, Some(TaskProgress::new(removed as u64, "events")), None);
            Ok(removed)
        }
        Err(e) => {
            tasks.failed(&id, &e);
            Err(e)
        }
    }
}

/// Between two batches of [`prune_audit`]. SQLite asks again every 100 ms for a lock it is
/// waiting on, so a gap longer than that gives another Tervin's write a turn at each one.
const AUDIT_PAUSE: std::time::Duration = std::time::Duration::from_millis(120);

/// Erase audit entries past the retention window, as a task (#162).
///
/// No task where nothing was old enough, which is most launches, unless even that could not be
/// read.
pub fn prune_audit(tasks: &Tasks, store: &Store) -> std::result::Result<usize, StoreError> {
    use crate::state::{stored_retention, RETENTION_KEY};
    let aged = store.aged_audit(RETENTION_KEY, stored_retention);
    if matches!(&aged, Ok(rows) if rows.is_empty()) {
        return Ok(0);
    }
    let id = tasks.start(TaskKind::HistoryRetention, "Delete old audit entries");
    let erase = || {
        let mut erased = 0;
        for (n, rows) in aged?.chunks(block_engine::AUDIT_BATCH).enumerate() {
            if n > 0 {
                std::thread::sleep(AUDIT_PAUSE);
            }
            erased += store.erase_audit_rows(rows, RETENTION_KEY, stored_retention)?;
        }
        Ok(erased)
    };
    match erase() {
        Ok(erased) => {
            let progress = TaskProgress::new(erased as u64, "audit entries");
            tasks.succeeded(&id, Some(progress), None);
            Ok(erased)
        }
        Err(e) => {
            tasks.failed(&id, &e);
            Err(e)
        }
    }
}

/// [`prune_audit`] on a thread of its own: a first run can have years of entries to go through.
pub fn prune_audit_in_background(state: &Arc<crate::state::AppState>) {
    let state = Arc::clone(state);
    std::thread::spawn(move || {
        if let Err(e) = prune_audit(&state.tasks, &state.store) {
            tracing::warn!("could not delete old audit entries: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    //! Real directories walked by the real index, and a real SQLite database pruned
    //! by the real store. The registry is not worth much on its own — what is being
    //! claimed is that the two producers report what actually happened.

    use super::*;

    fn scratch() -> tempfile::TempDir {
        tempfile::tempdir().expect("could not make a scratch directory")
    }

    /// Everything announced, in order, so a test can assert on the live stream rather
    /// than only on the registry's final contents.
    fn recording(tasks: &Tasks) -> Arc<Mutex<Vec<Task>>> {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        tasks.announce_to(move |task| sink.lock().push(task.clone()));
        seen
    }

    fn project_with(files: usize) -> tempfile::TempDir {
        let dir = scratch();
        for n in 0..files {
            std::fs::write(dir.path().join(format!("file{n}.rs")), "fn main() {}")
                .expect("could not write a project file");
        }
        dir
    }

    #[test]
    fn an_index_walk_starts_running_and_ends_with_a_count_and_no_total() {
        let dir = project_with(3);
        let tasks = Tasks::new();
        let seen = recording(&tasks);

        let snapshot = index_project(&tasks, &FileIndex::new(), dir.path());
        assert_eq!(snapshot.file_count(), 3, "the walk did not see the project");

        let announced = seen.lock().clone();
        assert_eq!(
            announced.len(),
            2,
            "a start and a finish should be announced"
        );

        let started = &announced[0];
        assert_eq!(started.kind, TaskKind::ProjectIndex);
        assert_eq!(started.state, TaskState::Running);
        assert!(
            started.title.contains(&dir.path().display().to_string()),
            "the title should name the project that is being indexed: {}",
            started.title
        );
        // Nothing counted yet, and nothing claimed: the walk cannot be asked partway.
        assert_eq!(started.progress, None);
        assert_eq!(started.ended_at, None);

        let finished = &announced[1];
        assert_eq!(finished.id, started.id, "a second task was announced");
        assert_eq!(finished.state, TaskState::Succeeded);
        assert!(finished.ended_at.is_some());
        assert_eq!(
            finished.progress,
            Some(TaskProgress::new(3, "files")),
            "the walk's own count should be reported"
        );
        // The count is all there is. There is no denominator to draw a bar with, which
        // is the point of the model rather than an omission in this producer.
        let json = serde_json::to_value(finished).expect("a task should serialise");
        let progress = json
            .get("progress")
            .and_then(|p| p.as_object())
            .expect("finished progress should be an object");
        assert!(!progress.contains_key("total"));

        // And the same task is in the registry for the UI to read on mount.
        assert_eq!(tasks.list().len(), 1);
        assert_eq!(
            tasks.get(&started.id).map(|t| t.state),
            Some(TaskState::Succeeded)
        );
    }

    #[test]
    fn a_walk_of_a_project_that_is_no_longer_there_fails_with_the_reason() {
        // A real deleted directory: `rebuild` reports no error for one, so without this
        // the rail would show a successful index of zero files and path completion would
        // go quietly empty.
        let dir = scratch();
        let root = dir.path().to_path_buf();
        drop(dir);

        let tasks = Tasks::new();
        index_project(&tasks, &FileIndex::new(), &root);

        let task = tasks
            .list()
            .into_iter()
            .next()
            .expect("a task was recorded");
        assert_eq!(task.state, TaskState::Failed);
        let detail = task.detail.expect("a failure must say why");
        assert!(
            detail.contains(&root.display().to_string()),
            "the reason should name the directory: {detail}"
        );
        // No number: nothing was counted, and `0 files` would read as a measurement of
        // an empty project rather than the absence of one.
        assert_eq!(task.progress, None);
    }

    #[test]
    fn old_audit_entries_go_as_a_task_and_a_launch_with_none_makes_no_task() {
        let dir = scratch();
        let path = dir.path().join("workspace.db");
        let store = Store::open(&path).expect("could not open a store");
        let row = |action| {
            store
                .append_audit(
                    None,
                    "user",
                    action,
                    "requested",
                    None,
                    None,
                    None,
                    None,
                    None,
                )
                .expect("could not append")
        };
        // More than one batch.
        for _ in 0..block_engine::AUDIT_BATCH + 1 {
            row("old");
        }
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute("UPDATE audit SET ts = '2020-01-01T00:00:00.000Z'", [])
            .unwrap();
        row("new");

        let tasks = Tasks::new();
        store.kv_set(crate::state::RETENTION_KEY, "soon").unwrap();
        assert!(prune_audit(&tasks, &store).is_err());
        store.kv_set(crate::state::RETENTION_KEY, "7").unwrap();
        let old = block_engine::AUDIT_BATCH + 1;
        assert_eq!(prune_audit(&tasks, &store).unwrap(), old);
        assert_eq!(prune_audit(&tasks, &store).unwrap(), 0);
        assert_eq!(store.recent_audit(10).unwrap().len(), 1);

        let made = tasks.list();
        assert_eq!(made.len(), 2);
        // Newest first.
        assert_eq!(made[1].state, TaskState::Failed);
        assert_eq!(made[0].state, TaskState::Succeeded);
        assert_eq!(
            made[0].progress,
            Some(TaskProgress::new(old as u64, "audit entries"))
        );
    }

    #[test]
    fn a_prune_reports_the_events_it_actually_removed() {
        let dir = scratch();
        let store = Store::open(&dir.path().join("workspace.db")).expect("could not open a store");

        // Two events old enough to be pruned and one that is not, so the count is a
        // claim about the cutoff rather than about the table.
        let identity = tervin_core::AgentIdentity::new(
            "claude-code",
            "Claude Code",
            tervin_core::Tier::Structured,
        );
        for age_days in [40, 40, 0] {
            let mut event = tervin_core::TervinEvent::new(
                identity.clone(),
                "prompt".to_string(),
                tervin_core::EventPayload::UserPrompted {
                    text: "hello".to_string(),
                    attached: None,
                },
            );
            event.ts = tervin_core::now() - jiff::SignedDuration::from_hours(24 * age_days);
            store.append_event(&event, None).expect("could not append");
        }

        let tasks = Tasks::new();
        let removed = prune_history(
            &tasks,
            &store,
            &crate::handoff_snapshots::HandoffSnapshots::default(),
            30,
            &[],
        )
        .expect("the prune should succeed");
        assert_eq!(removed, 2);

        let task = tasks
            .list()
            .into_iter()
            .next()
            .expect("a task was recorded");
        assert_eq!(task.kind, TaskKind::HistoryRetention);
        assert_eq!(task.state, TaskState::Succeeded);
        assert_eq!(task.progress, Some(TaskProgress::new(2, "events")));
        assert!(
            task.title.contains("30 days"),
            "the title should name the window: {}",
            task.title
        );
    }

    #[test]
    fn a_refused_prune_is_recorded_in_the_words_of_whatever_refused() {
        // The `Err` arm of `prune_history`, asserted on a real `StoreError` and on the
        // exact call that arm makes — so the sentence the rail shows is the store's own
        // `Display` rather than one written in this crate.
        //
        // **Not driven through `prune_events` itself, and that is worth saying.**
        // Nothing in `Store`'s API can make it fail on demand, and two ways were tried
        // against the real thing: a `chmod` is ignored, because the connection holds a
        // write descriptor opened before it and the delete goes through a read-only
        // database without complaint; and corrupting the file underneath is served out
        // of SQLite's page cache and the write-ahead log. A second connection could
        // drop the table, which is a rusqlite dependency this crate does not have. The
        // failing producer that *is* driven end to end is the index walk above.
        let tasks = Tasks::new();
        let id = tasks.start(
            TaskKind::HistoryRetention,
            "Prune agent history older than 30 days",
        );
        let refusal = StoreError::Io(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "read-only file system",
        ));
        tasks.failed(&id, &refusal);

        let task = tasks.get(&id).expect("the task should still be held");
        assert_eq!(task.state, TaskState::Failed);
        assert!(task.ended_at.is_some());
        assert_eq!(task.detail.as_deref(), Some(refusal.to_string().as_str()));
        // No count. Nothing was removed, and `0 events` would read as a prune that ran
        // over a database with nothing old in it.
        assert_eq!(task.progress, None);
    }

    #[test]
    fn the_bound_drops_the_oldest_rather_than_growing() {
        let tasks = Tasks::new();
        let mut ids = Vec::new();
        for n in 0..MAX_TASKS + 5 {
            let id = tasks.start(TaskKind::ProjectIndex, format!("Index /proj/{n}"));
            tasks.succeeded(&id, None, None);
            ids.push(id);
        }

        assert_eq!(tasks.count(), MAX_TASKS, "the registry grew past its bound");
        for id in ids.iter().take(5) {
            assert_eq!(tasks.get(id), None, "the oldest tasks should have gone");
        }
        for id in ids.iter().skip(5) {
            assert!(tasks.get(id).is_some(), "a recent task was evicted");
        }
        // Newest first, so the rail shows the most recent work at the top.
        let listed = tasks.list();
        assert_eq!(listed.first().map(|t| &t.id), ids.last());
    }

    #[test]
    fn work_still_running_is_not_the_thing_evicted() {
        // A task dropped while its work continues disappears from the rail without the
        // work stopping, which is worse than losing a finished record of something that
        // already happened.
        let tasks = Tasks::new();
        let still_running = tasks.start(TaskKind::ProjectIndex, "Index /proj/slow");
        let mut finished = Vec::new();
        for n in 1..MAX_TASKS {
            let id = tasks.start(TaskKind::HistoryRetention, format!("Prune {n}"));
            tasks.succeeded(&id, None, None);
            finished.push(id);
        }
        assert_eq!(tasks.count(), MAX_TASKS);

        tasks.start(TaskKind::ProjectIndex, "Index /proj/new");

        assert_eq!(
            tasks.get(&still_running).map(|t| t.state),
            Some(TaskState::Running),
            "the running task was evicted ahead of a finished one"
        );
        assert_eq!(
            tasks.get(&finished[0]),
            None,
            "the oldest finished task should have made the room"
        );
    }

    #[test]
    fn a_task_started_before_there_is_a_window_is_still_on_the_list() {
        // Both producers run inside `AppState::new`, before Tauri has a handle to
        // announce through. Nothing is emitted for those, and `tasks_list` is how the
        // UI learns of them when it mounts.
        let tasks = Tasks::new();
        let early = tasks.start(TaskKind::HistoryRetention, "Prune agent history");
        tasks.succeeded(&early, Some(TaskProgress::new(4, "events")), None);

        let seen = recording(&tasks);
        assert!(
            seen.lock().is_empty(),
            "installing a sink should not replay what it missed"
        );
        assert_eq!(
            tasks.get(&early).and_then(|t| t.progress),
            Some(TaskProgress::new(4, "events")),
            "the early task should still be readable"
        );

        let later = tasks.start(TaskKind::ProjectIndex, "Index /proj");
        assert_eq!(seen.lock().len(), 1, "a later task should be announced");
        assert_eq!(seen.lock()[0].id, later);
    }

    #[test]
    fn finishing_a_task_the_registry_no_longer_holds_does_nothing() {
        // Everything running, so the bound has no finished task to take instead and the
        // oldest goes — the one case where work in flight leaves the registry.
        let tasks = Tasks::new();
        let id = tasks.start(TaskKind::ProjectIndex, "Index /proj");
        for n in 0..MAX_TASKS {
            tasks.start(TaskKind::ProjectIndex, format!("Index /other/{n}"));
        }
        assert_eq!(tasks.get(&id), None, "the setup did not evict the task");

        // The walk it belonged to is still running somewhere; the producer cannot be
        // asked whether it is still on the list.
        tasks.succeeded(&id, Some(TaskProgress::new(1, "files")), None);
        assert_eq!(tasks.count(), MAX_TASKS);
    }
}
