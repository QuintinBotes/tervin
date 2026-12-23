//! Arenas and their lanes (spec 031): two to four agents on one Task, and the one pick.
//!
//! A lane carries its own launch claim, because `tasks.thread_id` can name one Thread and the
//! Task holds none of them until a person picks. Picking copies the lane's four launch columns
//! onto the Task, which makes it an ordinary Task under review; the verdict's own transaction
//! closes the arena.

use super::{
    add_column_if_missing, check_launch, forget_task_gates, free_port, insert_transition, parse_ts,
    parse_ts_opt, refuse_pending_verdict_departure, rfc3339, task_row, unwire, wire, writing,
    Result, Store, WorkError,
};
use crate::model::{
    mint_id, Arena, ArenaLane, ArenaOpinion, Criterion, LaneOutcome, MoveActor, Role, Task,
};
use crate::status::{can_transition, TaskStatus};
use rusqlite::{params, Connection, OptionalExtension, Row};
use std::path::Path;
use tervin_core::{GateKind, Isolation, RoleId, TaskId, ThreadId, Timestamp, Verdict};

/// The schema step for spec 031: two new tables and nothing else, so one function the batch
/// runs too.
pub(super) fn step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS arenas (
            id          TEXT PRIMARY KEY,
            -- One arena per Task, ever: its lanes are the only record of who was asked.
            task_id     TEXT NOT NULL UNIQUE REFERENCES tasks(id) ON DELETE CASCADE,
            base_sha    TEXT NOT NULL,
            reserved_at TEXT NOT NULL,
            -- A lane's letter. NULL until a person picks.
            picked      TEXT,
            picked_at   TEXT,
            closed_at   TEXT,
            -- The verdict that closed it, NULL where no lane started. Read back to decide
            -- whether the other lanes' checkouts may go, so no caller has to remember which
            -- press recorded it.
            verdict     TEXT
        );
        CREATE TABLE IF NOT EXISTS arena_lanes (
            arena_id      TEXT NOT NULL REFERENCES arenas(id) ON DELETE CASCADE,
            letter        TEXT NOT NULL,
            thread_id     TEXT NOT NULL UNIQUE,
            profile_id    TEXT NOT NULL,
            profile_name  TEXT NOT NULL,
            runtime_id    TEXT NOT NULL,
            model         TEXT,
            effort        TEXT,
            -- Written at reservation, before git makes either, so a lane whose launch was
            -- interrupted still says where its work would be.
            branch        TEXT NOT NULL,
            worktree      TEXT NOT NULL,
            -- Held as a Task's is: until the Task is deleted.
            port          INTEGER,
            prompt_sha256 TEXT NOT NULL,
            outcome       TEXT NOT NULL,
            claimed_at    TEXT NOT NULL,
            ended_at      TEXT,
            note          TEXT,
            PRIMARY KEY (arena_id, letter)
        );
        "#,
    )?;
    Ok(())
}

/// The schema step for a handoff arena (spec 031 T044): who the Task was taken from, all NULL where
/// that was nobody, which is what every arena before it was.
pub(super) fn maker_step(conn: &Connection) -> Result<()> {
    for column in ["from_thread", "from_branch", "from_worktree"] {
        add_column_if_missing(conn, "arenas", column, "TEXT")?;
    }
    Ok(())
}

/// The schema step for a judge's opinions (spec 031 US4): one new table. A row is written once,
/// when the judge ended, and nothing changes it after.
pub(super) fn opinion_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS arena_opinions (
            thread_id     TEXT PRIMARY KEY,
            arena_id      TEXT NOT NULL REFERENCES arenas(id) ON DELETE CASCADE,
            profile_name  TEXT NOT NULL,
            runtime_id    TEXT NOT NULL,
            model         TEXT,
            -- JSON: each lane's letter and the commit its change was shown up to.
            shown         TEXT NOT NULL,
            prompt_sha256 TEXT NOT NULL,
            -- Its last message as it wrote it, or why there is none.
            answer        TEXT,
            problem       TEXT,
            at            TEXT NOT NULL
        );
        "#,
    )?;
    Ok(())
}

fn opinion_from_row(row: &Row<'_>) -> Result<ArenaOpinion> {
    let thread: String = row.get("thread_id")?;
    Ok(ArenaOpinion {
        profile_name: row.get("profile_name")?,
        runtime_id: row.get("runtime_id")?,
        model: row.get("model")?,
        shown: serde_json::from_str(&row.get::<_, String>("shown")?).map_err(|e| {
            WorkError::Invalid(format!("A judge's opinion {thread} is unreadable: {e}"))
        })?,
        prompt_sha256: row.get("prompt_sha256")?,
        answer: row.get("answer")?,
        problem: row.get("problem")?,
        at: parse_ts(
            "arena_opinions",
            "at",
            &thread,
            &row.get::<_, String>("at")?,
        )?,
        thread_id: ThreadId::from_external(thread),
    })
}

fn read(conn: &Connection, task: &TaskId) -> Result<Option<Arena>> {
    let Some(mut arena) = conn
        .query_row(
            "SELECT * FROM arenas WHERE task_id = ?1",
            [task.as_str()],
            |row| Ok(arena_from_row(row)),
        )
        .optional()?
        .transpose()?
    else {
        return Ok(None);
    };
    let mut stmt = conn.prepare("SELECT * FROM arena_lanes WHERE arena_id = ?1 ORDER BY letter")?;
    let rows = stmt.query_map([&arena.id], |row| Ok(lane_from_row(row)))?;
    arena.lanes = rows
        .collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .collect::<Result<_>>()?;
    Ok(Some(arena))
}

fn arena_from_row(row: &Row<'_>) -> Result<Arena> {
    let id: String = row.get("id")?;
    let ts_opt = |column| parse_ts_opt("arenas", column, &id, row.get(column)?);
    Ok(Arena {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        base_sha: row.get("base_sha")?,
        reserved_at: parse_ts(
            "arenas",
            "reserved_at",
            &id,
            &row.get::<_, String>("reserved_at")?,
        )?,
        picked: row.get("picked")?,
        picked_at: ts_opt("picked_at")?,
        closed_at: ts_opt("closed_at")?,
        verdict: row
            .get::<_, Option<String>>("verdict")?
            .map(|word| unwire("arenas", "verdict", &id, &word))
            .transpose()?,
        lanes: Vec::new(),
        id,
    })
}

fn lane_from_row(row: &Row<'_>) -> Result<ArenaLane> {
    let thread: String = row.get("thread_id")?;
    Ok(ArenaLane {
        letter: row.get("letter")?,
        profile_id: row.get("profile_id")?,
        profile_name: row.get("profile_name")?,
        runtime_id: row.get("runtime_id")?,
        model: row.get("model")?,
        effort: row.get("effort")?,
        branch: row.get("branch")?,
        worktree: row.get("worktree")?,
        port: row.get("port")?,
        prompt_sha256: row.get("prompt_sha256")?,
        outcome: unwire(
            "arena_lanes",
            "outcome",
            &thread,
            &row.get::<_, String>("outcome")?,
        )?,
        claimed_at: parse_ts(
            "arena_lanes",
            "claimed_at",
            &thread,
            &row.get::<_, String>("claimed_at")?,
        )?,
        ended_at: parse_ts_opt("arena_lanes", "ended_at", &thread, row.get("ended_at")?)?,
        note: row.get("note")?,
        thread_id: ThreadId::from_external(thread),
    })
}

/// A single launch beside an arena still being decided would be a lane nobody compares.
pub(super) fn refuse_an_open_arena(conn: &Connection, task: &TaskId) -> Result<()> {
    if read(conn, task)?.is_some_and(|arena| arena.closed_at.is_none()) {
        return Err(WorkError::Invalid(ARENA_OPEN.into()));
    }
    Ok(())
}

/// Close the Task's arena with the verdict being recorded, in that verdict's transaction.
///
/// Approve and Send back are about one lane's work, so they need a pick; Reject is about none
/// and does not. An arena already closed is history and is left as it is.
pub(super) fn close(
    conn: &Connection,
    task: &TaskId,
    verdict: Verdict,
    at: Timestamp,
) -> Result<()> {
    let Some(arena) = read(conn, task)?.filter(|arena| arena.closed_at.is_none()) else {
        return Ok(());
    };
    if verdict != Verdict::Reject && arena.picked.is_none() {
        return Err(WorkError::Invalid(ARENA_UNPICKED.into()));
    }
    conn.execute(
        "UPDATE arenas SET closed_at = ?2, verdict = ?3 WHERE id = ?1",
        params![arena.id, rfc3339(&at), wire(verdict)?],
    )?;
    Ok(())
}

/// Why a Task whose arena is undecided takes no ordinary launch.
pub const ARENA_OPEN: &str = "This Task has an arena no verdict has closed. Move it to In \
     progress and then to Review, pick a lane or reject it, then launch again.";
/// Why an arena nobody picked from takes no Approve and no Send back.
pub const ARENA_UNPICKED: &str = "Pick a lane first.";
/// Why a launched Task takes no arena.
pub const ARENA_LAUNCHED: &str = "This Task was launched before, and an arena starts from a Task \
     that never was. File a new Task for it, or use Start agent run.";

/// Why a Task handed over has no second arena.
pub const ARENA_SPENT: &str = "This Task had an arena before, and a Task has one. Hand it to one \
     agent instead.";

impl Store {
    /// A Task's arena with its lanes, open or closed.
    pub fn arena(&self, task: &TaskId) -> Result<Option<Arena>> {
        read(&self.conn.lock(), task)
    }

    /// Keep what a judge of this Task's arena answered. Once: a second row for one Thread is
    /// refused rather than written over the first.
    pub fn add_arena_opinion(&self, task: &TaskId, said: &ArenaOpinion) -> Result<()> {
        let shown = serde_json::to_string(&said.shown)
            .map_err(|e| WorkError::Invalid(format!("What the judge was shown: {e}")))?;
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let written = tx.execute(
            "INSERT INTO arena_opinions (thread_id, arena_id, profile_name, runtime_id, model,
                 shown, prompt_sha256, answer, problem, at)
             SELECT ?1, id, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 FROM arenas WHERE task_id = ?2",
            params![
                said.thread_id.as_str(),
                task.as_str(),
                said.profile_name,
                said.runtime_id,
                said.model,
                shown,
                said.prompt_sha256,
                said.answer,
                said.problem,
                rfc3339(&said.at),
            ],
        )?;
        if written == 0 {
            return Err(WorkError::Invalid(
                "The Task of this arena was deleted.".into(),
            ));
        }
        tx.commit()?;
        Ok(())
    }

    /// Every judge's opinion of a Task's arena, newest first.
    pub fn arena_opinions(&self, task: &TaskId) -> Result<Vec<ArenaOpinion>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT arena_opinions.* FROM arena_opinions JOIN arenas ON arenas.id = arena_id
              WHERE task_id = ?1 ORDER BY at DESC, arena_opinions.rowid DESC",
        )?;
        let rows = stmt.query_map([task.as_str()], |row| Ok(opinion_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// The Task and letter of the arena lane a Thread or a checkout belongs to.
    pub fn arena_lane_of(
        &self,
        thread: Option<&ThreadId>,
        worktree: Option<&Path>,
    ) -> Result<Option<(TaskId, String)>> {
        Ok(self
            .conn
            .lock()
            .query_row(
                "SELECT arenas.task_id, letter FROM arena_lanes
                   JOIN arenas ON arenas.id = arena_id
                  WHERE thread_id = ?1 OR worktree = ?2",
                params![
                    thread.map(ThreadId::as_str),
                    worktree.map(|path| path.display().to_string())
                ],
                |row| Ok((TaskId::from_external(row.get::<_, String>(0)?), row.get(1)?)),
            )
            .optional()?)
    }

    /// Claim every lane at once, in the transaction that checks what the preview showed. A
    /// refusal claims none of them.
    ///
    /// `from` is the Thread a handoff takes the Task from, which gives its checkout up in the same
    /// write and has it back where no lane starts.
    #[allow(
        clippy::too_many_arguments,
        reason = "each is one thing the preview showed, and its one caller has them apart"
    )]
    pub fn reserve_arena(
        &self,
        expected: &Task,
        criteria: &[Criterion],
        approved_hash: Option<&str>,
        role: Option<&Role>,
        base_sha: &str,
        lanes: &[ArenaLane],
        from: Option<&ThreadId>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        check_launch(&tx, expected, criteria, approved_hash, from, role)?;
        // `check_launch` compared the row with `expected`, so these are the stored columns.
        let had = read(&tx, &expected.id)?.is_some();
        if from.is_some() && had {
            return Err(WorkError::Invalid(ARENA_SPENT.into()));
        }
        if from.is_none()
            && (had
                || expected.branch.is_some()
                || expected.worktree.is_some()
                || expected.port.is_some())
        {
            return Err(WorkError::Invalid(ARENA_LAUNCHED.into()));
        }
        let id = mint_id("arena");
        let at = rfc3339(&tervin_core::now());
        // The three are the maker's, where there is one: a Task held by nobody has none of them.
        tx.execute(
            "INSERT INTO arenas (id, task_id, base_sha, reserved_at, from_thread, from_branch,
                 from_worktree) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                expected.id.as_str(),
                base_sha,
                at,
                from.map(ThreadId::as_str),
                expected.branch,
                expected.worktree,
            ],
        )?;
        if from.is_some() {
            tx.execute(
                "UPDATE tasks SET thread_id = NULL, branch = NULL, worktree = NULL, updated_at = ?2
                  WHERE id = ?1",
                params![expected.id.as_str(), at],
            )?;
        }
        for lane in lanes {
            tx.execute(
                "INSERT INTO arena_lanes (arena_id, letter, thread_id, profile_id, profile_name,
                     runtime_id, model, effort, branch, worktree, prompt_sha256, outcome, claimed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    id,
                    lane.letter,
                    lane.thread_id.as_str(),
                    lane.profile_id,
                    lane.profile_name,
                    lane.runtime_id,
                    lane.model,
                    lane.effort,
                    lane.branch,
                    lane.worktree,
                    lane.prompt_sha256,
                    wire(LaneOutcome::Claimed)?,
                    rfc3339(&lane.claimed_at),
                ],
            )?;
        }
        forget_task_gates(&tx, &expected.id)?;
        tx.commit()?;
        Ok(())
    }

    /// Whether a reserved lane may still start: its claim is unspent, no verdict came first, and
    /// the Task was not finished with otherwise since.
    pub fn arena_lane_may_start(&self, thread: &ThreadId) -> Result<()> {
        let conn = self.conn.lock();
        let task = task_row(&conn, &claimed(&conn, thread)?)?;
        if task.archived_at.is_some()
            || matches!(task.status, TaskStatus::Done | TaskStatus::Cancelled)
        {
            return Err(WorkError::Invalid(
                "Its Task was archived, finished or cancelled before this lane started. Nothing \
                 was started."
                    .into(),
            ));
        }
        Ok(())
    }

    /// The Task an open arena took from this Thread or checkout, and may still give back to it.
    pub fn arena_took_from(
        &self,
        thread: Option<&ThreadId>,
        worktree: &Path,
    ) -> Result<Option<TaskId>> {
        Ok(self
            .conn
            .lock()
            .query_row(
                "SELECT task_id FROM arenas
                  WHERE closed_at IS NULL AND (from_thread = ?1 OR from_worktree = ?2)",
                params![thread.map(ThreadId::as_str), worktree.display().to_string()],
                |row| Ok(TaskId::from_external(row.get::<_, String>(0)?)),
            )
            .optional()?)
    }

    /// Record a lane's port before its agent receives it.
    pub fn allocate_arena_lane_port(
        &self,
        thread: &ThreadId,
        range: std::ops::RangeInclusive<u16>,
    ) -> Result<u16> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        claimed(&tx, thread)?;
        let port = free_port(&tx, range)?;
        tx.execute(
            "UPDATE arena_lanes SET port = ?2 WHERE thread_id = ?1",
            params![thread.as_str(), port],
        )?;
        tx.commit()?;
        Ok(port)
    }

    /// Record that a lane's agent started, moving the Task to In progress with the first one.
    ///
    /// The Task is left where it is when a person has moved it since: a lane that starts late
    /// must not take a card back out of Review.
    pub fn finish_arena_lane(
        &self,
        thread: &ThreadId,
        worktree: &str,
        role: Option<&RoleId>,
        tier: Isolation,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let task = task_row(&tx, &claimed(&tx, thread)?)?;
        let first: bool = tx.query_row(
            "SELECT NOT EXISTS(SELECT 1 FROM arena_lanes JOIN arenas ON arenas.id = arena_id
              WHERE arenas.task_id = ?1 AND outcome IN ('running', 'stopped'))",
            [task.id.as_str()],
            |row| row.get(0),
        )?;
        tx.execute(
            "UPDATE arena_lanes SET outcome = ?2, worktree = ?3 WHERE thread_id = ?1",
            params![thread.as_str(), wire(LaneOutcome::Running)?, worktree],
        )?;
        let at = tervin_core::now();
        if first {
            // Whatever column it is in: a project's check is run on this machine only where this
            // says the agents worked on it.
            tx.execute(
                "UPDATE tasks SET isolation = ?2 WHERE id = ?1",
                params![task.id.as_str(), wire(tier)?],
            )?;
        }
        if first
            && (task.status == TaskStatus::InProgress
                || can_transition(task.status, TaskStatus::InProgress))
            && refuse_pending_verdict_departure(&tx, &task, TaskStatus::InProgress).is_ok()
        {
            // As `finish_task_launch` resolves a Role deleted since the claim to none (#255).
            tx.execute(
                "UPDATE tasks SET status = ?2, updated_at = ?3, role_id =
                    (SELECT id FROM roles WHERE id = ?4 AND project_root IN (?5, ''))
                  WHERE id = ?1",
                params![
                    task.id.as_str(),
                    TaskStatus::InProgress.as_str(),
                    rfc3339(&at),
                    role.map(RoleId::as_str),
                    task.project_root
                ],
            )?;
            if task.status != TaskStatus::InProgress {
                insert_transition(
                    &tx,
                    &task.id,
                    Some(task.status),
                    TaskStatus::InProgress,
                    &MoveActor::Person,
                    Some("The first lane of an arena started."),
                    at,
                )?;
            }
        }
        let task = task_row(&tx, &task.id)?;
        tx.commit()?;
        Ok(task)
    }

    /// Record that a lane's agent did not start, and why. The arena closes with the last one,
    /// so the Task can be launched again, and one that was handed over is its maker's again. A lane
    /// already past its claim is left as it is.
    pub fn fail_arena_lane(&self, thread: &ThreadId, why: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let at = rfc3339(&tervin_core::now());
        tx.execute(
            "UPDATE arena_lanes SET outcome = 'failed', ended_at = ?2, note = ?3
              WHERE thread_id = ?1 AND outcome = 'claimed'",
            params![thread.as_str(), at, why],
        )?;
        let arena: Option<String> = tx
            .query_row(
                "SELECT arena_id FROM arena_lanes WHERE thread_id = ?1",
                [thread.as_str()],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(arena) = arena {
            close_where_none_started(&tx, &arena, &at)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// The Tasks an open arena took from a Thread, with a lane that was reserved and never
    /// started. Its launch may still be under way: whoever asks has to see that nobody holds it.
    pub fn unstarted_handoffs(&self) -> Result<Vec<TaskId>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&format!(
            "SELECT task_id FROM arenas WHERE closed_at IS NULL AND from_thread IS NOT NULL
                AND EXISTS (SELECT 1 FROM arena_lanes WHERE arena_id = arenas.id AND {UNSTARTED})"
        ))?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        rows.map(|id| Ok(TaskId::from_external(id?))).collect()
    }

    /// Fail the lanes of such a Task whose launch ended with its process, and answer whether its
    /// maker holds it again.
    pub fn abandon_unstarted_lanes(&self, task: &TaskId, why: &str) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let at = rfc3339(&tervin_core::now());
        let arena: Option<String> = tx
            .query_row(
                "SELECT id FROM arenas
                  WHERE task_id = ?1 AND closed_at IS NULL AND from_thread IS NOT NULL",
                [task.as_str()],
                |row| row.get(0),
            )
            .optional()?;
        let Some(arena) = arena else {
            return Ok(false);
        };
        tx.execute(
            &format!(
                "UPDATE arena_lanes SET outcome = 'failed', ended_at = ?2, note = ?3
                  WHERE arena_id = ?1 AND {UNSTARTED}"
            ),
            params![arena, at, why],
        )?;
        let given_back = close_where_none_started(&tx, &arena, &at)?;
        tx.commit()?;
        Ok(given_back)
    }

    /// Record that the window holding a lane's agent saw it stop. Its checkout and number stay.
    pub fn end_arena_lane(&self, thread: &ThreadId) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE arena_lanes SET outcome = 'stopped', ended_at = ?2
              WHERE thread_id = ?1 AND outcome IN ('claimed', 'running')",
            params![thread.as_str(), rfc3339(&tervin_core::now())],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Whether a Thread is a lane of an open arena, which a resume needs it to be. Its row says
    /// running again before the agent does, so no other window takes its checkout for free.
    pub fn resume_arena_lane(&self, thread: &ThreadId) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let open = tx.execute(
            "UPDATE arena_lanes SET outcome = 'running', ended_at = NULL
              WHERE thread_id = ?1 AND outcome IN ('running', 'stopped')
                AND EXISTS (SELECT 1 FROM arenas WHERE id = arena_id AND closed_at IS NULL)",
            [thread.as_str()],
        )?;
        tx.commit()?;
        Ok(open > 0)
    }

    /// Say on a lane why its checkout was kept, or that it is gone.
    pub fn note_arena_lane(&self, thread: &ThreadId, note: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE arena_lanes SET note = ?2 WHERE thread_id = ?1",
            params![thread.as_str(), note],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Record a person's pick and make the lane's work the Task's, in one transaction.
    pub fn pick_arena_lane(&self, id: &TaskId, letter: &str, at: Timestamp) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let task = task_row(&tx, id)?;
        let arena = read(&tx, id)?
            .filter(|arena| arena.closed_at.is_none())
            .ok_or_else(|| {
                WorkError::Invalid("This Task has no open arena to pick from.".into())
            })?;
        if let Some(picked) = &arena.picked {
            return Err(WorkError::Invalid(format!(
                "Lane {} is already this arena's pick. Send the Task back or reject it to change course.",
                picked.to_uppercase()
            )));
        }
        if task.status != TaskStatus::InReview || task.archived_at.is_some() {
            return Err(WorkError::Invalid(
                "Move the Task to Review before picking a lane.".into(),
            ));
        }
        let lane = arena
            .lanes
            .iter()
            .find(|lane| lane.letter == letter)
            .ok_or_else(|| WorkError::Invalid(format!("This arena has no lane {letter}.")))?;
        if lane.outcome == LaneOutcome::Failed
            || (lane.outcome == LaneOutcome::Claimed && lane.port.is_none())
        {
            return Err(WorkError::Invalid(format!(
                "Lane {} did not start, so there is no work of its to pick.",
                letter.to_uppercase()
            )));
        }
        tx.execute(
            "UPDATE arenas SET picked = ?2, picked_at = ?3 WHERE id = ?1",
            params![arena.id, letter, rfc3339(&at)],
        )?;
        tx.execute(
            "UPDATE tasks SET thread_id = ?2, branch = ?3, worktree = ?4, port = ?5,
                              updated_at = ?6 WHERE id = ?1",
            params![
                id.as_str(),
                lane.thread_id.as_str(),
                lane.branch,
                lane.worktree,
                lane.port,
                rfc3339(&at)
            ],
        )?;
        // The open request was made while the Task named no Thread; the answer is about this one.
        tx.execute(
            "UPDATE gate_requests SET thread_id = ?2
              WHERE task_id = ?1 AND kind = ?3 AND answered_at IS NULL",
            params![id.as_str(), lane.thread_id.as_str(), wire(GateKind::Pr)?],
        )?;
        let task = task_row(&tx, id)?;
        tx.commit()?;
        Ok(task)
    }
}

/// A lane has its port in the write before its agent is started, so one without was never started.
/// One with a port and still claimed may have an agent, and nothing says it has not.
const UNSTARTED: &str = "outcome = 'claimed' AND port IS NULL";

/// Close an arena whose every lane failed to start, and give a Task it took from a Thread back to
/// that Thread. Answers whether it did, which it does not where a verdict closed it first.
fn close_where_none_started(conn: &Connection, arena: &str, at: &str) -> Result<bool> {
    let closed = conn.execute(
        "UPDATE arenas SET closed_at = ?2
          WHERE id = ?1 AND closed_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM arena_lanes
                             WHERE arena_id = arenas.id AND outcome <> 'failed')",
        params![arena, at],
    )?;
    if closed == 0 {
        return Ok(false);
    }
    let given_back = conn.execute(
        "UPDATE tasks SET thread_id = a.from_thread, branch = a.from_branch,
                worktree = a.from_worktree, updated_at = ?2
           FROM arenas AS a
          WHERE a.id = ?1 AND tasks.id = a.task_id AND a.from_thread IS NOT NULL
            -- A lane picked while it was starting holds the Task, and it never started either.
            AND (tasks.thread_id IS NULL OR tasks.thread_id IN
                 (SELECT thread_id FROM arena_lanes WHERE arena_id = a.id))",
        params![arena, at],
    )?;
    Ok(given_back > 0)
}

/// The Task of a lane whose claim is unspent, in an arena no verdict has closed.
fn claimed(conn: &Connection, thread: &ThreadId) -> Result<TaskId> {
    conn.query_row(
        "SELECT arenas.task_id FROM arena_lanes JOIN arenas ON arenas.id = arena_id
          WHERE thread_id = ?1 AND outcome = 'claimed' AND closed_at IS NULL",
        [thread.as_str()],
        |row| row.get::<_, String>(0),
    )
    .optional()?
    .map(TaskId::from_external)
    .ok_or_else(|| {
        WorkError::Invalid(
            "This lane's arena was decided before the lane started. Nothing was started.".into(),
        )
    })
}
