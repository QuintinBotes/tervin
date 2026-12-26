//! Approved Tasks waiting for their merge, one at a time (spec 013 US2).
//!
//! A row is the approval itself: no verdict is recorded and the Pr gate stays open until the
//! squash lands, so whatever keeps a Task in Review keeps a queued one there. Landing it, or any
//! other verdict, removes the row in that verdict's own transaction.

use super::{
    add_column_if_missing, findings, mint_id, parse_ts, project_gates, rfc3339, settle, task_row,
    unwire, wire, writing, Result, Store, WorkError,
};
use crate::model::{KeptFinding, MergeSet, MergeState, ProjectGate, QueuedMerge, Task};
use crate::status::TaskStatus;
use rusqlite::{params, Connection, OptionalExtension, Row};
use tervin_core::{TaskId, Timestamp, Verdict};

/// The schema step for spec 013: one new table and nothing else, so one function the batch runs.
pub(super) fn step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS merge_queue (
            -- Approval order, across projects: a project's own order is what is read.
            position    INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id     TEXT NOT NULL UNIQUE REFERENCES tasks(id) ON DELETE CASCADE,
            -- queued, merging or stopped, checked in Rust. A merged row is deleted.
            state       TEXT NOT NULL,
            note        TEXT,
            -- The runtime the squash's trailer names, known only while the Thread was held.
            runtime     TEXT NOT NULL,
            -- The branch the person was told it merges into.
            target      TEXT NOT NULL,
            -- The commit this approval is of, or that commit rebased by a step.
            tip         TEXT NOT NULL,
            -- The target's commit a step put the branch on, or was putting it on.
            onto        TEXT,
            -- The branch as the one commit that is checked and lands: it is merged where the
            -- target holds this, whatever was written since.
            landing     TEXT,
            -- How many commits a rebase left to a person was replaying: what they settle holds
            -- no more than that on top of `onto`.
            settling    INTEGER,
            -- Which attempt holds the row while it is merging.
            step        TEXT,
            reason      TEXT,
            approved_at TEXT NOT NULL,
            started_at  TEXT,
            stopped_at  TEXT
        );
        "#,
    )?;
    Ok(())
}

/// The schema step for #857: what Review showed an approval against. `merge_queue.base` is a merge
/// base and `verdicts.base` the branch a pull request merged into; NULL in both is a row from a
/// build that kept neither, and nothing is merged on one.
pub(super) fn base_step(conn: &Connection) -> Result<()> {
    add_column_if_missing(conn, "merge_queue", "base", "TEXT")?;
    add_column_if_missing(conn, "verdicts", "base", "TEXT")
}

/// The schema step for #829: the Tasks a person chose to merge together. No foreign key: a deleted
/// Task has to stay a member, or its set would land fewer than were chosen.
pub(super) fn set_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS merge_set_tasks (
            task_id      TEXT PRIMARY KEY,
            set_id       TEXT NOT NULL,
            project_root TEXT NOT NULL,
            -- As it was when the set was made, for a Task that is gone.
            key          TEXT NOT NULL
        );",
    )?;
    Ok(())
}

fn row_of(row: &Row<'_>) -> Result<QueuedMerge> {
    let task_id: String = row.get("task_id")?;
    let at = |column: &'static str| -> Result<Option<Timestamp>> {
        row.get::<_, Option<String>>(column)?
            .map(|at| parse_ts("merge_queue", column, &task_id, &at))
            .transpose()
    };
    Ok(QueuedMerge {
        position: row.get("position")?,
        state: unwire(
            "merge_queue",
            "state",
            &task_id,
            &row.get::<_, String>("state")?,
        )?,
        note: row.get("note")?,
        runtime: row.get("runtime")?,
        target: row.get("target")?,
        tip: row.get("tip")?,
        base: row.get("base")?,
        onto: row.get("onto")?,
        landing: row.get("landing")?,
        settling: row.get("settling")?,
        reason: row.get("reason")?,
        approved_at: parse_ts(
            "merge_queue",
            "approved_at",
            &task_id,
            &row.get::<_, String>("approved_at")?,
        )?,
        started_at: at("started_at")?,
        stopped_at: at("stopped_at")?,
        set: row.get("set_id")?,
        waits: row.get("waits")?,
        task_id: TaskId::from_external(task_id),
    })
}

/// A set takes its turn at its newest approval, which is when it was whole, and one that is not
/// whole is behind everything that could merge. Its Tasks are in the order they were chosen, which
/// is the order Review tried.
fn read(conn: &Connection, project_root: &str) -> Result<Vec<QueuedMerge>> {
    let mut stmt = conn.prepare(
        "SELECT q.*, m.set_id, EXISTS (
                    SELECT 1 FROM merge_set_tasks o WHERE o.set_id = m.set_id
                       AND o.task_id NOT IN (SELECT task_id FROM merge_queue)) AS waits
           FROM merge_queue q JOIN tasks t ON t.id = q.task_id
           LEFT JOIN merge_set_tasks m ON m.task_id = q.task_id
          WHERE t.project_root = ?1
          ORDER BY waits, COALESCE((
                    SELECT MAX(p.position) FROM merge_queue p
                      JOIN merge_set_tasks o ON o.task_id = p.task_id
                     WHERE o.set_id = m.set_id), q.position), COALESCE(m.rowid, q.position)",
    )?;
    let rows = stmt.query_map([project_root], |row| Ok(row_of(row)))?;
    rows.collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .collect()
}

/// Refuse to move a queued Task: its approval is a person's, and only a verdict answers it.
pub(super) fn refuse_departure(conn: &Connection, task: &Task) -> Result<()> {
    let queued = conn
        .query_row(
            "SELECT 1 FROM merge_queue WHERE task_id = ?1",
            [task.id.as_str()],
            |_| Ok(()),
        )
        .optional()?;
    match queued {
        None => Ok(()),
        Some(()) => Err(WorkError::Invalid(format!(
            "{} is approved and waits in the merge queue. Send back or Reject in Review takes it out.",
            task.key
        ))),
    }
}

/// Take a Task's approval out of the queue, whoever holds it.
fn forget(conn: &Connection, task: &TaskId) -> Result<()> {
    conn.execute(
        "DELETE FROM merge_queue WHERE task_id = ?1",
        [task.as_str()],
    )?;
    Ok(())
}

/// What a person approved, as the row keeps it.
pub struct Approval<'a> {
    pub note: Option<&'a str>,
    pub runtime: &'a str,
    pub target: &'a str,
    pub tip: &'a str,
    /// The merge base Review showed `tip` against.
    pub base: &'a str,
}

impl Store {
    /// A project's queue, in the order it merges.
    pub fn merge_queue(&self, project_root: &str) -> Result<Vec<QueuedMerge>> {
        read(&self.conn.lock(), project_root)
    }

    /// Queue an approval of `task`, or approve a queued Task again as it is now, in the place it
    /// already held. `idle` is whether the caller saw that nothing is merging; without it a row
    /// that says `merging` is left to the step that holds it.
    pub fn queue_merge(
        &self,
        task: &Task,
        approval: &Approval<'_>,
        idle: bool,
        at: Timestamp,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let now = task_row(&tx, &task.id)?;
        if now != *task || now.status != TaskStatus::InReview || now.archived_at.is_some() {
            return Err(WorkError::Invalid(
                "The Task changed while its approval was prepared. Refresh Review and read it again."
                    .into(),
            ));
        }
        let state: Option<String> = tx
            .query_row(
                "SELECT state FROM merge_queue WHERE task_id = ?1",
                [task.id.as_str()],
                |row| row.get(0),
            )
            .optional()?;
        if !idle && state == Some(wire(MergeState::Merging)?) {
            return Err(WorkError::Invalid(format!(
                "{} is being merged now.",
                task.key
            )));
        }
        tx.execute(
            "INSERT INTO merge_queue (task_id, state, note, runtime, tip, approved_at, target, base)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?8, ?9)
             ON CONFLICT(task_id) DO UPDATE SET state = ?2, note = ?3, tip = ?5, target = ?8,
                base = ?9,
                onto = NULL, landing = NULL, settling = NULL, step = NULL, reason = NULL,
                approved_at = ?6, started_at = NULL, stopped_at = NULL,
                -- An approval given again is given with no Thread left to name.
                runtime = CASE WHEN ?4 = ?7 THEN runtime ELSE ?4 END",
            params![
                task.id.as_str(),
                wire(MergeState::Queued)?,
                approval.note,
                approval.runtime,
                approval.tip,
                rfc3339(&at),
                UNKNOWN_RUNTIME,
                approval.target,
                approval.base,
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Take `task`'s approval out of the queue without a verdict: what it was of is not what is
    /// approved now.
    pub fn withdraw_merge(&self, task: &TaskId) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        forget(&tx, task)?;
        tx.commit()?;
        Ok(())
    }

    /// Give the first of a project's queue to `step`, as it stood before, with every other row of
    /// its set. The caller holds the repository's merge lock, so a row still marked `merging`
    /// belongs to a step that ended with its process, and is taken over.
    pub fn begin_merge(
        &self,
        project_root: &str,
        step: &str,
        at: Timestamp,
    ) -> Result<Option<QueuedMerge>> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let first = read(&tx, project_root)?.into_iter().next();
        let Some(head) = first.filter(|row| !row.waits) else {
            return Ok(None);
        };
        tx.execute(
            "UPDATE merge_queue SET state = ?2, step = ?3, reason = NULL, started_at = ?4,
                stopped_at = NULL
              WHERE task_id = ?1
                 OR task_id IN (SELECT task_id FROM merge_set_tasks WHERE set_id = ?5)",
            params![
                head.task_id.as_str(),
                wire(MergeState::Merging)?,
                step,
                rfc3339(&at),
                head.set
            ],
        )?;
        tx.commit()?;
        Ok(Some(head))
    }

    /// Record where `step` put the branch, and the one commit it made of it once it has, so a step
    /// that ends with its process can be told from one whose commit landed. `base` is where `tip`
    /// leaves the target; `onto` can be a commit the branch is only about to be put on.
    pub fn note_merge(
        &self,
        step: &str,
        tip: &str,
        base: &str,
        onto: &str,
        landing: Option<&str>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE merge_queue SET tip = ?2, onto = ?3, landing = ?4, base = ?5, settling = NULL
              WHERE step = ?1",
            params![step, tip, onto, landing, base],
        )?;
        if changed != 1 {
            return Err(gone());
        }
        tx.commit()?;
        Ok(())
    }

    /// Stop `step`'s row with why. `settling` is the commit a rebase of the step's own was
    /// replaying onto when it stopped for a person, and how many commits it was replaying.
    pub fn stop_merge(
        &self,
        step: &str,
        reason: &str,
        settling: Option<(&str, usize)>,
        at: Timestamp,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE merge_queue SET state = ?2, reason = ?3, step = NULL, stopped_at = ?4,
                onto = COALESCE(?5, onto), settling = COALESCE(?6, settling)
              WHERE step = ?1",
            params![
                step,
                wire(MergeState::Stopped)?,
                reason,
                rfc3339(&at),
                settling.map(|(onto, _)| onto),
                settling.map(|(_, commits)| commits as i64),
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Take `task`'s row, where `step` holds it, out of the queue without a verdict.
    pub fn leave_merge_queue(&self, step: &str, task: &TaskId) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "DELETE FROM merge_queue WHERE step = ?1 AND task_id = ?2",
            [step, task.as_str()],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// [`Self::decide_verdict`] for a queued approval: refused before `before_commit` runs unless
    /// `step` still holds the row, so a Send back given meanwhile is never merged over. It is
    /// handed the Task's findings as [`Self::findings`] reads them, inside the transaction, so
    /// none can be kept or dropped between that read and the merge.
    pub fn land_merge(
        &self,
        expected: &Task,
        step: &str,
        note: Option<&str>,
        at: Timestamp,
        before_commit: impl FnOnce(&Task, Result<Vec<KeptFinding>>) -> Result<()>,
    ) -> Result<Task> {
        self.settle(
            expected,
            None,
            Verdict::Approve,
            note,
            false,
            at,
            true,
            Some(step),
            |tx, task| before_commit(task, findings::of(tx, &task.id)),
        )
    }

    /// Put `tasks` in one set, which then lands whole or not at all. The caller holds the
    /// repository's merge lock, so no step is part way through a row of one of them.
    pub fn make_merge_set(&self, project_root: &str, tasks: &[Task]) -> Result<String> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let id = mint_id("set");
        for task in tasks {
            if task_row(&tx, &task.id)? != *task {
                return Err(WorkError::Invalid(format!(
                    "{} changed while the set was made. Look at them again.",
                    task.key
                )));
            }
            let added = tx.execute(
                "INSERT OR IGNORE INTO merge_set_tasks (task_id, set_id, project_root, key)
                 VALUES (?1, ?2, ?3, ?4)",
                params![task.id.as_str(), id, project_root, task.key],
            )?;
            if added != 1 {
                return Err(WorkError::Invalid(format!(
                    "{} is in a set already. Take that one apart first.",
                    task.key
                )));
            }
        }
        tx.commit()?;
        Ok(id)
    }

    /// Take a set apart. Its approvals stay, and each merges on its own.
    pub fn break_merge_set(&self, project_root: &str, set: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "DELETE FROM merge_set_tasks WHERE set_id = ?1 AND project_root = ?2",
            [set, project_root],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// A project's sets, each with its Tasks in the order they were chosen.
    pub fn merge_sets(&self, project_root: &str) -> Result<Vec<MergeSet>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT set_id, task_id, key FROM merge_set_tasks WHERE project_root = ?1
              ORDER BY rowid",
        )?;
        let rows = stmt.query_map([project_root], |row| {
            Ok((row.get(0)?, row.get::<_, String>(1)?, row.get(2)?))
        })?;
        let mut sets: Vec<MergeSet> = Vec::new();
        for row in rows {
            let (id, task, key): (String, String, String) = row?;
            let task = (TaskId::from_external(task), key);
            match sets.iter_mut().find(|set| set.id == id) {
                Some(set) => set.tasks.push(task),
                None => sets.push(MergeSet {
                    id,
                    tasks: vec![task],
                }),
            }
        }
        Ok(sets)
    }

    /// [`Self::note_merge`] for a whole set at once: each Task with the commit its approval is of,
    /// where that leaves the target, and the commit made of it. `onto` is cleared, because no
    /// branch was put anywhere.
    pub fn note_merge_set(
        &self,
        step: &str,
        made: &[(TaskId, String, String, String)],
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        for (task, tip, base, landing) in made {
            let changed = tx.execute(
                "UPDATE merge_queue SET tip = ?3, base = ?4, landing = ?5, onto = NULL,
                    settling = NULL
                  WHERE step = ?1 AND task_id = ?2",
                params![step, task.as_str(), tip, base, landing],
            )?;
            if changed != 1 {
                return Err(gone());
            }
        }
        tx.commit()?;
        Ok(())
    }

    /// [`Self::land_merge`] for a whole set: every member's verdict, or none. `before_commit` runs
    /// once, after every row is written, with each Task's findings in the order of `members`.
    /// Refused where they are not a whole set, or the project's checks are not `checked` any more.
    pub fn land_merge_set(
        &self,
        members: &[(&Task, Option<&str>)],
        checked: Option<&[ProjectGate]>,
        step: &str,
        at: Timestamp,
        before_commit: impl FnOnce(Vec<Result<Vec<KeptFinding>>>) -> Result<()>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let Some((first, _)) = members.first() else {
            return Err(gone());
        };
        if let Some(checked) = checked {
            if project_gates(&tx, &first.project_root)? != checked {
                return Err(WorkError::Invalid(
                    "The project's checks changed since they ran. Merge next runs them again."
                        .into(),
                ));
            }
        }
        let set: Option<String> = tx
            .query_row(
                "SELECT set_id FROM merge_set_tasks WHERE task_id = ?1",
                [first.id.as_str()],
                |row| row.get(0),
            )
            .optional()?;
        for (task, note) in members {
            settle(
                &tx,
                task,
                None,
                Verdict::Approve,
                *note,
                false,
                at,
                true,
                Some(step),
            )?;
            tx.execute(
                "DELETE FROM merge_set_tasks WHERE task_id = ?1",
                [task.id.as_str()],
            )?;
        }
        let left: i64 = tx.query_row(
            "SELECT count(*) FROM merge_set_tasks WHERE set_id = ?1",
            [&set],
            |row| row.get(0),
        )?;
        if set.is_none() || left > 0 {
            return Err(gone());
        }
        let findings = members.iter().map(|(task, _)| findings::of(&tx, &task.id));
        before_commit(findings.collect())?;
        tx.commit()?;
        Ok(())
    }
}

/// The runtime a squash names where no Thread was there to say.
pub const UNKNOWN_RUNTIME: &str = "unknown-agent";

fn gone() -> WorkError {
    WorkError::Invalid("The approval was taken out of the merge queue meanwhile.".into())
}

/// Take the row out inside a verdict: `step`'s own, or whatever is there where the verdict is
/// not a queued merge landing.
pub(super) fn close(conn: &Connection, task: &TaskId, step: Option<&str>) -> Result<()> {
    let Some(step) = step else {
        return forget(conn, task);
    };
    let changed = conn.execute(
        "DELETE FROM merge_queue WHERE task_id = ?1 AND step = ?2",
        [task.as_str(), step],
    )?;
    if changed == 1 {
        Ok(())
    } else {
        Err(gone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::MoveActor;
    use tempfile::TempDir;
    use tervin_core::{ExecutionMode, Isolation};

    fn task(store: &Store, key: &str) -> Task {
        let now = tervin_core::now();
        let task = Task {
            id: TaskId::new(),
            project_root: "/p".into(),
            spec_id: None,
            key: key.into(),
            title: key.into(),
            body: String::new(),
            status: TaskStatus::InReview,
            role_id: None,
            execution_mode: ExecutionMode::SingleAgent,
            isolation: Isolation::Worktree,
            branch: Some(key.into()),
            worktree: Some(format!("/w/{key}")),
            port: None,
            thread_id: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
        };
        store.create_task(&task, &MoveActor::Person).unwrap();
        store.task(&task.id).unwrap().unwrap()
    }

    fn board() -> (TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("board.sqlite3")).unwrap();
        (dir, store)
    }

    fn at<'a>(note: Option<&'a str>, runtime: &'a str, tip: &'a str) -> Approval<'a> {
        Approval {
            note,
            runtime,
            target: "main",
            tip,
            base: "0",
        }
    }

    fn keys(store: &Store) -> Vec<(TaskId, MergeState)> {
        let rows = store.merge_queue("/p").unwrap();
        rows.into_iter().map(|r| (r.task_id, r.state)).collect()
    }

    #[test]
    fn a_board_file_before_the_queue_step_upgrades_with_an_empty_queue() {
        let (dir, store) = board();
        let path = dir.path().join("board.sqlite3");
        drop(store);
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("DROP TABLE merge_queue; PRAGMA user_version = 18;")
            .unwrap();
        drop(conn);
        let store = Store::open(&path).unwrap();
        assert!(store.merge_queue("/p").unwrap().is_empty());
    }

    #[test]
    fn an_approval_from_before_the_base_step_has_none_until_it_is_given_again() {
        let (dir, store) = board();
        let path = dir.path().join("board.sqlite3");
        let a = task(&store, "A");
        let now = tervin_core::now();
        let queue = |store: &Store| {
            store
                .queue_merge(&a, &at(None, "x", "1"), false, now)
                .unwrap()
        };
        queue(&store);
        drop(store);
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "ALTER TABLE merge_queue DROP COLUMN base; ALTER TABLE verdicts DROP COLUMN base;
             PRAGMA user_version = 22;",
        )
        .unwrap();
        drop(conn);
        let store = Store::open(&path).unwrap();
        let base = |store: &Store| store.merge_queue("/p").unwrap().remove(0).base;
        assert_eq!(base(&store), None);
        queue(&store);
        assert_eq!(base(&store).as_deref(), Some("0"));
    }

    #[test]
    fn the_queue_is_in_approval_order_and_an_approval_given_again_keeps_its_place() {
        let (_dir, store) = board();
        let (a, b) = (task(&store, "A"), task(&store, "B"));
        let now = tervin_core::now();
        for t in [&a, &b] {
            store
                .queue_merge(t, &at(None, "codex", "1"), false, now)
                .unwrap();
        }
        store.begin_merge("/p", "one", now).unwrap().unwrap();
        store.note_merge("one", "1b", "0", "0", Some("1c")).unwrap();
        store.stop_merge("one", "why", None, now).unwrap();
        store
            .queue_merge(&a, &at(Some("read"), UNKNOWN_RUNTIME, "2"), false, now)
            .unwrap();
        assert_eq!(
            keys(&store),
            [(a.id, MergeState::Queued), (b.id, MergeState::Queued)]
        );
        let head = store.merge_queue("/p").unwrap().remove(0);
        assert_eq!((head.tip.as_str(), head.landing), ("2", None));
        assert_eq!(head.runtime, "codex", "the first approval knew the agent");
        assert!(store.merge_queue("/other").unwrap().is_empty());
    }

    #[test]
    fn a_row_being_merged_is_approved_again_only_where_nothing_is_merging() {
        let (_dir, store) = board();
        let a = task(&store, "A");
        let now = tervin_core::now();
        store
            .queue_merge(&a, &at(None, "x", "1"), false, now)
            .unwrap();
        store.begin_merge("/p", "one", now).unwrap().unwrap();
        assert!(store
            .queue_merge(&a, &at(None, "x", "2"), false, now)
            .is_err());
        store
            .queue_merge(&a, &at(None, "x", "2"), true, now)
            .unwrap();
        // The step that was given the row before no longer holds it.
        assert!(store.note_merge("one", "3", "0", "0", None).is_err());
    }

    #[test]
    fn a_send_back_takes_the_approval_out_and_its_step_then_lands_nothing() {
        let (_dir, store) = board();
        let a = task(&store, "A");
        let now = tervin_core::now();
        store
            .queue_merge(&a, &at(None, "x", "1"), false, now)
            .unwrap();
        store.begin_merge("/p", "one", now).unwrap().unwrap();
        // No other step can land it either.
        let other = store.land_merge(&a, "two", None, now, |_, _| panic!("squashed"));
        assert!(other.is_err());
        assert_eq!(store.merge_queue("/p").unwrap().len(), 1, "rolled back");
        store
            .decide_verdict(&a, None, Verdict::SendBack, Some("no"), false, now, |_| {
                Ok(())
            })
            .unwrap();
        assert!(store.merge_queue("/p").unwrap().is_empty());
        let landed = store.land_merge(&a, "one", None, now, |_, _| panic!("squashed"));
        assert!(landed.is_err());
    }

    #[test]
    fn landing_records_the_verdict_and_empties_the_row_in_one_write() {
        let (_dir, store) = board();
        let a = task(&store, "A");
        let now = tervin_core::now();
        store
            .queue_merge(&a, &at(None, "x", "1"), false, now)
            .unwrap();
        store.begin_merge("/p", "one", now).unwrap().unwrap();
        let refused = store.land_merge(&a, "one", None, now, |_, _| {
            Err(WorkError::Invalid("git said no".into()))
        });
        assert!(refused.is_err());
        assert!(store.verdicts(&a.id).unwrap().is_empty());
        assert_eq!(store.merge_queue("/p").unwrap().len(), 1);
        let done = store.land_merge(&a, "one", Some("fine"), now, |_, _| Ok(()));
        assert_eq!(done.unwrap().status, TaskStatus::Done);
        assert_eq!(store.verdicts(&a.id).unwrap().len(), 1);
        assert!(store.merge_queue("/p").unwrap().is_empty());
    }

    #[test]
    fn a_rebase_left_to_a_person_keeps_what_was_approved_and_how_much_it_replayed() {
        let (_dir, store) = board();
        let a = task(&store, "A");
        let now = tervin_core::now();
        store
            .queue_merge(&a, &at(None, "x", "1"), false, now)
            .unwrap();
        let head = |store: &Store| store.merge_queue("/p").unwrap().remove(0);
        store.begin_merge("/p", "one", now).unwrap().unwrap();
        store
            .stop_merge("one", "conflict", Some(("0", 2)), now)
            .unwrap();
        // A later stop for another reason does not forget it.
        store.begin_merge("/p", "two", now).unwrap().unwrap();
        store.stop_merge("two", "unfinished", None, now).unwrap();
        let row = head(&store);
        assert_eq!((row.tip.as_str(), row.settling), ("1", Some(2)));
        assert_eq!(row.onto.as_deref(), Some("0"));
        assert_eq!(row.stopped_at, Some(now));
        store.begin_merge("/p", "three", now).unwrap().unwrap();
        assert_eq!(head(&store).stopped_at, None);
        store.note_merge("three", "2", "0", "0", None).unwrap();
        assert_eq!(head(&store).settling, None);
    }

    #[test]
    fn a_queued_task_whose_review_predates_gates_leaves_review_only_by_a_verdict() {
        let (_dir, store) = board();
        let a = task(&store, "A");
        assert!(store.open_gates().unwrap().is_empty());
        let now = tervin_core::now();
        store
            .queue_merge(&a, &at(None, "x", "1"), false, now)
            .unwrap();
        let moved = store.move_task(&a.id, TaskStatus::Done, &MoveActor::Person, None, now);
        assert!(moved.unwrap_err().to_string().contains("merge queue"));
        assert_eq!(store.merge_queue("/p").unwrap().len(), 1);
    }

    #[test]
    fn a_set_that_is_not_whole_is_behind_every_row_that_could_merge() {
        let (_dir, store) = board();
        let (a, b, c) = (task(&store, "A"), task(&store, "B"), task(&store, "C"));
        let now = tervin_core::now();
        store.make_merge_set("/p", &[a.clone(), b.clone()]).unwrap();
        for t in [&a, &c] {
            store
                .queue_merge(t, &at(None, "x", "1"), false, now)
                .unwrap();
        }
        let order = |store: &Store| -> Vec<(TaskId, bool)> {
            let rows = store.merge_queue("/p").unwrap();
            rows.into_iter().map(|r| (r.task_id, r.waits)).collect()
        };
        assert_eq!(order(&store), [(c.id.clone(), false), (a.id.clone(), true)]);
        store
            .queue_merge(&b, &at(None, "x", "1"), false, now)
            .unwrap();
        // Whole only now, so it is behind what was approved before that.
        let (a, b, c) = (a.id, b.id, c.id);
        assert_eq!(order(&store), [(c.clone(), false), (a, false), (b, false)]);
        assert_eq!(
            store.begin_merge("/p", "s", now).unwrap().unwrap().task_id,
            c
        );
    }

    #[test]
    fn a_set_is_recorded_whole_or_not_at_all() {
        let (_dir, store) = board();
        let (a, b) = (task(&store, "A"), task(&store, "B"));
        let now = tervin_core::now();
        store.make_merge_set("/p", &[a.clone(), b.clone()]).unwrap();
        for t in [&a, &b] {
            store
                .queue_merge(t, &at(None, "x", "1"), false, now)
                .unwrap();
        }
        store.begin_merge("/p", "s", now).unwrap().unwrap();
        // The second is given another answer meanwhile, after which the first is not Done either.
        store
            .decide_verdict(&b, None, Verdict::SendBack, Some("no"), false, now, |_| {
                Ok(())
            })
            .unwrap();
        let members = [(&a, None), (&b, None)];
        let landed = store.land_merge_set(&members, None, "s", now, |_| panic!("merged"));
        assert!(landed.is_err());
        // Nor what is left of it on its own.
        let landed = store.land_merge_set(&members[..1], None, "s", now, |_| panic!("merged"));
        assert!(landed.is_err());
        assert!(store.verdicts(&a.id).unwrap().is_empty());
        assert_eq!(
            store.task(&a.id).unwrap().unwrap().status,
            TaskStatus::InReview
        );
        assert_eq!(store.merge_sets("/p").unwrap()[0].tasks.len(), 2);
    }

    #[test]
    fn a_set_does_not_land_on_checks_that_are_no_longer_the_projects() {
        let (_dir, store) = board();
        let (a, b) = (task(&store, "A"), task(&store, "B"));
        let now = tervin_core::now();
        store.make_merge_set("/p", &[a.clone(), b.clone()]).unwrap();
        for t in [&a, &b] {
            store
                .queue_merge(t, &at(None, "x", "1"), false, now)
                .unwrap();
        }
        store.begin_merge("/p", "s", now).unwrap().unwrap();
        let ran = [ProjectGate {
            name: "check".into(),
            command: "true".into(),
        }];
        let members = [(&a, None), (&b, None)];
        let landed = store.land_merge_set(&members, Some(&ran), "s", now, |_| panic!("merged"));
        let said = landed.unwrap_err().to_string();
        assert!(said.contains("checks changed"), "{said}");
    }
}
