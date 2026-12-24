//! What an outside reviewer said of a Task's change set, and what a person made of it
//! (spec 043 US2). The Spec's findings in `work.rs` are another thing.

use super::{parse_ts, rfc3339, task_row, unwire, wire, writing, Result, Store, WorkError};
use crate::model::{FindingState, KeptFinding};
use crate::status::TaskStatus;
use rusqlite::{params, Connection, OptionalExtension, Row};
use tervin_core::{TaskId, Timestamp};

/// The schema step for spec 043 US2: one new table and nothing else.
pub(super) fn step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS findings (
            id         TEXT PRIMARY KEY,
            task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            run_id     TEXT NOT NULL,
            -- The name reviewers.toml gives it, not the one it gives itself.
            reviewer   TEXT NOT NULL,
            head       TEXT,
            -- A `ReviewFinding`: the reviewer's own words, which nothing here edits.
            finding    TEXT NOT NULL,
            patch      TEXT,
            -- The window's own mark of the whole diff that was sent, compared only with another.
            diff_mark  TEXT NOT NULL,
            not_drawn  INTEGER NOT NULL,
            -- candidate, verified or dropped, checked in Rust.
            state      TEXT NOT NULL,
            judged_by  TEXT,
            judged_at  TEXT,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS findings_task ON findings(task_id);
        "#,
    )?;
    Ok(())
}

fn row_of(row: &Row<'_>) -> Result<KeptFinding> {
    let id: String = row.get("id")?;
    let judged_at: Option<String> = row.get("judged_at")?;
    Ok(KeptFinding {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        run_id: row.get("run_id")?,
        reviewer: row.get("reviewer")?,
        head: row.get("head")?,
        finding: serde_json::from_str(&row.get::<_, String>("finding")?)?,
        patch: row.get("patch")?,
        diff_mark: row.get("diff_mark")?,
        not_drawn: row.get::<_, i64>("not_drawn")? as usize,
        state: unwire("findings", "state", &id, &row.get::<_, String>("state")?)?,
        judged_by: row.get("judged_by")?,
        judged_at: judged_at
            .map(|at| parse_ts("findings", "judged_at", &id, &at))
            .transpose()?,
        created_at: parse_ts(
            "findings",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        id,
    })
}

fn insert(conn: &Connection, f: &KeptFinding) -> Result<()> {
    conn.execute(
        "INSERT INTO findings (id, task_id, run_id, reviewer, head, finding, patch,
            not_drawn, state, judged_by, judged_at, created_at, diff_mark)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            f.id,
            f.task_id.as_str(),
            f.run_id,
            f.reviewer,
            f.head,
            serde_json::to_string(&f.finding)?,
            f.patch,
            f.not_drawn as i64,
            wire(f.state)?,
            f.judged_by,
            f.judged_at.as_ref().map(rfc3339),
            rfc3339(&f.created_at),
            f.diff_mark,
        ],
    )?;
    Ok(())
}

/// [`Store::findings`], for a caller already inside a transaction.
pub(super) fn of(conn: &Connection, task: &TaskId) -> Result<Vec<KeptFinding>> {
    let mut stmt =
        conn.prepare("SELECT * FROM findings WHERE task_id = ?1 AND state <> ?2 ORDER BY rowid")?;
    let rows = stmt.query_map(
        params![task.as_str(), wire(FindingState::Dropped)?],
        |row| Ok(row_of(row)),
    )?;
    rows.collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .collect()
}

/// The most findings of one run that are read at once. A sidecar may leave a hundred on each of any
/// number of Tasks, each with a hunk of up to 64 KiB: two full Tasks is past what anyone reads
/// under one Run, and is a trace the window can still hold.
const RUN_FINDINGS: u32 = 200;

impl Store {
    /// Keep a run's findings, all of them or none.
    pub fn save_findings(&self, findings: &[KeptFinding]) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        for f in findings {
            insert(&tx, f)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Keep one finding of a source that says its own again: the same words about the same line
    /// are one row whatever a person made of it, so a dropped one stays dropped. `false` where
    /// `reviewer` already has `most` on the Task that nobody dropped, and refused where the Task
    /// has finished, which it can have while the finding was read.
    pub fn add_finding(&self, f: &KeptFinding, most: usize) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        if matches!(
            task_row(&tx, &f.task_id)?.status,
            TaskStatus::Done | TaskStatus::Cancelled
        ) {
            return Err(WorkError::Invalid("The Task has finished.".into()));
        }
        let said = serde_json::to_string(&f.finding)?;
        let (same, held): (i64, i64) = tx.query_row(
            "SELECT COALESCE(SUM(
                        json_extract(finding, '$.path', '$.line', '$.side', '$.text')
                      = json_extract(?3, '$.path', '$.line', '$.side', '$.text')), 0), COALESCE(SUM(state <> ?4), 0)
               FROM findings WHERE task_id = ?1 AND reviewer = ?2",
            params![
                f.task_id.as_str(),
                f.reviewer,
                said,
                wire(FindingState::Dropped)?
            ],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        if same > 0 {
            return Ok(true);
        }
        if held >= most as i64 {
            return Ok(false);
        }
        insert(&tx, f)?;
        tx.commit()?;
        Ok(true)
    }

    /// A Task's findings that nobody dropped, in the order they were kept.
    pub fn findings(&self, task: &TaskId) -> Result<Vec<KeptFinding>> {
        of(&self.conn.lock(), task)
    }

    /// What `reviewer` said in its run `run`, on every Task, dropped ones too: the first
    /// [`RUN_FINDINGS`]. Both, because a reviewer may choose its own run's id and Tervin gives it
    /// its name.
    pub fn findings_of_run(&self, reviewer: &str, run: &str) -> Result<Vec<KeptFinding>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT * FROM findings WHERE reviewer = ?1 AND run_id = ?2 ORDER BY rowid LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![reviewer, run, RUN_FINDINGS], |row| Ok(row_of(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Verify or drop one of a Task's findings, and answer it as it then stands: a dropped one
    /// stays dropped, and one already verified keeps who did it and when. `None` where the Task
    /// has no such finding.
    pub fn judge_finding(
        &self,
        task: &TaskId,
        id: &str,
        state: FindingState,
        by: &str,
        at: Timestamp,
    ) -> Result<Option<KeptFinding>> {
        if state == FindingState::Candidate {
            return Err(WorkError::Invalid(
                "A finding is judged by verifying or dropping it.".into(),
            ));
        }
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE findings SET state = ?3, judged_by = ?4, judged_at = ?5
              WHERE id = ?1 AND task_id = ?2 AND state <> ?6 AND state <> ?3",
            params![
                id,
                task.as_str(),
                wire(state)?,
                by,
                rfc3339(&at),
                wire(FindingState::Dropped)?
            ],
        )?;
        let now = tx
            .query_row(
                "SELECT * FROM findings WHERE id = ?1 AND task_id = ?2",
                params![id, task.as_str()],
                |row| Ok(row_of(row)),
            )
            .optional()?
            .transpose()?;
        tx.commit()?;
        Ok(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::findings::{ReviewFinding, Side};
    use crate::model::{MoveActor, Task};
    use tempfile::TempDir;
    use tervin_core::{ExecutionMode, Isolation};

    fn board() -> (TempDir, Store, TaskId) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("board.sqlite3")).unwrap();
        let id = task(&store, "A");
        (dir, store, id)
    }

    fn task(store: &Store, key: &str) -> TaskId {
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
            branch: None,
            worktree: Some(format!("/w/{key}")),
            port: None,
            thread_id: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
        };
        store.create_task(&task, &MoveActor::Person).unwrap();
        task.id
    }

    fn finding(id: &str, task: &TaskId) -> KeptFinding {
        KeptFinding {
            id: id.into(),
            task_id: task.clone(),
            run_id: "rv-1".into(),
            reviewer: "partner".into(),
            head: Some("abc".into()),
            finding: ReviewFinding {
                id: None,
                path: "src/lib.rs".into(),
                line: 2,
                end_line: Some(3),
                side: Side::Old,
                severity: Some("blocking".into()),
                text: "Off by one.".into(),
                failing_case: None,
                evidence: Some("seen".into()),
                cut: vec!["evidence".into()],
            },
            patch: Some("@@ -1 +1 @@\n-a\n+b".into()),
            diff_mark: "1a.2b".into(),
            not_drawn: 4,
            state: FindingState::Candidate,
            judged_by: None,
            judged_at: None,
            created_at: tervin_core::now(),
        }
    }

    #[test]
    fn a_board_file_before_the_findings_step_upgrades_with_none() {
        let (dir, store, task) = board();
        let path = dir.path().join("board.sqlite3");
        drop(store);
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("DROP TABLE findings; PRAGMA user_version = 20;")
            .unwrap();
        drop(conn);
        let store = Store::open(&path).unwrap();
        assert!(store.findings(&task).unwrap().is_empty());
    }

    #[test]
    fn a_finding_reads_back_with_its_reviewer_and_candidate_state() {
        let (dir, store, task) = board();
        let kept = [finding("a", &task), finding("b", &task)];
        store.save_findings(&kept).unwrap();
        drop(store);
        let store = Store::open(&dir.path().join("board.sqlite3")).unwrap();
        assert_eq!(store.findings(&task).unwrap(), kept);
        // A run is kept whole or not at all: "b" is already there.
        let again = [finding("c", &task), finding("b", &task)];
        assert!(store.save_findings(&again).is_err());
        assert_eq!(store.findings(&task).unwrap(), kept);
    }

    #[test]
    fn verifying_records_by_whom_and_when() {
        let (_dir, store, first) = board();
        let other = task(&store, "B");
        store.save_findings(&[finding("a", &first)]).unwrap();
        let at = tervin_core::now();
        let judge = |task: &TaskId, state, by: &str, at| {
            store.judge_finding(task, "a", state, by, at).unwrap()
        };
        assert_eq!(judge(&other, FindingState::Verified, "person", at), None);
        assert_eq!(store.findings(&first).unwrap()[0].judged_by, None);

        let kept = judge(&first, FindingState::Verified, "person", at).unwrap();
        assert_eq!(kept.state, FindingState::Verified);
        assert_eq!(kept.judged_by.as_deref(), Some("person"));
        assert_eq!(kept.judged_at, Some(at));
        let later = at + jiff::SignedDuration::from_secs(5);
        // Verified once: the second press does not rewrite who saw it, or when.
        let again = judge(&first, FindingState::Verified, "block b1", later).unwrap();
        assert_eq!(again, kept);
        let back = store.judge_finding(&first, "a", FindingState::Candidate, "person", later);
        assert!(back.is_err());
        assert_eq!(store.findings(&first).unwrap(), [kept]);

        judge(&first, FindingState::Dropped, "person", later).unwrap();
        assert!(store.findings(&first).unwrap().is_empty());
        let dropped = judge(&first, FindingState::Verified, "person", later).unwrap();
        assert_eq!(dropped.state, FindingState::Dropped, "a drop is not undone");
    }

    #[test]
    fn a_finding_is_not_added_to_a_task_that_finished_meanwhile() {
        let (_dir, store, id) = board();
        assert!(store.add_finding(&finding("a", &id), 9).unwrap());
        store
            .conn
            .lock()
            .execute(
                "UPDATE tasks SET status = ?1",
                [wire(TaskStatus::Done).unwrap()],
            )
            .unwrap();
        let mut late = finding("b", &id);
        late.finding.line = 9;
        assert!(store.add_finding(&late, 9).is_err());
        assert_eq!(store.findings(&id).unwrap().len(), 1);
    }
}
