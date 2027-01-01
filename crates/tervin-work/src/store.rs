//! The board's database: the tables, their migration, and every query.
//!
//! **A file of its own, and not `block-engine`'s.** `PRAGMA user_version` is one number
//! per database, so two crates migrating the same file would each stamp it with their
//! own schema version and each refuse the other's. That is the mechanical reason. The
//! product reason is the ledger: `block-engine`'s file carries `runs`, which is sealed
//! and append-only under triggers, and the board's rows are edited constantly. Keeping
//! the two apart means nothing here can be the thing that breaks a chain.
//!
//! The migration is `block-engine`'s mechanism copied on purpose rather than invented
//! again: `CREATE TABLE IF NOT EXISTS` in one batch that runs on every open, a numbered
//! step only for a change the batch cannot express, and the stamp written inside the
//! same transaction as the steps so the two cannot disagree. What is *not* copied is
//! `block-engine`'s `ADOPTED_VERSION`, and [`Store::version_to_upgrade_from`] says why.
//!
//! Three tables of spec section 8.3 are absent from this file, and their absence is the
//! point: `identity` has no reader, since team sign-in is not built, and a table with no
//! reader looks like a feature that exists. `knowledge_chunks` and `knowledge_vectors`
//! are spec 014's, whose index of a project's text is a file of its own.

mod arena;
pub mod findings;
pub mod merge_queue;

pub use arena::{ARENA_LAUNCHED, ARENA_OPEN, ARENA_SPENT, ARENA_UNPICKED};

use crate::board_rules::{
    check_pair, in_acting_order, trip_sentence, BoardRule, BoardRuleDraft, RULE_MOVES_PER_CHANGE,
};
use crate::model::{
    mint_id, note_text, Criterion, CycleTimes, DeadlineKind, Decision, DecisionSource, Delivery,
    GateAnswer, GateRequest, GateWaits, Integration, IntegrationTest, LineComment, MemoryNote,
    MoveActor, NoteAuthor, NoteDecision, NoteState, ProjectGate, Role, RoleGlyph, RouteRating,
    RouteRecord, Spec, SpecQuestion, Task, TaskGate, TaskIssue, TaskPullRequest, TaskTransition,
    VerdictCounts, VerdictEntry, VerdictList, VerdictRecord, MOST_PROPOSED, VERDICT_LIST_CAP,
};
use crate::routines::{
    FireOutcome, Routine, RoutineDraft, RoutineFire, RoutineFireTask, Schedule, MAX_ROUTINE_NAME,
};
use crate::status::{can_transition, status_for, TaskStatus};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Row, TransactionBehavior};
use std::path::Path;
use tervin_core::work::Holder;
use tervin_core::{
    ExecutionMode, GateKind, Isolation, RoleId, SpecId, SpecStatus, TaskId, ThreadId, Timestamp,
    Verdict,
};

/// The schema this build writes, and the highest one it will open.
///
/// Twenty-five since #849's three `spec_questions` columns (twenty-four was #850's
/// `arena_opinions`, twenty-three #857's two `base` columns, twenty-two spec 031's handoff arena,
/// twenty-one spec 043's `findings`, twenty was spec 013's `merge_queue`, nineteen spec
/// 030's `routines`, eighteen spec 031's `arenas` and `arena_lanes`,
/// seventeen spec 043's `line_comments`, sixteen spec 032's `decisions`, fifteen spec
/// 002's `routes`, thirteen spec 023's `task_criteria.spec_criterion`, twelve spec 015's
/// `integrations` and `notifications`, eleven spec 001's `task_issues`), and it
/// is its own number rather than a continuation of `block-engine`'s: this is a different file
/// with a version of its own, and borrowing that crate's number would make two unrelated
/// schemas move together for the rest of the product's life.
///
/// **Why there is a 4 when 3 never shipped: a version number written by any commit
/// anyone could have run is spent.** Step 3 was revised in place once, on the argument
/// that version 3 had not landed on the integration branch. That argument is wrong, and
/// the failure it would have caused is worse than the one it was weighed against.
/// `paths::board_db()` lives in the user's data directory, which every worktree shares,
/// so anyone who launched the app from *any* build of this branch has a file stamped 3;
/// and [`Store::migrate`] returns early on a file already stamped current, so such a file
/// would run neither the revised step nor the `CREATE` batch. It would hold no
/// `plan_approvals` and no `tasks.plan_id`, and every task creation on it would fail for
/// ever. "Never landed on the branch" is not "never ran on a machine", and on a shared
/// data directory the second cannot be proved. Step 3 is therefore frozen exactly as it
/// shipped and step 4 repairs both of the shapes that carry the number 3.
const SCHEMA_VERSION: i64 = 26;

/// What one numbered step does.
///
/// **Almost every step is a batch of SQL, and step 4 cannot be**, which is the whole
/// reason this is a type rather than a `&str`. Two different shapes were stamped version
/// 3, one of them holding `tasks.plan_id` and one not, and SQLite has no `ADD COLUMN IF
/// NOT EXISTS`: a step that added the column would fail on the shape that has it and a
/// step that skipped it would leave the shape that does not. So the repair has to read
/// `PRAGMA table_info` before it can know which file it is looking at, and the type
/// records that this was needed rather than leaving it as a surprise in one arm.
enum Upgrade {
    /// A batch of SQL, which is what a step normally is.
    Sql(&'static str),
    /// A step that has to look at the shape in front of it before it can write.
    Shaped(fn(&Connection) -> Result<()>),
}

/// Ordered steps that bring an older database forward, oldest first.
///
/// A step belongs here when a change can be expressed neither by one more `CREATE TABLE
/// IF NOT EXISTS` in the batch nor by adding a column to a table that already exists,
/// which in practice means a table that has to be rebuilt, an index whose key changed, a
/// column whose stored meaning changed under it, or a backfill that must run once rather
/// than on every open. Such a change is written twice in one commit, into the batch so a
/// fresh database is created holding it and as an entry here so an existing one is
/// brought to it, and [`SCHEMA_VERSION`] rises to the new step's number in that same
/// commit or the step never runs.
///
/// **A step that has shipped is never edited again.** [`SCHEMA_VERSION`]'s own comment
/// says what that cost when it was learned; the rule it leaves is that a number any
/// build could have written is spent, and a correction is a new step rather than a
/// rewrite of an old one.
///
/// **Step 2 is ruling R16.** `paths::board_db()` is one file for the whole machine, and
/// a Spec was looked up by its slug alone, so two projects that each held a `design.md`
/// shared one row: reviewing one gave the other its identity and its approval, and
/// approving one promoted the other's Tasks. A Spec's identity is now the project root
/// and the slug together, which is a column and a different unique key, and neither can
/// be expressed by the batch alone on a file that already exists.
///
/// `declared_id` arrives with it and is the same ruling from the other side: the id in a
/// file's frontmatter is the file's claim about itself, it is not the row's identity, and
/// two files claiming one id is a fact to report rather than a collision to resolve.
/// Storing it is what lets any route answer "does another file in this project claim
/// this id" with one query rather than by reading the directory again.
///
/// The `DEFAULT ''` on `project_root` cannot make the new unique index fail on an
/// existing file: at schema 1 `specs_slug` already forbade two rows sharing a slug, so
/// every row collapsing to one project root is still unique on `(project_root, slug)`.
///
/// **Step 3 is R16 reaching `tasks`**, and it is written here exactly as it shipped. Two
/// things were wrong at schema 2 and each is a defect somebody would have met. A Task
/// carried no project, so the only scope available to a listing was its Spec, and the two
/// Tasks that have no Spec are the one a person files directly and the one a deleted Spec
/// leaves behind under `ON DELETE SET NULL`: a board scoped through the Spec draws
/// neither, which is work the schema promised to keep and nothing could show. And
/// `tasks_key` was unique over `key` alone, while the accepted default mints
/// `<PREFIX>-<n>` from the first four letters of the repository name, so the second
/// checkout whose directory starts alike could not file its first card at all.
///
/// `CREATE TABLE IF NOT EXISTS tasks` is repeated in it at the *schema 2* shape, which the
/// note above [`Store::migrate`]'s batch requires of any step touching a table: a
/// database stamped 1 predates `tasks` entirely, and `ALTER TABLE` on a table that is not
/// there fails with "no such table" before the batch below has had a chance to create it.
///
/// **Step 4 is the repair, and it has to be right against two different files that both
/// say 3.** [`repair_after_version_three`] says what each of them is missing.
///
/// **Step 5 is R16 reaching the third and last board noun, with R12's glyph beside it.**
/// Two columns and a different unique key, none of which the batch can express on a file
/// that already exists. What each one means for a row written before it is argued at the
/// step itself, because that is the part of a migration nobody can undo.
///
/// **Step 9 is spec 014's `memory_notes`.** Seven and eight are taken by two branches landing
/// beside this one, and the numbers are settled when they merge; the step is one function so
/// a renumber moves one line.
const UPGRADES: &[(i64, Upgrade)] = &[
    (
        2,
        Upgrade::Sql(
            r#"
    ALTER TABLE specs ADD COLUMN project_root TEXT NOT NULL DEFAULT '';
    ALTER TABLE specs ADD COLUMN declared_id TEXT;
    DROP INDEX IF EXISTS specs_slug;
    CREATE UNIQUE INDEX IF NOT EXISTS specs_project_slug ON specs(project_root, slug);
    "#,
        ),
    ),
    (
        3,
        Upgrade::Sql(
            r#"
    CREATE TABLE IF NOT EXISTS tasks (
        id             TEXT PRIMARY KEY,
        spec_id        TEXT REFERENCES specs(id) ON DELETE SET NULL,
        key            TEXT NOT NULL,
        title          TEXT NOT NULL,
        body           TEXT NOT NULL,
        status         TEXT NOT NULL,
        role_id        TEXT REFERENCES roles(id) ON DELETE SET NULL,
        execution_mode TEXT NOT NULL,
        isolation      TEXT NOT NULL,
        branch         TEXT,
        worktree       TEXT,
        port           INTEGER,
        thread_id      TEXT,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL,
        archived_at    TEXT
    );
    ALTER TABLE tasks ADD COLUMN project_root TEXT NOT NULL DEFAULT '';
    DROP INDEX IF EXISTS tasks_key;
    CREATE UNIQUE INDEX IF NOT EXISTS tasks_project_key ON tasks(project_root, key);
    CREATE INDEX IF NOT EXISTS tasks_project ON tasks(project_root);
    "#,
        ),
    ),
    (4, Upgrade::Shaped(repair_after_version_three)),
    (
        5,
        Upgrade::Sql(
            r#"
    -- The schema-4 shape of `roles`, repeated here for the reason step 3 repeats
    -- `tasks`: the steps run before the batch, and `ALTER TABLE` on a table that is not
    -- there fails with "no such table" and leaves the file at its old version for ever,
    -- with every later open failing the same way. `roles` has been in the batch since
    -- schema 1, so a file this crate wrote holds it — but "what this crate wrote" is not
    -- the same claim as "what is on somebody's disk", which is the lesson
    -- `SCHEMA_VERSION`'s own comment records, and a step that cannot be wrong about it
    -- costs four lines. It is not a statement that never fires either: this module's
    -- migration fixtures write the tables a case is about rather than a whole file, and
    -- four of them reach this step without `roles`.
    CREATE TABLE IF NOT EXISTS roles (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        colour          TEXT NOT NULL,
        default_mode    TEXT NOT NULL,
        instructions    TEXT NOT NULL,
        handoff_rules   TEXT NOT NULL,
        subagent_policy TEXT NOT NULL,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL
    );
    --
    -- **What a Role written before this becomes, and why neither value is an invention.**
    --
    -- `project_root` is empty, and empty is a record rather than a guess. Nothing on the
    -- row says which project it was for: a Role has no file on disk the way a Spec does
    -- and no parent the way a Task has its Spec, so there is no answer to read. It could
    -- be inferred from the Tasks holding it, and that is the tempting wrong move — a Role
    -- held by Tasks in two projects has no single answer, a Role held by none has no
    -- answer at all, and either way it would adopt the row into a project nobody said it
    -- belonged to, which is the sharing R16 exists to stop. The empty string cannot
    -- collide with a real value, because a project root is an absolute path.
    --
    -- The empty root is not a hiding place, and that is the difference from `specs`,
    -- which left its own pre-existing rows at '' and reachable only by asking for ''. A
    -- Spec row is rebuilt from the file the next time its project opens it, so a stranded
    -- one costs nothing; a Role is the only copy of the instructions somebody typed, and
    -- stranding it loses them. So `Store::roles` lists a Role at '' in every project —
    -- which is exactly the reach it had before this column, not a new claim about it —
    -- and saving it under a real root is what binds it to one.
    --
    -- `glyph` is empty for the same kind of reason and a sharper one. The five shapes are
    -- a closed set the design owns, and a row written before the column chose none of
    -- them. Deriving one from the name is guessing; writing `custom` is worse, because
    -- `custom` is a shape somebody picked and the interface refuses it as a stand-in for
    -- "we could not say". Empty is not one of the five, so nothing can draw a tile from
    -- it by accident, and `Role::glyph` reads it back as `None`.
    --
    -- Neither column carries a CHECK. `ALTER TABLE ... ADD COLUMN` could take one and the
    -- batch's `CREATE TABLE` could too, but SQLite does not apply a CHECK to the rows
    -- already there, so the two files would differ in what they had actually verified —
    -- the trade `tasks.plan_id` already made in this file, for the same reason. The five
    -- words are enforced in Rust, where `default_mode` is enforced as well.
    ALTER TABLE roles ADD COLUMN project_root TEXT NOT NULL DEFAULT '';
    ALTER TABLE roles ADD COLUMN glyph TEXT NOT NULL DEFAULT '';
    -- The old key was the name alone, so two projects could not each have a `Reviewer`
    -- and one project's rename could collide with a stranger's. Dropping it cannot fail
    -- on the new index: every name on the file was already unique, so every
    -- (project_root, name) pair is too, whichever root a row ends up under.
    DROP INDEX IF EXISTS roles_name;
    CREATE UNIQUE INDEX IF NOT EXISTS roles_project_name ON roles(project_root, name);
    CREATE INDEX IF NOT EXISTS roles_project ON roles(project_root);
    "#,
        ),
    ),
    (6, Upgrade::Shaped(pull_request_step)),
    (8, Upgrade::Shaped(roles_and_limits_step)),
    (9, Upgrade::Shaped(memory_notes_step)),
    (10, Upgrade::Shaped(roles_skills_step)),
    (11, Upgrade::Shaped(task_issues_step)),
    (12, Upgrade::Shaped(connect_step)),
    (13, Upgrade::Shaped(spec_criterion_step)),
    (14, Upgrade::Shaped(remote_run_step)),
    (15, Upgrade::Shaped(routes_step)),
    (16, Upgrade::Shaped(decisions_step)),
    (17, Upgrade::Shaped(line_comments_step)),
    (18, Upgrade::Shaped(arena::step)),
    (19, Upgrade::Shaped(routines_step)),
    (22, Upgrade::Shaped(arena::maker_step)),
];

/// Give every Role its permission level (#100), which is what the rules say until somebody
/// chooses a stricter one, so no Thread is held differently by the upgrade; and every Task a
/// token limit nobody has set and a count nothing has been added to (#111), both nullable,
/// because off and "nothing was reported" are answers a zero would misstate.
///
/// `tools` is added beside them because a file stamped 5 may have been created without it,
/// and this is the first step after that to touch `roles`. Step 7 is spec 001's tables, which
/// are the batch's alone.
fn roles_and_limits_step(conn: &Connection) -> Result<()> {
    // feat-factory builds stamped 6 on files that never ran #544's step 6, so a file at 6
    // or 7 may lack `verdicts.head`; step 6 is safe to run again on either shape.
    pull_request_step(conn)?;
    add_column_if_missing(
        conn,
        "roles",
        "tools",
        &format!("TEXT NOT NULL DEFAULT '{ROLE_TOOLS_DEFAULT}'"),
    )?;
    add_column_if_missing(
        conn,
        "roles",
        "permission",
        "TEXT NOT NULL DEFAULT 'as_rules'",
    )?;
    add_column_if_missing(conn, "tasks", "token_limit", "INTEGER")?;
    add_column_if_missing(conn, "tasks", "tokens_used", "INTEGER")
}

/// Bring either version-3 shape to version 4.
///
/// **Two files carry the number 3 and they are not the same file.** The first is what
/// `d5f1aaa` wrote: `tasks` has `project_root`, nothing backfilled it from the Spec, there
/// is no `plan_id` column, and there is no `plan_approvals` table. The second is what the
/// revised step 3 wrote before the rule above was learned: all four of those are present.
/// This has to end at the same shape from either, and from a version-2 file that has just
/// run step 3 and is missing exactly what the first is missing.
///
/// Every statement is therefore written to be true of a file that already has the thing it
/// installs. `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` say so on their
/// face; [`add_column_if_missing`] is what says it for a column, because SQLite has no
/// spelling of its own for that; and the two backfills recompute a value that is already
/// there rather than changing it.
///
/// `plan_approvals` is created here as well as in the batch, which is the mirror
/// constraint the note above the batch states: the steps run first, so a step that reads
/// or writes a table cannot wait for the batch to make it.
fn repair_after_version_three(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
    CREATE TABLE IF NOT EXISTS plan_approvals (
        id           TEXT PRIMARY KEY,
        project_root TEXT NOT NULL,
        spec_id      TEXT REFERENCES specs(id) ON DELETE SET NULL,
        status       TEXT NOT NULL,
        task_digest  TEXT,
        approved_at  TEXT NOT NULL
    );
    "#,
    )?;
    // The column the first version-3 shape has never heard of.
    add_column_if_missing(conn, "tasks", "plan_id", "TEXT")?;
    // The column the second version-3 shape's `plan_approvals` has never heard of. It is
    // nullable rather than `NOT NULL DEFAULT ''` because an empty digest would compare
    // unequal to every real one and turn a legitimate retry into a refusal; the backfill
    // below fills it from the rows the filing wrote.
    add_column_if_missing(conn, "plan_approvals", "task_digest", "TEXT")?;
    conn.execute_batch(
        r#"
    CREATE INDEX IF NOT EXISTS tasks_plan ON tasks(project_root, plan_id);
    -- The owner of a Task under a Spec was known the whole time, and leaving it blank
    -- would hide that Task from its own project's listings, counts and promotion. Step 2
    -- has already given `specs` its `project_root`, so this reads the answer rather than
    -- guessing at one; a Task with no Spec is genuinely unattributable and stays blank.
    --
    -- It cannot collide with `tasks_project_key`: at schema 2 the unique index was over
    -- the key alone, so every key on the file is already distinct and every
    -- (project_root, key) pair therefore is too, whichever project a row moves into. On a
    -- file created at version 3 it changes nothing at all, because a card filed by the
    -- application already carries its Spec's project.
    UPDATE tasks
       SET project_root = COALESCE(
               (SELECT s.project_root FROM specs s WHERE s.id = tasks.spec_id), '')
     WHERE spec_id IS NOT NULL;
    "#,
    )?;
    backfill_task_digests(conn)
}

/// Step 6, spec 043 US3: the commit an Approve was given on, and the pull request a Task has.
///
/// `verdicts` is repeated at its schema-5 shape for the reason step 5 repeats `roles`.
fn pull_request_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS verdicts (
            id         TEXT PRIMARY KEY,
            task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            verdict    TEXT NOT NULL,
            note       TEXT,
            actor_kind TEXT NOT NULL,
            actor_name TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        "#,
    )?;
    add_column_if_missing(conn, "verdicts", "head", "TEXT")
}

/// Spec 014's notes about a project, proposed by an agent over `tervin mcp` or added by a
/// person. A refused one is kept: the person said why. The batch runs this too, so a fresh
/// file has it without the step.
fn memory_notes_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS memory_notes (
            id           TEXT PRIMARY KEY,
            project_root TEXT NOT NULL,
            state        TEXT NOT NULL,
            author_kind  TEXT NOT NULL,
            author_name  TEXT NOT NULL,
            text         TEXT NOT NULL,
            created_at   TEXT NOT NULL,
            decided_at   TEXT,
            decided_by   TEXT,
            reason       TEXT
        );
        CREATE INDEX IF NOT EXISTS memory_notes_project ON memory_notes(project_root, state);
        "#,
    )?;
    Ok(())
}

/// Spec 015's two tables: what each connector observed, and every notification sent off
/// this machine. New tables and nothing else, so one function the batch runs too; a renumber
/// at a merge moves one line.
///
/// Neither has a column that can hold a secret. `variable` is a name, checked as one before
/// it is written ([`Store::save_integration`]), with `@host` after it for a tracker whose host
/// the person names (#842). One cell, so the pair is saved, compared and replaced as one and a
/// test's answer is never kept against half of it; no name holds an `@`. The words are the connector's own
/// sentence about an answer, which never quotes a token or a webhook URL.
fn connect_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS integrations (
            kind            TEXT PRIMARY KEY,
            variable        TEXT NOT NULL,
            last_test_at    TEXT,
            last_test_words TEXT,
            last_test_ok    INTEGER
        );
        CREATE TABLE IF NOT EXISTS notifications (
            id               INTEGER PRIMARY KEY AUTOINCREMENT,
            event            TEXT NOT NULL,
            channel          TEXT NOT NULL,
            destination_host TEXT NOT NULL,
            posted_at        TEXT NOT NULL,
            outcome          TEXT NOT NULL,
            ok               INTEGER NOT NULL,
            thread_id        TEXT,
            task_id          TEXT
        );
        CREATE INDEX IF NOT EXISTS notifications_posted ON notifications(posted_at);
        "#,
    )?;
    Ok(())
}

/// Spec 023 US3: the Spec criterion a Task criterion proves. Every criterion written before
/// it names none, which is the truth: nobody linked it.
fn spec_criterion_step(conn: &Connection) -> Result<()> {
    // The table at the shape the batch held before this step, for step 5's reason: the steps
    // run before the batch, and a file this old may not hold it yet.
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS task_criteria (
            id        TEXT PRIMARY KEY,
            task_id   TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            text      TEXT NOT NULL,
            test_name TEXT,
            met_at    TEXT
        );
        "#,
    )?;
    add_column_if_missing(conn, "task_criteria", "spec_criterion", "TEXT")
}

/// Spec 045: a Task run on a host the person brings. Every Task written before it is local,
/// which is what six empty columns say. The alias alone names the host: the person's `ssh`
/// resolves host name, user and port each time, so none of those is stored.
fn remote_run_step(conn: &Connection) -> Result<()> {
    for column in [
        "host_alias",
        "remote_repo",
        "remote_worktree",
        "supervisor_session",
        "host_key_fingerprint",
        "last_seen_at",
    ] {
        add_column_if_missing(conn, "tasks", column, "TEXT")?;
    }
    Ok(())
}

/// Spec 032: a person's answer to a question, whatever asked it. A new table and nothing
/// else, so one function the batch runs too. No backfill: `spec_questions.resolution` keeps
/// every answer an older build wrote and the read still draws it, under any decision.
fn decisions_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS decisions (
            id                 TEXT PRIMARY KEY,
            project_root       TEXT NOT NULL,
            source             TEXT NOT NULL,
            question_ref       TEXT NOT NULL,
            question           TEXT NOT NULL,
            question_sha256    TEXT NOT NULL,
            chosen_option      TEXT,
            answer             TEXT NOT NULL,
            -- SET NULL for the reason `tasks.spec_id` is: an answer outlives the card and
            -- the Spec it was given for.
            spec_id            TEXT REFERENCES specs(id) ON DELETE SET NULL,
            task_id            TEXT REFERENCES tasks(id) ON DELETE SET NULL,
            unblocks           TEXT NOT NULL DEFAULT '[]',
            foreign_id         TEXT,
            written_to_file_at TEXT,
            actor_kind         TEXT NOT NULL,
            actor_name         TEXT NOT NULL,
            created_at         TEXT NOT NULL
        );
        -- One answer per question: what refuses a second one, never a check before it.
        CREATE UNIQUE INDEX IF NOT EXISTS decisions_question
            ON decisions(project_root, source, question_ref);
        CREATE INDEX IF NOT EXISTS decisions_spec ON decisions(spec_id);
        CREATE INDEX IF NOT EXISTS decisions_task ON decisions(task_id);
        "#,
    )?;
    Ok(())
}

/// Issue #849: a question an agent's Grill raised is a row beside a Spec file's own. Every row
/// written before it was read from a file, which is what the default says.
fn grill_questions_step(conn: &Connection) -> Result<()> {
    add_column_if_missing(
        conn,
        "spec_questions",
        "source",
        "TEXT NOT NULL DEFAULT 'tervin-spec'",
    )?;
    add_column_if_missing(conn, "spec_questions", "detail", "TEXT")?;
    add_column_if_missing(
        conn,
        "spec_questions",
        "task_id",
        "TEXT REFERENCES tasks(id) ON DELETE SET NULL",
    )
}

/// Spec 038 lets a Role name skills. Every Role written before it named none.
fn roles_skills_step(conn: &Connection) -> Result<()> {
    add_column_if_missing(conn, "roles", "skills", "TEXT NOT NULL DEFAULT '[]'")
}

/// Spec 001 US3: the GitHub issue a spec-kit Task was filed as. A table of its own, because
/// most Tasks have none.
fn task_issues_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS task_issues (
            task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
            number  INTEGER NOT NULL,
            url     TEXT NOT NULL,
            closed  INTEGER NOT NULL
        );
        "#,
    )?;
    Ok(())
}

/// A launch still happened if its Task is deleted. A Thread names just one launch to
/// rate, while any number of shell launches can have no Thread at all.
///
/// Spec 002's routing branch stamped this step 14 before spec 045 took that number, so a
/// board that build opened is at 14 with `routes` and without the host columns: they are
/// added here too, as nothing when already present.
fn routes_step(conn: &Connection) -> Result<()> {
    remote_run_step(conn)?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS routes (
            id              TEXT PRIMARY KEY,
            project_root    TEXT NOT NULL,
            source          TEXT NOT NULL,
            thread_id       TEXT,
            task_id         TEXT REFERENCES tasks(id) ON DELETE SET NULL,
            runtime_id      TEXT NOT NULL,
            profile_id      TEXT NOT NULL,
            rule            TEXT NOT NULL,
            overridden_rule TEXT,
            cwd             TEXT NOT NULL,
            dirty_at_start  INTEGER,
            started_at      TEXT NOT NULL,
            ended_at        TEXT,
            exit_code       INTEGER,
            signal          INTEGER,
            rating          TEXT,
            rated_at        TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS routes_thread ON routes(thread_id) WHERE thread_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS routes_started ON routes(started_at);
        "#,
    )?;
    Ok(())
}

/// Spec 043 US1: a comment written on a line of a Task's diff, kept until it is sent. A new
/// table and nothing else, so one function the batch runs too.
fn line_comments_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS line_comments (
            id         TEXT PRIMARY KEY,
            task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            path       TEXT NOT NULL,
            side       TEXT NOT NULL,
            line       INTEGER NOT NULL,
            patch      TEXT NOT NULL,
            text       TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS line_comments_task ON line_comments(task_id);
        "#,
    )?;
    Ok(())
}

/// Spec 030 US2: routines, the date each one fired on, and what each Task of a fire came to.
/// New tables and nothing else, so one function the batch runs too.
///
/// `routine_fires` is the claim: its unique key is what makes a date fire once, whatever
/// window or process asked. It names its routine without a foreign key and keeps the name it
/// fired under, so a fire outlives its routine.
fn routines_step(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS routines (
            id           TEXT PRIMARY KEY,
            project_root TEXT NOT NULL,
            name         TEXT NOT NULL,
            -- A `Schedule`. One that does not read is listed with why and never fires.
            config_json  TEXT NOT NULL,
            owner_name   TEXT,
            owner_email  TEXT,
            enabled      INTEGER NOT NULL,
            active_since TEXT NOT NULL,
            created_at   TEXT NOT NULL,
            updated_at   TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS routines_project ON routines(project_root);
        CREATE TABLE IF NOT EXISTS routine_fires (
            id           TEXT PRIMARY KEY,
            routine_id   TEXT NOT NULL,
            routine_name TEXT NOT NULL,
            project_root TEXT NOT NULL,
            fire_key     TEXT NOT NULL,
            claimed_at   TEXT NOT NULL,
            ended_at     TEXT,
            outcome      TEXT NOT NULL
                         CHECK (outcome IN ('claimed', 'fired', 'refused', 'missed')),
            reason       TEXT,
            left_over    INTEGER,
            UNIQUE (routine_id, fire_key)
        );
        CREATE TABLE IF NOT EXISTS routine_fire_tasks (
            fire_id   TEXT NOT NULL REFERENCES routine_fires(id),
            task_id   TEXT NOT NULL,
            outcome   TEXT NOT NULL CHECK (outcome IN ('launched', 'refused', 'failed')),
            reason    TEXT,
            thread_id TEXT,
            PRIMARY KEY (fire_id, task_id)
        );
        "#,
    )?;
    Ok(())
}

/// Add `column` to `table` unless it is already there.
///
/// SQLite has no `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, and a migration must never
/// reach for the shape that does exist by catching the error from the one that does not:
/// "duplicate column name" and a genuine failure arrive the same way. So the question is
/// asked first, of `pragma_table_info`, and the write happens only on the answer.
fn add_column_if_missing(
    conn: &Connection,
    table: &str,
    column: &str,
    declaration: &str,
) -> Result<()> {
    let present: bool = conn.query_row(
        "SELECT count(*) > 0 FROM pragma_table_info(?1) WHERE name = ?2",
        params![table, column],
        |row| row.get(0),
    )?;
    if !present {
        // The names are this module's own literals and never a caller's, which is why
        // formatting them into the statement is safe here and nowhere else: SQLite takes
        // no parameter in a DDL position.
        conn.execute_batch(&format!(
            "ALTER TABLE {table} ADD COLUMN {column} {declaration}"
        ))?;
    }
    Ok(())
}

/// Give every recorded plan approval the digest of the list it filed.
///
/// A row written before `task_digest` existed has none, and without one the check that
/// refuses an identity presented with a *different* list cannot run on it. The list is not
/// lost, though: the cards the filing wrote carry their own title and body, and those are
/// the exact strings the digest was taken over, so it is recomputed from them rather than
/// left absent or guessed at.
///
/// A row whose cards have all been deleted gets nothing, and stays `NULL`. [`Store::file`]
/// refuses to replay such a row rather than handing back an empty list, which is the
/// honest answer: it cannot show what was filed and it must not file it again.
fn backfill_task_digests(conn: &Connection) -> Result<()> {
    let mut stmt = conn.prepare("SELECT id FROM plan_approvals WHERE task_digest IS NULL")?;
    let ids = stmt
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    drop(stmt);
    for id in ids {
        let mut stmt = conn.prepare(
            "SELECT title, body FROM tasks WHERE plan_id = ?1 ORDER BY created_at, rowid",
        )?;
        let cards = stmt
            .query_map(params![id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);
        if cards.is_empty() {
            continue;
        }
        conn.execute(
            "UPDATE plan_approvals SET task_digest = ?2 WHERE id = ?1",
            params![id, digest_of_pairs(&cards)],
        )?;
    }
    Ok(())
}

#[derive(Debug, thiserror::Error)]
pub enum WorkError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("serialisation error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("no task {0}")]
    TaskNotFound(TaskId),
    #[error("every port number in {start}..={end} is allocated to a Task or an arena lane (including archived Tasks); delete a Task to release its numbers")]
    PortRangeExhausted { start: u16, end: u16 },
    #[error("no spec {0}")]
    SpecNotFound(SpecId),
    #[error("no {kind} {id}")]
    NotFound { kind: &'static str, id: String },
    /// A move the transition table refuses.
    ///
    /// The message names both ends, because the board's own refusal is silent by design:
    /// a column that is not a legal target is simply not a drop target, so the only
    /// reader of this sentence is somebody who reached the write another way.
    #[error("a task in {} cannot move to {}", .from.as_str(), .to.as_str())]
    IllegalTransition { from: TaskStatus, to: TaskStatus },
    /// Input the caller could fix, as opposed to something that went wrong.
    #[error("{0}")]
    Invalid(String),
    /// A card in a new filing names a Role this project cannot see (spec 012, IPC B1).
    ///
    /// The row, counted from one, and nothing about where the Role went: deleted and bound
    /// to another project read the same from here, and naming the other project would be
    /// a fact about somebody else's board.
    #[error(
        "Row {row} names a Role that is not in this project: it was deleted, or it belongs \
         to another. Nothing was filed."
    )]
    RoleNotInProject { row: usize },
    /// An edit of a Role made from a copy another save has since changed in a field this
    /// edit changes too, or of a Role since deleted or bound to another project (#292).
    #[error("the Role was changed or deleted after it was opened")]
    RoleChanged,
    /// A stored value this build cannot read.
    ///
    /// Reported rather than defaulted. A status word or a timestamp written by a later
    /// build is not this build's `Backlog` or this build's idea of now, and substituting
    /// either would move somebody's card or rewrite when something happened.
    #[error("{table}.{column} of row {id} reads {value:?}, which this build does not recognise")]
    Unreadable {
        table: &'static str,
        column: &'static str,
        id: String,
        value: String,
    },
    /// A database written by a build newer than this one.
    ///
    /// Refused rather than opened, for `block-engine`'s reason: SQLite will happily read
    /// and write a file whose schema it does not understand, so a build that opened one
    /// would write rows with nothing in the columns it cannot see.
    #[error("{message}")]
    FutureSchema {
        found: i64,
        expected: i64,
        message: String,
    },
    /// A lock [`Store::open`] needs was still held when the busy timeout ran out, so nothing
    /// was run, or what was run was rolled back.
    ///
    /// A connection rather than a Tervin process or a migration, for `block-engine`'s
    /// reason: SQLite's single-writer lock says neither who holds it nor why, and an older
    /// build's ordinary write holds it exactly as a migration does.
    #[error(
        "Another connection is writing to this database ({}); nothing was changed. Open it \
         again when that finishes.",
        .path.display()
    )]
    Busy { path: std::path::PathBuf },
    /// A second answer to a question that already has one (spec 032). `at` is when the
    /// first was given, which is the moment the refusal names.
    #[error("this question was already answered at {}", at.to_rfc3339())]
    AlreadyDecided { at: Timestamp },
}

type Result<T> = std::result::Result<T, WorkError>;

/// Which Tasks a list is asking for.
///
/// A struct rather than a set of methods, because the Board asks one question with three
/// parts to it: the Tasks of a Spec, in some statuses, without the archived ones. The
/// empty filter is every live Task, which is what the board opens on.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TaskFilter {
    /// Only Tasks on this project's board.
    ///
    /// **`None` is every project and is not what a board ever asks for.** It is here for
    /// the one caller that is genuinely machine-wide, which is a test counting rows, and
    /// the command layer never constructs it: `paths::board_db()` is one file, so a
    /// listing with no scope draws somebody else's cards. Ruling R16 named that defect
    /// for Specs and the shape of it is identical here.
    pub project_root: Option<String>,
    /// Only Tasks filed under this Spec.
    pub spec_id: Option<SpecId>,
    /// Only Tasks in one of these statuses. Empty means every status.
    pub statuses: Vec<TaskStatus>,
    /// Whether archived Tasks are included. `false` is what the board wants.
    pub include_archived: bool,
}

/// One card a filing asks for, before it has a key or a status.
///
/// Neither of those is a field, and that is the point: the key is minted and the status is
/// decided **inside** the transaction that writes the row, so no caller can choose either.
#[derive(Debug, Clone)]
pub struct NewCard {
    pub title: String,
    pub body: String,
    pub role_id: Option<RoleId>,
    /// `None` takes the Spec's own mode, read inside the transaction.
    pub execution_mode: Option<ExecutionMode>,
    pub isolation: Isolation,
    /// What the Task is judged by, written with it: all of them, unmet, or no card at all.
    pub criteria: Vec<NewCriterion>,
}

/// One criterion a filing asks for. It has no id and no met moment, because a Task nobody
/// has started has met nothing.
#[derive(Debug, Clone)]
pub struct NewCriterion {
    pub text: String,
    pub test_name: Option<String>,
    /// The Spec criterion it proves, checked by the caller against the Spec's file.
    pub spec_criterion: Option<String>,
}

/// One line of a spec-kit `tasks.md`, as the caller read it.
#[derive(Debug, Clone)]
pub struct SpeckitLine {
    pub t_id: String,
    pub title: String,
    pub body: String,
    /// The line as written.
    pub line: String,
    pub ticked: bool,
    /// Every T-id it waits on, by its own tail or by an earlier phase.
    pub depends_on: Vec<String>,
    /// The Spec criteria it names, each the id and the words the new Task's own criterion has.
    pub criteria: Vec<(String, String)>,
}

/// One feature's lines, to be made Tasks of.
#[derive(Debug, Clone)]
pub struct SpeckitImport<'a> {
    pub project_root: &'a str,
    /// The feature's directory name.
    pub feature: &'a str,
    pub key_prefix: &'a str,
    pub at: Timestamp,
    pub lines: &'a [SpeckitLine],
}

/// What an import did.
#[derive(Debug, Clone, Default)]
pub struct SpeckitImported {
    pub created: Vec<Task>,
    /// Lines the board already held a Task for.
    pub already: usize,
    /// How many of those are no longer the line that was imported.
    pub changed: usize,
    /// Lines ticked in the file, which are done and became no Task.
    pub done_in_file: usize,
}

/// A Task that came from a spec-kit line.
#[derive(Debug, Clone)]
pub struct SpeckitTask {
    pub task_id: TaskId,
    pub feature: String,
    pub t_id: String,
    /// The line as it was imported.
    pub line: String,
    pub key: String,
    pub status: TaskStatus,
}

/// What a filing is: whose board, under which Spec, from which plan, and the cards.
#[derive(Debug, Clone)]
pub struct Filing<'a> {
    pub project_root: &'a str,
    /// The Spec these cards are filed under. Only its *status* and its execution mode are
    /// read, and both are read inside the transaction.
    pub spec_id: Option<&'a SpecId>,
    /// The plan these cards came from, where they came from one.
    ///
    /// **The identity is the caller's and it is what makes a second approval file
    /// nothing.** A plan proposed twice is two plans and files two sets of cards; the same
    /// plan approved twice is one plan, and the second call hands back the first call's
    /// cards. `None` is a card somebody filed by hand, which has no identity to replay.
    pub plan_id: Option<&'a str>,
    /// The prefix this project's keys carry, such as `TERV`.
    pub key_prefix: &'a str,
    pub actor: &'a MoveActor,
    pub at: Timestamp,
    pub cards: &'a [NewCard],
}

/// What a filing wrote, or what the filing it repeats had written.
#[derive(Debug, Clone)]
pub struct Filed {
    pub tasks: Vec<Task>,
    /// The status every one of them was created in.
    pub status: TaskStatus,
    /// Whether this plan had already been approved and these are the cards it made.
    ///
    /// A fact the caller may want to say out loud rather than an error: approving twice is
    /// a double click, and the honest answer is the cards, not a failure.
    pub replayed: bool,
}

/// What an edit changes about a card. Every `None` is "leave it alone".
///
/// **A patch and not a row**, which is finding 5 of task 7's review: writing a whole Task
/// back meant reading it in one statement and writing every column in another, so a body
/// edit or an archive that committed in between was silently overwritten by a title-only
/// change, and an archived card came back.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TaskEdit {
    pub title: Option<String>,
    pub body: Option<String>,
    pub role_id: Option<RoleId>,
    pub execution_mode: Option<ExecutionMode>,
    pub isolation: Option<Isolation>,
}

impl TaskEdit {
    /// Whether this edit asks for anything at all.
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// Where a Task runs on a host the person brings (spec 045). The alias is from their own
/// `~/.ssh/config`; the paths and the tmux session are on that host.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct RemoteRun {
    pub alias: String,
    pub repo: String,
    pub worktree: String,
    pub session: String,
    /// The host key as `ssh-keygen -F` gave it at launch, compared on reconnect.
    pub host_key_fingerprint: Option<String>,
    /// This machine's time of the last byte received, because the host's clock may differ.
    pub last_seen_at: Option<Timestamp>,
}

impl RemoteRun {
    /// Whether this was seen going on after its host was `asked`, when the board said it was last
    /// seen at `before`. A time `asked` cannot be compared with, since this machine's clock has been
    /// set back, counts where it is a new one.
    pub fn seen_since(&self, asked: Timestamp, before: Option<Timestamp>) -> bool {
        self.last_seen_at != before
            && self
                .last_seen_at
                .is_some_and(|seen| seen > asked || before.is_some_and(|before| before >= asked))
    }
}

/// A Task's token limit, and how much of it its agents have reported using (#111).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize)]
pub struct TokenUse {
    /// `None` until somebody sets a number.
    pub limit: Option<u64>,
    /// `None` until a runtime reports any.
    pub used: Option<u64>,
}

/// How many Tasks hold one Role, split by whether they are still on the board.
///
/// **The split is the whole of why this is a struct and not a number.** `task_archive`
/// leaves `role_id` intact and the board's own listing filters `archived_at IS NULL`, so
/// most of the Tasks a Role delete touches can be ones nobody can see. One total would
/// let an interface say "this will unassign 51 Tasks" about a board showing one, and the
/// person would go looking for fifty cards that are not there.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct RoleUsage {
    /// Tasks still on the board.
    pub live: u32,
    /// Tasks that have been archived and keep their Role.
    pub archived: u32,
}

/// The board's database.
pub struct Store {
    conn: parking_lot::Mutex<Connection>,
}

impl Store {
    /// The SQLite file backing this board, or no path for an in-memory board.
    /// The host uses it to coordinate file-and-row Spec operations across processes;
    /// their durable invalidation cannot live inside one rollbackable transaction.
    pub fn path(&self) -> Option<std::path::PathBuf> {
        self.conn
            .lock()
            .path()
            .filter(|path| !path.is_empty())
            .map(std::path::PathBuf::from)
    }

    /// Open (and migrate) the database at `path`.
    ///
    /// Fails with [`WorkError::FutureSchema`] when the file was written by a newer
    /// Tervin, and with [`WorkError::Busy`] when another connection held its write lock
    /// past the busy timeout, or a reader held its commit past it where SQLite declined
    /// WAL. Either way the migration wrote nothing: no step, no table, index or column, no
    /// stamp. That is the migration's guarantee and not the whole
    /// open's: `configure` runs before the lock is taken and can switch the file to WAL,
    /// which persists, so a `Busy`, or a newer stamp found after `configure`, can follow a
    /// journal-mode change. Only a newer stamp seen before `configure` leaves the file
    /// untouched.
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // Before SQLite opens the file at all, because reading it through SQLite takes a
        // read mark in its `-shm`, or recovers and folds in a WAL nobody holds.
        Self::refuse_if_newer(path)?;
        let mut conn = Connection::open(path)?;
        // Before `configure`, not after: switching the journal mode rewrites the
        // database header, and a file this build has decided it must not write to is one
        // it must not write to for its own convenience either.
        Self::refuse_a_future_schema(&conn, Some(path))
            .map_err(|err| Self::busy_by_name(err, Some(path)))?;
        Self::configure(&conn, Some(path))?;
        Self::migrate(&mut conn, Some(path), UPGRADES)?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
        })
    }

    /// `tervin route` runs beside the app, which owns board creation and migration.
    /// Switching the journal mode rewrites the header and survives a rollback of the
    /// write that follows. A rating that matches nothing must leave a board restored
    /// in rollback-journal mode exactly as it was.
    pub fn open_current(path: &Path) -> Result<Self> {
        // For the reason `open` gives: closing a connection folds in a WAL a newer build left.
        Self::refuse_if_newer(path)?;
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_NO_MUTEX
                | OpenFlags::SQLITE_OPEN_URI,
        )?;
        let found = Self::refuse_a_future_schema(&conn, Some(path))
            .map_err(|err| Self::busy_by_name(err, Some(path)))?;
        if found < SCHEMA_VERSION {
            return Err(WorkError::Invalid(format!(
                "This board records schema version {found} and this build reads version \
                 {SCHEMA_VERSION}. Please open Tervin once to bring the board to this version."
            )));
        }
        Self::configure_connection(&conn)?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
        })
    }

    /// An ephemeral database.
    ///
    /// Used by callers that need a board with no file behind it. The tests in this
    /// module deliberately do **not** use it: the migration is half of what they check,
    /// and a database created empty every time can never be the file that already
    /// existed.
    pub fn open_in_memory() -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        Self::configure(&conn, None)?;
        Self::migrate(&mut conn, None, UPGRADES)?;
        Ok(Self {
            conn: parking_lot::Mutex::new(conn),
        })
    }

    /// What `PRAGMA user_version` says, which is 0 for a file nothing has stamped.
    fn schema_version(conn: &Connection) -> Result<i64> {
        Ok(conn.pragma_query_value(None, "user_version", |row| row.get(0))?)
    }

    /// Stop before touching a database a newer build wrote, and hand back the stamp read, so
    /// an opener decides from that one read rather than a second one another process could
    /// have moved.
    ///
    /// `path` is `None` only for an in-memory database, which the process that opens it
    /// creates empty and so cannot reach this. The branch exists anyway, because a guard
    /// that one caller skips is not a guard.
    fn refuse_a_future_schema(conn: &Connection, path: Option<&Path>) -> Result<i64> {
        let found = Self::schema_version(conn)?;
        Self::refuse_a_stamp(found, path)?;
        Ok(found)
    }

    /// Refuse the file at `path` if a newer build wrote it, asked so that every byte, its
    /// WAL's and `-shm`'s included, stays as it was (spec 046, US4). Nothing at `path` is
    /// nothing to refuse.
    pub fn refuse_if_newer(path: &Path) -> Result<()> {
        let header = |uri: &str| {
            Connection::open_with_flags(
                uri,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_URI,
            )
            .and_then(|conn| {
                conn.pragma_update(None, "writable_schema", true)?; // see `schema_stamp`, #854
                conn.pragma_query_value(None, "user_version", |row| row.get(0))
            })
            .map_err(std::io::Error::other)
        };
        match tervin_core::schema_stamp::stamped_version(path, header)? {
            Some(found) => Self::refuse_a_stamp(found, Some(path)),
            None => Ok(()),
        }
    }

    fn refuse_a_stamp(found: i64, path: Option<&Path>) -> Result<()> {
        if found <= SCHEMA_VERSION {
            return Ok(());
        }
        let message = match path {
            Some(path) => format!(
                "This board database was written by a newer version of Tervin. It \
                 records schema version {found}, and this build reads version \
                 {SCHEMA_VERSION}. Opening it would risk destroying work this build \
                 cannot see, so nothing was written to it. Update Tervin to the version \
                 that wrote it, or quit Tervin and move {} aside, with its -wal and -shm files \
                 if they are there, to start a new board.",
                path.display()
            ),
            None => format!(
                "An in-memory database reports schema version {found}, and this build \
                 reads version {SCHEMA_VERSION}. Nothing was written to it. An \
                 in-memory database is created empty by the process that opens it, so \
                 this is a defect in Tervin rather than something to act on."
            ),
        };
        Err(WorkError::FutureSchema {
            found,
            expected: SCHEMA_VERSION,
            message,
        })
    }

    /// Which version the ordered steps have to bring this file forward from.
    ///
    /// **Where this crate departs from `block-engine`: there is no adoption branch.**
    /// That crate has to tell two databases apart at `user_version` 0, a file written
    /// before versioning existed and a file SQLite created a moment ago, and it answers by
    /// asking whether the file already holds a table. Here a file at 0 is always the
    /// second, and the reason has to hold at every future schema version rather than only
    /// at this one.
    ///
    /// It holds because [`Self::migrate`] creates the tables, runs the steps and writes
    /// the stamp in **one transaction**. A file therefore has this schema and a version,
    /// or neither. There is no third state for a branch to handle.
    ///
    /// That reason replaces an earlier one, and the earlier one was true only at version
    /// 1: it argued that a file at 0 was either empty or one this build had made and not
    /// yet stamped, and that both were already at the current shape. The second half was
    /// wrong the moment a real [`UPGRADES`] entry existed, because such a file would be
    /// stamped current while holding an older shape, and every later run would agree it
    /// was current. The fix was to make the state unreachable rather than to handle it.
    /// `a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later` is the
    /// evidence, and its comment says which half of the claim it does not cover.
    fn version_to_upgrade_from(conn: &Connection) -> Result<i64> {
        let stamped = Self::schema_version(conn)?;
        if stamped > 0 {
            Ok(stamped)
        } else {
            Ok(SCHEMA_VERSION)
        }
    }

    fn configure(conn: &Connection, path: Option<&Path>) -> Result<()> {
        // WAL for the reason `block-engine` gives: a read does not block while something
        // is being written, and the board reads on every event. A busy switch is named and
        // a declined one is said, as that crate does (#311, #371).
        let mode: String = conn
            .pragma_update_and_check(None, "journal_mode", "WAL", |row| row.get(0))
            .map_err(|err| Self::named_if_busy(err, path))?;
        if let Some(path) = path.filter(|_| mode != "wal") {
            tracing::warn!(
                path = %path.display(),
                mode,
                "SQLite declined WAL, so reads and writes of this database wait for each other"
            );
        }
        Self::configure_connection(conn)
    }

    fn configure_connection(conn: &Connection) -> Result<()> {
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        // For a routine's claim (spec 030, R3.2). A checkpoint copies it out of the WAL and the
        // WAL is then reused, and macOS's plain `fsync` leaves the copy in the drive's cache; so
        // a power loss could take back a claim whose agents had started, and the date would fire
        // again. On every connection, because whichever one crosses the threshold checkpoints.
        conn.pragma_update(None, "checkpoint_fullfsync", "ON")?;
        // Load-bearing here rather than merely tidy: every `ON DELETE CASCADE` below is
        // a promise that a Task's criteria and transitions go with it, and SQLite
        // enforces none of them with this off.
        conn.pragma_update(None, "foreign_keys", "ON")?;
        // The same five seconds `block-engine` waits. Two connections to one file is the
        // normal case in this application, and a lock held during a batch insert is
        // measured in milliseconds. It is also how long `migrate` waits for its write lock
        // when another connection holds it; past it the open fails as `WorkError::Busy`
        // having run nothing, because no wait can promise to outlast a migration of
        // unbounded length.
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        Ok(())
    }

    /// Bring the database to [`SCHEMA_VERSION`], or refuse it.
    ///
    /// `steps` is a parameter for the reason [`Self::apply_upgrades`] takes one: with
    /// [`UPGRADES`] empty, a test that passed the real slice could never reach the case
    /// this function's atomicity exists for, which is a step that fails partway through a
    /// migration. Every caller outside the tests passes `UPGRADES`.
    fn migrate(conn: &mut Connection, path: Option<&Path>, steps: &[(i64, Upgrade)]) -> Result<()> {
        Self::refuse_a_future_schema(conn, path).map_err(|err| Self::busy_by_name(err, path))?;

        // Above the batch rather than below it, which is what the batch and the stamp
        // being one transaction buys. A file stamped current certainly holds every table,
        // so there is nothing for the batch to add, and a full `CREATE TABLE IF NOT
        // EXISTS` pass runs on every launch for no reason. Re-stamping a version that has
        // not changed would write a header page for no reason either. Unlocked, because it
        // writes nothing: a current stamp cannot be made stale by another opener.
        if Self::schema_version(conn).map_err(|err| Self::busy_by_name(err, path))?
            == SCHEMA_VERSION
        {
            return Ok(());
        }

        // **The batch, the steps and the stamp are one transaction, and that is what
        // makes the state `version_to_upgrade_from` refuses to handle unreachable.**
        // `CREATE TABLE` and `CREATE INDEX` are transactional in SQLite; the one pragma
        // that cannot run inside a transaction is `journal_mode`, and that is in
        // `configure`. With the batch outside, a process killed between it and the stamp
        // left a file holding every table at `user_version` 0, which is harmless at
        // schema 1 and permanent damage at schema 2: the batch's IF NOT EXISTS would add
        // nothing, `from` would already read current so the step would be skipped, and
        // the file would be stamped 2 holding a version-1 shape with nothing that would
        // ever offer it the step again.
        //
        // **And it is immediate, so the stamp is read under the write lock.** The app and
        // a `tervin mcp` process open this file independently. A deferred transaction let
        // a second opener read the stamp the first was about to change, then run the
        // first one's step a second time once the lock came free, or, being an older
        // build, stamp a file a newer one had just migrated back to its own version. Now a
        // second opener waits, and reads the file as the first one left it. A wait longer
        // than the busy timeout `configure` sets fails as [`WorkError::Busy`] before any
        // statement has run.
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|err| Self::named_if_busy(err, path))?;
        Self::refuse_a_future_schema(&tx, path)?;
        // Another opener may have finished the migration while this one waited. Returning
        // drops the transaction, which rolls back nothing, since nothing was written.
        if Self::schema_version(&tx)? == SCHEMA_VERSION {
            return Ok(());
        }
        let from = Self::version_to_upgrade_from(&tx)?;
        // One copy of the file as it was, WAL included, before a step changes it (spec 046,
        // FR-009). Read through a second connection, because SQLite refuses a backup from
        // one holding a write transaction; the lock this one holds keeps every other writer
        // out, so the copy is the file the steps run on. A fresh file has nothing to keep.
        if let Some(path) = path.filter(|_| from < SCHEMA_VERSION) {
            tervin_core::schema_stamp::keep_one_copy(path, SCHEMA_VERSION, |copy| {
                Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .and_then(|reader| {
                        reader.backup(
                            rusqlite::MAIN_DB,
                            copy,
                            None::<fn(rusqlite::backup::Progress)>,
                        )
                    })
                    .map_err(std::io::Error::other)
            })?;
        }

        // **The steps run before the batch, and the first real step is what decided it.**
        // The batch describes the *current* shape, so the moment a step adds a column the
        // batch's own index over that column cannot run on a file that has not had the
        // step: `CREATE UNIQUE INDEX IF NOT EXISTS specs_project_slug ON specs(project_root, slug)`
        // fails with "no such column" against a version-1 `specs`, which is exactly the
        // file the step exists for. Running the steps first makes the batch always see
        // the shape it was written against.
        //
        // The order is safe in both directions because of `version_to_upgrade_from`: a
        // fresh file reports `from == SCHEMA_VERSION`, so no step runs on it at all and
        // the batch creates everything; a step therefore only ever runs on a file that
        // already holds the tables. What it costs is the mirror constraint, written down
        // so the next step does not discover it the way this one did: **a step may not
        // depend on a table the batch creates in the same commit.** A change that adds a
        // table and backfills into it writes the `CREATE TABLE` into the step as well as
        // into the batch.
        Self::apply_upgrades(&tx, from, steps)?;

        tx.execute_batch(
            r#"
            -- A Spec's review state. The text is a file in the repository and is not
            -- here; decision 6 put it there so it is versioned with the code.
            CREATE TABLE IF NOT EXISTS specs (
                id             TEXT PRIMARY KEY,
                -- The project this Spec's file belongs to, as text. This database is one
                -- file for the whole machine, so without it two projects that each hold
                -- a design.md are one Spec: ruling R16.
                project_root   TEXT NOT NULL DEFAULT '',
                slug           TEXT NOT NULL,
                -- The id the file's frontmatter claims for itself, where it claims one.
                -- Stored and never used as a key: a file a stranger wrote would otherwise
                -- name a row in this database.
                declared_id    TEXT,
                title          TEXT NOT NULL,
                status         TEXT NOT NULL,
                -- JSON array, in the frontmatter's own order. A table of its own would
                -- buy a query nobody asks: nothing looks a Spec up by repository.
                repos          TEXT NOT NULL,
                execution_mode TEXT NOT NULL,
                skill_profile  TEXT,
                spec_hash      TEXT,
                created_at     TEXT NOT NULL,
                updated_at     TEXT NOT NULL,
                approved_at    TEXT
            );
            -- The file is the project root and the slug together, and two Specs claiming
            -- one file is a mistake rather than a feature.
            CREATE UNIQUE INDEX IF NOT EXISTS specs_project_slug
                ON specs(project_root, slug);

            CREATE TABLE IF NOT EXISTS spec_questions (
                id          TEXT PRIMARY KEY,
                spec_id     TEXT NOT NULL REFERENCES specs(id) ON DELETE CASCADE,
                text        TEXT NOT NULL,
                resolution  TEXT,
                created_at  TEXT NOT NULL,
                resolved_at TEXT
            );
            CREATE INDEX IF NOT EXISTS spec_questions_spec ON spec_questions(spec_id);

            -- One plan somebody approved, and what it decided.
            --
            -- **The row is the identity, and the identity is what makes approving a plan
            -- twice file it once.** The caller names the plan it is approving; the
            -- primary key is what refuses the second insert, and the transaction that
            -- would have filed the cards reads this row first and hands back the cards
            -- the first approval made. Without it a double click files the whole plan
            -- twice, and a retry after a partial failure files the prefix that committed
            -- a second time while the error said nothing had.
            --
            -- `status` is stored rather than read back off the first card, because a
            -- caller asking again after those cards were deleted still asked a question
            -- with an answer.
            CREATE TABLE IF NOT EXISTS plan_approvals (
                id           TEXT PRIMARY KEY,
                project_root TEXT NOT NULL,
                -- SET NULL for the reason `tasks.spec_id` is: deleting a Spec must not
                -- delete the record of what was approved under it. It is also what a
                -- replay compares: the same proposal filed under a second Spec is a
                -- different question, and answering it with the first Spec's cards
                -- answers a question nobody asked.
                spec_id      TEXT REFERENCES specs(id) ON DELETE SET NULL,
                status       TEXT NOT NULL,
                -- The digest of the list this identity filed.
                --
                -- **What refuses an identity presented with a different list.** The id
                -- says which approval this is; this says what was approved under it, so
                -- an edited plan carrying an unchanged id cannot quietly replay the
                -- original cards and drop the work that was added. Nullable only for a
                -- row written before the column existed, which `backfill_task_digests`
                -- fills from the cards themselves.
                task_digest  TEXT,
                approved_at  TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS tasks (
                id             TEXT PRIMARY KEY,
                -- The project this card is on. Ruling R16 reaching the second board
                -- noun: one file for the whole machine, and the Spec cannot stand in
                -- for it, because the two kinds of Task that have no Spec are the one
                -- somebody filed directly and the one the foreign key below just
                -- orphaned.
                project_root   TEXT NOT NULL DEFAULT '',
                -- SET NULL rather than CASCADE: deleting a Spec must not delete work
                -- that was done under it. The Task keeps its transitions, its verdicts
                -- and its worktree, and loses only the parent.
                spec_id        TEXT REFERENCES specs(id) ON DELETE SET NULL,
                key            TEXT NOT NULL,
                title          TEXT NOT NULL,
                body           TEXT NOT NULL,
                status         TEXT NOT NULL,
                role_id        TEXT REFERENCES roles(id) ON DELETE SET NULL,
                execution_mode TEXT NOT NULL,
                isolation      TEXT NOT NULL,
                branch         TEXT,
                worktree       TEXT,
                port           INTEGER,
                -- NULL is off, and NULL is nothing reported (#111).
                token_limit    INTEGER,
                tokens_used    INTEGER,
                thread_id      TEXT,
                created_at     TEXT NOT NULL,
                updated_at     TEXT NOT NULL,
                archived_at    TEXT,
                -- The approved plan that filed this card, where one did. What makes
                -- approving a plan twice file it once: see `plan_approvals` below.
                --
                -- Plain text and not a REFERENCES, deliberately. SQLite cannot add a
                -- foreign key to a column an `ALTER TABLE` created, so a database
                -- migrated from schema 2 could only carry the constraint by rebuilding
                -- the table, and a schema that differs between a fresh file and a
                -- migrated one is a worse thing to have than one constraint fewer.
                plan_id        TEXT,
                -- Spec 045: where a Task runs on another host, all NULL for a local one.
                -- The alias and never a host name, user or port: `ssh` resolves those.
                host_alias           TEXT,
                remote_repo          TEXT,
                remote_worktree      TEXT,
                supervisor_session   TEXT,
                host_key_fingerprint TEXT,
                -- This machine's time of the last byte received, not the host's clock.
                last_seen_at         TEXT
            );
            -- The board's own query is "every live Task, by status", so status earns an
            -- index and archived_at is what the same query filters on.
            CREATE INDEX IF NOT EXISTS tasks_status   ON tasks(status);
            CREATE INDEX IF NOT EXISTS tasks_spec     ON tasks(spec_id);
            CREATE INDEX IF NOT EXISTS tasks_archived ON tasks(archived_at);
            -- "which Task is this Thread working on" is asked from the Threads side on
            -- every agent event.
            CREATE INDEX IF NOT EXISTS tasks_thread   ON tasks(thread_id);
            -- Every listing is scoped by project, so the scope is the first thing the
            -- board's own query filters on.
            CREATE INDEX IF NOT EXISTS tasks_project  ON tasks(project_root);
            -- "Has this plan already been filed on this board" is asked once per
            -- approval, inside the transaction that would otherwise file it twice.
            CREATE INDEX IF NOT EXISTS tasks_plan     ON tasks(project_root, plan_id);
            -- The key is what a person reads and quotes. Two cards called T-14 on one
            -- board is a board nobody can talk about, and two on different boards is the
            -- ordinary case: the accepted default mints the prefix from the first four
            -- letters of the repository name, so two checkouts that start alike both
            -- want T-1 and neither is wrong.
            CREATE UNIQUE INDEX IF NOT EXISTS tasks_project_key ON tasks(project_root, key);

            -- What a Task is judged by, and the only denominator in this crate.
            CREATE TABLE IF NOT EXISTS task_criteria (
                id        TEXT PRIMARY KEY,
                task_id   TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                text      TEXT NOT NULL,
                test_name TEXT,
                -- A moment rather than a flag, so "when was this met" is answerable and
                -- an unmet criterion is NULL rather than 0.
                met_at    TEXT,
                -- The Spec criterion's id it proves (spec 023), NULL when nobody linked it.
                spec_criterion TEXT
            );
            CREATE INDEX IF NOT EXISTS task_criteria_task ON task_criteria(task_id);

            -- Who moved a Task and when.
            --
            -- `actor_kind` and `actor_name` rather than one column, which is the shape
            -- the ledger's `runs` already uses: a kind is matched on and a name is
            -- displayed, and decision 25 makes `spec_approve` a writer of these rows
            -- with a non-human actor, so the actor is a field rather than an assumption.
            CREATE TABLE IF NOT EXISTS task_transitions (
                id          TEXT PRIMARY KEY,
                task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                -- NULL is the row a Task's creation writes: it came from nowhere.
                from_status TEXT,
                to_status   TEXT NOT NULL,
                actor_kind  TEXT NOT NULL,
                actor_name  TEXT NOT NULL,
                note        TEXT,
                at          TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS task_transitions_task ON task_transitions(task_id);

            CREATE TABLE IF NOT EXISTS roles (
                id              TEXT PRIMARY KEY,
                -- Ruling R16 reaching the third board noun, and ruling R11: this file is
                -- one for the whole machine, so without it a Role defined for one
                -- repository is offered at every launch in every other. Empty is a Role
                -- written before the column, which step 5 argues at length.
                project_root    TEXT NOT NULL DEFAULT '',
                name            TEXT NOT NULL,
                colour          TEXT NOT NULL,
                -- Which of the design's five tiles draws this Role. A word and not a
                -- CHECK, for the reason `tasks.plan_id` is not a REFERENCES: the
                -- constraint could not be carried onto an existing file identically, and
                -- a schema that differs between a fresh file and a migrated one is worse
                -- than one constraint fewer. `RoleGlyph` is where the five are closed.
                -- Empty is a Role written before the column and is not a sixth shape.
                glyph           TEXT NOT NULL DEFAULT '',
                default_mode    TEXT NOT NULL,
                instructions    TEXT NOT NULL,
                -- JSON array. Stored and not interpreted in phase 3; the coordinator
                -- that acts on them is phase 6.
                handoff_rules   TEXT NOT NULL,
                subagent_policy TEXT NOT NULL,
                -- Spec 012's tool kinds, a JSON array of `ROLE_TOOLS_DEFAULT`'s words.
                -- Stored and not enforced (plan.md D17).
                tools           TEXT NOT NULL DEFAULT '["read","edit","shell","web","mcp","subagent"]',
                -- `PermissionLevel`'s word. Enforced: the launch fixes it on the Thread.
                permission      TEXT NOT NULL DEFAULT 'as_rules',
                skills          TEXT NOT NULL DEFAULT '[]',
                created_at      TEXT NOT NULL,
                updated_at      TEXT NOT NULL
            );
            -- The name is how a person picks a Role out of a list, so it cannot be shared
            -- inside one project — and must not be reserved across projects, which the
            -- name-only key it replaces did.
            CREATE UNIQUE INDEX IF NOT EXISTS roles_project_name ON roles(project_root, name);
            -- Every listing is scoped by project, so the scope is what it filters on.
            CREATE INDEX IF NOT EXISTS roles_project ON roles(project_root);

            -- A person's decision, kept outside the sealed record of what ran.
            -- Ruling AF records verdicts here without inventing a command outcome.
            CREATE TABLE IF NOT EXISTS verdicts (
                id         TEXT PRIMARY KEY,
                task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                verdict    TEXT NOT NULL,
                note       TEXT,
                actor_kind TEXT NOT NULL,
                actor_name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                -- The commit an Approve on an open pull request was given on.
                head       TEXT
            );
            CREATE INDEX IF NOT EXISTS verdicts_task ON verdicts(task_id);

            -- The pull request GitHub last reported for a Task's branch.
            CREATE TABLE IF NOT EXISTS pull_requests (
                task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                number  INTEGER NOT NULL,
                url     TEXT NOT NULL,
                state   TEXT NOT NULL
            );

            -- What is waiting on a person.
            --
            -- Persisted, which is ruling R12: the rules engine's approvals live in a map
            -- that is lost on restart and have no arm for Send back, which is not Deny.
            CREATE TABLE IF NOT EXISTS gate_requests (
                id            TEXT PRIMARY KEY,
                kind          TEXT NOT NULL,
                task_id       TEXT REFERENCES tasks(id) ON DELETE CASCADE,
                spec_id       TEXT REFERENCES specs(id) ON DELETE CASCADE,
                thread_id     TEXT,
                summary       TEXT NOT NULL,
                -- Per row, and never averaged. An ACP agent waits indefinitely and a
                -- Claude Code hook waits about three and a half seconds and then fails
                -- open, so an inbox that showed one number would be telling the user a
                -- decision can wait when it cannot.
                deadline_kind TEXT NOT NULL,
                requested_at  TEXT NOT NULL,
                answered_at   TEXT,
                answer        TEXT
            );
            -- The inbox asks for the open ones, which is a query on answered_at.
            CREATE INDEX IF NOT EXISTS gate_requests_open ON gate_requests(answered_at);
            CREATE INDEX IF NOT EXISTS gate_requests_task ON gate_requests(task_id);

            -- Spec 012's board rules: when a Task moves into `when_status`, move it to
            -- `move_to`. 012's own table and not shared with spec 030's routines, which
            -- launch: nothing that launches reads this one (plan.md D7). The status
            -- words are checked in Rust, as `roles.glyph` is, with no CHECK.
            --
            -- In the batch with no step: a file an earlier build stamped 5 without it gets
            -- it from the batch when the stamp rises.
            CREATE TABLE IF NOT EXISTS board_rules (
                id           TEXT PRIMARY KEY,
                project_root TEXT NOT NULL,
                when_status  TEXT NOT NULL,
                move_to      TEXT NOT NULL,
                enabled      INTEGER NOT NULL,
                -- When the guard turned the rule off, kept until a person turns it on
                -- again from a row that showed this moment.
                tripped_at   TEXT,
                sub          TEXT NOT NULL DEFAULT '',
                created_at   TEXT NOT NULL,
                updated_at   TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS board_rules_project ON board_rules(project_root);
            "#,
        )?;
        Self::factory_tables(&tx)?;
        memory_notes_step(&tx)?;
        task_issues_step(&tx)?;
        routes_step(&tx)?;
        connect_step(&tx)?;
        decisions_step(&tx)?;
        line_comments_step(&tx)?;
        arena::step(&tx)?;
        arena::maker_step(&tx)?;
        arena::opinion_step(&tx)?;
        routines_step(&tx)?;
        merge_queue::step(&tx)?;
        findings::step(&tx)?;
        merge_queue::base_step(&tx)?;
        grill_questions_step(&tx)?;
        merge_queue::set_step(&tx)?;
        // The stamp is inside the transaction with the schema it describes, so the two
        // cannot disagree in either direction: a version recorded without the step that
        // earns it is a database that will never be offered that step again, and a shape
        // recorded without its version is the file described above.
        tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        // Where WAL was declined, a commit waits for every reader as well (#371).
        tx.commit().map_err(|err| Self::named_if_busy(err, path))?;
        Ok(())
    }

    /// Step 6, spec 001's tables. New tables and nothing else, so it is a batch of its own
    /// rather than an entry in [`UPGRADES`]: run on every file, whatever version it came from.
    fn factory_tables(conn: &Connection) -> Result<()> {
        conn.execute_batch(
            r#"
            -- The line of a spec-kit `tasks.md` a Task was imported from. A table of its own
            -- rather than columns on `tasks`, because most Tasks came from no such line.
            CREATE TABLE IF NOT EXISTS speckit_tasks (
                task_id      TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                project_root TEXT NOT NULL,
                -- The feature's directory name, never its number: two may share one.
                feature      TEXT NOT NULL,
                t_id         TEXT NOT NULL,
                -- The T-ids it waits on, as a JSON list.
                depends_on   TEXT NOT NULL,
                -- The T-ids its file had ticked when it was last imported, as another.
                ticked       TEXT NOT NULL,
                -- The line as it was imported, which is what a later read is compared with.
                line         TEXT NOT NULL,
                UNIQUE (project_root, feature, t_id)
            );

            -- The checks a project runs on a Task's branch when its Thread ends. A person
            -- types them in Settings: they are never read out of the repository.
            CREATE TABLE IF NOT EXISTS project_gates (
                project_root TEXT NOT NULL,
                position     INTEGER NOT NULL,
                name         TEXT NOT NULL,
                command      TEXT NOT NULL,
                PRIMARY KEY (project_root, position)
            );

            -- A Task's last run of them, up to the first that did not pass.
            CREATE TABLE IF NOT EXISTS task_gates (
                task_id  TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                name     TEXT NOT NULL,
                command  TEXT NOT NULL,
                -- pass, fail or unverified, checked in Rust.
                result   TEXT NOT NULL,
                said     TEXT NOT NULL,
                output   TEXT NOT NULL,
                ran_at   TEXT NOT NULL,
                PRIMARY KEY (task_id, position)
            );

            -- Which run those results are of. Forgotten with them, so a run that is still
            -- going when its work is sent back has nowhere left to write.
            CREATE TABLE IF NOT EXISTS task_gate_runs (
                task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
                run     TEXT NOT NULL
            );
            "#,
        )?;
        Ok(())
    }

    /// [`Self::named_if_busy`], for an error already converted.
    fn busy_by_name(err: WorkError, path: Option<&Path>) -> WorkError {
        match err {
            WorkError::Sqlite(err) => Self::named_if_busy(err, path),
            other => other,
        }
    }

    /// [`WorkError::Busy`] for a lock still held when the busy timeout ran out, and the
    /// error as it came for anything else.
    fn named_if_busy(err: rusqlite::Error, path: Option<&Path>) -> WorkError {
        match err {
            rusqlite::Error::SqliteFailure(e, _) if e.code == rusqlite::ErrorCode::DatabaseBusy => {
                WorkError::Busy {
                    // An in-memory board has one connection, so this arm is unreachable
                    // for it; SQLite's own name for one is what it would be called.
                    path: path
                        .map_or_else(|| std::path::PathBuf::from(":memory:"), Path::to_path_buf),
                }
            }
            other => other.into(),
        }
    }

    /// Run the steps a database at `from` has not had, in slice order.
    ///
    /// `steps` is a parameter rather than [`UPGRADES`] read directly, so the *selection*
    /// can be exercised against more steps than the one that exists;
    /// `an_ordered_step_runs_on_a_database_behind_it_and_never_on_one_that_is_not` is
    /// that check. It was written when [`UPGRADES`] was empty and the second step was
    /// simulated, and its own comment said so. There is a real one now, ruling R16's,
    /// and `a_board_written_at_schema_one_is_brought_forward_by_the_step_that_earns_it`
    /// runs it against a database actually holding the older shape.
    fn apply_upgrades(conn: &Connection, from: i64, steps: &[(i64, Upgrade)]) -> Result<()> {
        for (version, upgrade) in steps {
            if *version > from {
                match upgrade {
                    Upgrade::Sql(sql) => conn.execute_batch(sql)?,
                    Upgrade::Shaped(step) => step(conn)?,
                }
            }
        }
        Ok(())
    }

    // ----------------------------------------------------------------- specs

    /// Write a Spec, updating the row in place if it is already there.
    ///
    /// Refuses a slug another Spec already holds, which the unique index has always said
    /// and `INSERT OR REPLACE` used to override. [`is_a_duplicate`] carries the argument
    /// for why no write in this crate uses that form.
    pub fn save_spec(&self, spec: &Spec) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO specs
                (id, project_root, slug, declared_id, title, status, repos,
                 execution_mode, skill_profile, spec_hash, created_at, updated_at,
                 approved_at)
             VALUES (?1, ?12, ?2, ?13, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                project_root = excluded.project_root,
                declared_id = excluded.declared_id,
                slug = excluded.slug,
                title = excluded.title,
                status = excluded.status,
                repos = excluded.repos,
                execution_mode = excluded.execution_mode,
                skill_profile = excluded.skill_profile,
                spec_hash = excluded.spec_hash,
                created_at = excluded.created_at,
                updated_at = excluded.updated_at,
                approved_at = excluded.approved_at",
            params![
                spec.id.as_str(),
                spec.slug,
                spec.title,
                wire(spec.status)?,
                serde_json::to_string(&spec.repos)?,
                wire(spec.execution_mode)?,
                spec.skill_profile,
                spec.spec_hash,
                rfc3339(&spec.created_at),
                rfc3339(&spec.updated_at),
                spec.approved_at.as_ref().map(rfc3339),
                spec.project_root,
                spec.declared_id.as_ref().map(SpecId::as_str),
            ],
        )
        .map_err(|error| {
            if is_a_duplicate(&error) {
                WorkError::Invalid(format!(
                    "another spec in {:?} already uses the slug {:?}, which is the name \
                     of its file and cannot be shared",
                    spec.project_root, spec.slug
                ))
            } else {
                WorkError::Sqlite(error)
            }
        })?;
        tx.commit()?;
        Ok(())
    }

    pub fn spec(&self, id: &SpecId) -> Result<Option<Spec>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM specs WHERE id = ?1",
            params![id.as_str()],
            |row| Ok(spec_from_row(row)),
        )
        .optional()?
        .transpose()
    }

    /// Every Spec in one project, newest first.
    ///
    /// Scoped, and there is deliberately no unscoped reader: this database is one file
    /// for the whole machine, so "every Spec" is a question about somebody's laptop
    /// rather than about the project in front of them, and a lookup that answered it
    /// would be the one ruling R16 exists to forbid.
    pub fn specs(&self, project_root: &str) -> Result<Vec<Spec>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT * FROM specs WHERE project_root = ?1 ORDER BY created_at DESC")?;
        let rows = stmt.query_map(params![project_root], |row| Ok(spec_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// The Spec one project's file is filed under, if the board has seen it.
    pub fn spec_by_slug(&self, project_root: &str, slug: &str) -> Result<Option<Spec>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM specs WHERE project_root = ?1 AND slug = ?2",
            params![project_root, slug],
            |row| Ok(spec_from_row(row)),
        )
        .optional()?
        .transpose()
    }

    /// The other Specs in this project whose file claims the same frontmatter id.
    ///
    /// A question rather than a resolution. Two files claiming one id is a fact about
    /// the repository, and the honest answer is to say so on both rows rather than to
    /// pick a winner: picking one would take the review state of a Spec somebody has
    /// read and give it to a copy nobody has.
    pub fn specs_declaring(
        &self,
        project_root: &str,
        declared_id: &str,
        except: &SpecId,
    ) -> Result<Vec<Spec>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT * FROM specs
              WHERE project_root = ?1 AND declared_id = ?2 AND id <> ?3
              ORDER BY slug",
        )?;
        let rows = stmt.query_map(params![project_root, declared_id, except.as_str()], |row| {
            Ok(spec_from_row(row))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// File a Spec the board has never seen, and answer with whichever row is now there.
    ///
    /// **Creates and never overwrites**, which is the fix for the defect that made a copy
    /// of a spec file take over the original's review state: an upsert keyed on the id in
    /// the frontmatter replaced an approved Spec's slug, status, timestamps and approval
    /// with the copy's `Draft` values, so merely *listing* retargeted its questions and
    /// its Tasks.
    ///
    /// One statement and one transaction, so two windows opening the same project cannot
    /// both decide the row is absent: the insert either wins or does nothing, and the
    /// select that follows it reads the row the winner wrote.
    pub fn adopt_spec(&self, spec: &Spec) -> Result<Spec> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO specs
                (id, project_root, slug, declared_id, title, status, repos,
                 execution_mode, skill_profile, spec_hash, created_at, updated_at,
                 approved_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(project_root, slug) DO NOTHING",
            params![
                spec.id.as_str(),
                spec.project_root,
                spec.slug,
                spec.declared_id.as_ref().map(SpecId::as_str),
                spec.title,
                wire(spec.status)?,
                serde_json::to_string(&spec.repos)?,
                wire(spec.execution_mode)?,
                spec.skill_profile,
                spec.spec_hash,
                rfc3339(&spec.created_at),
                rfc3339(&spec.updated_at),
                spec.approved_at.as_ref().map(rfc3339),
            ],
        )?;
        let found = tx
            .query_row(
                "SELECT * FROM specs WHERE project_root = ?1 AND slug = ?2",
                params![spec.project_root, spec.slug],
                |row| Ok(spec_from_row(row)),
            )
            .optional()?
            .transpose()?;
        tx.commit()?;
        found.ok_or_else(|| {
            WorkError::Invalid(format!(
                "the spec {:?} was neither found nor created in {:?}",
                spec.slug, spec.project_root
            ))
        })
    }

    /// Record what a file now claims its own id to be.
    ///
    /// Metadata and not review state, which is the line [`Self::adopt_spec`] draws: a
    /// listing may keep this in step with the file, because it decides nothing, and may
    /// not touch the status or the approval, because those are what somebody decided.
    pub fn set_declared_id(&self, id: &SpecId, declared_id: Option<&str>) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE specs SET declared_id = ?2 WHERE id = ?1",
            params![id.as_str(), declared_id],
        )?;
        if changed == 0 {
            return Err(WorkError::SpecNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// Approve a Spec, naming the text that was approved.
    ///
    /// **Ruling R17.** The digest is `block_engine::run::spec_hash` of the snapshot the
    /// reader was shown, which is the same value `runs.spec_hash` carries, so a Run and
    /// an approval can be said to be about one document rather than about one row. An
    /// approval with nothing in this column names a row, and a row is edited.
    pub fn record_approval(&self, id: &SpecId, spec_hash: &str, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE specs
                SET status = ?2, spec_hash = ?3, updated_at = ?4, approved_at = ?4
              WHERE id = ?1",
            params![
                id.as_str(),
                wire(SpecStatus::Approved)?,
                spec_hash,
                rfc3339(&at)
            ],
        )?;
        if changed == 0 {
            return Err(WorkError::SpecNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// Take an approval off a Spec, durably, before anything replaces its file.
    ///
    /// **Ruling R18, and the order is the whole of it.** The rename that replaces a spec
    /// file commits before any database write could, so a database error or a kill
    /// between the two left a replacement document on disk under a row still reading
    /// `Approved` with the previous text's digest in it. Invalidating first makes that
    /// state unreachable: a process that dies at any point leaves a Spec that is not
    /// approved, beside a file that is either the old one or the new one, and neither
    /// combination is a claim about a document nobody agreed to.
    ///
    /// `approved_at` is deliberately not cleared. It is the moment somebody approved
    /// something, which remains true; what is cleared is the claim that the approval is
    /// *current*, which is the status and the digest together.
    pub fn invalidate_approval(&self, id: &SpecId, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE specs
                SET status = ?2, spec_hash = NULL, updated_at = ?3
              WHERE id = ?1",
            params![id.as_str(), wire(SpecStatus::Clarifying)?, rfc3339(&at)],
        )?;
        if changed == 0 {
            return Err(WorkError::SpecNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// Move a Spec to a new lifecycle status.
    ///
    /// Writes `approved_at` only on the way into `Approved`, and never clears it: a Spec
    /// that was approved and has since moved on was still approved, and the Ledger rows
    /// written under it name a moment this column has to keep agreeing with.
    pub fn set_spec_status(&self, id: &SpecId, status: SpecStatus, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let approved = matches!(status, SpecStatus::Approved).then(|| rfc3339(&at));
        let changed = tx.execute(
            "UPDATE specs
                SET status = ?2,
                    updated_at = ?3,
                    approved_at = COALESCE(?4, approved_at)
              WHERE id = ?1",
            params![id.as_str(), wire(status)?, rfc3339(&at), approved],
        )?;
        if changed == 0 {
            return Err(WorkError::SpecNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------- questions

    pub fn save_question(&self, question: &SpecQuestion) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO spec_questions
                (id, spec_id, text, resolution, created_at, resolved_at, source, detail, task_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                spec_id = excluded.spec_id,
                text = excluded.text,
                resolution = excluded.resolution,
                created_at = excluded.created_at,
                resolved_at = excluded.resolved_at",
            params![
                question.id,
                question.spec_id.as_str(),
                question.text,
                question.resolution,
                rfc3339(&question.created_at),
                question.resolved_at.as_ref().map(rfc3339),
                question.source.as_str(),
                question.detail,
                question.task_id.as_ref().map(TaskId::as_str),
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// File the questions a Grill raised, and how many of them were new. One already filed is
    /// left as it is, so reading a Grill twice neither doubles a question nor reopens one.
    pub fn ask_questions(&self, questions: &[SpecQuestion]) -> Result<usize> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let mut filed = 0;
        for question in questions {
            filed += tx.execute(
                "INSERT INTO spec_questions (id, spec_id, text, created_at, source, detail, task_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(id) DO NOTHING",
                params![
                    question.id,
                    question.spec_id.as_str(),
                    question.text,
                    rfc3339(&question.created_at),
                    question.source.as_str(),
                    question.detail,
                    question.task_id.as_ref().map(TaskId::as_str),
                ],
            )?;
        }
        tx.commit()?;
        Ok(filed)
    }

    /// The Task each of a Spec's unanswered Grill questions was raised on, one entry a question.
    /// Read from the board alone, so a Spec file that cannot be read hides none.
    pub fn open_grill_questions(&self, spec: &SpecId) -> Result<Vec<Option<TaskId>>> {
        open_grill_questions(&self.conn.lock(), spec)
    }

    /// A Spec's questions in the order they were written.
    pub fn questions(&self, spec_id: &SpecId) -> Result<Vec<SpecQuestion>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT * FROM spec_questions WHERE spec_id = ?1 ORDER BY created_at")?;
        let rows = stmt.query_map(params![spec_id.as_str()], |row| Ok(question_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// One question row by its id.
    pub fn question(&self, id: &str) -> Result<Option<SpecQuestion>> {
        let conn = self.conn.lock();
        conn.query_row("SELECT * FROM spec_questions WHERE id = ?1", [id], |row| {
            Ok(question_from_row(row))
        })
        .optional()?
        .transpose()
    }

    /// Record an answer to one open question.
    pub fn resolve_question(&self, id: &str, resolution: &str, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE spec_questions SET resolution = ?2, resolved_at = ?3 WHERE id = ?1",
            params![id, resolution, rfc3339(&at)],
        )?;
        if changed == 0 {
            return Err(WorkError::NotFound {
                kind: "question",
                id: id.to_string(),
            });
        }
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------- decisions

    /// Record a person's answer, and take the approval off the Spec it was given for.
    ///
    /// One transaction, because an answer changes what the Spec says: an approval left on
    /// beside it would name a document nobody agreed to. A `tervin-spec` answer must be to a
    /// question of that Spec, checked here where it is written. A plain `INSERT`: the unique
    /// key on the question is what refuses a second answer, so two windows racing record one.
    pub fn record_decision(&self, decision: &Decision) -> Result<()> {
        self.record_decision_proving(decision, None)
    }

    /// [`Self::record_decision`], and in the same write the criterion the answer asks its Task to
    /// prove, which is how an answer that changes the proof is never recorded without it.
    pub fn record_decision_proving(
        &self,
        decision: &Decision,
        criterion: Option<&Criterion>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        if decision.source == DecisionSource::TervinSpec {
            let owner: Option<String> = tx
                .query_row(
                    "SELECT spec_id FROM spec_questions WHERE id = ?1",
                    [&decision.question_ref],
                    |row| row.get(0),
                )
                .optional()?;
            if owner.is_none() || owner.as_deref() != decision.spec_id.as_ref().map(SpecId::as_str)
            {
                return Err(WorkError::Invalid(
                    "That question does not belong to this Spec.".to_string(),
                ));
            }
        }
        let inserted = tx.execute(
            "INSERT INTO decisions
                (id, project_root, source, question_ref, question, question_sha256,
                 chosen_option, answer, spec_id, task_id, unblocks, foreign_id,
                 written_to_file_at, actor_kind, actor_name, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            params![
                decision.id,
                decision.project_root,
                decision.source.as_str(),
                decision.question_ref,
                decision.question,
                decision.question_sha256,
                decision.chosen_option,
                decision.answer,
                decision.spec_id.as_ref().map(SpecId::as_str),
                decision.task_id.as_ref().map(TaskId::as_str),
                serde_json::to_string(&decision.unblocks)?,
                decision.foreign_id,
                decision.written_to_file_at.as_ref().map(rfc3339),
                decision.actor.kind(),
                decision.actor.name(),
                rfc3339(&decision.created_at),
            ],
        );
        if let Err(err) = inserted {
            if is_a_duplicate(&err) {
                let first: Option<String> = tx
                    .query_row(
                        "SELECT created_at FROM decisions
                          WHERE project_root = ?1 AND source = ?2 AND question_ref = ?3",
                        params![
                            decision.project_root,
                            decision.source.as_str(),
                            decision.question_ref
                        ],
                        |row| row.get(0),
                    )
                    .optional()?;
                if let Some(at) = first {
                    return Err(WorkError::AlreadyDecided {
                        at: parse_ts("decisions", "created_at", &decision.id, &at)?,
                    });
                }
            }
            return Err(err.into());
        }
        if let Some(spec) = &decision.spec_id {
            let changed = tx.execute(
                "UPDATE specs SET status = ?2, spec_hash = NULL, updated_at = ?3 WHERE id = ?1",
                params![
                    spec.as_str(),
                    wire(SpecStatus::Clarifying)?,
                    rfc3339(&decision.created_at)
                ],
            )?;
            if changed == 0 {
                return Err(WorkError::SpecNotFound(spec.clone()));
            }
        }
        if let Some(criterion) = criterion {
            insert_criterion(&tx, &criterion.task_id, criterion)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// The answer to one question, where it has one.
    pub fn decision(
        &self,
        project_root: &str,
        source: DecisionSource,
        question_ref: &str,
    ) -> Result<Option<Decision>> {
        Ok(self
            .decisions_where(
                "project_root = ?1 AND source = ?2 AND question_ref = ?3",
                params![project_root, source.as_str(), question_ref],
            )?
            .pop())
    }

    /// Every answer given for a Spec's questions, in the order they were given.
    pub fn decisions_for_spec(&self, spec: &SpecId) -> Result<Vec<Decision>> {
        self.decisions_where("spec_id = ?1", params![spec.as_str()])
    }

    /// Every answer given for a Task's questions, in the order they were given.
    pub fn decisions_for_task(&self, task: &TaskId) -> Result<Vec<Decision>> {
        self.decisions_where("task_id = ?1", params![task.as_str()])
    }

    /// Every answer one source's questions on a project were given.
    pub fn decisions_from(
        &self,
        project_root: &str,
        source: DecisionSource,
    ) -> Result<Vec<Decision>> {
        self.decisions_where(
            "project_root = ?1 AND source = ?2",
            params![project_root, source.as_str()],
        )
    }

    /// Mark spec-kit answers as written into their `spec.md` (spec 032 US2), the one column
    /// a decision changes after it is recorded.
    pub fn mark_decisions_written(&self, ids: &[String], at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        for id in ids {
            tx.execute(
                "UPDATE decisions SET written_to_file_at = ?2
                  WHERE id = ?1 AND written_to_file_at IS NULL",
                params![id, rfc3339(&at)],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn decisions_where(
        &self,
        predicate: &str,
        values: impl rusqlite::Params,
    ) -> Result<Vec<Decision>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(&format!(
            "SELECT * FROM decisions WHERE {predicate} ORDER BY created_at, rowid"
        ))?;
        let rows = stmt.query_map(values, |row| Ok(decision_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    // ----------------------------------------------------------------- tasks

    /// File a new Task, and record who filed it.
    ///
    /// The creation row in `task_transitions` has no `from_status`, which is what
    /// distinguishes "this Task arrived in `ready_for_agent`" from "somebody moved it
    /// there". Decision 25 needs that distinction: a Task promoted by a Spec approval and
    /// a Task created under an approved Spec end in the same status by different routes.
    pub fn create_task(&self, task: &Task, actor: &MoveActor) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        insert_task(&tx, task, None, actor)?;
        tx.commit()?;
        Ok(())
    }

    /// File one or more cards, deciding their status and their keys inside the write.
    ///
    /// **Three things are inside this transaction that used to be outside it, and each was
    /// a defect of its own.**
    ///
    /// *The Spec's status.* Decision 25 decides where a card lands from whether its Spec is
    /// approved, and reading that before the insert left a window: `spec_approve` landing
    /// in it files ready work into `backlog`, and `spec_save` landing in it files work as
    /// `ready_for_agent` under an approval that has been withdrawn. The second is the one
    /// that matters, and it is the same class as approving text nobody read. The
    /// transaction is [`TransactionBehavior::Immediate`] for exactly that: a deferred one
    /// takes its read snapshot without a write lock, which is the window.
    ///
    /// *The key.* `<PREFIX>-<n>` is derived from the keys already on this board, so
    /// deriving it outside the write meant two filings could compute the same number and
    /// the second would be refused by the unique index after the first committed. Minted
    /// here, the answer is read and used under one lock.
    ///
    /// *The whole plan.* A plan's cards commit together or not at all, so a failure partway
    /// is a board with none of them rather than a board with the prefix that got through.
    ///
    /// **And the plan is idempotent.** `plan_id` is the caller's identity for the plan it
    /// is approving; the first filing records it in `plan_approvals` and every later one
    /// hands back the cards that filing made, with [`Filed::replayed`] set. A double click
    /// therefore files a plan once, and a retry after a failure that did commit does not
    /// file its cards twice.
    pub fn file(&self, filing: &Filing<'_>) -> Result<Filed> {
        if filing.cards.is_empty() {
            return Err(WorkError::Invalid(
                "a filing with no cards in it would write nothing and say it had".to_string(),
            ));
        }
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;

        // The replay, read under the write lock so two filings of one plan cannot both
        // decide the plan is new.
        //
        // **Three things have to match, not one.** The identity says which approval this
        // is; the Spec says what it was filed under, and the same proposal approved under
        // a second Spec is a different question that the first Spec's cards do not answer;
        // the digest says which list it filed, and an identity reused for a different list
        // would replay the original cards and silently drop the work that was added.
        if let Some(plan_id) = filing.plan_id {
            let existing: Option<(String, Option<String>, Option<String>)> = tx
                .query_row(
                    "SELECT status, spec_id, task_digest FROM plan_approvals \
                     WHERE id = ?1 AND project_root = ?2",
                    params![plan_id, filing.project_root],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()?;
            if let Some((word, stored_spec, stored_digest)) = existing {
                let asked = filing.spec_id.map(|id| id.as_str().to_string());
                if stored_spec != asked {
                    return Err(WorkError::Invalid(format!(
                        "plan {plan_id} was already filed under {}, and this approval names \
                         {}. Nothing was filed: handing back the first Spec's cards would \
                         answer a question nobody asked, and filing them again under the \
                         second would be the same plan twice.",
                        stored_spec.as_deref().unwrap_or("no Spec"),
                        asked.as_deref().unwrap_or("no Spec"),
                    )));
                }
                let asked_digest = digest_of(filing.cards);
                match stored_digest.as_deref() {
                    Some(stored) if stored == asked_digest => {}
                    Some(_) => {
                        return Err(WorkError::Invalid(format!(
                            "plan {plan_id} was already filed with a different list of \
                             Tasks. Nothing was filed: replaying the first list would drop \
                             whatever this one adds, and filing this one under the same \
                             identity would file the plan twice. A revised plan is a new \
                             plan and needs an identity of its own."
                        )));
                    }
                    // A row whose cards have all been deleted keeps no digest, and
                    // `backfill_task_digests` says why this is the honest answer: this
                    // build can neither show what was filed nor file it again safely.
                    None => {
                        return Err(WorkError::Invalid(format!(
                            "plan {plan_id} was filed, and the cards it filed are gone, so \
                             what it filed cannot be shown or compared. Nothing was filed."
                        )));
                    }
                }
                let status = TaskStatus::from_wire(&word).ok_or_else(|| WorkError::Unreadable {
                    table: "plan_approvals",
                    column: "status",
                    id: plan_id.to_string(),
                    value: word,
                })?;
                let mut stmt = tx.prepare(
                    "SELECT * FROM tasks WHERE project_root = ?1 AND plan_id = ?2 \
                     ORDER BY created_at, rowid",
                )?;
                let tasks = stmt
                    .query_map(params![filing.project_root, plan_id], |row| {
                        Ok(task_from_row(row))
                    })?
                    .collect::<std::result::Result<Vec<_>, _>>()?
                    .into_iter()
                    .collect::<Result<Vec<Task>>>()?;
                drop(stmt);
                tx.commit()?;
                return Ok(Filed {
                    tasks,
                    status,
                    replayed: true,
                });
            }
        }

        // After the replay and never before it: a replay files nothing and applies no Role,
        // so a second press whose Role was deleted since is still answered (IPC B1.2).
        check_roles_of(&tx, filing)?;

        // The Spec, read here and nowhere earlier. Both columns: the status decides where
        // the cards land and the mode is what a card with no mode of its own inherits.
        let spec: Option<(String, String)> = match filing.spec_id {
            Some(id) => tx
                .query_row(
                    "SELECT status, execution_mode FROM specs WHERE id = ?1 AND project_root = ?2",
                    params![id.as_str(), filing.project_root],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?
                .map(Some)
                .unwrap_or(None),
            None => None,
        };
        if filing.spec_id.is_some() && spec.is_none() {
            return Err(WorkError::SpecNotFound(
                filing.spec_id.cloned().unwrap_or_else(SpecId::new),
            ));
        }
        let spec_status = spec
            .as_ref()
            .map(|(status, _)| {
                unwire::<SpecStatus>(
                    "specs",
                    "status",
                    filing.spec_id.map_or("", SpecId::as_str),
                    status,
                )
            })
            .transpose()?;
        let spec_mode = spec
            .as_ref()
            .map(|(_, mode)| {
                unwire::<ExecutionMode>(
                    "specs",
                    "execution_mode",
                    filing.spec_id.map_or("", SpecId::as_str),
                    mode,
                )
            })
            .transpose()?;
        let status = status_for(spec_status);

        let first = next_number(&tx, filing.project_root, filing.key_prefix)?;
        let mut filed = Vec::with_capacity(filing.cards.len());
        for (next, card) in (first..).zip(filing.cards.iter()) {
            let task = Task {
                id: TaskId::new(),
                project_root: filing.project_root.to_string(),
                spec_id: filing.spec_id.cloned(),
                key: format!("{}-{next}", filing.key_prefix),
                title: card.title.clone(),
                body: card.body.clone(),
                status,
                role_id: card.role_id.clone(),
                execution_mode: card
                    .execution_mode
                    .or(spec_mode)
                    .unwrap_or(ExecutionMode::SingleAgent),
                isolation: card.isolation,
                branch: None,
                worktree: None,
                port: None,
                thread_id: None,
                created_at: filing.at,
                updated_at: filing.at,
                archived_at: None,
            };
            insert_task(&tx, &task, filing.plan_id, filing.actor)?;
            for criterion in &card.criteria {
                insert_criterion(
                    &tx,
                    &task.id,
                    &Criterion {
                        id: mint_id("crit"),
                        task_id: task.id.clone(),
                        text: criterion.text.clone(),
                        test_name: criterion.test_name.clone(),
                        met_at: None,
                        spec_criterion: criterion.spec_criterion.clone(),
                    },
                )?;
            }
            filed.push(task);
        }

        if let Some(plan_id) = filing.plan_id {
            tx.execute(
                "INSERT INTO plan_approvals
                    (id, project_root, spec_id, status, task_digest, approved_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    plan_id,
                    filing.project_root,
                    filing.spec_id.map(SpecId::as_str),
                    status.as_str(),
                    digest_of(filing.cards),
                    rfc3339(&filing.at),
                ],
            )?;
            // The gate the plan was waiting on, answered by the approval that answers it
            // and in the same transaction as the cards it created. A row left open beside
            // a filed plan asks a question somebody has already answered.
            if let Some(id) = filing.spec_id {
                tx.execute(
                    "UPDATE gate_requests
                        SET answer = ?3, answered_at = ?4
                      WHERE spec_id = ?1 AND kind = ?2 AND answered_at IS NULL",
                    params![
                        id.as_str(),
                        wire(GateKind::Plan)?,
                        GateAnswer::Approved.as_str(),
                        rfc3339(&filing.at),
                    ],
                )?;
            }
        }

        tx.commit()?;
        Ok(Filed {
            tasks: filed,
            status,
            replayed: false,
        })
    }

    pub fn task(&self, id: &TaskId) -> Result<Option<Task>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM tasks WHERE id = ?1",
            params![id.as_str()],
            |row| Ok(task_from_row(row)),
        )
        .optional()?
        .transpose()
    }

    /// The Tasks a filter asks for, oldest first.
    ///
    /// Oldest first because a column is read top to bottom and the card somebody filed
    /// first is the one they meant to get to first. Nothing here sorts by status: the
    /// board groups by column and the order inside one is the order they arrived.
    ///
    /// A row this build cannot read fails the whole list, because a caller deciding what a
    /// Task owns must not decide it without that row. [`Self::tasks_naming_unreadable`] is
    /// the list for drawing.
    pub fn tasks(&self, filter: &TaskFilter) -> Result<Vec<Task>> {
        let (tasks, mut unreadable) = self.tasks_naming_unreadable(filter)?;
        match unreadable.pop() {
            Some(err) => Err(err),
            None => Ok(tasks),
        }
    }

    /// [`Self::tasks`], with each row this build cannot read named beside the rest rather
    /// than failing them all, and left as stored: a newer build's value, a new isolation
    /// tier say, refuses that row and not the board (spec 046, T014).
    pub fn tasks_naming_unreadable(
        &self,
        filter: &TaskFilter,
    ) -> Result<(Vec<Task>, Vec<WorkError>)> {
        let conn = self.conn.lock();
        let mut sql = String::from("SELECT * FROM tasks WHERE 1 = 1");
        // Every value this query binds is text, so one `Vec<String>` carries them all and
        // the statement never interpolates one.
        let mut args: Vec<String> = Vec::new();
        if let Some(project_root) = &filter.project_root {
            args.push(project_root.clone());
            sql.push_str(&format!(" AND project_root = ?{}", args.len()));
        }
        if let Some(spec_id) = &filter.spec_id {
            args.push(spec_id.as_str().to_string());
            sql.push_str(&format!(" AND spec_id = ?{}", args.len()));
        }
        if !filter.statuses.is_empty() {
            // The number of placeholders varies with the filter, which is why the
            // statement is built rather than written out. What is built is `?1, ?2`; the
            // values still arrive bound.
            let mut placeholders = Vec::with_capacity(filter.statuses.len());
            for status in &filter.statuses {
                args.push(status.as_str().to_string());
                placeholders.push(format!("?{}", args.len()));
            }
            sql.push_str(&format!(" AND status IN ({})", placeholders.join(", ")));
        }
        if !filter.include_archived {
            sql.push_str(" AND archived_at IS NULL");
        }
        sql.push_str(" ORDER BY created_at");

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(rusqlite::params_from_iter(args.iter()), |row| {
            Ok(task_from_row(row))
        })?;
        let mut tasks = Vec::new();
        let mut unreadable = Vec::new();
        for row in rows {
            match row? {
                Ok(task) => tasks.push(task),
                Err(err @ WorkError::Unreadable { .. }) => unreadable.push(err),
                Err(err) => return Err(err),
            }
        }
        Ok((tasks, unreadable))
    }

    /// Allocate and record a number, across all projects and archived Tasks.
    ///
    /// The host chooses the range; this store owns the read and write together. An
    /// immediate transaction excludes other allocating connections before reading what
    /// is taken. The connection mutex alone would protect only this Store instance.
    /// Query the column directly: the board's TaskFilter hides archived owners.
    ///
    /// Only `port` and its edit timestamp are written, so an allocation cannot restore
    /// a stale body or undo an archive through `update_task`. This is a number recorded
    /// in this database, never an observation about another process on the machine.
    /// A retry keeps its recorded number and timestamp, even if the host's range has
    /// since changed. No uniqueness constraint protects the column: callers using
    /// `create_task` or whole-row `update_task` can still write conflicting numbers.
    pub fn allocate_task_port(
        &self,
        id: &TaskId,
        range: std::ops::RangeInclusive<u16>,
        at: Timestamp,
    ) -> Result<u16> {
        self.allocate_task_port_for_claim(id, None, range, at)
            .map(|(port, _)| port)
    }

    /// Return whether this claim created the allocation in the same transaction
    /// that reads the existing number. A preview cannot prove ownership of a port
    /// another allocator may have recorded since the launch was claimed.
    pub fn allocate_task_launch_port(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        range: std::ops::RangeInclusive<u16>,
        at: Timestamp,
    ) -> Result<(u16, bool)> {
        self.allocate_task_port_for_claim(id, Some(thread), range, at)
    }

    fn allocate_task_port_for_claim(
        &self,
        id: &TaskId,
        thread: Option<&ThreadId>,
        range: std::ops::RangeInclusive<u16>,
        at: Timestamp,
    ) -> Result<(u16, bool)> {
        let start = *range.start();
        let end = *range.end();
        // Zero asks a server to choose its own port, so it cannot name an allocation.
        if start == 0 || range.is_empty() {
            return Err(WorkError::Invalid(format!(
                "port range {start}..={end} must be nonempty and exclude zero"
            )));
        }
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let (current, current_thread) = tx
            .query_row(
                "SELECT port, thread_id FROM tasks WHERE id = ?1",
                [id.as_str()],
                |row| {
                    Ok((
                        row.get::<_, Option<u16>>(0)?,
                        row.get::<_, Option<String>>(1)?,
                    ))
                },
            )
            .optional()?
            .ok_or_else(|| WorkError::TaskNotFound(id.clone()))?;
        if thread.is_some_and(|thread| current_thread.as_deref() != Some(thread.as_str())) {
            return Err(WorkError::Invalid(
                "This launch no longer owns the Task's claim. Nothing was started.".into(),
            ));
        }
        if let Some(port) = current {
            return Ok((port, false));
        }
        let port = free_port(&tx, range)?;
        tx.execute(
            "UPDATE tasks SET port = ?2, updated_at = ?3 WHERE id = ?1",
            params![id.as_str(), port, rfc3339(&at)],
        )?;
        tx.commit()?;
        Ok((port, true))
    }

    /// Claim a reviewed snapshot in the same transaction that checks its approval.
    /// A process killed after this claim leaves a thread id to reconcile; guessing
    /// it dead on retry could start a second agent against the same card.
    pub fn claim_task_launch(
        &self,
        expected: &Task,
        criteria: &[Criterion],
        approved_hash: Option<&str>,
        thread: &ThreadId,
        role: Option<&Role>,
    ) -> Result<()> {
        self.claim(expected, criteria, approved_hash, None, thread, role)
    }

    /// [`Self::claim_task_launch`] for a handoff (spec 012 US4): the Task moves from `from`, the
    /// Thread the preview named and no other, to `to`. Its checkout moves in the same write, so a
    /// card put in Review while the agent starts is never the new Thread's over the old branch.
    pub fn claim_task_handoff(
        &self,
        expected: &Task,
        criteria: &[Criterion],
        approved_hash: Option<&str>,
        from: &ThreadId,
        to: &Holder,
        role: Option<&Role>,
    ) -> Result<()> {
        self.claim(
            expected,
            criteria,
            approved_hash,
            Some((from, to)),
            &to.thread,
            role,
        )
    }

    fn claim(
        &self,
        expected: &Task,
        criteria: &[Criterion],
        approved_hash: Option<&str>,
        handed: Option<(&ThreadId, &Holder)>,
        thread: &ThreadId,
        role: Option<&Role>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let from = handed.map(|(from, _)| from);
        check_launch(&tx, expected, criteria, approved_hash, from, role)?;
        arena::refuse_an_open_arena(&tx, &expected.id)?;
        tx.execute(
            "UPDATE tasks SET thread_id = ?2, updated_at = ?3 WHERE id = ?1",
            params![
                expected.id.as_str(),
                thread.as_str(),
                rfc3339(&tervin_core::now())
            ],
        )?;
        if let Some((_, to)) = handed {
            put_checkout(&tx, &expected.id, to)?;
        }
        // They are about another Thread's work.
        forget_task_gates(&tx, &expected.id)?;
        tx.commit()?;
        Ok(())
    }

    /// Release a refused attempt's claim and its new allocation together. A port
    /// held before this attempt, or a replacement claim, belongs to another owner.
    /// `back_to` is who a refused handoff took the Task from, and holds it again.
    /// Never used after an agent started.
    pub fn release_task_launch(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        allocated_port: Option<u16>,
        back_to: Option<&Holder>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE tasks SET thread_id = ?4,
                port = CASE WHEN port = ?3 THEN NULL ELSE port END
             WHERE id = ?1 AND thread_id = ?2",
            params![
                id.as_str(),
                thread.as_str(),
                allocated_port,
                back_to.map(|held| held.thread.as_str())
            ],
        )?;
        if let Some(held) = back_to {
            put_checkout(&tx, id, held)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Record launch facts without writing a stale body, criteria or archive back.
    /// `isolation` is the tier the launch was wrapped in, never a draft's (spec 008, T020).
    /// The transition and these fields commit together; the durable claim remains
    /// when this fails, so a running agent cannot be duplicated by retrying.
    #[allow(
        clippy::too_many_arguments,
        reason = "each is a column of the one write, and its one caller has them apart"
    )]
    pub fn finish_task_launch(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        branch: &str,
        worktree: &str,
        role: Option<&RoleId>,
        isolation: Isolation,
        actor: &MoveActor,
    ) -> Result<Task> {
        self.finish(
            id,
            thread,
            branch,
            worktree,
            role,
            isolation,
            actor,
            None,
            "Agent launch returned successfully.",
        )
    }

    /// [`Self::finish_task_launch`] for a launch on a host, with where it runs in the same write:
    /// a death between the two would lose the host of a run that may be going on there. `note` is
    /// what was heard of it, which is not always that it started.
    #[allow(
        clippy::too_many_arguments,
        reason = "each is a column of the one write, and its callers have them apart"
    )]
    pub fn finish_host_launch(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        branch: &str,
        role: Option<&RoleId>,
        actor: &MoveActor,
        run: &RemoteRun,
        note: &str,
    ) -> Result<Task> {
        let isolation = Isolation::Worktree;
        self.finish(
            id,
            thread,
            branch,
            "",
            role,
            isolation,
            actor,
            Some(run),
            note,
        )
    }

    #[allow(
        clippy::too_many_arguments,
        reason = "the one write behind the two above"
    )]
    fn finish(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        branch: &str,
        worktree: &str,
        role: Option<&RoleId>,
        isolation: Isolation,
        actor: &MoveActor,
        remote: Option<&RemoteRun>,
        note: &str,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let current = tx
            .query_row("SELECT * FROM tasks WHERE id = ?1", [id.as_str()], |row| {
                Ok(task_from_row(row))
            })
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::TaskNotFound(id.clone()))?;
        refuse_pending_verdict_departure(&tx, &current, TaskStatus::InProgress)?;
        if current.thread_id.as_ref() != Some(thread) {
            return Err(WorkError::Invalid(
                "The launch claim changed while the agent started.".into(),
            ));
        }
        if current.status != TaskStatus::InProgress
            && !can_transition(current.status, TaskStatus::InProgress)
        {
            return Err(WorkError::IllegalTransition {
                from: current.status,
                to: TaskStatus::InProgress,
            });
        }
        let at = tervin_core::now();
        // The Role as it is now and not as the preview saw it: one deleted, or bound to another
        // project, since the claim resolves to none, the state `ON DELETE SET NULL` gives a
        // Role deleted a moment later, rather than a foreign key refusing the finish under an
        // agent that is already running (#255; spec 005's plan, B2 and N2).
        // Where the earlier attempt ran is not where this one does: a launch on a host records its
        // own below, and it has no worktree here, which is no path at all and never an empty one,
        // since every path starts with an empty one.
        tx.execute("UPDATE tasks SET branch = ?2, worktree = ?3,
                role_id = (SELECT roles.id FROM roles WHERE roles.id = ?4 AND roles.project_root IN (?8, '')),
                isolation = ?5, status = ?6, updated_at = ?7, host_alias = NULL, remote_repo = NULL,
                remote_worktree = NULL, supervisor_session = NULL, host_key_fingerprint = NULL,
                last_seen_at = NULL WHERE id = ?1",
            params![id.as_str(), branch, Some(worktree).filter(|path| !path.is_empty()), role.map(RoleId::as_str), wire(isolation)?, TaskStatus::InProgress.as_str(), rfc3339(&at), current.project_root])?;
        if let Some(run) = remote {
            put_remote(&tx, id, Some(run))?;
        }
        if current.status != TaskStatus::InProgress {
            insert_transition(
                &tx,
                id,
                Some(current.status),
                TaskStatus::InProgress,
                actor,
                Some(note),
                at,
            )?;
        }
        let task = tx.query_row("SELECT * FROM tasks WHERE id = ?1", [id.as_str()], |row| {
            Ok(task_from_row(row))
        })??;
        tx.commit()?;
        Ok(task)
    }

    /// Write everything about a Task except where it is and whose board it is on.
    ///
    /// **`status` is the one column this does not touch**, and that is the invariant
    /// [`Store::move_task`] exists for: a status written here would skip the transition
    /// table and leave no row saying who moved the card. An `update_task` that also
    /// moved things would be the obvious convenience and would make the table advisory.
    ///
    /// **`project_root` is the other, and it is not touched for the reason a Spec's is
    /// not**: it is half of what identifies the row, so an edit that carried it would
    /// move a card to another project's board by writing a field, with the card's key
    /// possibly already taken there and its Spec left behind.
    pub fn update_task(&self, task: &Task) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks
                SET spec_id = ?2, key = ?3, title = ?4, body = ?5, role_id = ?6,
                    execution_mode = ?7, isolation = ?8, branch = ?9, worktree = ?10,
                    port = ?11, thread_id = ?12, updated_at = ?13, archived_at = ?14
              WHERE id = ?1",
            params![
                task.id.as_str(),
                task.spec_id.as_ref().map(SpecId::as_str),
                task.key,
                task.title,
                task.body,
                task.role_id.as_ref().map(RoleId::as_str),
                wire(task.execution_mode)?,
                wire(task.isolation)?,
                task.branch,
                task.worktree,
                task.port,
                task.thread_id.as_ref().map(ThreadId::as_str),
                rfc3339(&task.updated_at),
                task.archived_at.as_ref().map(rfc3339),
            ],
        )?;
        if changed == 0 {
            return Err(WorkError::TaskNotFound(task.id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// A Task's token limit and what has been used of it. `None` where the Task is gone.
    /// Write only a Task's branch, for a writer that learned it from outside the board
    /// (Orbit's report, spec 018). [`Store::update_task`] would write back every field
    /// of a row read earlier, over an edit another window saved in the meantime.
    pub fn set_task_branch(&self, id: &TaskId, branch: &str, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET branch = ?2, updated_at = ?3 WHERE id = ?1",
            params![id.as_str(), branch, rfc3339(&at)],
        )?;
        if changed == 0 {
            return Err(WorkError::TaskNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// Write only a Task's branch and worktree, as [`Store::set_task_branch`] writes the branch:
    /// for a checkout something outside the board cut (a partner run, spec 026 US6).
    pub fn set_task_checkout(
        &self,
        id: &TaskId,
        branch: &str,
        worktree: &str,
        at: Timestamp,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        // Only a Task with no checkout of its own: a launch that gave it one while the
        // partner ran keeps it.
        let changed = tx.execute(
            "UPDATE tasks SET branch = ?2, worktree = ?3, updated_at = ?4 \
             WHERE id = ?1 AND branch IS NULL AND worktree IS NULL",
            params![id.as_str(), branch, worktree, rfc3339(&at)],
        )?;
        if changed == 0 {
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM tasks WHERE id = ?1)",
                params![id.as_str()],
                |row| row.get(0),
            )?;
            return Err(if exists {
                WorkError::Invalid(format!(
                    "the Task took a checkout of its own; branch {branch} in {worktree} was not recorded on it"
                ))
            } else {
                WorkError::TaskNotFound(id.clone())
            });
        }
        tx.commit()?;
        Ok(())
    }

    /// Write only the worktree a run's branch was fetched to, for the launch `thread` claims, as
    /// [`Store::set_task_branch`] writes the branch.
    pub fn set_fetched_worktree(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        worktree: &str,
        at: Timestamp,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET worktree = ?3, updated_at = ?4
              WHERE id = ?1 AND thread_id = ?2 AND worktree IS NULL AND host_alias IS NOT NULL",
            params![id.as_str(), thread.as_str(), worktree, rfc3339(&at)],
        )?;
        if changed == 0 {
            return Err(WorkError::Invalid(format!(
                "The Task changed while its branch was fetched, so {worktree} was not recorded on it."
            )));
        }
        let task = tx.query_row("SELECT * FROM tasks WHERE id = ?1", [id.as_str()], |row| {
            Ok(task_from_row(row))
        })??;
        tx.commit()?;
        Ok(task)
    }

    /// Record that a Task runs on a host. Its own writer, as [`Store::set_task_branch`] is,
    /// so a whole-row [`Store::update_task`] from the window never erases it.
    pub fn set_task_remote(&self, id: &TaskId, run: &RemoteRun) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        put_remote(&tx, id, Some(run))?;
        tx.commit()?;
        Ok(())
    }

    /// Record where a launch on a host is about to run, for the claim `thread` and no other: its
    /// branch and its host, and no checkout here. Before anything is sent, so whatever becomes of
    /// this process the run can be found and fetched.
    pub fn begin_host_launch(
        &self,
        id: &TaskId,
        thread: &ThreadId,
        branch: &str,
        run: &RemoteRun,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET branch = ?3, worktree = NULL WHERE id = ?1 AND thread_id = ?2",
            params![id.as_str(), thread.as_str(), branch],
        )?;
        if changed == 0 {
            return Err(WorkError::Invalid(
                "The launch claim changed before anything was sent.".into(),
            ));
        }
        put_remote(&tx, id, Some(run))?;
        tx.commit()?;
        Ok(())
    }

    /// Let go of the claim `thread` of a launch the host refused, and put back what
    /// [`Self::begin_host_launch`] replaced: the checkout `before` had, and its `earlier` run. One
    /// write, and none where another launch holds the Task by now.
    pub fn refuse_host_launch(
        &self,
        before: &Task,
        thread: &ThreadId,
        earlier: Option<&RemoteRun>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET thread_id = NULL, branch = ?3, worktree = ?4
              WHERE id = ?1 AND thread_id = ?2",
            params![
                before.id.as_str(),
                thread.as_str(),
                before.branch,
                before.worktree
            ],
        )?;
        if changed == 1 {
            put_remote(&tx, &before.id, earlier)?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Take a Task that is In progress from the Thread `from`, whose agent leaves this machine, and
    /// put it on its `run` on a host under the Thread `to`: one write, before that run is started.
    /// Refused where another Thread holds the Task by now.
    pub fn move_to_host(
        &self,
        id: &TaskId,
        from: &ThreadId,
        to: &ThreadId,
        branch: &str,
        run: &RemoteRun,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET thread_id = ?3, branch = ?4, worktree = NULL, updated_at = ?5
              WHERE id = ?1 AND thread_id = ?2 AND status = ?6 AND archived_at IS NULL",
            params![
                id.as_str(),
                from.as_str(),
                to.as_str(),
                branch,
                rfc3339(&tervin_core::now()),
                wire(TaskStatus::InProgress)?
            ],
        )?;
        if changed == 0 {
            return Err(WorkError::Invalid(
                "This Task is no longer in progress under that Thread.".into(),
            ));
        }
        put_remote(&tx, id, Some(run))?;
        tx.commit()?;
        Ok(())
    }

    /// Undo [`Self::move_to_host`] where nothing started there: the Task goes back to `back_to`.
    /// Whether it did; where another launch holds the Task by now nothing is written.
    pub fn move_back(&self, id: &TaskId, from: &ThreadId, back_to: &Holder) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE tasks SET thread_id = ?3, updated_at = ?4 WHERE id = ?1 AND thread_id = ?2",
            params![
                id.as_str(),
                from.as_str(),
                back_to.thread.as_str(),
                rfc3339(&tervin_core::now())
            ],
        )?;
        if changed == 1 {
            put_checkout(&tx, id, back_to)?;
            put_remote(&tx, id, None)?;
        }
        tx.commit()?;
        Ok(changed == 1)
    }

    /// This machine's time of the last byte a host sent for this Task's run in `session`, which is
    /// refused where the Task has been launched again since. Never earlier than one already kept.
    pub fn set_task_last_seen(&self, id: &TaskId, session: &str, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        task_row(&tx, id)?;
        refuse_another_run(&tx, id, session)?;
        let run = remote_run_of(&tx, id)?;
        if run
            .and_then(|run| run.last_seen_at)
            .is_none_or(|kept| kept < at)
        {
            tx.execute(
                "UPDATE tasks SET last_seen_at = ?2 WHERE id = ?1",
                params![id.as_str(), rfc3339(&at)],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Where a Task runs on a host, or `None` for a local Task or one that is gone.
    pub fn remote_run(&self, id: &TaskId) -> Result<Option<RemoteRun>> {
        remote_run_of(&self.conn.lock(), id)
    }

    pub fn token_use(&self, id: &TaskId) -> Result<Option<TokenUse>> {
        let count = |n: Option<i64>| n.and_then(|n| u64::try_from(n).ok());
        Ok(self
            .conn
            .lock()
            .query_row(
                "SELECT token_limit, tokens_used FROM tasks WHERE id = ?1",
                params![id.as_str()],
                |row| {
                    Ok(TokenUse {
                        limit: count(row.get(0)?),
                        used: count(row.get(1)?),
                    })
                },
            )
            .optional()?)
    }

    /// Set a Task's token limit, or take it off. Refused for a Task whose run is on a host,
    /// where nothing would hold the agent to it.
    pub fn set_token_limit(&self, id: &TaskId, limit: Option<u64>) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        if limit.is_some() {
            let alias: Option<String> = tx
                .query_row(
                    "SELECT host_alias FROM tasks WHERE id = ?1",
                    [id.as_str()],
                    |row| row.get(0),
                )
                .optional()?
                .flatten();
            if let Some(alias) = alias {
                return Err(WorkError::Invalid(format!(
                    "This Task's run is on {alias}, and nothing there enforces a token limit, so \
                     none was set. A limit can be set once the Task is launched on this machine."
                )));
            }
        }
        let changed = tx.execute(
            "UPDATE tasks SET token_limit = ?2 WHERE id = ?1",
            params![id.as_str(), limit.map(stored_count)],
        )?;
        if changed == 0 {
            return Err(WorkError::TaskNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    /// Add tokens an agent on this Task reported since the last time. No row is no error: the
    /// Task was deleted while its agent ran.
    pub fn add_tokens(&self, id: &TaskId, tokens: u64) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE tasks SET tokens_used = COALESCE(tokens_used, 0) + ?2 WHERE id = ?1",
            params![id.as_str(), stored_count(tokens)],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Change only the fields an edit names, atomically.
    ///
    /// **The whole of finding 5**, and the difference from [`Store::update_task`] is not
    /// convenience. That one takes a whole row, so a caller has to read the Task, change a
    /// field and write every column back; a body edit or an archive committing between the
    /// read and the write is then silently reverted, and an archived card comes back on the
    /// board. This reads nothing first: the `UPDATE` names the columns the edit named and
    /// no others, and the row that comes back is read inside the same transaction, so what
    /// the caller is handed is the row as it now stands rather than the snapshot they
    /// started from.
    ///
    /// `status`, `project_root` and the launch's own fields are not expressible here for
    /// the reasons [`Store::update_task`] gives.
    ///
    /// An edit that names nothing writes nothing, `updated_at` included: a no-op that
    /// moved the timestamp would be a record of an edit that did not happen.
    pub fn patch_task(&self, id: &TaskId, edit: &TaskEdit, at: Timestamp) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;

        if !edit.is_empty() {
            let mut sets = vec!["updated_at = ?1".to_string()];
            let mut args: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(rfc3339(&at))];
            let mut push = |column: &str, value: Box<dyn rusqlite::ToSql>| {
                args.push(value);
                sets.push(format!("{column} = ?{}", args.len()));
            };
            if let Some(title) = &edit.title {
                push("title", Box::new(title.clone()));
            }
            if let Some(body) = &edit.body {
                push("body", Box::new(body.clone()));
            }
            if let Some(role) = &edit.role_id {
                push("role_id", Box::new(role.as_str().to_string()));
            }
            if let Some(mode) = edit.execution_mode {
                push("execution_mode", Box::new(wire(mode)?));
            }
            if let Some(isolation) = edit.isolation {
                push("isolation", Box::new(wire(isolation)?));
            }
            args.push(Box::new(id.as_str().to_string()));
            let sql = format!(
                "UPDATE tasks SET {} WHERE id = ?{}",
                sets.join(", "),
                args.len()
            );
            let changed = tx.execute(&sql, rusqlite::params_from_iter(args.iter()))?;
            if changed == 0 {
                return Err(WorkError::TaskNotFound(id.clone()));
            }
        }

        let task = tx
            .query_row(
                "SELECT * FROM tasks WHERE id = ?1",
                params![id.as_str()],
                |row| Ok(task_from_row(row)),
            )
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::TaskNotFound(id.clone()))?;
        tx.commit()?;
        Ok(task)
    }

    /// Move a Task, or refuse.
    ///
    /// The check and the write are one transaction, because the status read to validate
    /// against has to be the status written over: two windows answering the same gate
    /// would otherwise both see `in_review` and both move the card.
    ///
    /// A move to the status the Task is already in writes nothing and returns the Task
    /// as it stands. That is a drop back into the column a card came from, which the
    /// transition table calls legal and which is not an event: a row for it would make a
    /// Task's history a log of gestures rather than of moves.
    pub fn move_task(
        &self,
        id: &TaskId,
        to: TaskStatus,
        actor: &MoveActor,
        note: Option<&str>,
        at: Timestamp,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let current = task_row(&tx, id)?;
        let moved = move_and_fire(&tx, current, to, actor, note, at)?;
        tx.commit()?;
        Ok(moved)
    }

    /// Put a Task whose `run`, as it was read before its host was `asked`, ended there in Review,
    /// where it is In progress. Refused where it has been launched again or resumed since.
    pub fn end_host_run(
        &self,
        id: &TaskId,
        run: &RemoteRun,
        asked: Timestamp,
        actor: &MoveActor,
        note: &str,
        at: Timestamp,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let current = task_row(&tx, id)?;
        refuse_another_run(&tx, id, &run.session)?;
        if remote_run_of(&tx, id)?.is_some_and(|now| now.seen_since(asked, run.last_seen_at)) {
            return Err(WorkError::Invalid(
                "This run was seen going on since its host was asked. Press Reconnect again."
                    .into(),
            ));
        }
        if current.status != TaskStatus::InProgress {
            return Ok(current);
        }
        let moved = move_and_fire(&tx, current, TaskStatus::InReview, actor, Some(note), at)?;
        tx.commit()?;
        Ok(moved)
    }

    /// Take a Task off the board without deleting anything it recorded.
    pub fn archive_task(&self, id: &TaskId, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let current = tx
            .query_row("SELECT * FROM tasks WHERE id = ?1", [id.as_str()], |row| {
                Ok(task_from_row(row))
            })
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::TaskNotFound(id.clone()))?;
        // A host check cannot cover a Review move arriving before this write. The
        // same transaction sees its gate or wins first; review entry then refuses
        // the archived card instead of creating a decision nobody can reach.
        refuse_pending_verdict(&tx, &current)?;
        tx.execute(
            "UPDATE tasks SET archived_at = ?2, updated_at = ?2 WHERE id = ?1",
            params![id.as_str(), rfc3339(&at)],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Remove a Task and everything that hangs off it.
    ///
    /// Criteria, transitions, verdicts and gate requests go with it, by the cascades in
    /// the schema. Nothing outside this file is removed: a worktree the Task launched is
    /// on disk and is the launch flow's to clean up, and the Ledger rows it caused are
    /// sealed and cannot be deleted at all.
    pub fn delete_task(&self, id: &TaskId) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute("DELETE FROM tasks WHERE id = ?1", params![id.as_str()])?;
        if changed == 0 {
            return Err(WorkError::TaskNotFound(id.clone()));
        }
        tx.commit()?;
        Ok(())
    }

    // ------------------------------------------------------------- checks

    /// A project's checks, in the order they run.
    pub fn project_gates(&self, project_root: &str) -> Result<Vec<ProjectGate>> {
        project_gates(&self.conn.lock(), project_root)
    }

    /// Replace a project's checks, where they are still `was`, and forget what the old ones
    /// said of its Tasks. Refused where somebody else has saved since `was` was read.
    pub fn save_project_gates(
        &self,
        project_root: &str,
        was: &[ProjectGate],
        gates: &[ProjectGate],
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let now = project_gates(&tx, project_root)?;
        if now != was {
            return Err(WorkError::Invalid(
                "This project's checks were changed somewhere else since they were read. \
                 Nothing was saved."
                    .into(),
            ));
        }
        if now == gates {
            return Ok(());
        }
        for table in ["task_gates", "task_gate_runs"] {
            tx.execute(
                &format!(
                    "DELETE FROM {table} WHERE task_id IN
                        (SELECT id FROM tasks WHERE project_root = ?1)"
                ),
                [project_root],
            )?;
        }
        tx.execute(
            "DELETE FROM project_gates WHERE project_root = ?1",
            [project_root],
        )?;
        for (position, gate) in gates.iter().enumerate() {
            tx.execute(
                "INSERT INTO project_gates (project_root, position, name, command)
                 VALUES (?1, ?2, ?3, ?4)",
                params![project_root, position as i64, gate.name, gate.command],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// The Task a Thread is working on or has handed in, which is the one its checks are for.
    pub fn task_on_thread(&self, thread: &ThreadId) -> Result<Option<Task>> {
        self.conn
            .lock()
            .query_row(
                "SELECT * FROM tasks
                  WHERE thread_id = ?1 AND archived_at IS NULL
                    AND status IN ('in_progress', 'in_review')",
                [thread.as_str()],
                |row| Ok(task_from_row(row)),
            )
            .optional()?
            .transpose()
    }

    /// What a Task's last run of its checks said, in order.
    pub fn task_gates(&self, id: &TaskId) -> Result<Vec<TaskGate>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT position, name, command, result, said, output, ran_at
               FROM task_gates WHERE task_id = ?1 ORDER BY position",
        )?;
        let mut rows = stmt.query([id.as_str()])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            out.push(TaskGate {
                position: row.get(0)?,
                name: row.get(1)?,
                command: row.get(2)?,
                result: unwire(
                    "task_gates",
                    "result",
                    id.as_str(),
                    &row.get::<_, String>(3)?,
                )?,
                said: row.get(4)?,
                output: row.get(5)?,
                at: parse_ts(
                    "task_gates",
                    "ran_at",
                    id.as_str(),
                    &row.get::<_, String>(6)?,
                )?,
            });
        }
        Ok(out)
    }

    /// Start a run of a Task's checks, in place of its last.
    pub fn begin_task_gates(&self, id: &TaskId, run: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        forget_task_gates(&tx, id)?;
        tx.execute(
            "INSERT INTO task_gate_runs (task_id, run) VALUES (?1, ?2)",
            [id.as_str(), run],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Forget what a Task's last run said, and any still going.
    pub fn clear_task_gates(&self, id: &TaskId) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        forget_task_gates(&tx, id)?;
        tx.commit()?;
        Ok(())
    }

    /// Record one check of a run, and answer whether it was recorded. It is not once that
    /// run is forgotten: the result is about work the card no longer stands for.
    pub fn record_task_gate(&self, id: &TaskId, run: &str, gate: &TaskGate) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let recorded = tx.execute(
            "INSERT OR REPLACE INTO task_gates
                (task_id, position, name, command, result, said, output, ran_at)
             SELECT task_id, ?3, ?4, ?5, ?6, ?7, ?8, ?9 FROM task_gate_runs
              WHERE task_id = ?1 AND run = ?2",
            params![
                id.as_str(),
                run,
                gate.position,
                gate.name,
                gate.command,
                wire(gate.result)?,
                gate.said,
                gate.output,
                rfc3339(&gate.at)
            ],
        )?;
        tx.commit()?;
        Ok(recorded == 1)
    }

    // ------------------------------------------------------------- spec-kit

    /// Make a Task of every line of a feature's `tasks.md` the board does not hold yet, all
    /// of them in one transaction.
    ///
    /// A line already imported is left as it is, its recorded text included, so a line edited
    /// since can be shown as a difference rather than merged. One that is still the same line
    /// has what it waits on read again, and an edited one keeps what it waited on, or an edit
    /// of the file would start a Task nobody had cleared. Which lines are ticked is read again
    /// for all of them, because ticking a line and importing again is saying it is done.
    pub fn import_speckit(&self, import: &SpeckitImport<'_>) -> Result<SpeckitImported> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let mut held = speckit_rows(&tx, import.project_root)?
            .into_iter()
            .filter(|row| row.feature == import.feature)
            .map(|row| (row.t_id, (row.task_id, row.line)))
            .collect::<std::collections::HashMap<_, _>>();
        let mut out = SpeckitImported::default();
        let mut next = next_number(&tx, import.project_root, import.key_prefix)?;
        for line in import.lines {
            if let Some((_, imported)) = held.get(&line.t_id) {
                out.already += 1;
                out.changed += usize::from(unticked(imported) != unticked(&line.line));
                continue;
            }
            if line.ticked {
                out.done_in_file += 1;
                continue;
            }
            let task = Task {
                id: TaskId::new(),
                project_root: import.project_root.to_string(),
                spec_id: None,
                key: format!("{}-{next}", import.key_prefix),
                title: line.title.clone(),
                body: line.body.clone(),
                status: status_for(None),
                role_id: None,
                execution_mode: ExecutionMode::SingleAgent,
                isolation: Isolation::Worktree,
                branch: None,
                worktree: None,
                port: None,
                thread_id: None,
                created_at: import.at,
                updated_at: import.at,
                archived_at: None,
            };
            insert_task(&tx, &task, None, &MoveActor::Person)?;
            tx.execute(
                "INSERT INTO speckit_tasks
                    (task_id, project_root, feature, t_id, depends_on, ticked, line)
                 VALUES (?1, ?2, ?3, ?4, '[]', '[]', ?5)",
                params![
                    task.id.as_str(),
                    import.project_root,
                    import.feature,
                    line.t_id,
                    line.line
                ],
            )?;
            for (id, text) in &line.criteria {
                let criterion = Criterion {
                    id: mint_id("crit"),
                    task_id: task.id.clone(),
                    text: text.clone(),
                    test_name: None,
                    met_at: None,
                    spec_criterion: Some(id.clone()),
                };
                insert_criterion(&tx, &task.id, &criterion)?;
            }
            held.insert(line.t_id.clone(), (task.id.clone(), line.line.clone()));
            out.created.push(task);
            next += 1;
        }
        let ticked: Vec<&str> = import
            .lines
            .iter()
            .filter(|line| line.ticked)
            .map(|line| line.t_id.as_str())
            .collect();
        tx.execute(
            "UPDATE speckit_tasks SET ticked = ?3 WHERE project_root = ?1 AND feature = ?2",
            params![
                import.project_root,
                import.feature,
                serde_json::to_string(&ticked)?
            ],
        )?;
        for line in import.lines {
            match held.get(&line.t_id) {
                Some((task_id, imported)) if unticked(imported) == unticked(&line.line) => {
                    tx.execute(
                        "UPDATE speckit_tasks SET depends_on = ?2 WHERE task_id = ?1",
                        params![task_id.as_str(), serde_json::to_string(&line.depends_on)?],
                    )?;
                }
                _ => {}
            }
        }
        tx.commit()?;
        Ok(out)
    }

    /// Every Task of one project that came from a spec-kit line, in the order imported.
    pub fn speckit_tasks(&self, project_root: &str) -> Result<Vec<SpeckitTask>> {
        speckit_rows(&self.conn.lock(), project_root)
    }

    /// What a Task is waiting on, in a sentence, or `None` where it may start.
    pub fn waits_on(&self, id: &TaskId) -> Result<Option<String>> {
        waits_on(&self.conn.lock(), id)
    }

    /// Which of `ids` directly waits on which other of them, by the lines they were imported from,
    /// whatever either's status. A Task that came from no such line has no dependency recorded,
    /// which is not to have none.
    pub fn dependencies_among(&self, ids: &[TaskId]) -> Result<Vec<(TaskId, TaskId)>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT n.task_id FROM speckit_tasks s, json_each(s.depends_on) d
               JOIN speckit_tasks n ON n.project_root = s.project_root
                AND n.feature = s.feature AND n.t_id = d.value
              WHERE s.task_id = ?1",
        )?;
        let mut found = Vec::new();
        for id in ids {
            let needed = stmt.query_map([id.as_str()], |row| row.get::<_, String>(0))?;
            for needed in needed {
                let needed = TaskId::from_external(needed?);
                if ids.contains(&needed) {
                    found.push((id.clone(), needed));
                }
            }
        }
        Ok(found)
    }

    // ------------------------------------------------------------- criteria

    /// Replace a Task's criteria with the list given.
    ///
    /// Replaces rather than merges, because the list comes from the Spec file's
    /// Acceptance criteria section and that file is the authority: a criterion deleted
    /// there is deleted. `met_at` is carried in the rows the caller passes, so a
    /// re-parse that keeps the ids keeps what has been met.
    pub fn set_criteria(&self, task_id: &TaskId, criteria: &[Criterion]) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "DELETE FROM task_criteria WHERE task_id = ?1",
            params![task_id.as_str()],
        )?;
        for criterion in criteria {
            insert_criterion(&tx, task_id, criterion)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn criteria(&self, task_id: &TaskId) -> Result<Vec<Criterion>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT * FROM task_criteria WHERE task_id = ?1")?;
        let rows = stmt.query_map(params![task_id.as_str()], |row| Ok(criterion_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    // ---------------------------------------------------------- transitions

    /// One Task's history, oldest first.
    pub fn transitions(&self, task_id: &TaskId) -> Result<Vec<TaskTransition>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT * FROM task_transitions WHERE task_id = ?1 ORDER BY at, rowid")?;
        let rows = stmt.query_map(params![task_id.as_str()], |row| {
            Ok(transition_from_row(row))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    // ----------------------------------------------------------------- roles

    /// Write a Role, updating the row in place if it is already there.
    ///
    /// **Every column the row has is written, and `created_at` is the one the update
    /// leaves alone.** Both halves of that were defects. The upsert used to set
    /// `created_at = excluded.created_at`, so any caller that rebuilt a `Role` with a
    /// fresh timestamp moved the creation time forward and there was nothing left that
    /// remembered the real one; and a caller that carried four fields rather than all of
    /// them emptied `handoff_rules` and `subagent_policy`, which are `NOT NULL` and so
    /// came back as an empty list and an empty string rather than as a refusal. Taking a
    /// whole `Role` is what makes the second unrepresentable: there is no partial form of
    /// this call to get wrong.
    ///
    /// `project_root` *is* in the update set, deliberately: saving a Role written before
    /// that column under a real root is the only way such a row is ever bound to a
    /// project, and there is no other route to it.
    ///
    /// Refuses a name another Role **in the same project** already holds, which is what
    /// `roles_project_name` says. [`is_a_duplicate`] carries the argument for why no write
    /// in this crate uses `INSERT OR REPLACE`, and why the tidier-looking
    /// `ON CONFLICT(<the name>) DO UPDATE` is the same defect in a form that raises
    /// nothing. `a_name_another_role_holds_refuses_and_merges_nothing_under_one_id` is
    /// what catches a refactor to either.
    ///
    /// Immediate, with the stamp read first, so the write and the vocabulary it is written
    /// in are this build's: a later build that migrated the file under this handle is
    /// waited for and then refused (spec 012, plan.md A1, item 4).
    pub fn save_role(&self, role: &Role) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        write_role(&tx, role)?;
        tx.commit()?;
        Ok(())
    }

    /// [`Self::save_role`] for an edit of `opened`, the Role as its editor read it, and
    /// answering with what was written (#292).
    ///
    /// A field the editor left as it read it takes the stored value, so another window's
    /// save of that field since is kept. A field both changed, to different values, refuses
    /// the whole save with [`WorkError::RoleChanged`], as does a row that is gone or now
    /// bound to another project. Compared inside the write's immediate transaction, so no
    /// save lands between the comparison and the write.
    pub fn save_role_over(&self, role: &Role, opened: &Role) -> Result<Role> {
        fn take<T: PartialEq + Clone>(mine: &T, opened: &T, stored: &T, clash: &mut bool) -> T {
            if mine == opened {
                return stored.clone();
            }
            *clash |= stored != opened && stored != mine;
            mine.clone()
        }
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let stored = tx
            .query_row(
                "SELECT * FROM roles WHERE id = ?1",
                params![role.id.as_str()],
                |row| Ok(role_from_row(row)),
            )
            .optional()?
            .transpose()?
            // Bound since it was opened unbound is still this edit's Role, if the binding is
            // to the project this save binds it to.
            .filter(|stored| {
                stored.project_root == opened.project_root
                    || (opened.project_root.is_empty() && stored.project_root == role.project_root)
            })
            .ok_or(WorkError::RoleChanged)?;
        let mut clash = false;
        let merged = Role {
            id: stored.id.clone(),
            project_root: role.project_root.clone(),
            name: take(&role.name, &opened.name, &stored.name, &mut clash),
            colour: take(&role.colour, &opened.colour, &stored.colour, &mut clash),
            glyph: take(&role.glyph, &opened.glyph, &stored.glyph, &mut clash),
            default_mode: take(
                &role.default_mode,
                &opened.default_mode,
                &stored.default_mode,
                &mut clash,
            ),
            instructions: take(
                &role.instructions,
                &opened.instructions,
                &stored.instructions,
                &mut clash,
            ),
            handoff_rules: take(
                &role.handoff_rules,
                &opened.handoff_rules,
                &stored.handoff_rules,
                &mut clash,
            ),
            subagent_policy: take(
                &role.subagent_policy,
                &opened.subagent_policy,
                &stored.subagent_policy,
                &mut clash,
            ),
            tools: take(&role.tools, &opened.tools, &stored.tools, &mut clash),
            permission: take(
                &role.permission,
                &opened.permission,
                &stored.permission,
                &mut clash,
            ),
            skills: take(&role.skills, &opened.skills, &stored.skills, &mut clash),
            created_at: stored.created_at,
            updated_at: role.updated_at,
        };
        if clash {
            return Err(WorkError::RoleChanged);
        }
        write_role(&tx, &merged)?;
        tx.commit()?;
        Ok(merged)
    }

    /// One of this project's Roles, by id.
    ///
    /// Scoped where [`Self::spec`] is not, and the difference is what a caller does with
    /// the answer: a Spec id is read back from a row this project already holds, while a
    /// Role id arrives from a picker and is about to be recorded on a launch. Under the
    /// window a project switch opens, an unscoped lookup would resolve another project's
    /// Role and the launch would record one this project's own list never showed.
    ///
    /// A Role at the empty root answers here too, for the reason [`Self::roles`] lists
    /// one: it belongs to no project in particular and it is reachable from all of them.
    pub fn role(&self, project_root: &str, id: &RoleId) -> Result<Option<Role>> {
        let mut conn = self.conn.lock();
        // Deferred: the stamp read opens the snapshot the row is then read from, so the two
        // come from one commit (plan.md A1, item 4).
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        tx.query_row(
            "SELECT * FROM roles WHERE id = ?1 AND project_root IN (?2, '')",
            params![id.as_str(), project_root],
            |row| Ok(role_from_row(row)),
        )
        .optional()?
        .transpose()
    }

    /// Every Role in one project, by name, which is the order the Roles screen lists them
    /// in.
    ///
    /// Scoped, and there is deliberately no unscoped reader, for the reason
    /// [`Self::specs`] has none: this database is one file for the whole machine, so a
    /// list with no scope fills a launch picker with strangers' Roles and the user
    /// consents to a launch against a row they misread.
    ///
    /// **A Role at the empty project root is listed in every project**, which is the one
    /// place this differs from `specs`. Empty means "written before Roles were per
    /// project", and before that column such a Role *was* offered everywhere, so this is
    /// the reach it had rather than a new claim about it. The alternative — leaving it
    /// visible only to a caller that asks for the empty root — works for a Spec, whose
    /// row is rebuilt from its file, and strands a Role, which is the only copy of the
    /// instructions somebody typed. The row carries its empty root, so a reader can say
    /// which Roles these are; saving one under a real root binds it.
    pub fn roles(&self, project_root: &str) -> Result<Vec<Role>> {
        let mut conn = self.conn.lock();
        // As in `role`: the stamp and the rows from one snapshot.
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt =
            tx.prepare("SELECT * FROM roles WHERE project_root IN (?1, '') ORDER BY name")?;
        let rows = stmt.query_map(params![project_root], |row| Ok(role_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// How many Tasks hold this Role, so a person can be told before they decide.
    ///
    /// **The question a delete has to be able to answer in advance**, which is why it is
    /// a method of its own rather than only the count [`Self::delete_role`] returns. The
    /// two are not the same answer: this one is asked while nothing has happened and is
    /// what the confirmation sentence says, and the delete's is counted inside the
    /// transaction that unassigns them and is what did happen. Reporting the first as the
    /// second would present a prediction as an observation, and a board that changed in
    /// between would make it a wrong one.
    ///
    /// Not scoped by project, and that is not an oversight: a Role at the empty root can
    /// be held by Tasks in several projects, and the number that matters is the number of
    /// Tasks that will actually lose it.
    pub fn tasks_using_role(&self, id: &RoleId) -> Result<RoleUsage> {
        let conn = self.conn.lock();
        role_usage(&conn, id)
    }

    /// Delete one of this project's Roles, and answer with what that did.
    ///
    /// **It does not refuse while Tasks hold the Role, because the schema already decided
    /// the other way.** `tasks.role_id` is `REFERENCES roles(id) ON DELETE SET NULL` with
    /// `foreign_keys` ON, so the referencing Tasks keep everything except the Role. A
    /// stricter policy layered above that column would also be unescapable in practice:
    /// an archived Task keeps its `role_id` and is off the board, so a refusal naming a
    /// count would often name cards the person cannot open to change.
    ///
    /// So consent moves in front of it instead. [`Self::tasks_using_role`] is what the
    /// interface asks before offering the delete; the [`RoleUsage`] returned here is
    /// counted inside the same transaction as the delete and is what was actually
    /// unassigned, which is the number to report afterwards.
    ///
    /// A `DELETE` and never a delete-then-reinsert: see [`is_a_duplicate`] for what
    /// deleting a Role does to every Task holding it.
    pub fn delete_role(&self, project_root: &str, id: &RoleId) -> Result<RoleUsage> {
        let mut conn = self.conn.lock();
        // Immediate, which is what every write in this file that reads before it writes
        // takes: the count and the delete are one answer, and a count read under a
        // deferred transaction that is upgraded later is a count taken before somebody
        // else's insert.
        let tx = writing(&mut conn)?;
        let usage = role_usage(&tx, id)?;
        let removed = tx.execute(
            "DELETE FROM roles WHERE id = ?1 AND project_root IN (?2, '')",
            params![id.as_str(), project_root],
        )?;
        if removed == 0 {
            // Either there is no such Role or it is another project's, and this build
            // deliberately does not say which: telling one project that a Role it cannot
            // see exists somewhere else is a fact about somebody else's board.
            return Err(WorkError::NotFound {
                kind: "role",
                id: id.as_str().to_string(),
            });
        }
        tx.commit()?;
        Ok(usage)
    }

    // ----------------------------------------------------------- board rules

    /// Save a rule from a person's draft, or refuse it.
    ///
    /// The host owns everything the draft does not say: the project, the times, and the
    /// trip. An ordinary save keeps a tripped rule off; turning it on again needs the
    /// draft to carry the trip the editor showed, so an editor opened before a trip
    /// cannot undo one it never saw, and turning it on clears the trip.
    pub fn save_board_rule(
        &self,
        project_root: &str,
        draft: &BoardRuleDraft,
        at: Timestamp,
    ) -> Result<BoardRule> {
        check_pair(draft.when_status, draft.move_to).map_err(WorkError::Invalid)?;
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        // A rule row is written by this build's meaning of its words, as the cascade reads
        // it, so a later build's stamp refuses it under the write lock (plan.md A2, item 4).
        refuse_a_later_stamp(&tx)?;
        let rule = match &draft.id {
            None => BoardRule {
                id: mint_id("rule"),
                project_root: project_root.to_string(),
                when_status: draft.when_status,
                move_to: draft.move_to,
                enabled: draft.enabled,
                tripped_at: None,
                sub: String::new(),
                created_at: at,
                updated_at: at,
            },
            Some(id) => {
                let stored = tx
                    .query_row(
                        "SELECT * FROM board_rules WHERE id = ?1 AND project_root = ?2",
                        params![id, project_root],
                        |row| Ok(board_rule_from_row(row)),
                    )
                    .optional()?
                    .transpose()?
                    .ok_or_else(|| WorkError::NotFound {
                        kind: "board rule",
                        id: id.clone(),
                    })?;
                let (enabled, tripped_at, sub) = match stored.tripped_at {
                    Some(tripped) if draft.enabled => {
                        if draft.seen_tripped_at != Some(tripped) {
                            return Err(WorkError::Invalid(format!(
                                "This rule turned itself off at {} after this editor opened. Read its row, then turn it on again.",
                                tripped.local().strftime("%H:%M")
                            )));
                        }
                        (true, None, String::new())
                    }
                    tripped => (draft.enabled && tripped.is_none(), tripped, stored.sub),
                };
                BoardRule {
                    when_status: draft.when_status,
                    move_to: draft.move_to,
                    enabled,
                    tripped_at,
                    sub,
                    updated_at: at,
                    ..stored
                }
            }
        };
        tx.execute(
            "INSERT INTO board_rules
                (id, project_root, when_status, move_to, enabled, tripped_at, sub, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO UPDATE SET
                when_status = excluded.when_status, move_to = excluded.move_to,
                enabled = excluded.enabled, tripped_at = excluded.tripped_at,
                sub = excluded.sub, updated_at = excluded.updated_at",
            params![
                rule.id,
                rule.project_root,
                rule.when_status.as_str(),
                rule.move_to.as_str(),
                rule.enabled,
                rule.tripped_at.as_ref().map(rfc3339),
                rule.sub,
                rfc3339(&rule.created_at),
                rfc3339(&rule.updated_at),
            ],
        )?;
        tx.commit()?;
        Ok(rule)
    }

    /// One project's rules, in the order they act.
    ///
    /// Read in one deferred transaction whose first read is the stamp, so the stamp and the
    /// rows come from one snapshot and a later build's rows are refused, not decoded.
    pub fn board_rules(&self, project_root: &str) -> Result<Vec<BoardRule>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        rules_of(&tx, project_root, false)
    }

    // -------------------------------------------------------------- routines

    /// Save a routine from a person's draft, or refuse it.
    ///
    /// `owner` is who git says is saving.
    ///
    /// **A save that leaves one on changes nothing else about it**, so turning a routine on is a
    /// person's yes to what is stored, and an edit begun before it was turned off, here or in
    /// another window, cannot turn it on again. Flushed as a claim is: a switch turned off, and
    /// said to be, must not come back on after a power loss.
    pub fn save_routine(
        &self,
        project_root: &str,
        draft: &RoutineDraft,
        owner: (Option<String>, Option<String>),
        at: Timestamp,
    ) -> Result<Routine> {
        let name = draft.name.trim();
        if name.is_empty()
            || name.chars().count() > MAX_ROUTINE_NAME
            || name.contains(char::is_control)
        {
            return Err(WorkError::Invalid(format!(
                "A routine needs a name of one line and at most {MAX_ROUTINE_NAME} characters."
            )));
        }
        let schedule = Schedule {
            at: draft.at.clone(),
            days: draft.days.clone(),
            profile_id: draft.profile_id.clone(),
        };
        schedule.check().map_err(WorkError::Invalid)?;
        let mut conn = self.conn.lock();
        flushed(&mut conn, |conn| {
            let tx = writing(conn)?;
            let stored = match &draft.id {
                None => None,
                Some(id) => Some(routine_row(&tx, project_root, id)?.ok_or_else(|| {
                    WorkError::NotFound {
                        kind: "routine",
                        id: id.clone(),
                    }
                })?),
            };
            let config_json = serde_json::to_string(&schedule)?;
            let same = stored
                .as_ref()
                .is_some_and(|was| was.name == name && was.config_json == config_json);
            if draft.enabled && !same {
                return Err(WorkError::Invalid(
                "Save a routine switched off first, then turn it on. If you changed nothing, it \
                 was changed after this was drawn: look at it again."
                    .into(),
            ));
            }
            let routine = Routine {
                id: stored
                    .as_ref()
                    .map_or_else(|| mint_id("routine"), |was| was.id.clone()),
                project_root: project_root.to_string(),
                name: name.to_string(),
                config_json,
                schedule: Ok(schedule),
                owner_name: owner.0,
                owner_email: owner.1,
                enabled: draft.enabled,
                active_since: match &stored {
                    // Switched on, it does not reach back to a moment that passed before it was.
                    Some(was) if was.enabled && draft.enabled => was.active_since,
                    _ => at,
                },
                created_at: stored.as_ref().map_or(at, |was| was.created_at),
                updated_at: at,
            };
            tx.execute(
                "INSERT INTO routines
                (id, project_root, name, config_json, owner_name, owner_email, enabled,
                 active_since, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name, config_json = excluded.config_json,
                owner_name = excluded.owner_name, owner_email = excluded.owner_email,
                enabled = excluded.enabled, active_since = excluded.active_since,
                updated_at = excluded.updated_at",
                params![
                    routine.id,
                    routine.project_root,
                    routine.name,
                    routine.config_json,
                    routine.owner_name,
                    routine.owner_email,
                    routine.enabled,
                    rfc3339(&routine.active_since),
                    rfc3339(&routine.created_at),
                    rfc3339(&routine.updated_at),
                ],
            )?;
            tx.commit()?;
            Ok(routine)
        })
    }

    /// One project's routines, oldest first.
    pub fn routines(&self, project_root: &str) -> Result<Vec<Routine>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt =
            tx.prepare("SELECT * FROM routines WHERE project_root = ?1 ORDER BY created_at, id")?;
        let rows = stmt.query_map(params![project_root], |row| Ok(routine_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Whether `routine` is still on, still says what it said when it was read, and has not
    /// been off in between.
    pub fn routine_stands(&self, routine: &Routine) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        Ok(tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM routines
              WHERE id = ?1 AND project_root = ?2 AND enabled = 1 AND config_json = ?3
                AND active_since = ?4)",
            params![
                routine.id,
                routine.project_root,
                routine.config_json,
                rfc3339(&routine.active_since)
            ],
            |row| row.get(0),
        )?)
    }

    /// Take `key`'s date for `routine`, or `None` where it is taken, or where the routine was
    /// turned off or changed since it was read.
    ///
    /// Flushed, so that a power loss cannot take it back: agents start next.
    pub fn claim_fire(
        &self,
        routine: &Routine,
        key: &str,
        at: Timestamp,
    ) -> Result<Option<String>> {
        let mut conn = self.conn.lock();
        flushed(&mut conn, |conn| {
            take_date(conn, routine, key, FireOutcome::Claimed, None, at)
        })
    }

    /// Record that `key`'s window ended with nothing recorded for it. `false` where something
    /// was. Under the board's own durability: one a crash erases is written by the next tick.
    pub fn record_missed(
        &self,
        routine: &Routine,
        key: &str,
        reason: &str,
        at: Timestamp,
    ) -> Result<bool> {
        let mut conn = self.conn.lock();
        take_date(
            &mut conn,
            routine,
            key,
            FireOutcome::Missed,
            Some(reason),
            at,
        )
        .map(|taken| taken.is_some())
    }

    /// What one Task of a fire came to, written as its launch returns.
    pub fn record_fire_task(&self, fire_id: &str, task: &RoutineFireTask) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO routine_fire_tasks (fire_id, task_id, outcome, reason, thread_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                fire_id,
                task.task_id.as_str(),
                wire(task.outcome)?,
                task.reason,
                task.thread_id,
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// End a claimed fire. One already ended is left as it is.
    pub fn end_fire(
        &self,
        fire_id: &str,
        outcome: FireOutcome,
        reason: Option<&str>,
        left_over: u32,
        at: Timestamp,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "UPDATE routine_fires SET outcome = ?2, reason = ?3, left_over = ?4, ended_at = ?5
              WHERE id = ?1 AND ended_at IS NULL",
            params![fire_id, wire(outcome)?, reason, left_over, rfc3339(&at)],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// The newest fire of `routine_id`, by the date it was for.
    pub fn newest_fire(&self, routine_id: &str) -> Result<Option<RoutineFire>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let fire = tx
            .query_row(
                "SELECT * FROM routine_fires WHERE routine_id = ?1
                  ORDER BY fire_key DESC LIMIT 1",
                params![routine_id],
                |row| Ok(fire_from_row(row)),
            )
            .optional()?
            .transpose()?;
        fire.map(|fire| with_tasks(&tx, fire)).transpose()
    }

    /// Every fire of `project_root` recorded in `[since, now)`, oldest first.
    pub fn fires_between(
        &self,
        project_root: &str,
        since: Timestamp,
        now: Timestamp,
    ) -> Result<Vec<RoutineFire>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt = tx.prepare(
            "SELECT * FROM routine_fires WHERE project_root = ?1 ORDER BY claimed_at, id",
        )?;
        let rows = stmt.query_map(params![project_root], |row| Ok(fire_from_row(row)))?;
        let mut fires = Vec::new();
        for row in rows {
            let fire = row??;
            if since <= fire.claimed_at && fire.claimed_at < now {
                fires.push(with_tasks(&tx, fire)?);
            }
        }
        Ok(fires)
    }

    // ----------------------------------------------------------------- notes

    /// Record what a program proposes about a project. A person decides later, in the
    /// window, and until then no agent is shown it.
    pub fn propose_note(
        &self,
        project_root: &str,
        author_name: &str,
        text: &str,
        at: Timestamp,
    ) -> Result<MemoryNote> {
        let note = MemoryNote {
            id: mint_id("note"),
            project_root: project_root.to_string(),
            state: NoteState::Proposed,
            author_kind: NoteAuthor::External,
            author_name: author_name.to_string(),
            text: note_text(text).map_err(WorkError::Invalid)?,
            created_at: at,
            decided_at: None,
            decided_by: None,
            reason: None,
        };
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        // Counted under the write lock, so two agents cannot both take the last place.
        room_for_a_note(&tx, project_root)?;
        insert_note(&tx, &note)?;
        tx.commit()?;
        Ok(note)
    }

    /// Whether [`Store::propose_note`] would have a place now, for a caller about to ask
    /// somebody about a note. A place is not held: only the proposal takes one.
    pub fn room_for_a_note(&self, project_root: &str) -> Result<()> {
        room_for_a_note(&self.conn.lock(), project_root)
    }

    /// Record a note a person wrote. Writing it is approving it.
    pub fn add_note(
        &self,
        project_root: &str,
        person: &str,
        text: &str,
        at: Timestamp,
    ) -> Result<MemoryNote> {
        let note = MemoryNote {
            id: mint_id("note"),
            project_root: project_root.to_string(),
            state: NoteState::Approved,
            author_kind: NoteAuthor::Human,
            author_name: person.to_string(),
            text: note_text(text).map_err(WorkError::Invalid)?,
            created_at: at,
            decided_at: Some(at),
            decided_by: Some(person.to_string()),
            reason: None,
        };
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        insert_note(&tx, &note)?;
        tx.commit()?;
        Ok(note)
    }

    /// Record a person's answer about one note of one project.
    ///
    /// A proposal is approved or refused once. An approved note may still be refused,
    /// which is how a person takes one back; nothing leaves `refused`.
    pub fn decide_note(
        &self,
        project_root: &str,
        id: &str,
        decision: &NoteDecision,
        person: &str,
        at: Timestamp,
    ) -> Result<MemoryNote> {
        let (to, reason) = match decision {
            NoteDecision::Approve => (NoteState::Approved, None),
            NoteDecision::Refuse { reason } => (
                NoteState::Refused,
                Some(note_text(reason).map_err(|_| {
                    WorkError::Invalid("Say in a sentence why the note is refused.".into())
                })?),
            ),
        };
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE memory_notes
                SET state = ?1, decided_at = ?2, decided_by = ?3, reason = ?4
              WHERE id = ?5 AND project_root = ?6
                AND (state = 'proposed' OR (state = 'approved' AND ?1 = 'refused'))",
            params![wire(to)?, rfc3339(&at), person, reason, id, project_root],
        )?;
        let note = tx
            .query_row(
                "SELECT * FROM memory_notes WHERE id = ?1 AND project_root = ?2",
                params![id, project_root],
                |row| Ok(note_from_row(row)),
            )
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::NotFound {
                kind: "note",
                id: id.to_string(),
            })?;
        if changed == 0 {
            return Err(WorkError::Invalid(format!(
                "This note was already {}.",
                wire(note.state)?
            )));
        }
        tx.commit()?;
        Ok(note)
    }

    /// One project's notes, newest first.
    pub fn notes(&self, project_root: &str) -> Result<Vec<MemoryNote>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt = tx.prepare(
            "SELECT * FROM memory_notes WHERE project_root = ?1
              ORDER BY created_at DESC, rowid DESC",
        )?;
        let rows = stmt.query_map(params![project_root], |row| Ok(note_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    // -------------------------------------------------------------- connectors

    /// Every connector a person saved a variable for, or tested.
    pub fn integrations(&self) -> Result<Vec<Integration>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt = tx.prepare("SELECT * FROM integrations ORDER BY kind")?;
        let rows = stmt.query_map([], |row| Ok(integration_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Name the variable `kind`'s secret is read from. Refused unless `variable` is a
    /// variable's name: a value pasted here by mistake must never reach the file.
    ///
    /// Upper case only, which is narrower than the shell's grammar on purpose: a pasted
    /// GitHub token (`ghp_...`, `github_pat_...`) is a valid identifier, and every such
    /// token carries lower-case letters, while the names of secrets are written in capitals
    /// by convention.
    pub fn save_integration_variable(&self, kind: &str, variable: &str) -> Result<Integration> {
        self.save_integration(kind, variable, None)
    }

    /// [`Self::save_integration_variable`] with the host the secret is sent to, for a service
    /// the person reaches at a host of their own. Another host drops the old observation too.
    pub fn save_integration(
        &self,
        kind: &str,
        variable: &str,
        host: Option<&str>,
    ) -> Result<Integration> {
        let mut chars = variable.chars();
        let named = chars
            .next()
            .is_some_and(|c| c.is_ascii_uppercase() || c == '_')
            && chars.all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')
            && variable.len() <= 128;
        if !named {
            return Err(WorkError::Invalid(
                "That is not a variable's name. Name the variable that holds the secret in capitals, such as GITHUB_TOKEN, and never the secret itself.".into(),
            ));
        }
        // The connector checks a host in full; this keeps an address or a credential out of
        // the file whatever the caller did.
        let plain = |c: char| c.is_ascii_alphanumeric() || "-.:[]".contains(c);
        if host.is_some_and(|h| h.is_empty() || h.len() > 260 || !h.chars().all(plain)) {
            return Err(WorkError::Invalid("That is not a host.".into()));
        }
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        // A different variable is a different secret, so the old observation is not its.
        tx.execute(
            "INSERT INTO integrations (kind, variable) VALUES (?1, ?2)
             ON CONFLICT(kind) DO UPDATE SET variable = excluded.variable,
                last_test_at = CASE WHEN integrations.variable = excluded.variable THEN integrations.last_test_at END,
                last_test_words = CASE WHEN integrations.variable = excluded.variable THEN integrations.last_test_words END,
                last_test_ok = CASE WHEN integrations.variable = excluded.variable THEN integrations.last_test_ok END",
            params![kind, asked(variable, host)],
        )?;
        let row = tx.query_row(
            "SELECT * FROM integrations WHERE kind = ?1",
            params![kind],
            |row| Ok(integration_from_row(row)),
        )??;
        tx.commit()?;
        Ok(row)
    }

    /// Record what a test of `kind` observed, against the variable it read and the host it
    /// asked. Refused when another of either was saved while the test was out: its answer is not that one's.
    pub fn record_integration_test(
        &self,
        kind: &str,
        at: Timestamp,
        words: &str,
        ok: bool,
        variable: &str,
        host: Option<&str>,
    ) -> Result<Integration> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let changed = tx.execute(
            "UPDATE integrations SET last_test_at = ?2, last_test_words = ?3, last_test_ok = ?4
              WHERE kind = ?1 AND variable = ?5",
            params![kind, at.to_rfc3339(), words, ok, asked(variable, host)],
        )?;
        if changed == 0 {
            return Err(WorkError::Invalid(format!(
                "{kind} is no longer saved as {}, so this test's answer is not recorded.",
                asked(variable, host)
            )));
        }
        let row = tx.query_row(
            "SELECT * FROM integrations WHERE kind = ?1",
            params![kind],
            |row| Ok(integration_from_row(row)),
        )??;
        tx.commit()?;
        Ok(row)
    }

    /// Record one notification sent off this machine.
    pub fn record_delivery(&self, delivery: &Delivery) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        tx.execute(
            "INSERT INTO notifications
                (event, channel, destination_host, posted_at, outcome, ok, thread_id, task_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                delivery.event,
                delivery.channel,
                delivery.destination_host,
                delivery.posted_at.to_rfc3339(),
                delivery.outcome,
                delivery.ok,
                delivery.thread_id,
                delivery.task_id,
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// The newest `limit` deliveries, newest first.
    pub fn deliveries(&self, limit: u32) -> Result<Vec<Delivery>> {
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        refuse_a_later_stamp(&tx)?;
        let mut stmt =
            tx.prepare("SELECT * FROM notifications ORDER BY posted_at DESC, id DESC LIMIT ?1")?;
        let rows = stmt.query_map(params![limit], |row| Ok(delivery_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    // -------------------------------------------------------------- verdicts

    /// Decide the reviewed snapshot, answer its Pr gate and record its transition
    /// together. A missing gate is permitted for review rows written before gates
    /// existed; an explicit gate id must always identify this review's open gate.
    ///
    /// The host supplies the live-Thread observation, since a stored id proves no
    /// process is running. It also supplies the external step (the squash merge for
    /// Approve), which runs only after all SQL writes succeeded. A refused merge rolls
    /// back the rows. Git and SQLite cannot share a commit: a later database commit
    /// failure is reported separately so the caller never offers a blind retry.
    /// The callback must not call this Store again while its transaction is held.
    #[allow(
        clippy::too_many_arguments,
        reason = "the verdict must validate the host snapshot, gate and live observation inside the transaction that acts on them"
    )]
    pub fn decide_verdict(
        &self,
        expected: &Task,
        gate_id: Option<&str>,
        verdict: Verdict,
        note: Option<&str>,
        live_thread: bool,
        at: Timestamp,
        before_commit: impl FnOnce(&Task) -> Result<()>,
    ) -> Result<Task> {
        self.settle(
            expected,
            gate_id,
            verdict,
            note,
            live_thread,
            at,
            true,
            None,
            |_, task| before_commit(task),
        )
    }

    /// Finish a Task whose pull request GitHub reports merged. The Approve that allowed the
    /// merge is already a row, and a second would count one decision twice.
    pub fn finish_merged(&self, expected: &Task, at: Timestamp) -> Result<Task> {
        self.settle(
            expected,
            None,
            Verdict::Approve,
            None,
            false,
            at,
            false,
            None,
            |_, _| Ok(()),
        )
    }

    /// The one body of [`Self::decide_verdict`] and [`Self::finish_merged`]; `record` is
    /// whether this writes a verdict row, and `queued` the step landing a queued approval.
    #[allow(
        clippy::too_many_arguments,
        reason = "`decide_verdict`'s, and two more"
    )]
    fn settle(
        &self,
        expected: &Task,
        gate_id: Option<&str>,
        verdict: Verdict,
        note: Option<&str>,
        live_thread: bool,
        at: Timestamp,
        record: bool,
        queued: Option<&str>,
        before_commit: impl FnOnce(&Connection, &Task) -> Result<()>,
    ) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        settle(
            &tx,
            expected,
            gate_id,
            verdict,
            note,
            live_thread,
            at,
            record,
            queued,
        )?;
        let decided = task_row(&tx, &expected.id)?;
        // `expected` is the Task as it was: `settle` refuses any other.
        before_commit(&tx, expected)?;
        tx.commit().map_err(|error| WorkError::Invalid(format!(
            "The verdict's external step completed, but its database commit failed: {error}. Check the repository before retrying."
        )))?;
        Ok(decided)
    }

    /// Finish the existing Send back after its session ended during delivery.
    /// Only that decision's status and claim can be changed; a later launch or review
    /// must not be undone by delayed delivery recovery. Other Task edits survive.
    pub fn recover_ended_return(&self, expected: &Task, at: Timestamp) -> Result<Task> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let current = tx
            .query_row(
                "SELECT * FROM tasks WHERE id = ?1",
                [expected.id.as_str()],
                |row| Ok(task_from_row(row)),
            )
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::TaskNotFound(expected.id.clone()))?;
        if current.status != TaskStatus::InProgress
            || current.thread_id.is_none()
            || current.thread_id != expected.thread_id
        {
            return Err(WorkError::Invalid(
                "The Task moved after Send back; its newer state and launch claim were kept."
                    .into(),
            ));
        }
        let decision = tx.query_row(
            "SELECT verdict, note, created_at FROM verdicts WHERE task_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
            [current.id.as_str()],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, String>(2)?)),
        ).optional()?;
        let Some((verdict, Some(note), created_at)) = decision else {
            return Err(WorkError::Invalid(
                "This Task has no Send back note to retain.".into(),
            ));
        };
        if verdict != "send_back" || created_at != rfc3339(&expected.updated_at) {
            return Err(WorkError::Invalid(
                "A later verdict replaced this Send back; its decision was kept.".into(),
            ));
        }
        tx.execute(
            "UPDATE tasks SET status = ?2, thread_id = NULL, updated_at = ?3 WHERE id = ?1",
            params![
                current.id.as_str(),
                TaskStatus::ReadyForAgent.as_str(),
                rfc3339(&at)
            ],
        )?;
        insert_transition(
            &tx,
            &current.id,
            Some(current.status),
            TaskStatus::ReadyForAgent,
            &MoveActor::Verdict {
                verdict: Verdict::SendBack,
            },
            Some(&note),
            at,
        )?;
        fire_board_rules(&tx, &current.id, TaskStatus::ReadyForAgent, at)?;
        let recovered = task_row(&tx, &current.id)?;
        tx.commit()?;
        Ok(recovered)
    }

    /// Record a person's verdict, without claiming a command ran. Ruling AF keeps
    /// these decisions outside the sealed ledger's command outcomes.
    pub fn record_verdict(&self, verdict: &VerdictRecord) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO verdicts
                (id, task_id, verdict, note, actor_kind, actor_name, created_at, head, base)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                verdict.id,
                verdict.task_id.as_str(),
                wire(verdict.verdict)?,
                verdict.note,
                verdict.actor.kind(),
                verdict.actor.name(),
                rfc3339(&verdict.created_at),
                verdict.head,
                verdict.base,
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Every verdict a Task has been given, oldest first. More than one is the normal
    /// case: a Send back is a verdict and the Task comes back for another.
    pub fn verdicts(&self, task_id: &TaskId) -> Result<Vec<VerdictRecord>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT * FROM verdicts WHERE task_id = ?1 ORDER BY created_at, rowid")?;
        let rows = stmt.query_map(params![task_id.as_str()], |row| Ok(verdict_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Record what GitHub last reported for a Task's branch; `None` is that it has none.
    pub fn note_pull_request(
        &self,
        task_id: &TaskId,
        found: Option<&TaskPullRequest>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        match found {
            Some(pr) => tx.execute(
                "INSERT INTO pull_requests (task_id, number, url, state) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(task_id) DO UPDATE SET number = ?2, url = ?3, state = ?4",
                params![task_id.as_str(), pr.number, pr.url, wire(pr.state)?],
            )?,
            None => tx.execute(
                "DELETE FROM pull_requests WHERE task_id = ?1",
                [task_id.as_str()],
            )?,
        };
        tx.commit()?;
        Ok(())
    }

    /// Record the issue a Task was filed as, and its state as GitHub last reported it.
    pub fn note_issue(&self, task_id: &TaskId, issue: &TaskIssue) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO task_issues (task_id, number, url, closed) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(task_id) DO UPDATE SET number = ?2, url = ?3, closed = ?4",
            params![task_id.as_str(), issue.number, issue.url, issue.closed],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Keep a comment on its Task until it is sent (spec 043 US1).
    pub fn save_line_comment(&self, comment: &LineComment) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO line_comments (id, task_id, path, side, line, patch, text, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                comment.id,
                comment.task_id.as_str(),
                comment.path,
                wire(comment.side)?,
                comment.line,
                comment.patch,
                comment.text,
                rfc3339(&comment.created_at),
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// A Task's comments not yet sent, in the order they were written.
    pub fn line_comments(&self, task_id: &TaskId) -> Result<Vec<LineComment>> {
        let conn = self.conn.lock();
        let mut stmt = conn
            .prepare("SELECT * FROM line_comments WHERE task_id = ?1 ORDER BY created_at, rowid")?;
        let rows = stmt.query_map([task_id.as_str()], |row| Ok(line_comment_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Forget one of a Task's comments, answering whether it was there.
    pub fn delete_line_comment(&self, task_id: &TaskId, id: &str) -> Result<bool> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let gone = tx.execute(
            "DELETE FROM line_comments WHERE id = ?1 AND task_id = ?2",
            params![id, task_id.as_str()],
        )?;
        tx.commit()?;
        Ok(gone > 0)
    }

    /// The issue a Task was filed as.
    pub fn issue(&self, task_id: &TaskId) -> Result<Option<TaskIssue>> {
        let conn = self.conn.lock();
        Ok(conn
            .query_row(
                "SELECT number, url, closed FROM task_issues WHERE task_id = ?1",
                [task_id.as_str()],
                |row| {
                    Ok(TaskIssue {
                        number: row.get(0)?,
                        url: row.get(1)?,
                        closed: row.get(2)?,
                    })
                },
            )
            .optional()?)
    }

    /// The pull request GitHub last reported for a Task's branch.
    pub fn pull_request(&self, task_id: &TaskId) -> Result<Option<TaskPullRequest>> {
        let conn = self.conn.lock();
        let row = conn
            .query_row(
                "SELECT number, url, state FROM pull_requests WHERE task_id = ?1",
                [task_id.as_str()],
                |row| Ok((row.get(0)?, row.get(1)?, row.get::<_, String>(2)?)),
            )
            .optional()?;
        row.map(|(number, url, state)| {
            Ok(TaskPullRequest {
                number,
                url,
                state: unwire("pull_requests", "state", task_id.as_str(), &state)?,
            })
        })
        .transpose()
    }

    // ----------------------------------------------------------------- routes

    /// A Task can disappear between the launch and this write. Looking it up in the
    /// insert leaves the same record as a deletion a moment later would.
    pub fn record_route(&self, route: &RouteRecord) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        tx.execute(
            "INSERT INTO routes
                (id, project_root, source, thread_id, task_id, runtime_id, profile_id, rule,
                 overridden_rule, cwd, dirty_at_start, started_at, ended_at, exit_code, signal,
                 rating, rated_at)
             VALUES (?1, ?2, ?3, ?4, (SELECT id FROM tasks WHERE id = ?5), ?6, ?7, ?8,
                     ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                route.id,
                route.project_root,
                wire(route.source)?,
                route.thread_id,
                route.task_id.as_ref().map(TaskId::as_str),
                route.runtime_id,
                route.profile_id,
                route.rule,
                route.overridden_rule,
                route.cwd,
                route.dirty_at_start,
                rfc3339(&route.started_at),
                route.ended_at.as_ref().map(rfc3339),
                route.exit_code,
                route.signal,
                route.rating.map(wire).transpose()?,
                route.rated_at.as_ref().map(rfc3339),
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Only the shell waits on the child. By the time it exits, a person may have
    /// rated the launch or deleted it, and its exit must undo neither decision.
    pub fn finish_route(
        &self,
        id: &str,
        ended_at: Timestamp,
        exit_code: Option<i32>,
        signal: Option<i32>,
    ) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE routes SET ended_at = ?2, exit_code = ?3, signal = ?4 WHERE id = ?1",
            params![id, rfc3339(&ended_at), exit_code, signal],
        )?;
        if changed == 0 {
            return Err(route_not_found(id));
        }
        tx.commit()?;
        Ok(())
    }

    /// A person can change their mind about a launch. The time belongs to the
    /// rating they kept, even when they gave it from a different process.
    pub fn rate_route(&self, id: &str, rating: RouteRating) -> Result<RouteRecord> {
        self.rate_route_by(
            "UPDATE routes SET rating = ?2, rated_at = ?3 WHERE id = ?1 RETURNING *",
            id,
            rating,
        )
    }

    /// A window knows its Thread, and only the launch that opened it can take its rating.
    pub fn rate_thread_route(&self, thread_id: &str, rating: RouteRating) -> Result<RouteRecord> {
        self.rate_route_by(
            "UPDATE routes SET rating = ?2, rated_at = ?3 WHERE thread_id = ?1 RETURNING *",
            thread_id,
            rating,
        )
    }

    /// `RETURNING` gives the caller its own rating even if another writer replaces it
    /// as soon as the lock is released.
    fn rate_route_by(&self, sql: &str, id: &str, rating: RouteRating) -> Result<RouteRecord> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let route = query_route(
            &tx,
            sql,
            params![id, wire(rating)?, rfc3339(&tervin_core::now())],
        )?
        .ok_or_else(|| route_not_found(id))?;
        tx.commit()?;
        Ok(route)
    }

    /// Forgetting one launch must leave the Task and its other launches alone.
    pub fn delete_route(&self, id: &str) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        if tx.execute("DELETE FROM routes WHERE id = ?1", [id])? == 0 {
            return Err(route_not_found(id));
        }
        tx.commit()?;
        Ok(())
    }

    /// The count a person sees must cover exactly the launches the clear removed,
    /// including any recorded by another process before it took the lock.
    pub fn clear_routes(&self) -> Result<usize> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let deleted = tx.execute("DELETE FROM routes", [])?;
        tx.commit()?;
        Ok(deleted)
    }

    /// A shell launch has no Thread, so its id is the only way back to its decision.
    pub fn route(&self, id: &str) -> Result<Option<RouteRecord>> {
        query_route(
            &self.conn.lock(),
            "SELECT * FROM routes WHERE id = ?1",
            [id],
        )
    }

    /// A Thread can outlive its route history, and some Threads predate routing.
    pub fn thread_route(&self, thread_id: &str) -> Result<Option<RouteRecord>> {
        query_route(
            &self.conn.lock(),
            "SELECT * FROM routes WHERE thread_id = ?1",
            [thread_id],
        )
    }

    /// A late exit or a change of rating must leave a launch in its place in history.
    pub fn routes(&self) -> Result<Vec<RouteRecord>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare("SELECT * FROM routes ORDER BY started_at DESC, rowid DESC")?;
        let rows = stmt.query_and_then([], route_from_row)?;
        rows.collect()
    }

    // ----------------------------------------------------------------- gates

    /// File a new gate request.
    ///
    /// **Insert only, and a request whose id already exists is refused.** Not upserted,
    /// which is the form every other write in this crate takes, because `answer` and
    /// `answered_at` are a recorded human decision and an upsert is a route to replacing
    /// one: create a gate, have somebody decline it, re-send the original request, and
    /// both columns go back to NULL, the item returns to the inbox, and a second,
    /// contradictory answer is accepted, because `answer_gate`'s answered-once check
    /// reads the column the retry just cleared. Losing the answer would be bad; quietly
    /// substituting a different one through a path that looks like a retry is worse.
    ///
    /// Refused rather than ignored. The id is minted by the caller, so two requests
    /// sharing one is the caller reusing an id, which is a defect and not a retry, and
    /// ignoring it would silently drop a genuinely different request.
    pub fn request_gate(&self, gate: &GateRequest) -> Result<()> {
        // The primary key is what refuses it, rather than a read followed by a write: two
        // windows are two connections to one file, and a check that is not the insert is
        // a check the other window can walk through.
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        insert_gate(&tx, gate)?;
        tx.commit()?;
        Ok(())
    }

    pub fn gate(&self, id: &str) -> Result<Option<GateRequest>> {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT * FROM gate_requests WHERE id = ?1",
            params![id],
            |row| Ok(gate_from_row(row)),
        )
        .optional()?
        .transpose()
    }

    /// Whether a Spec's Plan gate is waiting on somebody for `task`: the task list it asks
    /// about has not been approved, so nothing under a supervised Spec may launch (spec 012
    /// US1), except the Task whose Planner opened the gate, which it does not hold.
    pub fn plan_gate_open(&self, spec: &SpecId, task: &TaskId) -> Result<bool> {
        plan_gate_open(&self.conn.lock(), spec, Some(task))
    }

    /// Open a supervised Spec's Plan gate for the plan its Planner proposed (spec 012, T045),
    /// unless one is already open.
    ///
    /// The Planner is the Thread a Task under a `supervised_multi_agent` Spec holds as its
    /// `thread_id`, or a lane of its open arena; a plan from any other Thread opens nothing. The gate names that Spec and
    /// that Task. Read and written in one immediate transaction, so two windows seeing one
    /// plan open one gate between them.
    pub fn open_plan_gate(&self, planner: &ThreadId, at: Timestamp) -> Result<Option<GateRequest>> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let held: Option<(String, String)> = tx
            .query_row(
                "SELECT tasks.id, specs.id FROM tasks JOIN specs ON specs.id = tasks.spec_id
                  WHERE specs.execution_mode = ?2
                    AND (tasks.thread_id = ?1 OR EXISTS (
                        SELECT 1 FROM arena_lanes JOIN arenas ON arenas.id = arena_id
                         WHERE arenas.task_id = tasks.id AND closed_at IS NULL
                           AND arena_lanes.thread_id = ?1))",
                params![planner.as_str(), wire(ExecutionMode::SupervisedMultiAgent)?],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((task, spec)) = held else {
            return Ok(None);
        };
        let spec = SpecId::from_external(spec);
        if plan_gate_open(&tx, &spec, None)? {
            return Ok(None);
        }
        let gate = GateRequest {
            id: mint_id("gate"),
            kind: GateKind::Plan,
            task_id: Some(TaskId::from_external(task)),
            spec_id: Some(spec),
            thread_id: None,
            summary: "Approve this task list".into(),
            deadline_kind: DeadlineKind::NothingWaiting,
            requested_at: at,
            answered_at: None,
            answer: None,
        };
        insert_gate(&tx, &gate)?;
        tx.commit()?;
        Ok(Some(gate))
    }

    /// Every project that anything on the board belongs to. The tables are asked for the column,
    /// so one that is added later is read too.
    pub fn project_roots(&self) -> Result<Vec<String>> {
        let conn = self.conn.lock();
        let tables: Vec<String> = conn
            .prepare(
                "SELECT m.name FROM sqlite_master m, pragma_table_info(m.name) c
                 WHERE m.type = 'table' AND c.name = 'project_root'",
            )?
            .query_map([], |row| row.get(0))?
            .collect::<std::result::Result<_, _>>()?;
        let mut roots = std::collections::BTreeSet::new();
        for table in tables {
            let mut stmt = conn.prepare(&format!(
                "SELECT DISTINCT project_root FROM \"{table}\" WHERE project_root <> ''"
            ))?;
            for root in stmt.query_map([], |row| row.get::<_, String>(0))? {
                roots.insert(root?);
            }
        }
        Ok(roots.into_iter().collect())
    }

    /// Whether `plan_id` has been filed on this project's board, so a second approval of it
    /// is a replay. Read outside the filing's transaction; the filing decides again inside it.
    pub fn plan_recorded(&self, project_root: &str, plan_id: &str) -> Result<bool> {
        let conn = self.conn.lock();
        Ok(conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM plan_approvals WHERE id = ?1 AND project_root = ?2)",
            params![plan_id, project_root],
            |row| row.get(0),
        )?)
    }

    /// Whether any plan has been approved under this Spec, which is what the coordinator
    /// reads to tell a supervised Spec's first launch, the one that proposes a plan, from
    /// the launches of the Tasks a plan filed (spec 012, IPC B2).
    pub fn plan_filed(&self, spec: &SpecId) -> Result<bool> {
        Ok(self.conn.lock().query_row(
            "SELECT EXISTS(SELECT 1 FROM plan_approvals WHERE spec_id = ?1)",
            params![spec.as_str()],
            |row| row.get(0),
        )?)
    }

    /// Everything still waiting on somebody, oldest first.
    ///
    /// Oldest first and not by deadline kind. Sorting by how long a row can wait would
    /// be the interface deciding that one kind outranks another, which is the averaging
    /// the honesty rule forbids wearing a different hat; the row says its own kind and
    /// the reader decides.
    pub fn open_gates(&self) -> Result<Vec<GateRequest>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT * FROM gate_requests WHERE answered_at IS NULL ORDER BY requested_at",
        )?;
        let rows = stmt.query_map([], |row| Ok(gate_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect()
    }

    /// Answer an open gate request.
    ///
    /// Refuses a request that is already answered rather than overwriting it. Two
    /// windows can be looking at the same inbox, and the second answer is a different
    /// decision from the first rather than a correction of it.
    pub fn answer_gate(&self, id: &str, answer: GateAnswer, at: Timestamp) -> Result<()> {
        let mut conn = self.conn.lock();
        let tx = writing(&mut conn)?;
        let changed = tx.execute(
            "UPDATE gate_requests
                SET answer = ?2, answered_at = ?3
              WHERE id = ?1 AND answered_at IS NULL",
            params![id, answer.as_str(), rfc3339(&at)],
        )?;
        if changed == 0 {
            let exists: bool = tx.query_row(
                "SELECT count(*) > 0 FROM gate_requests WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )?;
            return if exists {
                Err(WorkError::Invalid(format!(
                    "gate request {id} has already been answered"
                )))
            } else {
                Err(WorkError::NotFound {
                    kind: "gate request",
                    id: id.to_string(),
                })
            };
        }
        tx.commit()?;
        Ok(())
    }

    // -------------------------------------------------------------- insights

    /// The verdicts on `project_root`'s board decided in `[since, now)`, by outcome (spec 011,
    /// `review-gate.md`).
    ///
    /// **One statement, no time predicate in it and no row decoder.** Every selected row is
    /// classified here in the gate's order: no project is `unscoped`; a time or a verdict word
    /// that does not read is `unreadable`; outside the window is not counted; the rest is its
    /// outcome. A string range in the SQL would drop a malformed time unseen, and
    /// `verdict_from_row` would fail the whole read on one row and name its value.
    ///
    /// Uncapped: the work grows with this project's verdicts and every unscoped Task's, through
    /// `tasks_project` and `verdicts_task`, and the lock is held while it runs.
    pub fn verdict_counts(
        &self,
        project_root: &str,
        since: Timestamp,
        now: Timestamp,
    ) -> Result<VerdictCounts> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT v.verdict, v.created_at, t.project_root
               FROM verdicts v
               JOIN tasks t ON t.id = v.task_id
              WHERE t.project_root IN (?1, '')
              ORDER BY v.id",
        )?;
        let mut rows = stmt.query(params![project_root])?;
        let mut counts = VerdictCounts::default();
        while let Some(row) = rows.next()? {
            if is_unscoped(row.get_ref(2)?) {
                counts.unscoped += 1;
                continue;
            }
            let verdict = row
                .get_ref(0)?
                .as_str()
                .ok()
                .and_then(|word| serde_json::from_value(word.into()).ok());
            let (Some(verdict), Some(at)) = (verdict, instant(row.get_ref(1)?)) else {
                counts.unreadable += 1;
                continue;
            };
            if !(since <= at && at < now) {
                continue;
            }
            match verdict {
                Verdict::Approve => counts.approve += 1,
                Verdict::SendBack => counts.send_back += 1,
                Verdict::Reject => counts.reject += 1,
            }
        }
        Ok(counts)
    }

    /// How long `project_root`'s board gates requested in `[since, now)` waited (spec 011,
    /// `review-gate.md`).
    ///
    /// A gate is scoped by its Task's own project, by its Spec's where it has no Task, and by
    /// neither otherwise: a Task's root is its own record, written for the Tasks a Spec cannot
    /// speak for, so an empty one is not filled in from the Spec. Each row goes to one place in
    /// this order: unscoped; a requested or answered time that does not read, unreadable;
    /// requested outside the window, not counted; no answer before `now`, open; an answer
    /// before the request, negative; otherwise answered, in whole milliseconds by truncation.
    ///
    /// Uncapped and unindexed by time, so it scans every gate on the machine (no schema change
    /// is taken for it), holds one `u64` per answered gate for the median, and holds the lock
    /// while it runs.
    pub fn gate_waits(
        &self,
        project_root: &str,
        since: Timestamp,
        now: Timestamp,
    ) -> Result<GateWaits> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT requested_at, answered_at, scope
               FROM (SELECT g.id, g.requested_at, g.answered_at,
                            CASE WHEN g.task_id IS NOT NULL THEN COALESCE(t.project_root, '')
                                 WHEN g.spec_id IS NOT NULL THEN COALESCE(s.project_root, '')
                                 ELSE '' END AS scope
                       FROM gate_requests g
                       LEFT JOIN tasks t ON t.id = g.task_id
                       LEFT JOIN specs s ON s.id = g.spec_id)
              WHERE scope IN (?1, '')
              ORDER BY id",
        )?;
        let mut rows = stmt.query(params![project_root])?;
        let mut waits = GateWaits::default();
        let mut durations = Vec::new();
        while let Some(row) = rows.next()? {
            if is_unscoped(row.get_ref(2)?) {
                waits.unscoped += 1;
                continue;
            }
            let answered = match row.get_ref(1)? {
                rusqlite::types::ValueRef::Null => Some(None),
                value => instant(value).map(Some),
            };
            let (Some(requested), Some(answered)) = (instant(row.get_ref(0)?), answered) else {
                waits.unreadable += 1;
                continue;
            };
            if !(since <= requested && requested < now) {
                continue;
            }
            match answered {
                Some(answered) if answered < now => {
                    // Compared before any rounding, so a sub-millisecond negative is negative.
                    if answered < requested {
                        waits.negative += 1;
                    } else {
                        waits.answered += 1;
                        durations.push((answered - requested).as_millis() as u64);
                    }
                }
                _ => waits.open += 1,
            }
        }
        waits.requests = waits.answered + waits.open + waits.negative;
        waits.median_ms = median(durations);
        Ok(waits)
    }
}

impl Store {
    /// How long `project_root`'s Tasks first done in `[since, now)` took (spec 011 T006).
    ///
    /// One span per Task, from its earliest move into `in_progress` to its earliest move into
    /// `done`, so a Send back does not restart the clock and a reopened Task keeps its first
    /// finish. Each Task goes to one place in this order: unscoped; a move whose time does not
    /// read, unreadable; never done, or first done outside the window, not counted; no start
    /// before its first finish, unstarted; otherwise done. Parsed here rather than compared as
    /// text in SQL, for `verdict_counts`'s reason: a malformed time is counted, not dropped.
    ///
    /// Uncapped: it reads every move into either status of this project's Tasks and every
    /// unscoped Task's, through `tasks_project` and `task_transitions_task`.
    pub fn cycle_times(
        &self,
        project_root: &str,
        since: Timestamp,
        now: Timestamp,
    ) -> Result<CycleTimes> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT tr.task_id, tr.to_status, tr.at, t.project_root
               FROM task_transitions tr
               JOIN tasks t ON t.id = tr.task_id
              WHERE t.project_root IN (?1, '') AND tr.to_status IN ('in_progress', 'done')
              ORDER BY tr.rowid",
        )?;
        let mut rows = stmt.query(params![project_root])?;
        let mut tasks: std::collections::HashMap<String, Span> = std::collections::HashMap::new();
        while let Some(row) = rows.next()? {
            let task = tasks.entry(row.get(0)?).or_insert(Span {
                unscoped: is_unscoped(row.get_ref(3)?),
                ..Span::default()
            });
            let Some(at) = instant(row.get_ref(2)?) else {
                task.unreadable = true;
                continue;
            };
            let slot = if row.get_ref(1)?.as_str() == Ok("done") {
                &mut task.done
            } else {
                &mut task.start
            };
            *slot = Some(slot.map_or(at, |was| was.min(at)));
        }
        let mut times = CycleTimes::default();
        let mut durations = Vec::new();
        for Span {
            unscoped,
            unreadable,
            start,
            done,
        } in tasks.into_values()
        {
            if unscoped {
                times.unscoped += 1;
                continue;
            }
            if unreadable {
                times.unreadable += 1;
                continue;
            }
            let Some(done) = done.filter(|done| since <= *done && *done < now) else {
                continue;
            };
            match start.filter(|start| *start <= done) {
                Some(start) => {
                    times.done += 1;
                    durations.push((done - start).as_millis() as u64);
                }
                None => times.unstarted += 1,
            }
        }
        times.median_ms = median(durations);
        Ok(times)
    }

    /// `project_root`'s verdicts, newest first, at most [`VERDICT_LIST_CAP`] (spec 011 T005).
    ///
    /// Read whole and classified like [`Store::verdict_counts`], rather than through
    /// `verdict_from_row`, which would fail the list on one row and name its value: a row on a
    /// Task with no project is unscoped, one with a field that does not read (a time, a verdict
    /// word, text that is not UTF-8) is unreadable, and neither is listed. Newest by the recorded time, the later write first
    /// where two share one.
    pub fn verdict_list(&self, project_root: &str) -> Result<VerdictList> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT v.id, v.task_id, t.key, t.title, v.verdict, v.note, v.actor_kind,
                    v.actor_name, v.created_at, t.project_root
               FROM verdicts v
               JOIN tasks t ON t.id = v.task_id
              WHERE t.project_root IN (?1, '')
              ORDER BY v.rowid DESC",
        )?;
        let mut rows = stmt.query(params![project_root])?;
        let mut list = VerdictList::default();
        while let Some(row) = rows.next()? {
            if is_unscoped(row.get_ref(9)?) {
                list.unscoped += 1;
                continue;
            }
            // Every field as text that decodes, or the row is unreadable: SQLite keeps any
            // bytes in a TEXT column, and one row must not take the list with it.
            let text = |i: usize| {
                row.get_ref(i)
                    .ok()
                    .and_then(|v| v.as_str().ok().map(str::to_string))
            };
            let note = match row.get_ref(5)? {
                rusqlite::types::ValueRef::Null => Some(None),
                value => value.as_str().ok().map(|note| Some(note.to_string())),
            };
            let verdict = text(4).and_then(|word| serde_json::from_value(word.into()).ok());
            let (
                Some(id),
                Some(task_id),
                Some(task_key),
                Some(task_title),
                Some(verdict),
                Some(note),
                Some(actor_kind),
                Some(actor_name),
                Some(created_at),
            ) = (
                text(0),
                text(1),
                text(2),
                text(3),
                verdict,
                note,
                text(6),
                text(7),
                instant(row.get_ref(8)?),
            )
            else {
                list.unreadable += 1;
                continue;
            };
            list.verdicts.push(VerdictEntry {
                id,
                task_id: TaskId::from_external(task_id),
                task_key,
                task_title,
                verdict,
                note,
                actor: MoveActor::from_columns(&actor_kind, &actor_name),
                created_at,
            });
        }
        list.total = list.verdicts.len() as u32;
        // Stable, so rows sharing a time stay in the rowid order the statement gave.
        list.verdicts
            .sort_by_key(|verdict| std::cmp::Reverse(verdict.created_at));
        list.verdicts.truncate(VERDICT_LIST_CAP);
        Ok(list)
    }
}

/// One Task's moves as [`Store::cycle_times`] reads them: whether it records no project, whether
/// any move's time did not read, and its earliest start and earliest finish.
#[derive(Default)]
struct Span {
    unscoped: bool,
    unreadable: bool,
    start: Option<Timestamp>,
    done: Option<Timestamp>,
}

/// Whether a selected scope is the empty root, which records no project.
fn is_unscoped(scope: rusqlite::types::ValueRef<'_>) -> bool {
    matches!(scope.as_str(), Ok(""))
}

/// A stored time as an instant, or `None` for anything that is not RFC 3339 text.
///
/// `None` rather than an error or now, because the insights reads count such a row as
/// unreadable and go on; [`parse_ts`] names the value, which must not reach the window.
fn instant(value: rusqlite::types::ValueRef<'_>) -> Option<Timestamp> {
    let raw = value.as_str().ok()?;
    Timestamp::parse_rfc3339(raw).ok()
}

/// The middle value, or the mean of the middle two rounded half up, of whole milliseconds.
fn median(mut durations: Vec<u64>) -> Option<u64> {
    durations.sort_unstable();
    let middle = durations.len() / 2;
    let upper = *durations.get(middle)?;
    if durations.len() % 2 == 1 {
        return Some(upper);
    }
    let lower = *durations.get(middle - 1)?;
    // Half the gap rounded up, added to the lower: the mean rounded half up, with no sum
    // that could overflow.
    Some(lower + (upper - lower).div_ceil(2))
}

/// The refusal a launch under a supervised Spec meets while its Plan gate is open, in the
/// preview and in the claim alike.
pub const PLAN_GATE_OPEN: &str = "Approve the plan for this Spec first.";

/// Whether an open Plan gate on `spec` holds `task`: every one does but the gate its own
/// Planner opened, which names it. `None` asks whether any is open at all.
fn plan_gate_open(conn: &Connection, spec: &SpecId, task: Option<&TaskId>) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT count(*) > 0 FROM gate_requests
          WHERE spec_id = ?1 AND kind = ?2 AND answered_at IS NULL
            AND (?3 IS NULL OR task_id IS NULL OR task_id != ?3)",
        params![
            spec.as_str(),
            wire(GateKind::Plan)?,
            task.map(TaskId::as_str)
        ],
        |row| row.get(0),
    )?)
}

/// A task line without its tick, so a ticked line is the same line.
pub fn unticked(line: &str) -> String {
    line.replacen("- [x] ", "- [ ] ", 1)
        .replacen("- [X] ", "- [ ] ", 1)
}

fn speckit_rows(conn: &Connection, project_root: &str) -> Result<Vec<SpeckitTask>> {
    let mut stmt = conn.prepare(
        "SELECT s.task_id, s.feature, s.t_id, s.line, t.key, t.status
           FROM speckit_tasks s JOIN tasks t ON t.id = s.task_id
          WHERE s.project_root = ?1 ORDER BY s.rowid",
    )?;
    let rows = stmt.query_map([project_root], |row| {
        let id: String = row.get(0)?;
        let status: String = row.get(5)?;
        Ok((
            SpeckitTask {
                task_id: TaskId::from_external(id.clone()),
                feature: row.get(1)?,
                t_id: row.get(2)?,
                line: row.get(3)?,
                key: row.get(4)?,
                status: TaskStatus::Backlog,
            },
            id,
            status,
        ))
    })?;
    rows.map(|row| {
        let (task, id, word) = row?;
        let status = TaskStatus::from_wire(&word).ok_or(WorkError::Unreadable {
            table: "tasks",
            column: "status",
            id,
            value: word,
        })?;
        Ok(SpeckitTask { status, ..task })
    })
    .collect()
}

/// Write one verdict and everything that goes with it, inside the caller's transaction. Refused
/// where the Task is not as `expected`.
#[allow(
    clippy::too_many_arguments,
    reason = "`decide_verdict`'s, and two more"
)]
fn settle(
    tx: &Connection,
    expected: &Task,
    gate_id: Option<&str>,
    verdict: Verdict,
    note: Option<&str>,
    live_thread: bool,
    at: Timestamp,
    record: bool,
    queued: Option<&str>,
) -> Result<()> {
    let current = tx
        .query_row(
            "SELECT * FROM tasks WHERE id = ?1",
            [expected.id.as_str()],
            |row| Ok(task_from_row(row)),
        )
        .optional()?
        .transpose()?
        .ok_or_else(|| WorkError::TaskNotFound(expected.id.clone()))?;
    if current != *expected {
        return Err(WorkError::Invalid(
            "The Task changed while its verdict was prepared. Review it again before answering."
                .into(),
        ));
    }
    if current.status != TaskStatus::InReview || current.archived_at.is_some() {
        return Err(WorkError::Invalid(
            "A verdict requires a Task in Review that has not been archived.".into(),
        ));
    }
    let note = note.map(str::trim).filter(|note| !note.is_empty());
    if matches!(verdict, Verdict::SendBack | Verdict::Reject) && note.is_none() {
        return Err(WorkError::Invalid(
            "Send back and Reject require a note explaining the decision.".into(),
        ));
    }
    let gates = {
        let mut stmt = tx.prepare(
            "SELECT * FROM gate_requests WHERE task_id = ?1 AND kind = ?2 AND answered_at IS NULL",
        )?;
        let rows = stmt.query_map(params![current.id.as_str(), wire(GateKind::Pr)?], |row| {
            Ok(gate_from_row(row))
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect::<Result<Vec<_>>>()?
    };
    if gates.len() > 1 {
        return Err(WorkError::Invalid(
            "This Task has more than one pending Pr gate. Reconcile its gates before giving a verdict.".into(),
        ));
    }
    let gate = gates.first();
    if gate_id.is_some_and(|id| gate.map(|gate| gate.id.as_str()) != Some(id)) {
        return Err(WorkError::Invalid(
            "The gate is no longer this Task's open Pr gate. Refresh Review before answering."
                .into(),
        ));
    }
    let to = match verdict {
        Verdict::Approve => TaskStatus::Done,
        Verdict::Reject => TaskStatus::Cancelled,
        Verdict::SendBack if live_thread => TaskStatus::InProgress,
        Verdict::SendBack => TaskStatus::ReadyForAgent,
    };
    if !can_transition(current.status, to) {
        return Err(WorkError::IllegalTransition {
            from: current.status,
            to,
        });
    }
    arena::close(tx, &current.id, verdict, at)?;
    merge_queue::close(tx, &current.id, queued)?;
    // A stopped Thread's id is also its launch claim. Send back must release
    // that claim or Ready for agent could never be launched again. The answered
    // gate still records which Thread was reviewed, and its worktree is retained.
    let next_thread = if verdict == Verdict::SendBack && !live_thread {
        None
    } else {
        current.thread_id.clone()
    };
    if record {
        tx.execute(
            "INSERT INTO verdicts (id, task_id, verdict, note, actor_kind, actor_name, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                mint_id("vd"),
                current.id.as_str(),
                wire(verdict)?,
                note,
                MoveActor::Person.kind(),
                MoveActor::Person.name(),
                rfc3339(&at)
            ],
        )?;
    }
    if let Some(gate) = gate {
        let changed = tx.execute(
            "UPDATE gate_requests SET answer = ?2, answered_at = ?3
             WHERE id = ?1 AND answered_at IS NULL",
            params![
                gate.id,
                GateAnswer::from_verdict(verdict).as_str(),
                rfc3339(&at)
            ],
        )?;
        if changed != 1 {
            return Err(WorkError::Invalid(
                "This gate has already been answered.".into(),
            ));
        }
    }
    tx.execute(
        "UPDATE tasks SET status = ?2, updated_at = ?3, thread_id = ?4 WHERE id = ?1",
        params![
            current.id.as_str(),
            to.as_str(),
            rfc3339(&at),
            next_thread.as_ref().map(ThreadId::as_str)
        ],
    )?;
    insert_transition(
        tx,
        &current.id,
        Some(current.status),
        to,
        &MoveActor::Verdict { verdict },
        note,
        at,
    )?;
    // Every SQL write before the external step, the rules' moves included, so a
    // refused merge rolls them back with the verdict.
    fire_board_rules(tx, &current.id, to, at)?;
    // They are about the work that was sent back.
    if verdict == Verdict::SendBack {
        forget_task_gates(tx, &current.id)?;
    }
    Ok(())
}

/// What a Task waits on, as "T014 waits on T012, T013." (spec 001, FR-004).
///
/// A Task the board holds settles a dependency only by being done there, whatever its line
/// says: an agent ticking its own line would release the next Task before anybody looked. One
/// the board does not hold is settled by a ticked line, and is otherwise named as missing.
fn waits_on(conn: &Connection, id: &TaskId) -> Result<Option<String>> {
    let row: Option<[String; 5]> = conn
        .query_row(
            "SELECT project_root, feature, t_id, depends_on, ticked FROM speckit_tasks
              WHERE task_id = ?1",
            [id.as_str()],
            |row| {
                Ok([
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ])
            },
        )
        .optional()?;
    let Some([project, feature, t_id, depends_on, ticked]) = row else {
        return Ok(None);
    };
    let ticked: Vec<String> = serde_json::from_str(&ticked)?;
    let mut waiting = Vec::new();
    let mut missing = Vec::new();
    let mut status_of = conn.prepare(
        "SELECT t.status FROM speckit_tasks s JOIN tasks t ON t.id = s.task_id
          WHERE s.project_root = ?1 AND s.feature = ?2 AND s.t_id = ?3",
    )?;
    for needed in serde_json::from_str::<Vec<String>>(&depends_on)? {
        let status: Option<String> = status_of
            .query_row(params![project, feature, needed], |row| row.get(0))
            .optional()?;
        if status.as_deref() == Some(TaskStatus::Done.as_str()) {
            continue;
        }
        if status.is_none() {
            if ticked.contains(&needed) {
                continue;
            }
            missing.push(needed.clone());
        }
        waiting.push(needed);
    }
    if waiting.is_empty() {
        return Ok(None);
    }
    let mut said = format!("{t_id} waits on {}.", waiting.join(", "));
    if !missing.is_empty() {
        said.push_str(&format!(
            " Not on the Board: {}. Import tasks.md again, with its line ticked if it is done.",
            missing.join(", ")
        ));
    }
    Ok(Some(said))
}

fn forget_task_gates(conn: &Connection, id: &TaskId) -> Result<()> {
    conn.execute("DELETE FROM task_gates WHERE task_id = ?1", [id.as_str()])?;
    conn.execute(
        "DELETE FROM task_gate_runs WHERE task_id = ?1",
        [id.as_str()],
    )?;
    Ok(())
}

fn project_gates(conn: &Connection, project_root: &str) -> Result<Vec<ProjectGate>> {
    let mut stmt = conn.prepare(
        "SELECT name, command FROM project_gates WHERE project_root = ?1 ORDER BY position",
    )?;
    let rows = stmt.query_map([project_root], |row| {
        Ok(ProjectGate {
            name: row.get(0)?,
            command: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<std::result::Result<_, _>>()?)
}

fn refuse_waiting(conn: &Connection, id: &TaskId) -> Result<()> {
    match waits_on(conn, id)? {
        Some(said) => Err(WorkError::Invalid(said)),
        None => Ok(()),
    }
}

/// Write the checkout `held` works in, where `held` is who has the Task.
fn put_checkout(tx: &Connection, id: &TaskId, held: &Holder) -> Result<()> {
    tx.execute(
        "UPDATE tasks SET branch = ?3, worktree = ?4 WHERE id = ?1 AND thread_id = ?2",
        params![
            id.as_str(),
            held.thread.as_str(),
            held.branch,
            held.worktree
        ],
    )?;
    Ok(())
}

fn open_grill_questions(conn: &Connection, spec: &SpecId) -> Result<Vec<Option<TaskId>>> {
    let mut stmt = conn.prepare(
        "SELECT q.task_id FROM spec_questions q JOIN specs s ON s.id = q.spec_id
          WHERE q.spec_id = ?1 AND q.source = ?2 AND NOT EXISTS (
            SELECT 1 FROM decisions d WHERE d.project_root = s.project_root
               AND d.source = q.source AND d.question_ref = q.id)",
    )?;
    let rows = stmt.query_map(
        params![spec.as_str(), DecisionSource::Orbit.as_str()],
        |row| row.get::<_, Option<String>>(0),
    )?;
    Ok(rows
        .collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .map(|id| id.map(TaskId::from_external))
        .collect())
}

fn remote_run_of(conn: &Connection, id: &TaskId) -> Result<Option<RemoteRun>> {
    let row = conn
        .query_row(
            "SELECT host_alias, remote_repo, remote_worktree, supervisor_session,
                    host_key_fingerprint, last_seen_at
               FROM tasks WHERE id = ?1 AND host_alias IS NOT NULL",
            params![id.as_str()],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((alias, repo, worktree, session, host_key_fingerprint, seen)) = row else {
        return Ok(None);
    };
    let last_seen_at = seen
        .map(|at| parse_ts("tasks", "last_seen_at", id.as_str(), &at))
        .transpose()?;
    Ok(Some(RemoteRun {
        alias,
        repo: repo.unwrap_or_default(),
        worktree: worktree.unwrap_or_default(),
        session: session.unwrap_or_default(),
        host_key_fingerprint,
        last_seen_at,
    }))
}

/// Refuse a write about the run in `session` where the Task runs somewhere else by now.
fn refuse_another_run(tx: &Connection, id: &TaskId, session: &str) -> Result<()> {
    match remote_run_of(tx, id)? {
        Some(run) if run.session == session => Ok(()),
        Some(_) => Err(WorkError::Invalid(
            "This Task was launched again, so what was heard of its earlier run is not kept."
                .into(),
        )),
        None => Err(WorkError::Invalid(
            "This Task runs on this machine, not on a host.".into(),
        )),
    }
}

/// Write where a Task runs on a host, or that it runs on none.
fn put_remote(tx: &Connection, id: &TaskId, run: Option<&RemoteRun>) -> Result<()> {
    let changed = tx.execute(
        "UPDATE tasks SET host_alias = ?2, remote_repo = ?3, remote_worktree = ?4,
                supervisor_session = ?5, host_key_fingerprint = ?6, last_seen_at = ?7
          WHERE id = ?1",
        params![
            id.as_str(),
            run.map(|run| &run.alias),
            run.map(|run| &run.repo),
            run.map(|run| &run.worktree),
            run.map(|run| &run.session),
            run.and_then(|run| run.host_key_fingerprint.as_ref()),
            run.and_then(|run| run.last_seen_at.as_ref()).map(rfc3339),
        ],
    )?;
    if changed == 0 {
        return Err(WorkError::TaskNotFound(id.clone()));
    }
    Ok(())
}

/// Whether the Task, its criteria, its Role and its Spec's approval are still what a preview
/// showed, and may be launched. Read inside the transaction that claims the launch, for one
/// agent and for an arena alike. `from` is the one Thread a handoff may take the Task from.
fn check_launch(
    tx: &Connection,
    expected: &Task,
    criteria: &[Criterion],
    approved_hash: Option<&str>,
    from: Option<&ThreadId>,
    role: Option<&Role>,
) -> Result<()> {
    let current = tx
        .query_row(
            "SELECT * FROM tasks WHERE id = ?1",
            [expected.id.as_str()],
            |row| Ok(task_from_row(row)),
        )
        .optional()?
        .transpose()?
        .ok_or_else(|| WorkError::TaskNotFound(expected.id.clone()))?;
    refuse_pending_verdict_departure(tx, &current, TaskStatus::InProgress)?;
    refuse_waiting(tx, &current.id)?;
    if from.is_some() && current.thread_id.as_ref() != from {
        return Err(WorkError::Invalid(
            "Another Thread holds this Task now. Open a fresh launch preview.".into(),
        ));
    }
    if from.is_none() && current.thread_id.is_some() {
        return Err(WorkError::Invalid("This Task already has a launch claim. Stop or reconcile its Thread before launching again.".into()));
    }
    if current != *expected || current.archived_at.is_some() {
        return Err(WorkError::Invalid(
            "The Task changed after preview. Open a fresh launch preview.".into(),
        ));
    }
    let startable = match from {
        // The maker's work is what is handed on, and the card stays where it is.
        Some(_) => current.status == TaskStatus::InProgress,
        None => can_transition(current.status, TaskStatus::InProgress),
    };
    if !startable {
        return Err(WorkError::IllegalTransition {
            from: current.status,
            to: TaskStatus::InProgress,
        });
    }
    let actual_criteria = {
        let mut statement =
            tx.prepare("SELECT * FROM task_criteria WHERE task_id = ?1 ORDER BY rowid")?;
        let rows =
            statement.query_map([expected.id.as_str()], |row| Ok(criterion_from_row(row)))?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
            .into_iter()
            .collect::<Result<Vec<_>>>()?
    };
    if actual_criteria != criteria {
        return Err(WorkError::Invalid(
            "The criteria changed after preview. Open a fresh launch preview.".into(),
        ));
    }
    // The Role whose name, instructions and skills the prompt carries, in the scope
    // `Self::role` reads. A tightened level is a change; a loosened one launches at the
    // level shown. So is a kind of tool taken away: the launch holds the set shown (spec
    // 012 T020).
    if let Some(shown) = role {
        let stored = tx
            .query_row(
                "SELECT * FROM roles WHERE id = ?1 AND project_root IN (?2, '')",
                params![shown.id.as_str(), expected.project_root],
                |row| Ok(role_from_row(row)),
            )
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::Invalid("The selected role no longer exists.".into()))?;
        if stored.permission > shown.permission
            || !stored.tools.is_superset(&shown.tools)
            || (
                &stored.name,
                &stored.instructions,
                stored.glyph,
                &stored.colour,
                &stored.skills,
            ) != (
                &shown.name,
                &shown.instructions,
                shown.glyph,
                &shown.colour,
                &shown.skills,
            )
        {
            return Err(WorkError::RoleChanged);
        }
    }
    if let Some(id) = &expected.spec_id {
        let spec = tx
            .query_row("SELECT * FROM specs WHERE id = ?1", [id.as_str()], |row| {
                Ok(spec_from_row(row))
            })
            .optional()?
            .transpose()?
            .ok_or_else(|| WorkError::SpecNotFound(id.clone()))?;
        if spec.project_root != expected.project_root
            || spec.approved_at.is_none()
            || !matches!(spec.status, SpecStatus::Approved | SpecStatus::Executing)
            || approved_hash.is_none()
            || spec.spec_hash.as_deref() != approved_hash
        {
            return Err(WorkError::Invalid(
                "The Spec approval changed after preview. Review it before launching.".into(),
            ));
        }
        // Here as well as in the preview, because a gate opened after the preview was
        // read is only seen by a check inside the claim's own transaction.
        if spec.execution_mode == ExecutionMode::SupervisedMultiAgent
            && plan_gate_open(tx, id, Some(&expected.id))?
        {
            return Err(WorkError::Invalid(PLAN_GATE_OPEN.into()));
        }
        // Filed by a Grill of another Task while this launch made its checkout.
        if !open_grill_questions(tx, id)?.is_empty() {
            return Err(WorkError::Invalid(QUESTIONS_OPEN.into()));
        }
    }
    Ok(())
}

/// Why nothing starts under a Spec a Grill has asked about. The card's menu says it too, in
/// `useBoard.ts`.
pub const QUESTIONS_OPEN: &str = "Resolve open questions in this spec first.";

/// The lowest number in `range` no Task and no arena lane holds, read inside the transaction
/// that records it.
fn free_port(conn: &Connection, range: std::ops::RangeInclusive<u16>) -> Result<u16> {
    let (start, end) = (*range.start(), *range.end());
    let mut stmt = conn.prepare(
        "SELECT port FROM tasks WHERE port IS NOT NULL
         UNION SELECT port FROM arena_lanes WHERE port IS NOT NULL",
    )?;
    let taken = stmt
        .query_map([], |row| row.get::<_, u16>(0))?
        .collect::<std::result::Result<std::collections::BTreeSet<_>, _>>()?;
    range
        .into_iter()
        .find(|port| !taken.contains(port))
        .ok_or(WorkError::PortRangeExhausted { start, end })
}

/// A board move and both launch phases can leave Review, so all three ask this
/// inside their own transaction. Only `decide_verdict` answers the gate and moves
/// together; a drag must never invent an answer for a decision nobody made.
fn refuse_pending_verdict_departure(conn: &Connection, task: &Task, to: TaskStatus) -> Result<()> {
    if to != TaskStatus::InReview {
        refuse_pending_verdict(conn, task)?;
    }
    Ok(())
}

/// Archiving also hides a card, so it shares the pending-decision check with moves.
fn refuse_pending_verdict(conn: &Connection, task: &Task) -> Result<()> {
    if task.status == TaskStatus::InReview {
        let pending: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM gate_requests WHERE task_id = ?1 AND kind = ?2 AND answered_at IS NULL)",
            params![task.id.as_str(), wire(GateKind::Pr)?],
            |row| row.get(0),
        )?;
        if pending {
            return Err(WorkError::Invalid(
                "A verdict is pending for this Task. Answer it in the verdict bar before moving it out of Review.".into(),
            ));
        }
    }
    Ok(())
}

/// The insert-only primitive is shared with review entry so the gate and move
/// commit together without relaxing a repeated request into a rewrite.
fn insert_gate(conn: &Connection, gate: &GateRequest) -> Result<()> {
    conn.execute(
        "INSERT INTO gate_requests
            (id, kind, task_id, spec_id, thread_id, summary, deadline_kind,
             requested_at, answered_at, answer)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            gate.id,
            wire(gate.kind)?,
            gate.task_id.as_ref().map(TaskId::as_str),
            gate.spec_id.as_ref().map(SpecId::as_str),
            gate.thread_id.as_ref().map(ThreadId::as_str),
            gate.summary,
            wire(gate.deadline_kind)?,
            rfc3339(&gate.requested_at),
            gate.answered_at.as_ref().map(rfc3339),
            gate.answer.map(GateAnswer::as_str),
        ],
    )
    .map_err(|error| {
        if is_a_duplicate(&error) {
            WorkError::Invalid(format!(
                "gate request {} already exists, and a request is never rewritten: \
                 it may already carry somebody's answer",
                gate.id
            ))
        } else {
            WorkError::Sqlite(error)
        }
    })?;
    Ok(())
}

/// Write one row of a Task's history.
///
/// Free rather than a method, because every caller already holds the transaction the row
/// has to be written inside: a transition committed apart from the move it records is a
/// history that can disagree with the board.
/// The digest of the list a filing is about.
///
/// **Over the pairs and not over a join of them**, with each field's byte count written in
/// front of it, which is the ledger's own rule one crate over: joining `("ab", "c")` and
/// `("a", "bc")` with a separator makes them the same string, and two different plans that
/// digest alike are a plan whose revision is silently refused or silently replayed.
///
/// `Sha256`, because it is the function this product already hashes a spec file and seals
/// a ledger row with, and two hash functions for one idea is the drift the one-list rule
/// exists to prevent.
fn digest_of_pairs(cards: &[(String, String)]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    for (title, body) in cards {
        for field in [title, body] {
            hasher.update(field.len().to_string().as_bytes());
            hasher.update(b"\0");
            hasher.update(field.as_bytes());
        }
    }
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// The digest of the cards a filing is asking for.
fn digest_of(cards: &[NewCard]) -> String {
    digest_of_pairs(
        &cards
            .iter()
            .map(|card| (card.title.clone(), card.body.clone()))
            .collect::<Vec<_>>(),
    )
}

fn insert_criterion(conn: &Connection, task_id: &TaskId, criterion: &Criterion) -> Result<()> {
    conn.execute(
        "INSERT INTO task_criteria (id, task_id, text, test_name, met_at, spec_criterion)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            criterion.id,
            task_id.as_str(),
            criterion.text,
            criterion.test_name,
            criterion.met_at.as_ref().map(rfc3339),
            criterion.spec_criterion,
        ],
    )?;
    Ok(())
}

/// Write one Task row and the transition that records its arrival.
///
/// One function for both doors, [`Store::create_task`] and [`Store::file`], because the
/// creation row in `task_transitions` is what distinguishes "this Task arrived in
/// `ready_for_agent`" from "somebody moved it there" and a second insert path is a second
/// chance to forget it.
fn insert_task(
    conn: &Connection,
    task: &Task,
    plan_id: Option<&str>,
    actor: &MoveActor,
) -> Result<()> {
    conn.execute(
        "INSERT INTO tasks
            (id, project_root, spec_id, key, title, body, status, role_id,
             execution_mode, isolation, branch, worktree, port, thread_id,
             created_at, updated_at, archived_at, plan_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15,
                 ?16, ?17, ?18)",
        params![
            task.id.as_str(),
            task.project_root,
            task.spec_id.as_ref().map(SpecId::as_str),
            task.key,
            task.title,
            task.body,
            task.status.as_str(),
            task.role_id.as_ref().map(RoleId::as_str),
            wire(task.execution_mode)?,
            wire(task.isolation)?,
            task.branch,
            task.worktree,
            task.port,
            task.thread_id.as_ref().map(ThreadId::as_str),
            rfc3339(&task.created_at),
            rfc3339(&task.updated_at),
            task.archived_at.as_ref().map(rfc3339),
            plan_id,
        ],
    )?;
    insert_transition(
        conn,
        &task.id,
        None,
        task.status,
        actor,
        None,
        task.created_at,
    )
}

/// The next number a `<PREFIX>-<n>` key takes on this board.
///
/// Read inside the caller's transaction, which is the whole reason it takes a `&Connection`
/// rather than being a method: a number derived outside the write is a number a second
/// filing derives too.
///
/// Archived cards are counted, because an archived card is still on somebody's screen in a
/// filter and two of them called `TERV-3` is the confusion the key exists to prevent. A
/// *deleted* card's number is reused, and that is worth knowing rather than hiding: nothing
/// here is a sequence, so a key quoted in a commit message before its card was deleted
/// names a different card afterwards. The alternative is a counter per project that only
/// rises, which is a table this phase has no other reason to add.
fn next_number(conn: &Connection, project_root: &str, prefix: &str) -> Result<u32> {
    let mut stmt = conn.prepare("SELECT key FROM tasks WHERE project_root = ?1")?;
    let keys = stmt
        .query_map(params![project_root], |row| row.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(keys
        .iter()
        .filter_map(|key| {
            key.strip_prefix(prefix)
                .and_then(|rest| rest.strip_prefix('-'))
                .and_then(|number| number.parse::<u32>().ok())
        })
        .max()
        .unwrap_or(0)
        + 1)
}

/// How many Tasks hold one Role, live and archived.
///
/// Takes a `&Connection` rather than being a method for the reason [`next_number`] does:
/// [`Store::delete_role`] has to count inside the transaction that unassigns them, and a
/// number read outside that write is a number somebody else's insert can change before the
/// delete runs.
///
/// `coalesce` rather than `count(*) FILTER`, which needs SQLite 3.30 and would make this
/// crate's floor a version of a library it does not pin.
fn role_usage(conn: &Connection, id: &RoleId) -> Result<RoleUsage> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(archived_at IS NULL), 0),
                coalesce(sum(archived_at IS NOT NULL), 0)
           FROM tasks WHERE role_id = ?1",
        params![id.as_str()],
        |row| {
            Ok(RoleUsage {
                live: row.get(0)?,
                archived: row.get(1)?,
            })
        },
    )?)
}

fn insert_transition(
    conn: &Connection,
    task_id: &TaskId,
    from: Option<TaskStatus>,
    to: TaskStatus,
    actor: &MoveActor,
    note: Option<&str>,
    at: Timestamp,
) -> Result<()> {
    conn.execute(
        "INSERT INTO task_transitions
            (id, task_id, from_status, to_status, actor_kind, actor_name, note, at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            mint_id("move"),
            task_id.as_str(),
            from.map(TaskStatus::as_str),
            to.as_str(),
            actor.kind(),
            actor.name(),
            note,
            rfc3339(&at),
        ],
    )?;
    Ok(())
}

/// One Task, read inside the caller's transaction.
fn task_row(conn: &Connection, id: &TaskId) -> Result<Task> {
    conn.query_row("SELECT * FROM tasks WHERE id = ?1", [id.as_str()], |row| {
        Ok(task_from_row(row))
    })
    .optional()?
    .transpose()?
    .ok_or_else(|| WorkError::TaskNotFound(id.clone()))
}

/// [`move_in`], and what the board's rules do about it.
fn move_and_fire(
    tx: &Connection,
    current: Task,
    to: TaskStatus,
    actor: &MoveActor,
    note: Option<&str>,
    at: Timestamp,
) -> Result<Task> {
    if !move_in(tx, &current, to, actor, note, at)? {
        return Ok(current);
    }
    fire_board_rules(tx, &current.id, to, at)?;
    // The card as the cascade left it, which is what the board should draw.
    task_row(tx, &current.id)
}

/// One move inside the caller's transaction: the refusals a move meets, then its row,
/// its transition and, into Review, its gate. `Ok(false)` is a move to the status the
/// Task is already in, which writes nothing.
///
/// A person's move and a rule's are this one function, so a rule's move can never skip
/// a refusal a person's would meet.
fn move_in(
    conn: &Connection,
    current: &Task,
    to: TaskStatus,
    actor: &MoveActor,
    note: Option<&str>,
    at: Timestamp,
) -> Result<bool> {
    if current.status == to {
        return Ok(false);
    }
    if to == TaskStatus::InReview && current.archived_at.is_some() {
        return Err(WorkError::Invalid(
            "An archived Task cannot enter Review. A verdict requires an unarchived Task.".into(),
        ));
    }
    refuse_pending_verdict_departure(conn, current, to)?;
    // A Task whose review predates Pr gates has no gate to refuse for it.
    merge_queue::refuse_departure(conn, current)?;
    if to == TaskStatus::InProgress {
        refuse_waiting(conn, &current.id)?;
    }
    if !can_transition(current.status, to) {
        return Err(WorkError::IllegalTransition {
            from: current.status,
            to,
        });
    }
    conn.execute(
        "UPDATE tasks SET status = ?2, updated_at = ?3 WHERE id = ?1",
        params![current.id.as_str(), to.as_str(), rfc3339(&at)],
    )?;
    insert_transition(conn, &current.id, Some(current.status), to, actor, note, at)?;
    if to == TaskStatus::InReview {
        insert_gate(
            conn,
            &GateRequest {
                id: mint_id("gate"),
                kind: GateKind::Pr,
                task_id: Some(current.id.clone()),
                spec_id: current.spec_id.clone(),
                thread_id: current.thread_id.clone(),
                summary: format!("Review {}: {}", current.key, current.title),
                deadline_kind: DeadlineKind::NothingWaiting,
                requested_at: at,
                answered_at: None,
                answer: None,
            },
        )?;
    }
    Ok(true)
}

/// Act on the board rules a Task's move into `into` fired, inside the transaction that
/// made the move (plan.md, part A2, items 3 to 5).
///
/// A queue of the statuses the Task moved into, oldest first. For each, the project's
/// enabled rules waiting on that status act in order until one moves the card: once it
/// has left that status the condition the rest wait on no longer holds. A rule's move is
/// [`move_in`], with every refusal a person's move meets; a refused move is not made and
/// counts nothing. The count is per rule and per call, which is one change's cascade, so
/// it lives here and nowhere else: a second window's change is its own transaction and
/// its own count. A rule's move beyond [`RULE_MOVES_PER_CHANGE`] is not made, and the
/// rule is turned off in this same transaction. Every rule moves only this Task, and
/// each successful move is bounded, so with R rules the cascade ends within 10R moves.
fn fire_board_rules(conn: &Connection, id: &TaskId, into: TaskStatus, at: Timestamp) -> Result<()> {
    // A window keeps its handle, and the stamp was checked when it opened. A later build may
    // have migrated the file since and changed what a rule row means, so the change is
    // refused here, in its own transaction, before this build reads a rule by its own lights.
    refuse_a_later_stamp(conn)?;
    let project = task_row(conn, id)?.project_root;
    let mut rules = rules_of(conn, &project, true)?;
    if rules.is_empty() {
        return Ok(());
    }
    let mut moves = vec![0u32; rules.len()];
    let mut queue = std::collections::VecDeque::from([into]);
    while let Some(into) = queue.pop_front() {
        for (n, rule) in rules.iter_mut().enumerate() {
            if !rule.enabled || rule.when_status != into {
                continue;
            }
            let task = task_row(conn, id)?;
            if task.status != into {
                break;
            }
            if moves[n] == RULE_MOVES_PER_CHANGE {
                rule.enabled = false;
                conn.execute(
                    "UPDATE board_rules SET enabled = 0, tripped_at = ?2, sub = ?3, updated_at = ?2
                      WHERE id = ?1",
                    params![rule.id, rfc3339(&at), trip_sentence(&task.key, at)],
                )?;
                continue;
            }
            let actor = MoveActor::Automation {
                rule_id: rule.id.clone(),
            };
            match move_in(conn, &task, rule.move_to, &actor, None, at) {
                Ok(true) => {
                    moves[n] += 1;
                    queue.push_back(rule.move_to);
                }
                Ok(false) | Err(WorkError::Invalid(_) | WorkError::IllegalTransition { .. }) => {}
                Err(other) => return Err(other),
            }
        }
    }
    Ok(())
}

/// Refuse a new filing whose card names a Role this project cannot see, naming the row.
///
/// Inside the filing's immediate transaction, so a Role deleted or bound to another project
/// between the drawing and the press is refused rather than filed (spec 012, IPC B1.1). A
/// Role at the empty root may be named, as [`Store::role`] answers it, and naming it binds
/// nothing. The stamp is read first, as every Role read takes it (plan.md A1, item 4).
fn check_roles_of(tx: &Connection, filing: &Filing<'_>) -> Result<()> {
    if filing.cards.iter().all(|card| card.role_id.is_none()) {
        return Ok(());
    }
    refuse_a_later_stamp(tx)?;
    for (row, card) in (1..).zip(filing.cards) {
        let Some(role) = &card.role_id else { continue };
        let seen: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM roles WHERE id = ?1 AND project_root IN (?2, ''))",
            params![role.as_str(), filing.project_root],
            |row| row.get(0),
        )?;
        if !seen {
            return Err(WorkError::RoleNotInProject { row });
        }
    }
    Ok(())
}

/// Run `write` so that what it commits survives a power loss.
///
/// The board's `synchronous=NORMAL` allows a committed transaction to roll back then. FULL and
/// `fullfsync` do not, and SQLite will not change either inside a transaction: both are set
/// before it and put back after it, however it ended, and the caller holds the connection's
/// lock throughout, so nothing else commits under them.
fn flushed<T>(
    conn: &mut Connection,
    write: impl FnOnce(&mut Connection) -> Result<T>,
) -> Result<T> {
    conn.pragma_update(None, "synchronous", "FULL")?;
    let written = match conn.pragma_update(None, "fullfsync", "ON") {
        Ok(()) => write(conn),
        Err(e) => Err(e.into()),
    };
    let off = conn.pragma_update(None, "fullfsync", "OFF");
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    off?;
    written
}

/// Insert `routine`'s row for `key`, or `None` where it has one, or where the routine was
/// switched off or changed since it was read. One statement decides both, under the write
/// lock, so a switch turned off before the claim commits is a fire that never happens.
fn take_date(
    conn: &mut Connection,
    routine: &Routine,
    key: &str,
    outcome: FireOutcome,
    reason: Option<&str>,
    at: Timestamp,
) -> Result<Option<String>> {
    let id = mint_id("fire");
    let tx = writing(conn)?;
    let taken = tx.execute(
        "INSERT INTO routine_fires
            (id, routine_id, routine_name, project_root, fire_key, claimed_at, ended_at,
             outcome, reason)
         SELECT ?1, id, name, project_root, ?2, ?3, ?4, ?5, ?6 FROM routines
          WHERE id = ?7 AND project_root = ?8 AND enabled = 1 AND config_json = ?9
            AND active_since = ?10
         ON CONFLICT (routine_id, fire_key) DO NOTHING",
        params![
            id,
            key,
            rfc3339(&at),
            (outcome != FireOutcome::Claimed).then(|| rfc3339(&at)),
            wire(outcome)?,
            reason,
            routine.id,
            routine.project_root,
            routine.config_json,
            rfc3339(&routine.active_since),
        ],
    )?;
    tx.commit()?;
    Ok((taken == 1).then_some(id))
}

fn routine_row(conn: &Connection, project_root: &str, id: &str) -> Result<Option<Routine>> {
    conn.query_row(
        "SELECT * FROM routines WHERE id = ?1 AND project_root = ?2",
        params![id, project_root],
        |row| Ok(routine_from_row(row)),
    )
    .optional()?
    .transpose()
}

/// A stored routine. A schedule that does not read, or says what no routine may, is carried
/// as the reason and not as a failure, so the row can be listed and saved over.
fn routine_from_row(row: &Row<'_>) -> Result<Routine> {
    let id: String = row.get("id")?;
    let ts = |column: &'static str| -> Result<Timestamp> {
        parse_ts("routines", column, &id, &row.get::<_, String>(column)?)
    };
    let config_json: String = row.get("config_json")?;
    Ok(Routine {
        project_root: row.get("project_root")?,
        name: row.get("name")?,
        schedule: serde_json::from_str::<Schedule>(&config_json)
            .map_err(|e| format!("This routine's schedule does not read, so it never fires: {e}."))
            .and_then(|schedule| schedule.check().map(|()| schedule)),
        config_json,
        owner_name: row.get("owner_name")?,
        owner_email: row.get("owner_email")?,
        enabled: row.get("enabled")?,
        active_since: ts("active_since")?,
        created_at: ts("created_at")?,
        updated_at: ts("updated_at")?,
        id,
    })
}

fn fire_from_row(row: &Row<'_>) -> Result<RoutineFire> {
    let id: String = row.get("id")?;
    Ok(RoutineFire {
        routine_id: row.get("routine_id")?,
        routine_name: row.get("routine_name")?,
        fire_key: row.get("fire_key")?,
        claimed_at: parse_ts(
            "routine_fires",
            "claimed_at",
            &id,
            &row.get::<_, String>("claimed_at")?,
        )?,
        ended_at: parse_ts_opt("routine_fires", "ended_at", &id, row.get("ended_at")?)?,
        outcome: serde_json::from_value(row.get::<_, String>("outcome")?.into())?,
        reason: row.get("reason")?,
        left_over: row.get("left_over")?,
        tasks: Vec::new(),
        id,
    })
}

fn with_tasks(conn: &Connection, mut fire: RoutineFire) -> Result<RoutineFire> {
    let mut stmt = conn.prepare(
        "SELECT task_id, outcome, reason, thread_id FROM routine_fire_tasks
          WHERE fire_id = ?1 ORDER BY rowid",
    )?;
    let mut rows = stmt.query(params![fire.id])?;
    while let Some(row) = rows.next()? {
        fire.tasks.push(RoutineFireTask {
            task_id: TaskId::from_external(row.get::<_, String>(0)?),
            outcome: serde_json::from_value(row.get::<_, String>(1)?.into())?,
            reason: row.get(2)?,
            thread_id: row.get(3)?,
        });
    }
    Ok(fire)
}

/// The transaction every board write runs in: immediate, so the write lock is held from the
/// start, and with the stamp read first, so a later build that migrated the file since this
/// handle opened it is waited for and then refused rather than written over by this build's
/// meaning of its tables (#249). A handle keeps the stamp it opened with only for its reads,
/// which `role`, `roles` and `board_rules` check again in their own transactions.
///
/// The guarantee is one store call. A host operation made of several, such as a Spec save
/// that takes the approval off, replaces the file and then records the frontmatter, can have
/// its last call refused after the earlier ones committed.
fn writing(conn: &mut Connection) -> Result<rusqlite::Transaction<'_>> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    refuse_a_later_stamp(&tx)?;
    Ok(tx)
}

/// Refuse inside a transaction when a later build has stamped the file since this handle
/// opened it. A window keeps its handle and the open checked the stamp once; a table read by
/// this build's meaning of its words is read under this check too (plan.md A1, item 4).
fn refuse_a_later_stamp(conn: &Connection) -> Result<()> {
    Store::refuse_a_future_schema(conn, conn.path().filter(|p| !p.is_empty()).map(Path::new))
        .map(|_| ())
        .map(|_| ())
}

/// The `tools` a Role written before the column holds, which is every kind, as the
/// column's JSON. The tools step's vocabulary: a build that adds a word takes a board
/// schema step of its own (plan.md A1, item 2).
const ROLE_TOOLS_DEFAULT: &str = r#"["read","edit","shell","web","mcp","subagent"]"#;

/// A project's rules, every one or only the enabled ones, in the order they act.
fn rules_of(conn: &Connection, project_root: &str, enabled_only: bool) -> Result<Vec<BoardRule>> {
    let mut stmt = conn
        .prepare("SELECT * FROM board_rules WHERE project_root = ?1 AND (enabled = 1 OR ?2 = 0)")?;
    let rows = stmt.query_map(params![project_root, enabled_only], |row| {
        Ok(board_rule_from_row(row))
    })?;
    let mut rules = rows
        .collect::<std::result::Result<Vec<_>, _>>()?
        .into_iter()
        .collect::<Result<Vec<_>>>()?;
    in_acting_order(&mut rules);
    Ok(rules)
}

fn room_for_a_note(conn: &Connection, project_root: &str) -> Result<()> {
    let pending: i64 = conn.query_row(
        "SELECT count(*) FROM memory_notes WHERE project_root = ?1 AND state = 'proposed'",
        params![project_root],
        |row| row.get(0),
    )?;
    if pending >= MOST_PROPOSED as i64 {
        return Err(WorkError::Invalid(format!(
            "{pending} notes about this project already wait for a person, which is as many \
             as Tervin holds. This one was not recorded."
        )));
    }
    Ok(())
}

fn insert_note(conn: &Connection, note: &MemoryNote) -> Result<()> {
    conn.execute(
        "INSERT INTO memory_notes
            (id, project_root, state, author_kind, author_name, text, created_at,
             decided_at, decided_by, reason)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            note.id,
            note.project_root,
            wire(note.state)?,
            wire(note.author_kind)?,
            note.author_name,
            note.text,
            rfc3339(&note.created_at),
            note.decided_at.as_ref().map(rfc3339),
            note.decided_by,
            note.reason,
        ],
    )?;
    Ok(())
}

/// The word serde gives a closed enum, which is the word the column stores.
///
/// One conversion rather than a `match` per enum in this file. Every enum reaching it is
/// serde-renamed over unit variants (`snake_case`, or `kebab-case` for a route's rating), so
/// the value is always a JSON string; anything else is a variant that grew a field and is
/// reported rather than stored as `{"kind":...}`, which would read back as nothing at all.
fn wire<T: serde::Serialize>(value: T) -> Result<String> {
    match serde_json::to_value(value)? {
        serde_json::Value::String(word) => Ok(word),
        other => Err(WorkError::Invalid(format!(
            "a closed enum serialised as {other}, which is not a word a column can hold"
        ))),
    }
}

/// Read a closed enum back out of a column.
fn unwire<T: serde::de::DeserializeOwned>(
    table: &'static str,
    column: &'static str,
    id: &str,
    word: &str,
) -> Result<T> {
    serde_json::from_value(serde_json::Value::String(word.to_string())).map_err(|_| {
        WorkError::Unreadable {
            table,
            column,
            id: id.to_string(),
            value: word.to_string(),
        }
    })
}

/// Whether a failure is SQLite refusing a duplicate.
///
/// **No write in this crate uses `INSERT OR REPLACE`, and this is where the reason is
/// written.** That form resolves a conflict on *any* uniqueness constraint by deleting
/// the row it collided with and inserting over it, and [`Store::configure`] turns
/// `foreign_keys` ON, so the delete fires every cascade and every `SET NULL` pointing at
/// that row. It cost two live defects: saving a Spec that had not changed at all
/// destroyed its questions and detached its Tasks, and saving a Role unassigned it from
/// every Task holding it. Neither write failed, and neither said anything.
///
/// So every write here is one of two forms. `ON CONFLICT(id) DO UPDATE` updates the row
/// in place and fires nothing, which is what `specs`, `spec_questions` and `roles` use. A
/// plain `INSERT` is for a table where a second row with one id is a mistake rather than
/// an edit, which is `gate_requests`, `tasks`, `task_criteria`, `task_transitions` and
/// `verdicts`. Neither form can delete a row as a side effect of writing one.
///
/// **`ON CONFLICT(<the other unique key>) DO UPDATE` is the same defect wearing the safe
/// form, and `roles` is where it will be offered.** Since schema 5 that table has two
/// unique keys, `id` and `(project_root, name)`, so a name collision now has an upsert
/// clause that would "handle" it — and unlike `INSERT OR REPLACE` it deletes nothing,
/// fires no cascade, and reads as careful. What it does instead is write the row being
/// saved over the row that holds the name, leaving two Roles under one id and the id the
/// caller just minted naming nothing. A *rename* still raises, because the `id` clause is
/// matched first and the update it performs then violates the name index; a **create**
/// under a taken name is the one that merges silently, and
/// `a_name_another_role_holds_refuses_and_merges_nothing_under_one_id` is what catches
/// it. The rule is the same as above and has no exception: a conflict on anything but
/// `id` is a collision to report, never one to resolve.
///
/// What is left is a genuine collision, and it reaches a person as a sentence rather than
/// as "UNIQUE constraint failed". Two extended codes, not the bare `ConstraintViolation`:
/// a foreign key that does not resolve and a NOT NULL that is missing are also constraint
/// violations and are defects in this crate rather than something the caller chose.
fn is_a_duplicate(error: &rusqlite::Error) -> bool {
    matches!(
        error,
        rusqlite::Error::SqliteFailure(failure, _)
            if failure.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE
                || failure.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_PRIMARYKEY
    )
}

fn rfc3339(ts: &Timestamp) -> String {
    ts.to_rfc3339()
}

/// Read a timestamp, or say which row could not be read.
///
/// `block-engine` falls back to `tervin_core::now()` here and this crate does not, deliberately.
/// A Block's timestamp that cannot be parsed costs a wrong position in a list; a
/// transition's costs a Task history that says a move happened just now. Neither is
/// reachable by anything this build writes, so the cost of refusing is nothing and the
/// cost of guessing is a record that reads as true.
/// The `variable` cell: a variable's name, and `@host` after it where the person named one.
fn asked(variable: &str, host: Option<&str>) -> String {
    host.map_or(variable.to_string(), |host| format!("{variable}@{host}"))
}

fn integration_from_row(row: &Row<'_>) -> Result<Integration> {
    let kind: String = row.get("kind")?;
    let at: Option<String> = row.get("last_test_at")?;
    let last_test = match at {
        Some(raw) => Some(IntegrationTest {
            at: parse_ts("integrations", "last_test_at", &kind, &raw)?,
            words: row
                .get::<_, Option<String>>("last_test_words")?
                .unwrap_or_default(),
            ok: row.get::<_, Option<bool>>("last_test_ok")?.unwrap_or(false),
        }),
        None => None,
    };
    let cell: String = row.get("variable")?;
    let (variable, host) = match cell.split_once('@') {
        Some((variable, host)) => (variable.to_string(), Some(host.to_string())),
        None => (cell, None),
    };
    Ok(Integration {
        variable,
        host,
        kind,
        last_test,
    })
}

fn delivery_from_row(row: &Row<'_>) -> Result<Delivery> {
    let id: i64 = row.get("id")?;
    let raw: String = row.get("posted_at")?;
    Ok(Delivery {
        posted_at: parse_ts("notifications", "posted_at", &id.to_string(), &raw)?,
        id,
        event: row.get("event")?,
        channel: row.get("channel")?,
        destination_host: row.get("destination_host")?,
        outcome: row.get("outcome")?,
        ok: row.get("ok")?,
        thread_id: row.get("thread_id")?,
        task_id: row.get("task_id")?,
    })
}

fn parse_ts(table: &'static str, column: &'static str, id: &str, raw: &str) -> Result<Timestamp> {
    Timestamp::parse_rfc3339(raw).map_err(|_| WorkError::Unreadable {
        table,
        column,
        id: id.to_string(),
        value: raw.to_string(),
    })
}

fn parse_ts_opt(
    table: &'static str,
    column: &'static str,
    id: &str,
    raw: Option<String>,
) -> Result<Option<Timestamp>> {
    raw.map(|value| parse_ts(table, column, id, &value))
        .transpose()
}

fn spec_from_row(row: &Row<'_>) -> Result<Spec> {
    let id: String = row.get("id")?;
    Ok(Spec {
        status: unwire("specs", "status", &id, &row.get::<_, String>("status")?)?,
        execution_mode: unwire(
            "specs",
            "execution_mode",
            &id,
            &row.get::<_, String>("execution_mode")?,
        )?,
        repos: serde_json::from_str(&row.get::<_, String>("repos")?)?,
        project_root: row.get("project_root")?,
        declared_id: row
            .get::<_, Option<String>>("declared_id")?
            .map(SpecId::from_external),
        slug: row.get("slug")?,
        title: row.get("title")?,
        skill_profile: row.get("skill_profile")?,
        spec_hash: row.get("spec_hash")?,
        created_at: parse_ts(
            "specs",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        updated_at: parse_ts(
            "specs",
            "updated_at",
            &id,
            &row.get::<_, String>("updated_at")?,
        )?,
        approved_at: parse_ts_opt("specs", "approved_at", &id, row.get("approved_at")?)?,
        id: SpecId::from_external(id),
    })
}

fn decision_from_row(row: &Row<'_>) -> Result<Decision> {
    let id: String = row.get("id")?;
    let word: String = row.get("source")?;
    let source = DecisionSource::from_word(&word).ok_or_else(|| WorkError::Unreadable {
        table: "decisions",
        column: "source",
        id: id.clone(),
        value: word.clone(),
    })?;
    Ok(Decision {
        project_root: row.get("project_root")?,
        source,
        question_ref: row.get("question_ref")?,
        question: row.get("question")?,
        question_sha256: row.get("question_sha256")?,
        chosen_option: row.get("chosen_option")?,
        answer: row.get("answer")?,
        spec_id: row
            .get::<_, Option<String>>("spec_id")?
            .map(SpecId::from_external),
        task_id: row
            .get::<_, Option<String>>("task_id")?
            .map(TaskId::from_external),
        unblocks: serde_json::from_str(&row.get::<_, String>("unblocks")?)?,
        foreign_id: row.get("foreign_id")?,
        written_to_file_at: parse_ts_opt(
            "decisions",
            "written_to_file_at",
            &id,
            row.get("written_to_file_at")?,
        )?,
        actor: MoveActor::from_columns(
            &row.get::<_, String>("actor_kind")?,
            &row.get::<_, String>("actor_name")?,
        ),
        created_at: parse_ts(
            "decisions",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        id,
    })
}

fn question_from_row(row: &Row<'_>) -> Result<SpecQuestion> {
    let id: String = row.get("id")?;
    let word: String = row.get("source")?;
    Ok(SpecQuestion {
        source: DecisionSource::from_word(&word).ok_or_else(|| WorkError::Unreadable {
            table: "spec_questions",
            column: "source",
            id: id.clone(),
            value: word,
        })?,
        detail: row.get("detail")?,
        task_id: row
            .get::<_, Option<String>>("task_id")?
            .map(TaskId::from_external),
        spec_id: SpecId::from_external(row.get::<_, String>("spec_id")?),
        text: row.get("text")?,
        resolution: row.get("resolution")?,
        created_at: parse_ts(
            "spec_questions",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        resolved_at: parse_ts_opt(
            "spec_questions",
            "resolved_at",
            &id,
            row.get("resolved_at")?,
        )?,
        id,
    })
}

/// A count as SQLite holds one, which stops at the largest signed integer.
fn stored_count(n: u64) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

fn task_from_row(row: &Row<'_>) -> Result<Task> {
    let id: String = row.get("id")?;
    let status_word: String = row.get("status")?;
    let status = TaskStatus::from_wire(&status_word).ok_or_else(|| WorkError::Unreadable {
        table: "tasks",
        column: "status",
        id: id.clone(),
        value: status_word,
    })?;
    let port: Option<i64> = row.get("port")?;
    let port = port
        .map(|value| {
            u16::try_from(value).map_err(|_| WorkError::Unreadable {
                table: "tasks",
                column: "port",
                id: id.clone(),
                value: value.to_string(),
            })
        })
        .transpose()?;
    Ok(Task {
        project_root: row.get("project_root")?,
        spec_id: row
            .get::<_, Option<String>>("spec_id")?
            .map(SpecId::from_external),
        key: row.get("key")?,
        title: row.get("title")?,
        body: row.get("body")?,
        status,
        role_id: row
            .get::<_, Option<String>>("role_id")?
            .map(RoleId::from_external),
        execution_mode: unwire(
            "tasks",
            "execution_mode",
            &id,
            &row.get::<_, String>("execution_mode")?,
        )?,
        isolation: unwire(
            "tasks",
            "isolation",
            &id,
            &row.get::<_, String>("isolation")?,
        )?,
        branch: row.get("branch")?,
        worktree: row.get("worktree")?,
        port,
        thread_id: row
            .get::<_, Option<String>>("thread_id")?
            .map(ThreadId::from_external),
        created_at: parse_ts(
            "tasks",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        updated_at: parse_ts(
            "tasks",
            "updated_at",
            &id,
            &row.get::<_, String>("updated_at")?,
        )?,
        archived_at: parse_ts_opt("tasks", "archived_at", &id, row.get("archived_at")?)?,
        id: TaskId::from_external(id),
    })
}

fn criterion_from_row(row: &Row<'_>) -> Result<Criterion> {
    let id: String = row.get("id")?;
    Ok(Criterion {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        text: row.get("text")?,
        test_name: row.get("test_name")?,
        met_at: parse_ts_opt("task_criteria", "met_at", &id, row.get("met_at")?)?,
        spec_criterion: row.get("spec_criterion")?,
        id,
    })
}

fn transition_from_row(row: &Row<'_>) -> Result<TaskTransition> {
    let id: String = row.get("id")?;
    let from_status = match row.get::<_, Option<String>>("from_status")? {
        None => None,
        Some(word) => Some(
            TaskStatus::from_wire(&word).ok_or_else(|| WorkError::Unreadable {
                table: "task_transitions",
                column: "from_status",
                id: id.clone(),
                value: word,
            })?,
        ),
    };
    let to_word: String = row.get("to_status")?;
    let to_status = TaskStatus::from_wire(&to_word).ok_or_else(|| WorkError::Unreadable {
        table: "task_transitions",
        column: "to_status",
        id: id.clone(),
        value: to_word,
    })?;
    Ok(TaskTransition {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        from_status,
        to_status,
        actor: MoveActor::from_columns(
            &row.get::<_, String>("actor_kind")?,
            &row.get::<_, String>("actor_name")?,
        ),
        note: row.get("note")?,
        at: parse_ts("task_transitions", "at", &id, &row.get::<_, String>("at")?)?,
        id,
    })
}

/// The word the `glyph` column holds, which is empty for a Role that has no tile.
///
/// A separate function rather than an arm inside [`Store::save_role`], because the empty
/// string has to mean the same thing on the way in as [`role_from_row`] reads it as on the
/// way out, and the two are four hundred lines apart.
fn glyph_wire(glyph: Option<RoleGlyph>) -> Result<String> {
    match glyph {
        Some(glyph) => wire(glyph),
        None => Ok(String::new()),
    }
}

/// The one write of a Role, shared by [`Store::save_role`] and [`Store::save_role_over`].
fn write_role(tx: &rusqlite::Transaction<'_>, role: &Role) -> Result<()> {
    tx.execute(
        "INSERT INTO roles
                (id, project_root, name, colour, glyph, default_mode, instructions,
                 handoff_rules, subagent_policy, tools, permission, skills, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?12, ?13, ?14, ?10, ?11)
             ON CONFLICT(id) DO UPDATE SET
                project_root = excluded.project_root,
                name = excluded.name,
                colour = excluded.colour,
                glyph = excluded.glyph,
                default_mode = excluded.default_mode,
                instructions = excluded.instructions,
                handoff_rules = excluded.handoff_rules,
                subagent_policy = excluded.subagent_policy,
                tools = excluded.tools,
                permission = excluded.permission,
                skills = excluded.skills,
                updated_at = excluded.updated_at",
        params![
            role.id.as_str(),
            role.project_root,
            role.name,
            role.colour,
            glyph_wire(role.glyph)?,
            wire(role.default_mode)?,
            role.instructions,
            serde_json::to_string(&role.handoff_rules)?,
            role.subagent_policy,
            rfc3339(&role.created_at),
            rfc3339(&role.updated_at),
            serde_json::to_string(&role.tools)?,
            wire(role.permission)?,
            serde_json::to_string(&role.skills)?,
        ],
    )
    .map_err(|error| {
        if is_a_duplicate(&error) {
            WorkError::Invalid(format!(
                "another role in this project is already called {:?}, which is how a \
                     person picks one and cannot be shared",
                role.name
            ))
        } else {
            WorkError::Sqlite(error)
        }
    })?;
    Ok(())
}

fn role_from_row(row: &Row<'_>) -> Result<Role> {
    let id: String = row.get("id")?;
    let glyph: String = row.get("glyph")?;
    Ok(Role {
        project_root: row.get("project_root")?,
        name: row.get("name")?,
        colour: row.get("colour")?,
        // Empty is "no tile was ever chosen" and is the only value outside the five this
        // build accepts. Anything else is a word a later build wrote, and it is reported
        // rather than collapsed into `None`: a glyph this build cannot draw is not the
        // same fact as a Role that has none, and drawing nothing for both would make a
        // row from the future look like a row from before the column.
        glyph: if glyph.is_empty() {
            None
        } else {
            Some(unwire("roles", "glyph", &id, &glyph)?)
        },
        default_mode: unwire(
            "roles",
            "default_mode",
            &id,
            &row.get::<_, String>("default_mode")?,
        )?,
        instructions: row.get("instructions")?,
        handoff_rules: serde_json::from_str(&row.get::<_, String>("handoff_rules")?)?,
        subagent_policy: row.get("subagent_policy")?,
        // A word outside the six is reported, as a glyph is: dropping it would narrow the
        // set and reading it as another kind would widen it (plan.md A1, item 2).
        tools: serde_json::from_str::<Vec<String>>(&row.get::<_, String>("tools")?)?
            .iter()
            .map(|word| unwire("roles", "tools", &id, word))
            .collect::<Result<_>>()?,
        // A level this build does not know is reported: reading it as any other could
        // launch a Thread looser than somebody asked for.
        permission: unwire(
            "roles",
            "permission",
            &id,
            &row.get::<_, String>("permission")?,
        )?,
        skills: serde_json::from_str::<Vec<String>>(&row.get::<_, String>("skills")?)?,
        created_at: parse_ts(
            "roles",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        updated_at: parse_ts(
            "roles",
            "updated_at",
            &id,
            &row.get::<_, String>("updated_at")?,
        )?,
        id: RoleId::from_external(id),
    })
}

/// A stored rule, or a report naming the row. A pair no rule may hold is reported too:
/// no build writes one, and acting on it could move a card into a status a rule must
/// never enter.
fn board_rule_from_row(row: &Row<'_>) -> Result<BoardRule> {
    let id: String = row.get("id")?;
    let status = |column: &'static str| -> Result<TaskStatus> {
        let word: String = row.get(column)?;
        TaskStatus::from_wire(&word).ok_or_else(|| WorkError::Unreadable {
            table: "board_rules",
            column,
            id: id.clone(),
            value: word,
        })
    };
    let (when_status, move_to) = (status("when_status")?, status("move_to")?);
    check_pair(when_status, move_to).map_err(|why| {
        WorkError::Invalid(format!(
            "Board rule {id} holds a move no rule may make. {why}"
        ))
    })?;
    Ok(BoardRule {
        project_root: row.get("project_root")?,
        when_status,
        move_to,
        enabled: row.get("enabled")?,
        tripped_at: parse_ts_opt("board_rules", "tripped_at", &id, row.get("tripped_at")?)?,
        sub: row.get("sub")?,
        created_at: parse_ts(
            "board_rules",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        updated_at: parse_ts(
            "board_rules",
            "updated_at",
            &id,
            &row.get::<_, String>("updated_at")?,
        )?,
        id,
    })
}

fn line_comment_from_row(row: &Row<'_>) -> Result<LineComment> {
    let id: String = row.get("id")?;
    Ok(LineComment {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        path: row.get("path")?,
        side: unwire("line_comments", "side", &id, &row.get::<_, String>("side")?)?,
        line: row.get("line")?,
        patch: row.get("patch")?,
        text: row.get("text")?,
        created_at: parse_ts(
            "line_comments",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        id,
    })
}

fn verdict_from_row(row: &Row<'_>) -> Result<VerdictRecord> {
    let id: String = row.get("id")?;
    Ok(VerdictRecord {
        task_id: TaskId::from_external(row.get::<_, String>("task_id")?),
        verdict: unwire::<Verdict>(
            "verdicts",
            "verdict",
            &id,
            &row.get::<_, String>("verdict")?,
        )?,
        note: row.get("note")?,
        head: row.get("head")?,
        base: row.get("base")?,
        actor: MoveActor::from_columns(
            &row.get::<_, String>("actor_kind")?,
            &row.get::<_, String>("actor_name")?,
        ),
        created_at: parse_ts(
            "verdicts",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        id,
    })
}

fn route_not_found(id: &str) -> WorkError {
    WorkError::NotFound {
        kind: "route",
        id: id.to_string(),
    }
}

fn query_route(
    conn: &Connection,
    sql: &str,
    params: impl rusqlite::Params,
) -> Result<Option<RouteRecord>> {
    conn.query_row(sql, params, |row| Ok(route_from_row(row)))
        .optional()?
        .transpose()
}

fn route_from_row(row: &Row<'_>) -> Result<RouteRecord> {
    let id: String = row.get("id")?;
    Ok(RouteRecord {
        project_root: row.get("project_root")?,
        source: unwire("routes", "source", &id, &row.get::<_, String>("source")?)?,
        thread_id: row.get("thread_id")?,
        task_id: row
            .get::<_, Option<String>>("task_id")?
            .map(TaskId::from_external),
        runtime_id: row.get("runtime_id")?,
        profile_id: row.get("profile_id")?,
        rule: row.get("rule")?,
        overridden_rule: row.get("overridden_rule")?,
        cwd: row.get("cwd")?,
        dirty_at_start: row.get("dirty_at_start")?,
        started_at: parse_ts(
            "routes",
            "started_at",
            &id,
            &row.get::<_, String>("started_at")?,
        )?,
        ended_at: parse_ts_opt("routes", "ended_at", &id, row.get("ended_at")?)?,
        exit_code: row.get("exit_code")?,
        signal: row.get("signal")?,
        rating: row
            .get::<_, Option<String>>("rating")?
            .map(|word| unwire("routes", "rating", &id, &word))
            .transpose()?,
        rated_at: parse_ts_opt("routes", "rated_at", &id, row.get("rated_at")?)?,
        id,
    })
}

fn gate_from_row(row: &Row<'_>) -> Result<GateRequest> {
    let id: String = row.get("id")?;
    let answer = match row.get::<_, Option<String>>("answer")? {
        None => None,
        Some(word) => Some(
            GateAnswer::from_wire(&word).ok_or_else(|| WorkError::Unreadable {
                table: "gate_requests",
                column: "answer",
                id: id.clone(),
                value: word,
            })?,
        ),
    };
    Ok(GateRequest {
        kind: unwire::<GateKind>("gate_requests", "kind", &id, &row.get::<_, String>("kind")?)?,
        task_id: row
            .get::<_, Option<String>>("task_id")?
            .map(TaskId::from_external),
        spec_id: row
            .get::<_, Option<String>>("spec_id")?
            .map(SpecId::from_external),
        thread_id: row
            .get::<_, Option<String>>("thread_id")?
            .map(ThreadId::from_external),
        summary: row.get("summary")?,
        deadline_kind: unwire::<DeadlineKind>(
            "gate_requests",
            "deadline_kind",
            &id,
            &row.get::<_, String>("deadline_kind")?,
        )?,
        requested_at: parse_ts(
            "gate_requests",
            "requested_at",
            &id,
            &row.get::<_, String>("requested_at")?,
        )?,
        answered_at: parse_ts_opt("gate_requests", "answered_at", &id, row.get("answered_at")?)?,
        answer,
        id,
    })
}

fn note_from_row(row: &Row<'_>) -> Result<MemoryNote> {
    let id: String = row.get("id")?;
    Ok(MemoryNote {
        project_root: row.get("project_root")?,
        state: unwire(
            "memory_notes",
            "state",
            &id,
            &row.get::<_, String>("state")?,
        )?,
        author_kind: unwire(
            "memory_notes",
            "author_kind",
            &id,
            &row.get::<_, String>("author_kind")?,
        )?,
        author_name: row.get("author_name")?,
        text: row.get("text")?,
        created_at: parse_ts(
            "memory_notes",
            "created_at",
            &id,
            &row.get::<_, String>("created_at")?,
        )?,
        decided_at: parse_ts_opt("memory_notes", "decided_at", &id, row.get("decided_at")?)?,
        decided_by: row.get("decided_by")?,
        reason: row.get("reason")?,
        id,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{GateResult, PullRequestState};
    use jiff::SignedDuration;
    use tempfile::TempDir;
    use tervin_core::{ExecutionMode, Isolation, PermissionLevel, ToolKind};

    /// A real database in a real directory.
    ///
    /// The `TempDir` is returned with it because dropping one removes the other, and a
    /// test that kept only the `Store` would be reading a file that had already been
    /// deleted out from under it on some platforms.
    fn store() -> (TempDir, Store) {
        let dir = TempDir::new().expect("a temporary directory");
        let store = Store::open(&dir.path().join("work.sqlite3")).expect("a fresh board");
        (dir, store)
    }

    fn a_task(key: &str, status: TaskStatus) -> Task {
        a_task_in("/proj", key, status)
    }

    /// The same Task, on a named project's board.
    ///
    /// Separate from [`a_task`] rather than a parameter on it, because every existing
    /// test in this module is about one board and reading `"/proj"` at each of their call
    /// sites would say something they are not about.
    fn a_task_in(project_root: &str, key: &str, status: TaskStatus) -> Task {
        let now = tervin_core::now();
        Task {
            id: TaskId::new(),
            project_root: project_root.to_string(),
            spec_id: None,
            key: key.to_string(),
            title: "Port allocation".to_string(),
            body: "Allocate a loopback port per launched Task.".to_string(),
            status,
            role_id: None,
            execution_mode: ExecutionMode::SingleAgent,
            isolation: Isolation::Worktree,
            branch: None,
            worktree: None,
            port: None,
            thread_id: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
        }
    }

    /// The six columns spec 045's step adds, every one nullable.
    const REMOTE_COLUMNS: [&str; 6] = [
        "host_alias",
        "remote_repo",
        "remote_worktree",
        "supervisor_session",
        "host_key_fingerprint",
        "last_seen_at",
    ];

    fn task_columns(path: &Path) -> Vec<String> {
        let conn = Connection::open(path).expect("the file");
        let mut stmt = conn
            .prepare("SELECT name FROM pragma_table_info('tasks')")
            .expect("the columns");
        let names = stmt
            .query_map([], |row| row.get(0))
            .expect("the rows")
            .collect::<std::result::Result<Vec<String>, _>>()
            .expect("the names");
        names
    }

    fn a_remote_run() -> RemoteRun {
        RemoteRun {
            alias: "build-box".to_string(),
            repo: "/srv/src/tervin".to_string(),
            worktree: "/srv/src/tervin/.git/tervin-worktrees/TERV-1".to_string(),
            session: "tervin-TERV-1".to_string(),
            host_key_fingerprint: Some("SHA256:abc".to_string()),
            last_seen_at: None,
        }
    }

    #[test]
    fn a_board_at_the_schema_before_the_host_step_opens_with_every_task_local() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        let task = a_task("TERV-1", TaskStatus::Backlog);
        {
            let store = Store::open(&path).expect("a fresh board");
            store.create_task(&task, &MoveActor::Person).expect("filed");
        }
        // The shape the previous build wrote: the same file without the step's columns.
        {
            let conn = Connection::open(&path).expect("the file");
            for column in REMOTE_COLUMNS {
                conn.execute_batch(&format!("ALTER TABLE tasks DROP COLUMN {column}"))
                    .expect("the previous shape");
            }
            conn.pragma_update(None, "user_version", 13)
                .expect("stamp 13");
        }
        let store = Store::open(&path).expect("brought forward");
        assert_eq!(store.remote_run(&task.id).expect("read"), None);
        assert_eq!(
            store.task(&task.id).expect("read").expect("kept").title,
            task.title
        );
        let columns = task_columns(&path);
        for column in REMOTE_COLUMNS {
            assert!(
                columns.iter().any(|c| c == column),
                "{column} in {columns:?}"
            );
        }
    }

    #[test]
    fn the_end_of_one_host_run_does_not_move_a_task_launched_again_since() {
        let (_dir, store) = store();
        let task = a_task("TERV-1", TaskStatus::InProgress);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let run = a_remote_run();
        store.set_task_remote(&task.id, &run).expect("recorded");
        let asked = tervin_core::now();
        let end = |run: &RemoteRun| {
            let tool = MoveActor::External {
                tool: "tmux".into(),
            };
            store.end_host_run(&task.id, run, asked, &tool, "ended", tervin_core::now())
        };
        let earlier = RemoteRun {
            session: "an-earlier-run".into(),
            ..run.clone()
        };
        assert!(matches!(end(&earlier), Err(WorkError::Invalid(_))));
        // The same session, resumed after its host was asked.
        store
            .set_task_last_seen(&task.id, &run.session, tervin_core::now())
            .expect("resumed");
        assert!(matches!(end(&run), Err(WorkError::Invalid(_))));
        let now = store.task(&task.id).expect("read").expect("kept");
        assert_eq!(now.status, TaskStatus::InProgress);
        let run = store.remote_run(&task.id).expect("read").expect("remote");
        assert_eq!(end(&run).expect("moved").status, TaskStatus::InReview);
    }

    #[test]
    fn a_task_goes_to_its_run_on_a_host_and_back_only_from_the_thread_that_has_it() {
        let (_dir, store) = store();
        let mut task = a_task("TERV-1", TaskStatus::InProgress);
        let [here, there, other] = ["here", "there", "other"].map(ThreadId::from_external);
        task.thread_id = Some(here.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let held = Holder {
            thread: here.clone(),
            branch: Some("work".into()),
            worktree: Some("/w".into()),
        };
        let run = a_remote_run();
        let go = |from: &ThreadId| store.move_to_host(&task.id, from, &there, "work-moved", &run);
        assert!(matches!(go(&other), Err(WorkError::Invalid(_))));
        go(&here).expect("moved");
        let now = store.task(&task.id).expect("read").expect("kept");
        assert_eq!(
            (now.thread_id.as_ref(), &now.worktree),
            (Some(&there), &None)
        );
        assert_eq!(store.remote_run(&task.id).expect("read"), Some(run.clone()));

        assert!(!store.move_back(&task.id, &other, &held).expect("read"));
        assert!(store.move_back(&task.id, &there, &held).expect("back"));
        let back = store.task(&task.id).expect("read").expect("kept");
        assert_eq!(back.thread_id, Some(here));
        assert_eq!((back.branch, back.worktree), (held.branch, held.worktree));
        assert_eq!(store.remote_run(&task.id).expect("read"), None);
    }

    #[test]
    fn a_task_launched_on_a_host_reads_back_its_alias_path_session_and_fingerprint() {
        let (_dir, store) = store();
        let task = a_task("TERV-1", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let run = a_remote_run();
        store.set_task_remote(&task.id, &run).expect("recorded");
        assert_eq!(store.remote_run(&task.id).expect("read"), Some(run.clone()));

        let seen = tervin_core::now();
        store
            .set_task_last_seen(&task.id, &run.session, seen)
            .expect("recorded");
        let back = store.remote_run(&task.id).expect("read").expect("remote");
        assert_eq!(back.last_seen_at.map(|t| rfc3339(&t)), Some(rfc3339(&seen)));

        // An older time does not replace it, and neither does one of another run.
        let before = seen - jiff::SignedDuration::from_secs(60);
        store
            .set_task_last_seen(&task.id, &run.session, before)
            .expect("older");
        assert!(matches!(
            store.set_task_last_seen(&task.id, "another", tervin_core::now()),
            Err(WorkError::Invalid(_))
        ));
        let kept = store.remote_run(&task.id).expect("read").expect("remote");
        assert_eq!(kept.last_seen_at.map(|t| rfc3339(&t)), Some(rfc3339(&seen)));

        // A whole-row save from the window carries no host and must not erase it.
        store.update_task(&task).expect("saved");
        assert_eq!(
            store
                .remote_run(&task.id)
                .expect("read")
                .expect("kept")
                .alias,
            run.alias
        );
        assert!(matches!(
            store.set_task_remote(&TaskId::new(), &run),
            Err(WorkError::TaskNotFound(_))
        ));
        let local = a_task("TERV-2", TaskStatus::Backlog);
        store
            .create_task(&local, &MoveActor::Person)
            .expect("filed");
        assert!(matches!(
            store.set_task_last_seen(&local.id, &run.session, seen),
            Err(WorkError::Invalid(_))
        ));
    }

    #[test]
    fn a_task_launched_again_here_is_no_longer_on_its_host_and_no_path_is_never_an_empty_one() {
        let (_dir, store) = store();
        let task = a_task("TERV-1", TaskStatus::ReadyForAgent);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let launch = |worktree: &str| {
            let current = store.task(&task.id).expect("read").expect("a Task");
            let thread = ThreadId::new();
            store
                .claim_task_launch(&current, &[], None, &thread, None)
                .expect("claimed");
            store
                .finish_task_launch(
                    &task.id,
                    &thread,
                    "task/terv-1",
                    worktree,
                    None,
                    Isolation::Worktree,
                    &MoveActor::Person,
                )
                .expect("finished")
        };
        assert_eq!(launch("").worktree, None);
        store
            .set_task_remote(&task.id, &a_remote_run())
            .expect("recorded");
        store
            .move_task(
                &task.id,
                TaskStatus::ReadyForAgent,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect("moved back");
        let held = store.task(&task.id).expect("read").expect("a Task");
        store
            .update_task(&Task {
                thread_id: None,
                ..held
            })
            .expect("let go");
        assert_eq!(launch("/here").worktree.as_deref(), Some("/here"));
        assert_eq!(store.remote_run(&task.id).expect("read"), None);
    }

    #[test]
    fn no_column_holds_a_host_name_user_or_port() {
        // The person's `ssh` resolves the alias every time; a copy taken at launch would
        // diverge the moment a `Match` block applies. So the step adds exactly these.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        drop(Store::open(&path).expect("a fresh board"));
        let columns = task_columns(&path);
        for column in &columns {
            let lower = column.to_lowercase();
            assert!(
                !["hostname", "host_name", "user", "ssh_port", "host_port"]
                    .iter()
                    .any(|w| lower.contains(w)),
                "{column} names something ssh resolves"
            );
        }
        assert!(REMOTE_COLUMNS
            .iter()
            .all(|c| columns.iter().any(|n| n == c)));
    }

    /// A Role on the same board [`a_task`] files onto.
    fn a_role(name: &str) -> Role {
        a_role_in("/proj", name)
    }

    /// The same Role, in a named project. Separate from [`a_role`] for [`a_task_in`]'s
    /// reason: a root read at every call site would say something those tests are not
    /// about.
    fn a_role_in(project_root: &str, name: &str) -> Role {
        let now = tervin_core::now();
        Role {
            id: RoleId::new(),
            project_root: project_root.to_string(),
            name: name.to_string(),
            colour: "#7aa2f7".to_string(),
            glyph: Some(RoleGlyph::Coder),
            default_mode: ExecutionMode::SingleAgent,
            instructions: "Write the code.".to_string(),
            handoff_rules: Vec::new(),
            subagent_policy: "none".to_string(),
            tools: ToolKind::ALL.into_iter().collect(),
            permission: PermissionLevel::AsRules,
            skills: Vec::new(),
            created_at: now,
            updated_at: now,
        }
    }

    fn open_pr_for(store: &Store, task: &Task) -> GateRequest {
        let gate = GateRequest {
            id: mint_id("gate"),
            kind: GateKind::Pr,
            task_id: Some(task.id.clone()),
            spec_id: task.spec_id.clone(),
            thread_id: task.thread_id.clone(),
            summary: format!("Review {}: {}", task.key, task.title),
            deadline_kind: DeadlineKind::NothingWaiting,
            requested_at: tervin_core::now(),
            answered_at: None,
            answer: None,
        };
        store.request_gate(&gate).expect("an open Pr gate");
        gate
    }

    #[test]
    fn entering_review_creates_one_pr_gate_with_the_tasks_identity() {
        let (_dir, store) = store();
        let spec = a_spec(&store, "/proj", "review", SpecStatus::Approved);
        let mut task = a_task("T-GATE", TaskStatus::InProgress);
        task.spec_id = Some(spec);
        task.thread_id = Some(ThreadId::new());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let at = tervin_core::now();
        for _ in 0..2 {
            store
                .move_task(&task.id, TaskStatus::InReview, &MoveActor::Person, None, at)
                .expect("review");
        }
        let gates = store.open_gates().expect("gates");
        assert_eq!(
            gates.len(),
            1,
            "entering review must create exactly one gate, including a repeated drop"
        );
        let gate = &gates[0];
        assert_eq!(gate.kind, GateKind::Pr);
        assert_eq!(gate.task_id, Some(task.id.clone()));
        assert_eq!(gate.spec_id, task.spec_id);
        assert_eq!(gate.thread_id, task.thread_id);
        assert_eq!(gate.deadline_kind, DeadlineKind::NothingWaiting);
        assert_eq!(gate.requested_at, at);
        assert!(gate.summary.contains(&task.key));
        assert!(gate.summary.contains(&task.title));
        assert_eq!(store.transitions(&task.id).expect("history").len(), 2);
    }

    #[test]
    fn no_legal_drag_out_of_review_bypasses_its_unanswered_pr_gate() {
        let (_dir, store) = store();
        let task = a_task("T-PENDING", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let gate = open_pr_for(&store, &task);
        let targets = crate::status::legal_targets(TaskStatus::InReview);
        assert_eq!(
            targets.len(),
            5,
            "the fixture must exercise all five legal departures"
        );
        for to in targets {
            let error = store
                .move_task(&task.id, *to, &MoveActor::Person, None, tervin_core::now())
                .expect_err("an unanswered verdict blocks every departure")
                .to_string();
            assert!(
                error.contains("verdict")
                    && error.contains("pending")
                    && error.contains("verdict bar"),
                "{error}"
            );
            assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
            assert_eq!(store.gate(&gate.id).expect("read").expect("gate"), gate);
            assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
        }
    }

    #[test]
    fn a_refused_review_gate_insert_keeps_the_card_and_its_history_where_they_were() {
        let (_dir, store) = store();
        let task = a_task("T-GATE-REFUSED", TaskStatus::InProgress);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        store.conn.lock().execute_batch("CREATE TRIGGER refuse_gate BEFORE INSERT ON gate_requests BEGIN SELECT RAISE(ABORT, 'gate writes refused'); END;")
            .expect("a real gate write refusal");
        let error = store
            .move_task(
                &task.id,
                TaskStatus::InReview,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect_err("the gate insert failed")
            .to_string();
        assert!(error.contains("gate writes refused"), "{error}");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
        assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
        assert!(store.open_gates().expect("gates").is_empty());
    }

    #[test]
    fn archiving_cannot_hide_a_task_whose_pr_verdict_is_still_pending() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let error = store
            .archive_task(&task.id, tervin_core::now())
            .expect_err("the store must refuse archive while its Pr gate is open")
            .to_string();
        assert!(
            error.contains("pending") && error.contains("verdict bar"),
            "{error}"
        );
        assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
        assert_eq!(store.open_gates().expect("gates"), vec![gate]);
        assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
    }

    #[test]
    fn the_archive_guard_distinguishes_an_open_pr_from_an_answered_one() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        store
            .answer_gate(&gate.id, GateAnswer::Reject, tervin_core::now())
            .expect("answered");
        store
            .archive_task(&task.id, tervin_core::now())
            .expect("an answered Pr does not block archive");
        assert!(store
            .task(&task.id)
            .expect("read")
            .expect("task")
            .archived_at
            .is_some());
    }

    #[test]
    fn a_review_move_arriving_after_archive_cannot_create_a_hidden_pr_gate() {
        let (_dir, store) = store();
        let task = a_task("T-ARCHIVED-FIRST", TaskStatus::InProgress);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        store
            .archive_task(&task.id, tervin_core::now())
            .expect("archive wins first");
        let archived = store.task(&task.id).expect("read").expect("task");
        let error = store
            .move_task(
                &task.id,
                TaskStatus::InReview,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect_err("an already-archived Task cannot enter review")
            .to_string();
        assert!(error.contains("archived"), "{error}");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), archived);
        assert!(store.open_gates().expect("gates").is_empty());
        assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
    }

    #[test]
    fn a_handoff_takes_a_task_only_from_the_thread_named_and_a_refused_one_gives_it_back() {
        let (_dir, store) = store();
        let (maker, next) = (ThreadId::new(), ThreadId::new());
        let mut task = a_task("T-HAND", TaskStatus::InProgress);
        task.thread_id = Some(maker.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let holder = || store.task(&task.id).unwrap().unwrap().thread_id;
        let held = |thread: &ThreadId, at: &str| Holder {
            thread: thread.clone(),
            branch: Some(at.into()),
            worktree: Some(format!("/w/{at}")),
        };
        let checkout = || {
            let task = store.task(&task.id).unwrap().unwrap();
            (task.branch.unwrap(), task.worktree.unwrap())
        };
        let to = held(&next, "next");
        let claim = |from: &ThreadId| store.claim_task_handoff(&task, &[], None, from, &to, None);

        let error = claim(&ThreadId::new()).expect_err("another Thread's Task was taken");
        assert!(error.to_string().contains("Another Thread"), "{error}");
        assert_eq!(holder(), Some(maker.clone()));

        claim(&maker).expect("the named Thread's Task is handed on");
        assert_eq!(holder(), Some(next.clone()));
        // With the claim, so a Review opened before the agent has started reads its checkout.
        assert_eq!(checkout(), ("next".into(), "/w/next".into()));
        claim(&maker).expect_err("one handoff was claimed twice");

        store
            .release_task_launch(&task.id, &next, None, Some(&held(&maker, "made")))
            .expect("released");
        assert_eq!(holder(), Some(maker.clone()));
        assert_eq!(checkout(), ("made".into(), "/w/made".into()));
        // A release that comes again finds another holder and changes nothing.
        store
            .release_task_launch(&task.id, &next, None, Some(&held(&next, "wrong")))
            .expect("nothing to release");
        assert_eq!(checkout(), ("made".into(), "/w/made".into()));

        // Work already in review is a person's to answer, not an agent's to take.
        let mut reviewed = a_task("T-REVIEWED", TaskStatus::InReview);
        reviewed.thread_id = Some(maker.clone());
        store
            .create_task(&reviewed, &MoveActor::Person)
            .expect("filed");
        store
            .claim_task_handoff(&reviewed, &[], None, &maker, &held(&next, "next"), None)
            .expect_err("a Task in review was handed on");
    }

    #[test]
    fn neither_launch_claim_nor_launch_completion_bypasses_a_pending_verdict() {
        let (_dir, store) = store();
        let task = a_task("T-CLAIM", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        open_pr_for(&store, &task);
        let thread = ThreadId::new();
        let error = store
            .claim_task_launch(&task, &[], None, &thread, None)
            .expect_err("the launch claim must not start work behind the verdict bar")
            .to_string();
        assert!(error.contains("verdict bar"), "{error}");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), task);

        let mut claimed = a_task("T-FINISH", TaskStatus::InReview);
        claimed.thread_id = Some(thread.clone());
        store
            .create_task(&claimed, &MoveActor::Person)
            .expect("filed claimed task");
        open_pr_for(&store, &claimed);
        let error = store
            .finish_task_launch(
                &claimed.id,
                &thread,
                "agent/task",
                "/tmp/agent-task",
                None,
                Isolation::Worktree,
                &MoveActor::Person,
            )
            .expect_err("launch completion must not move review to in progress")
            .to_string();
        assert!(error.contains("verdict bar"), "{error}");
        assert_eq!(
            store.task(&claimed.id).expect("read").expect("task"),
            claimed
        );
    }

    #[test]
    fn a_container_launch_is_recorded_on_the_task_as_a_container_launch() {
        let (_dir, store) = store();
        let thread = ThreadId::new();
        let mut task = a_task("T-TIER", TaskStatus::ReadyForAgent);
        task.thread_id = Some(thread.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let launched = store
            .finish_task_launch(
                &task.id,
                &thread,
                "task/t-tier",
                "/tmp/t-tier",
                None,
                Isolation::Container,
                &MoveActor::Person,
            )
            .expect("the launch completes");
        assert_eq!(launched.isolation, Isolation::Container);
        assert_eq!(
            store.task(&task.id).expect("read").expect("task").isolation,
            Isolation::Container,
            "the stored row is what the next reader sees"
        );
    }

    fn a_review_task(store: &Store) -> (Task, GateRequest) {
        let mut task = a_task("T-VERDICT", TaskStatus::InReview);
        task.thread_id = Some(ThreadId::new());
        task.branch = Some("tervin/review".into());
        task.worktree = Some("/tmp/review-worktree".into());
        task.port = Some(61234);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let gate = open_pr_for(store, &task);
        (task, gate)
    }

    fn assert_verdict_ending(verdict: Verdict, live: bool, expected_status: TaskStatus) {
        let (dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let at = tervin_core::now();
        let changed = store
            .decide_verdict(
                &task,
                Some(&gate.id),
                verdict,
                Some("  Needs a real test  "),
                live,
                at,
                |_| Ok(()),
            )
            .expect("a verdict");
        assert_eq!(changed.status, expected_status);
        assert_eq!(changed.updated_at, at);
        assert_eq!(
            changed.thread_id,
            if verdict == Verdict::SendBack && !live {
                None
            } else {
                task.thread_id.clone()
            }
        );
        assert_eq!(
            Task {
                status: task.status,
                updated_at: task.updated_at,
                thread_id: task.thread_id.clone(),
                ..changed.clone()
            },
            task,
            "a verdict must not rewrite launch or task metadata"
        );
        drop(store);
        let store = Store::open(&dir.path().join("work.sqlite3")).expect("reopen durable results");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), changed);
        let records = store.verdicts(&task.id).expect("verdicts");
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].verdict, verdict);
        assert_eq!(records[0].actor, MoveActor::Person);
        assert_eq!(records[0].note.as_deref(), Some("Needs a real test"));
        assert_eq!(records[0].created_at, at);
        let answered = store.gate(&gate.id).expect("read").expect("gate");
        assert_eq!(answered.answer, Some(GateAnswer::from_verdict(verdict)));
        assert_eq!(answered.answered_at, Some(at));
        let history = store.transitions(&task.id).expect("history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[1].from_status, Some(TaskStatus::InReview));
        assert_eq!(history[1].to_status, expected_status);
        assert_eq!(history[1].actor, MoveActor::Verdict { verdict });
        assert_eq!(history[1].note, records[0].note);
        assert_eq!(history[1].at, at);
    }

    #[test]
    fn send_back_with_a_live_thread_records_the_note_and_returns_to_in_progress() {
        assert_verdict_ending(Verdict::SendBack, true, TaskStatus::InProgress);
    }

    #[test]
    fn send_back_with_only_a_stored_thread_id_records_the_note_and_returns_to_ready() {
        assert_verdict_ending(Verdict::SendBack, false, TaskStatus::ReadyForAgent);
    }

    #[test]
    fn send_back_without_a_live_thread_releases_the_old_launch_claim_for_the_next_launch() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        assert!(
            task.thread_id.is_some(),
            "the fixture needs an old launch claim"
        );
        let ready = store
            .decide_verdict(
                &task,
                Some(&gate.id),
                Verdict::SendBack,
                Some("Try the edge case"),
                false,
                tervin_core::now(),
                |_| Ok(()),
            )
            .expect("send back");
        assert_eq!(
            ready.thread_id, None,
            "a stopped Thread's claim must not prevent relaunch"
        );
        assert_eq!(ready.branch, task.branch);
        assert_eq!(ready.worktree, task.worktree);
        let next = ThreadId::new();
        store
            .claim_task_launch(&ready, &[], None, &next, None)
            .expect("the next launch can claim the Task");
        assert_eq!(
            store.task(&task.id).expect("read").expect("task").thread_id,
            Some(next)
        );
        assert_eq!(
            store.gate(&gate.id).expect("read").expect("gate").thread_id,
            task.thread_id,
            "the answered gate preserves the prior review's Thread identity"
        );
    }

    #[test]
    fn failed_return_recovery_preserves_edits_and_cannot_replace_a_newer_claim_or_review() {
        for change in ["edited", "replacement_claim", "new_review", "later_verdict"] {
            let (_dir, store) = store();
            let (task, gate) = a_review_task(&store);
            let at = tervin_core::now();
            let returned = store
                .decide_verdict(
                    &task,
                    Some(&gate.id),
                    Verdict::SendBack,
                    Some("Keep this return note"),
                    true,
                    at,
                    |_| Ok(()),
                )
                .expect("record the return before delivery fails");
            // Explicit times and sequential writes force the competing change before
            // recovery; no scheduling or wall-clock precision decides the ordering.
            let later = at + SignedDuration::from_secs(1);
            match change {
                "edited" => {
                    store
                        .patch_task(
                            &task.id,
                            &TaskEdit {
                                body: Some("Edited while delivery was pending".into()),
                                ..Default::default()
                            },
                            later,
                        )
                        .expect("edit body");
                    store.archive_task(&task.id, later).expect("archive");
                }
                "replacement_claim" => {
                    let mut replacement = returned.clone();
                    replacement.thread_id = Some(ThreadId::new());
                    store.update_task(&replacement).expect("replace claim");
                }
                "new_review" | "later_verdict" => {
                    let review = store
                        .move_task(
                            &task.id,
                            TaskStatus::InReview,
                            &MoveActor::Person,
                            None,
                            later,
                        )
                        .expect("start another review");
                    if change == "later_verdict" {
                        store
                            .decide_verdict(
                                &review,
                                None,
                                Verdict::SendBack,
                                Some("A later review made this decision"),
                                true,
                                later,
                                |_| Ok(()),
                            )
                            .expect("a later verdict reuses the live Thread");
                    }
                }
                _ => unreachable!(),
            }
            let before = store.task(&task.id).expect("read").expect("task");
            let verdicts = store.verdicts(&task.id).expect("verdicts");
            let transitions = store.transitions(&task.id).expect("transitions");
            let gates = store.open_gates().expect("gates");
            let recovered_at = later + SignedDuration::from_secs(1);
            let recovery = store.recover_ended_return(&returned, recovered_at);
            if change == "edited" {
                let recovered = recovery.expect("unrelated edits do not strand the ended Thread");
                assert_eq!(
                    store.task(&task.id).expect("read").expect("task"),
                    recovered
                );
                assert_eq!(
                    recovered,
                    Task {
                        status: TaskStatus::ReadyForAgent,
                        thread_id: None,
                        updated_at: recovered_at,
                        ..before
                    },
                    "recovery must preserve the concurrent body, archive and checkout metadata"
                );
                assert_eq!(
                    verdicts.len(),
                    1,
                    "delivery is part of the original verdict"
                );
                assert_eq!(
                    store.transitions(&task.id).expect("transitions").len(),
                    transitions.len() + 1
                );
            } else {
                assert!(
                    recovery.is_err(),
                    "{change}: stale delivery recovery replaced a newer claim or review"
                );
                assert_eq!(store.task(&task.id).expect("read").expect("task"), before);
                assert_eq!(
                    store.transitions(&task.id).expect("transitions"),
                    transitions
                );
            }
            assert_eq!(
                store.verdicts(&task.id).expect("verdicts"),
                verdicts,
                "recovery recorded another verdict"
            );
            assert_eq!(
                store.open_gates().expect("gates"),
                gates,
                "recovery changed another review's gate"
            );
        }
    }

    #[test]
    fn reject_records_cancellation_and_keeps_the_worktree_metadata() {
        assert_verdict_ending(Verdict::Reject, false, TaskStatus::Cancelled);
    }

    #[test]
    fn approve_records_done_and_answers_approve_rather_than_approved() {
        assert_verdict_ending(Verdict::Approve, false, TaskStatus::Done);
    }

    #[test]
    fn send_back_and_reject_refuse_missing_or_blank_notes_before_any_effect() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        for verdict in [Verdict::SendBack, Verdict::Reject] {
            for note in [None, Some(""), Some(" \n\t ")] {
                let error = store
                    .decide_verdict(
                        &task,
                        None,
                        verdict,
                        note,
                        false,
                        tervin_core::now(),
                        |_| panic!("a refused note must never reach external effects"),
                    )
                    .expect_err("a note is required")
                    .to_string();
                assert!(error.contains("note"), "{error}");
                assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
                assert_eq!(store.gate(&gate.id).expect("read").expect("gate"), gate);
                assert!(store.verdicts(&task.id).expect("verdicts").is_empty());
                assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
            }
        }
    }

    #[test]
    fn an_unlaunched_legacy_review_task_can_receive_a_verdict_without_a_gate() {
        let (_dir, store) = store();
        let task = a_task("T-LEGACY", TaskStatus::InReview);
        assert_eq!(
            (&task.branch, &task.worktree, &task.thread_id),
            (&None, &None, &None)
        );
        store
            .create_task(&task, &MoveActor::Person)
            .expect("legacy review");
        let changed = store
            .decide_verdict(
                &task,
                None,
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |_| Ok(()),
            )
            .expect("legacy verdict");
        assert_eq!(changed.status, TaskStatus::Done);
        assert_eq!(store.verdicts(&task.id).expect("verdicts").len(), 1);
        assert!(store.open_gates().expect("gates").is_empty());
    }

    #[test]
    fn a_verdict_refuses_a_task_changed_since_the_host_read_it() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let edited = store
            .patch_task(
                &task.id,
                &TaskEdit {
                    body: Some("A concurrent edit".into()),
                    ..TaskEdit::default()
                },
                tervin_core::now(),
            )
            .expect("edited");
        let error = store
            .decide_verdict(
                &task,
                None,
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |_| panic!("a stale task must never reach external effects"),
            )
            .expect_err("the snapshot changed")
            .to_string();
        assert!(error.contains("changed"), "{error}");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), edited);
        assert_eq!(store.gate(&gate.id).expect("read").expect("gate"), gate);
        assert!(store.verdicts(&task.id).expect("verdicts").is_empty());
    }

    #[test]
    fn a_verdict_refuses_archived_tasks_and_tasks_outside_review() {
        for archived in [false, true] {
            let (_dir, store) = store();
            let mut task = a_task(
                "T-WRONG-STATE",
                if archived {
                    TaskStatus::InReview
                } else {
                    TaskStatus::InProgress
                },
            );
            if archived {
                task.archived_at = Some(tervin_core::now());
            }
            store.create_task(&task, &MoveActor::Person).expect("filed");
            store
                .decide_verdict(
                    &task,
                    None,
                    Verdict::Approve,
                    None,
                    false,
                    tervin_core::now(),
                    |_| panic!("a task outside review must never reach effects"),
                )
                .expect_err("a verdict needs an unarchived review task");
            assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
            assert!(store.verdicts(&task.id).expect("verdicts").is_empty());
        }
    }

    #[test]
    fn a_verdict_answers_the_open_pr_only_and_never_a_supplied_wrong_or_closed_gate() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let other = a_task("T-OTHER", TaskStatus::InReview);
        store
            .create_task(&other, &MoveActor::Person)
            .expect("other task");
        let unrelated = open_pr_for(&store, &other);
        let mut wrong_kind = gate.clone();
        wrong_kind.id = mint_id("gate");
        wrong_kind.kind = GateKind::Plan;
        store.request_gate(&wrong_kind).expect("plan gate");
        for id in [&unrelated.id, &wrong_kind.id, &"gate_missing".to_string()] {
            store
                .decide_verdict(
                    &task,
                    Some(id),
                    Verdict::Approve,
                    None,
                    false,
                    tervin_core::now(),
                    |_| panic!("a wrong gate must never reach effects"),
                )
                .expect_err("gate identity and kind must match");
        }
        let changed = store
            .decide_verdict(
                &task,
                None,
                Verdict::SendBack,
                Some("fix it"),
                false,
                tervin_core::now(),
                |_| Ok(()),
            )
            .expect("implicit gate resolution");
        assert_eq!(changed.status, TaskStatus::ReadyForAgent);
        assert_eq!(
            store.gate(&gate.id).expect("read").expect("gate").answer,
            Some(GateAnswer::SendBack)
        );
        assert!(store
            .gate(&wrong_kind.id)
            .expect("read")
            .expect("gate")
            .is_open());
        let review = store
            .move_task(
                &task.id,
                TaskStatus::InProgress,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect("resume");
        assert_eq!(review.status, TaskStatus::InProgress);
        let review = store
            .move_task(
                &task.id,
                TaskStatus::InReview,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect("review again");
        store
            .decide_verdict(
                &review,
                Some(&gate.id),
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |_| panic!("an answered gate must never reach effects"),
            )
            .expect_err("an old gate cannot answer a new review");
        assert_eq!(store.verdicts(&task.id).expect("verdicts").len(), 1);
        assert_eq!(store.task(&task.id).expect("read").expect("task"), review);
    }

    #[test]
    fn a_failed_external_step_rolls_back_the_verdict_gate_and_transition_together() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let error = store
            .decide_verdict(
                &task,
                None,
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |checked| {
                    assert_eq!(
                        checked, &task,
                        "the external operation must receive the validated snapshot"
                    );
                    Err(WorkError::Invalid("merge refused".into()))
                },
            )
            .expect_err("merge failure rolls back")
            .to_string();
        assert_eq!(error, "merge refused");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
        assert_eq!(store.gate(&gate.id).expect("read").expect("gate"), gate);
        assert!(store.verdicts(&task.id).expect("verdicts").is_empty());
        assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
    }

    #[test]
    fn a_repeated_verdict_runs_no_second_effect_and_preserves_the_first_decision() {
        let (dir, store) = store();
        let (task, gate) = a_review_task(&store);
        let changed = store
            .decide_verdict(
                &task,
                Some(&gate.id),
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |_| Ok(()),
            )
            .expect("first verdict");
        let another_window =
            Store::open(&dir.path().join("work.sqlite3")).expect("another connection");
        another_window
            .decide_verdict(
                &task,
                Some(&gate.id),
                Verdict::Reject,
                Some("second click"),
                false,
                tervin_core::now(),
                |_| panic!("a retry must never repeat external effects"),
            )
            .expect_err("the first decision is final for this review");
        assert_eq!(
            another_window.task(&task.id).expect("read").expect("task"),
            changed
        );
        let records = another_window.verdicts(&task.id).expect("verdicts");
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].verdict, Verdict::Approve);
        assert_eq!(
            another_window
                .gate(&gate.id)
                .expect("read")
                .expect("gate")
                .answer,
            Some(GateAnswer::Approve)
        );
        assert_eq!(
            another_window.transitions(&task.id).expect("history").len(),
            2
        );
    }

    #[test]
    fn a_database_write_refusal_is_known_before_the_external_step_runs() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        store.conn.lock().execute_batch("CREATE TRIGGER refuse_verdict BEFORE INSERT ON verdicts BEGIN SELECT RAISE(ABORT, 'verdict writes refused'); END;").expect("a real SQLite write refusal");
        let error = store
            .decide_verdict(
                &task,
                None,
                Verdict::Approve,
                None,
                false,
                tervin_core::now(),
                |_| panic!("a database refusal must be found before merge runs"),
            )
            .expect_err("the insert is refused")
            .to_string();
        assert!(error.contains("verdict writes refused"), "{error}");
        assert_eq!(store.task(&task.id).expect("read").expect("task"), task);
        assert_eq!(store.gate(&gate.id).expect("read").expect("gate"), gate);
        assert!(store.verdicts(&task.id).expect("verdicts").is_empty());
        assert_eq!(store.transitions(&task.id).expect("history").len(), 1);
    }

    #[test]
    fn a_fresh_database_is_stamped_and_reopening_it_changes_nothing() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");

        let store = Store::open(&path).expect("a fresh board");
        let task = a_task("T-1", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);

        // The second open is the one that exercises the migration against a file that
        // already exists, which is the case an in-memory database can never be.
        let reopened = Store::open(&path).expect("the same board again");
        assert_eq!(
            reopened.task(&task.id).expect("a read").map(|t| t.key),
            Some("T-1".to_string())
        );

        let conn = Connection::open(&path).expect("read the stamp from outside");
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, SCHEMA_VERSION);
    }

    /// What a board looks like while its last connection closes: page 1 already counts pages the
    /// file has not grown to (#854). Held still here; `block-engine` does it with two processes.
    #[test]
    fn a_newer_board_still_growing_to_its_page_count_is_refused_as_newer_and_left_as_it_is() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        drop(Store::open(&path).expect("a board"));
        Connection::open(&path)
            .expect("the board")
            .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("stamp it from the future");
        let whole = std::fs::read(&path).expect("read it");
        std::fs::write(&path, &whole[..whole.len() / 2]).expect("cut it short");

        match Store::open(&path) {
            Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, SCHEMA_VERSION + 1),
            Err(other) => panic!("called something other than newer: {other}"),
            Ok(_) => panic!("a newer board was opened"),
        }
        let left = std::fs::read(&path).expect("read it back");
        assert!(left == whole[..whole.len() / 2], "the board was written to");
    }

    #[test]
    fn a_database_written_by_a_newer_build_is_refused_before_anything_is_written() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1)
                .expect("stamp it from the future");
        }

        let refused = Store::open(&path);
        match refused {
            Err(WorkError::FutureSchema {
                found,
                expected,
                message,
            }) => {
                assert_eq!(found, SCHEMA_VERSION + 1);
                assert_eq!(expected, SCHEMA_VERSION);
                assert!(message.contains("newer version of Tervin"), "{message}");
            }
            Err(other) => panic!("a future schema should be refused, got {other:?}"),
            Ok(_) => panic!("a database stamped from the future was opened"),
        }

        // And nothing was created in it, which is the half of the refusal that matters.
        let conn = Connection::open(&path).expect("read it back");
        let tables: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
                [],
                |row| row.get(0),
            )
            .expect("count the tables");
        assert_eq!(tables, 0);
    }

    /// Every file in `dir` by name, as its length and SHA-256, so a lock file left behind
    /// shows up as a name and a changed byte as a digest.
    fn every_file_in(dir: &Path) -> std::collections::BTreeMap<String, (usize, String)> {
        use sha2::Digest;
        std::fs::read_dir(dir)
            .expect("the directory")
            .map(|entry| {
                let entry = entry.expect("an entry");
                let bytes = std::fs::read(entry.path()).expect("its bytes");
                let digest = sha2::Sha256::digest(&bytes);
                let hex = digest.iter().map(|b| format!("{b:02x}")).collect();
                (
                    entry.file_name().to_string_lossy().into_owned(),
                    (bytes.len(), hex),
                )
            })
            .collect()
    }

    #[test]
    fn a_refused_database_is_byte_identical_after_the_refusal() {
        use rusqlite::config::DbConfig;
        // Both ways a newer build leaves a WAL: still running, and gone without the
        // checkpoint a clean close makes. Either way the frames, the stamp among them,
        // are the newer build's, and folding them into the file is a write. And through a
        // link, because SQLite opens the target and finds the WAL beside that.
        for (live, linked) in [(true, false), (false, false), (false, true)] {
            let dir = TempDir::new().expect("a temporary directory");
            let path = dir.path().join("work.sqlite3");
            drop(Store::open(&path).expect("a board"));
            let writer = Connection::open(&path).expect("the newer build's connection");
            writer
                .set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)
                .expect("no checkpoint on close");
            writer
                .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
                .expect("stamp it from the future");
            let writer = live.then_some(writer);
            let links = TempDir::new().expect("a temporary directory");
            let opened = if linked {
                let link = links.path().join("linked");
                std::os::unix::fs::symlink(&path, &link).expect("a link");
                link
            } else {
                path.clone()
            };
            let before = every_file_in(dir.path());
            assert!(
                before.contains_key("work.sqlite3-wal") && before.contains_key("work.sqlite3-shm"),
                "the newer build left no WAL to test against: {before:?}"
            );

            for open in [Store::open, Store::open_current] {
                assert!(
                    matches!(open(&opened), Err(WorkError::FutureSchema { .. })),
                    "a board from a newer build was not refused"
                );
                assert_eq!(
                    before,
                    every_file_in(dir.path()),
                    "the refusal changed the files (writer live: {live}, through a link: {linked})"
                );
            }
            drop(writer);
        }
    }

    #[test]
    fn an_ordered_step_runs_on_a_database_behind_it_and_never_on_one_that_is_not() {
        // `UPGRADES` is empty, so the selection is exercised against steps that exist
        // rather than left as a seam nobody has run.
        let dir = TempDir::new().expect("a temporary directory");
        let conn = Connection::open(dir.path().join("steps.sqlite3")).expect("a database");
        let steps: &[(i64, Upgrade)] = &[
            (2, Upgrade::Sql("CREATE TABLE two (x INTEGER);")),
            (3, Upgrade::Sql("CREATE TABLE three (x INTEGER);")),
        ];

        Store::apply_upgrades(&conn, 2, steps).expect("the steps above 2 should run");
        let names: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
            .expect("a statement")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<std::result::Result<Vec<_>, _>>()
            .expect("names");
        assert_eq!(names, ["three"], "step 2 had already been applied");
    }

    #[test]
    fn a_board_written_at_schema_one_is_brought_forward_by_the_step_that_earns_it() {
        // The real second step, ruling R16's, run against a database actually holding the
        // shape it is for. The fixture is written here rather than by the build that
        // shipped schema 1, which is weaker than the ledger's fixture and is said rather
        // than glossed: what it proves is that the step runs and does what it says, not
        // that a file some earlier Tervin wrote is byte-identical to this.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("v1.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(
                r#"
                CREATE TABLE specs (
                    id             TEXT PRIMARY KEY,
                    slug           TEXT NOT NULL,
                    title          TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    repos          TEXT NOT NULL,
                    execution_mode TEXT NOT NULL,
                    skill_profile  TEXT,
                    spec_hash      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    approved_at    TEXT
                );
                CREATE UNIQUE INDEX specs_slug ON specs(slug);
                INSERT INTO specs VALUES
                    ('spec_old', 'design', 'Design', 'approved', '[]', 'single_agent',
                     NULL, NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z',
                     '2026-09-01T00:00:00Z');
                "#,
            )
            .expect("the version 1 shape");
            conn.pragma_update(None, "user_version", 1)
                .expect("stamp 1");
        }

        let store = Store::open(&path).expect("bring it forward");

        // The row is where it was, under the empty project root the column defaults to.
        // Not silently adopted into whichever project happens to open the board next:
        // this build cannot know which project wrote it, and guessing would be the
        // sharing R16 exists to stop, one migration later.
        let brought = store.specs("").expect("the rows");
        assert_eq!(brought.len(), 1);
        assert_eq!(brought[0].slug, "design");
        assert_eq!(
            brought[0].status,
            SpecStatus::Approved,
            "the step rewrote review state"
        );
        assert_eq!(brought[0].project_root, "");
        assert_eq!(brought[0].declared_id, None);

        // And the key moved with it: the old index is gone and two projects may now hold
        // one slug, which is the whole of what the step is for.
        let conn = Connection::open(&path).expect("read it back");
        let indexes: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'specs' ORDER BY name")
            .expect("a statement")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<std::result::Result<Vec<_>, _>>()
            .expect("names");
        assert!(
            indexes.contains(&"specs_project_slug".to_string()),
            "the new unique key was not created: {indexes:?}"
        );
        assert!(
            !indexes.contains(&"specs_slug".to_string()),
            "the old slug-only unique key survived: {indexes:?}"
        );
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, SCHEMA_VERSION);
    }

    #[test]
    fn two_projects_may_each_hold_a_spec_of_the_same_name() {
        // Ruling R16 at the level it is stored. `paths::board_db()` is one file for the
        // whole machine, so a slug-only key made two projects' `design.md` one Spec.
        let (_dir, store) = store();
        let now = tervin_core::now();
        let make = |root: &str| Spec {
            id: SpecId::new(),
            project_root: root.to_string(),
            declared_id: None,
            slug: "design".to_string(),
            title: "Design".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        let alpha = make("/projects/alpha");
        let beta = make("/projects/beta");
        store.save_spec(&alpha).expect("alpha's");
        store.save_spec(&beta).expect("beta's");

        assert_eq!(store.specs("/projects/alpha").expect("alpha").len(), 1);
        assert_eq!(store.specs("/projects/beta").expect("beta").len(), 1);
        store
            .record_approval(&alpha.id, "deadbeef", now)
            .expect("approve alpha's");
        assert_eq!(
            store
                .spec_by_slug("/projects/beta", "design")
                .expect("beta's row")
                .expect("a row")
                .status,
            SpecStatus::Draft,
            "approving one project's Spec approved another project's"
        );

        // And one project still cannot hold two Specs of one name.
        let mut impostor = make("/projects/alpha");
        impostor.title = "A different Spec claiming the same file".to_string();
        assert!(matches!(
            store.save_spec(&impostor),
            Err(WorkError::Invalid(_))
        ));
    }

    #[test]
    fn adopting_a_spec_that_is_already_there_returns_it_rather_than_replacing_it() {
        // The fix for a listing that reset review state. A second adoption of the same
        // file answers with the row that is there, approval and all.
        let (_dir, store) = store();
        let now = tervin_core::now();
        let make = || Spec {
            id: SpecId::new(),
            project_root: "/projects/alpha".to_string(),
            declared_id: Some(SpecId::from("spec_claimed")),
            slug: "design".to_string(),
            title: "Design".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };

        let first = store.adopt_spec(&make()).expect("the first adoption");
        store
            .record_approval(&first.id, "deadbeef", now)
            .expect("approve it");

        let again = store.adopt_spec(&make()).expect("a second adoption");
        assert_eq!(
            again.id, first.id,
            "adoption minted a second row for one file"
        );
        assert_eq!(
            again.status,
            SpecStatus::Approved,
            "adoption wrote Draft over an approval"
        );
        assert_eq!(again.spec_hash.as_deref(), Some("deadbeef"));

        // And a second file claiming the same frontmatter id is a report, not a merge.
        let mut copy = make();
        copy.slug = "design-copy".to_string();
        let copied = store.adopt_spec(&copy).expect("the copy");
        assert_ne!(copied.id, first.id);
        let clashing = store
            .specs_declaring("/projects/alpha", "spec_claimed", &copied.id)
            .expect("the others claiming it");
        assert_eq!(
            clashing.iter().map(|s| s.slug.as_str()).collect::<Vec<_>>(),
            vec!["design"]
        );
    }

    #[test]
    fn an_invalidated_approval_keeps_the_moment_and_drops_the_claim() {
        // Ruling R18's half of the record. `approved_at` is when somebody approved
        // something and stays true; the status and the digest together are the claim that
        // the approval is current, and those are what a save takes off before it writes.
        let (_dir, store) = store();
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: "/projects/alpha".to_string(),
            declared_id: None,
            slug: "design".to_string(),
            title: "Design".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&spec).expect("a spec");
        store
            .record_approval(&spec.id, "deadbeef", now)
            .expect("approve it");
        store
            .invalidate_approval(&spec.id, now)
            .expect("take it off");

        let row = store
            .spec(&spec.id)
            .expect("read it back")
            .expect("the row");
        assert_eq!(row.status, SpecStatus::Clarifying);
        assert_eq!(row.spec_hash, None, "the approved digest survived");
        assert!(
            row.approved_at.is_some(),
            "the moment somebody approved something was erased, and it still happened"
        );
    }

    #[test]
    fn a_task_round_trips_every_column_it_carries() {
        let (_dir, store) = store();
        let now = tervin_core::now();

        let spec = Spec {
            id: SpecId::new(),
            project_root: "/proj".to_string(),
            declared_id: None,
            slug: "port-isolation".to_string(),
            title: "Port isolation".to_string(),
            status: SpecStatus::Approved,
            repos: vec!["tervin".to_string(), "forge".to_string()],
            execution_mode: ExecutionMode::SupervisedMultiAgent,
            skill_profile: Some("rust".to_string()),
            spec_hash: Some("abc123".to_string()),
            created_at: now,
            updated_at: now,
            approved_at: Some(now),
        };
        store.save_spec(&spec).expect("a spec");

        let role = Role {
            instructions: "Write the code and the tests.".to_string(),
            handoff_rules: vec!["to Reviewer when tests pass".to_string()],
            glyph: Some(RoleGlyph::Planner),
            created_at: now,
            updated_at: now,
            ..a_role("Implementer")
        };
        store.save_role(&role).expect("a role");

        let mut task = a_task("T-7", TaskStatus::ReadyForAgent);
        task.spec_id = Some(spec.id.clone());
        task.role_id = Some(role.id.clone());
        task.execution_mode = ExecutionMode::SupervisedMultiAgent;
        task.isolation = Isolation::Container;
        task.branch = Some("tervin/T-7".to_string());
        task.worktree = Some("/tmp/worktrees/T-7".to_string());
        task.port = Some(61_234);
        task.thread_id = Some(ThreadId::new());
        task.archived_at = Some(now);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let read = store.task(&task.id).expect("a read").expect("the task");
        // Field by field rather than one equality, so a failure names the column.
        assert_eq!(read.id, task.id);
        assert_eq!(read.project_root, task.project_root);
        assert_eq!(read.spec_id, task.spec_id);
        assert_eq!(read.key, task.key);
        assert_eq!(read.title, task.title);
        assert_eq!(read.body, task.body);
        assert_eq!(read.status, task.status);
        assert_eq!(read.role_id, task.role_id);
        assert_eq!(read.execution_mode, task.execution_mode);
        assert_eq!(read.isolation, task.isolation);
        assert_eq!(read.branch, task.branch);
        assert_eq!(read.worktree, task.worktree);
        assert_eq!(read.port, task.port);
        assert_eq!(read.thread_id, task.thread_id);
        assert_eq!(read.created_at, task.created_at);
        assert_eq!(read.updated_at, task.updated_at);
        assert_eq!(read.archived_at, task.archived_at);

        // The Spec and the Role came back whole too, including the JSON columns.
        let read_spec = store.spec(&spec.id).expect("a read").expect("the spec");
        assert_eq!(read_spec.repos, spec.repos);
        assert_eq!(read_spec.status, SpecStatus::Approved);
        assert_eq!(read_spec.approved_at, spec.approved_at);
        let read_role = store
            .role("/proj", &role.id)
            .expect("a read")
            .expect("the role");
        assert_eq!(read_role.handoff_rules, role.handoff_rules);
        assert_eq!(read_role.default_mode, ExecutionMode::SingleAgent);
        assert_eq!(read_role.glyph, Some(RoleGlyph::Planner));
        assert_eq!(read_role.project_root, "/proj");
    }

    #[test]
    fn a_move_writes_a_transition_row_naming_its_actor() {
        let (_dir, store) = store();
        let spec_id = SpecId::new();
        let task = a_task("T-2", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        store
            .move_task(
                &task.id,
                TaskStatus::ReadyForAgent,
                &MoveActor::SpecApproval {
                    spec_id: spec_id.clone(),
                },
                None,
                tervin_core::now(),
            )
            .expect("approval promotes it");
        store
            .move_task(
                &task.id,
                TaskStatus::InProgress,
                &MoveActor::Agent {
                    runtime_id: "claude-code".to_string(),
                },
                Some("picked up"),
                tervin_core::now(),
            )
            .expect("an agent picks it up");

        let history = store.transitions(&task.id).expect("a history");
        assert_eq!(history.len(), 3, "creation and two moves");

        assert_eq!(history[0].from_status, None, "creation comes from nowhere");
        assert_eq!(history[0].to_status, TaskStatus::Backlog);
        assert_eq!(history[0].actor, MoveActor::Person);

        assert_eq!(history[1].from_status, Some(TaskStatus::Backlog));
        assert_eq!(history[1].to_status, TaskStatus::ReadyForAgent);
        assert_eq!(
            history[1].actor,
            MoveActor::SpecApproval { spec_id },
            "decision 25 records the approval as the actor, not the user"
        );
        assert_eq!(history[1].note, None);

        assert_eq!(history[2].to_status, TaskStatus::InProgress);
        assert_eq!(history[2].note, Some("picked up".to_string()));
    }

    #[test]
    fn an_illegal_move_changes_nothing_and_says_which_move_it_was() {
        let (_dir, store) = store();
        let task = a_task("T-3", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let refused = store.move_task(
            &task.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        );
        match refused {
            Err(WorkError::IllegalTransition { from, to }) => {
                assert_eq!(from, TaskStatus::Backlog);
                assert_eq!(to, TaskStatus::InReview);
            }
            other => panic!("backlog to in_review should be refused, got {other:?}"),
        }

        let read = store.task(&task.id).expect("a read").expect("the task");
        assert_eq!(read.status, TaskStatus::Backlog, "the card did not move");
        assert_eq!(
            store.transitions(&task.id).expect("a history").len(),
            1,
            "a refused move writes no row"
        );
    }

    #[test]
    fn a_move_to_the_status_a_task_is_already_in_writes_nothing() {
        let (_dir, store) = store();
        let task = a_task("T-4", TaskStatus::InProgress);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let unchanged = store
            .move_task(
                &task.id,
                TaskStatus::InProgress,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect("a drop back into the column it came from is legal");
        assert_eq!(unchanged.status, TaskStatus::InProgress);
        assert_eq!(
            store.transitions(&task.id).expect("a history").len(),
            1,
            "a gesture that moved nothing is not a move"
        );
    }

    #[test]
    fn update_task_writes_every_field_but_the_status() {
        let (_dir, store) = store();
        let task = a_task("T-5", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let mut edited = task.clone();
        edited.title = "Renamed".to_string();
        edited.port = Some(5173);
        // A status set here must not reach the column: `move_task` is the only door.
        edited.status = TaskStatus::Done;
        store.update_task(&edited).expect("an update");

        let read = store.task(&task.id).expect("a read").expect("the task");
        assert_eq!(read.title, "Renamed");
        assert_eq!(read.port, Some(5173));
        assert_eq!(
            read.status,
            TaskStatus::Backlog,
            "update_task must not move a card, or the transition table is advisory"
        );
    }

    #[test]
    fn set_task_branch_writes_the_branch_and_keeps_an_edit_made_since_the_read() {
        let (_dir, store) = store();
        let task = a_task("T-6", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        // Another window saves a title after the caller read the row.
        let mut edited = task.clone();
        edited.title = "Renamed elsewhere".to_string();
        store.update_task(&edited).expect("an update");
        let at = tervin_core::now();
        store
            .set_task_branch(&task.id, "orbit/cache", at)
            .expect("the branch");
        let read = store.task(&task.id).expect("a read").expect("the task");
        assert_eq!(read.branch.as_deref(), Some("orbit/cache"));
        assert_eq!(read.title, "Renamed elsewhere");
        assert!(store.set_task_branch(&TaskId::new(), "x", at).is_err());
    }

    #[test]
    fn a_filter_selects_by_spec_by_status_and_leaves_archived_tasks_out() {
        let (_dir, store) = store();
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: "/proj".to_string(),
            declared_id: None,
            slug: "board".to_string(),
            title: "Board".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&spec).expect("a spec");

        let mut under_spec = a_task("T-10", TaskStatus::Backlog);
        under_spec.spec_id = Some(spec.id.clone());
        let loose = a_task("T-11", TaskStatus::InProgress);
        let archived = a_task("T-12", TaskStatus::Backlog);
        for task in [&under_spec, &loose, &archived] {
            store.create_task(task, &MoveActor::Person).expect("filed");
        }
        store
            .archive_task(&archived.id, now)
            .expect("taken off the board");

        let live = store.tasks(&TaskFilter::default()).expect("a list");
        assert_eq!(live.len(), 2, "the archived Task is not on the board");

        let with_archived = store
            .tasks(&TaskFilter {
                include_archived: true,
                ..TaskFilter::default()
            })
            .expect("a list");
        assert_eq!(with_archived.len(), 3);

        let of_spec = store
            .tasks(&TaskFilter {
                spec_id: Some(spec.id),
                ..TaskFilter::default()
            })
            .expect("a list");
        assert_eq!(of_spec.len(), 1);
        assert_eq!(of_spec[0].key, "T-10");

        let in_progress = store
            .tasks(&TaskFilter {
                statuses: vec![TaskStatus::InProgress],
                ..TaskFilter::default()
            })
            .expect("a list");
        assert_eq!(in_progress.len(), 1);
        assert_eq!(in_progress[0].key, "T-11");
    }

    #[test]
    fn a_board_scoped_to_one_project_never_draws_another_projects_cards() {
        // Ruling R16 at the level a Task is stored. One database for the whole machine,
        // so the scope is a column: without it the board of every project is the board
        // of all of them.
        let (_dir, store) = store();
        let mine = a_task_in("/work/tervin", "TERV-1", TaskStatus::Backlog);
        let theirs = a_task_in("/work/forge", "FORG-1", TaskStatus::InProgress);
        for task in [&mine, &theirs] {
            store.create_task(task, &MoveActor::Person).expect("filed");
        }

        let board = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("a list");
        assert_eq!(
            board.iter().map(|t| t.key.as_str()).collect::<Vec<_>>(),
            ["TERV-1"],
            "a scoped board drew a card from another project"
        );
        assert_eq!(board[0].project_root, "/work/tervin");

        // And the scope is asked before the status filter rather than after it, which a
        // listing that fetched everything and filtered in the caller would get wrong the
        // moment a status matched on both boards.
        let in_progress_here = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                statuses: vec![TaskStatus::InProgress],
                ..TaskFilter::default()
            })
            .expect("a list");
        assert!(
            in_progress_here.is_empty(),
            "the other project's in-progress card was drawn here: {in_progress_here:?}"
        );
    }

    #[test]
    fn two_projects_may_each_hold_a_task_with_the_same_key() {
        // The accepted default mints `<PREFIX>-<n>` from the first four letters of the
        // repository name, so two checkouts called `tervin` both want `TERV-1`. Under a
        // unique index on the key alone the second project could not file its first card
        // at all, and the error would have named a card the person had never seen.
        let (_dir, store) = store();
        store
            .create_task(
                &a_task_in("/one/tervin", "TERV-1", TaskStatus::Backlog),
                &MoveActor::Person,
            )
            .expect("the first project's first card");
        store
            .create_task(
                &a_task_in("/two/tervin", "TERV-1", TaskStatus::Backlog),
                &MoveActor::Person,
            )
            .expect("the second project's first card");

        // And one board still cannot hold two cards nobody could tell apart.
        let clash = store.create_task(
            &a_task_in("/one/tervin", "TERV-1", TaskStatus::Backlog),
            &MoveActor::Person,
        );
        assert!(clash.is_err(), "one board took a second card called TERV-1");
    }

    #[test]
    fn a_task_whose_spec_was_deleted_is_still_on_its_own_projects_board() {
        // This is the case that decides the column rather than a join. `tasks.spec_id`
        // is ON DELETE SET NULL so that deleting a Spec keeps the work done under it,
        // and a board scoped through the Spec would then draw none of that work: the
        // rows would be kept and unreachable, which is the honesty rule failing quietly
        // rather than the schema keeping its promise.
        let (_dir, store) = store();
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: "/work/tervin".to_string(),
            declared_id: None,
            slug: "board".to_string(),
            title: "Board".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&spec).expect("a spec");

        let mut task = a_task_in("/work/tervin", "TERV-4", TaskStatus::InProgress);
        task.spec_id = Some(spec.id.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");

        store
            .conn
            .lock()
            .execute("DELETE FROM specs WHERE id = ?1", params![spec.id.as_str()])
            .expect("the Spec goes");

        let orphaned = store
            .task(&task.id)
            .expect("a read")
            .expect("the Task survived its Spec");
        assert_eq!(orphaned.spec_id, None, "the foreign key cleared the parent");

        let board = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("a list");
        assert_eq!(
            board.iter().map(|t| t.key.as_str()).collect::<Vec<_>>(),
            ["TERV-4"],
            "a Task that outlived its Spec fell off its own board"
        );
    }

    /// The plainest card a filing can ask for.
    fn a_card(title: &str) -> NewCard {
        NewCard {
            title: title.to_string(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: Isolation::Worktree,
            criteria: Vec::new(),
        }
    }

    /// Lines of a `tasks.md`, as `(T-id, ticked, what it waits on)`.
    fn import(store: &Store, feature: &str, lines: &[(&str, bool, &[&str])]) -> SpeckitImported {
        let lines: Vec<SpeckitLine> = lines
            .iter()
            .map(|(t_id, ticked, waits)| SpeckitLine {
                t_id: t_id.to_string(),
                title: t_id.to_string(),
                body: String::new(),
                line: format!("- [{}] {t_id} Do it", if *ticked { "x" } else { " " }),
                ticked: *ticked,
                depends_on: waits.iter().map(|w| w.to_string()).collect(),
                criteria: Vec::new(),
            })
            .collect();
        store
            .import_speckit(&SpeckitImport {
                project_root: "/p",
                feature,
                key_prefix: "P",
                at: tervin_core::now(),
                lines: &lines,
            })
            .unwrap()
    }

    fn start(store: &Store, id: &TaskId) -> Result<Task> {
        store.move_task(
            id,
            TaskStatus::InProgress,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
    }

    #[test]
    fn importing_a_feature_twice_files_its_lines_once() {
        let store = Store::open_in_memory().unwrap();
        let lines: &[(&str, bool, &[&str])] = &[
            ("T001", true, &[]),
            ("T002", false, &[]),
            ("T003", false, &[]),
        ];
        let first = import(&store, "001-a", lines);
        assert_eq!(first.created.len(), 2);
        assert_eq!(first.done_in_file, 1);
        let again = import(&store, "001-a", lines);
        assert!(again.created.is_empty());
        assert_eq!((again.already, again.done_in_file), (2, 1));
        // A T-id is a feature's own.
        assert_eq!(import(&store, "002-b", lines).created.len(), 2);
        let keys: Vec<_> = store
            .tasks(&TaskFilter::default())
            .unwrap()
            .into_iter()
            .map(|t| t.key)
            .collect();
        assert_eq!(keys, ["P-1", "P-2", "P-3", "P-4"]);
    }

    #[test]
    fn a_task_waiting_on_another_is_refused_until_that_one_is_done() {
        let store = Store::open_in_memory().unwrap();
        let made = import(
            &store,
            "001-a",
            &[
                ("T012", false, &[]),
                ("T013", false, &[]),
                ("T014", false, &["T012", "T013"]),
            ],
        )
        .created;
        let refused = start(&store, &made[2].id).unwrap_err().to_string();
        assert_eq!(refused, "T014 waits on T012, T013.");
        // The launch's own claim refuses it too, and not only a move.
        let claimed = store
            .claim_task_launch(&made[2], &[], None, &ThreadId::new(), None)
            .unwrap_err();
        assert_eq!(claimed.to_string(), "T014 waits on T012, T013.");

        for task in &made[..2] {
            start(&store, &task.id).unwrap();
            store
                .move_task(
                    &task.id,
                    TaskStatus::Done,
                    &MoveActor::Person,
                    None,
                    tervin_core::now(),
                )
                .unwrap();
        }
        assert_eq!(store.waits_on(&made[2].id).unwrap(), None);
        start(&store, &made[2].id).unwrap();
    }

    #[test]
    fn a_tick_does_not_settle_a_dependency_the_board_holds_unfinished() {
        let store = Store::open_in_memory().unwrap();
        let first = import(
            &store,
            "001-a",
            &[("T001", false, &[]), ("T002", false, &["T001"])],
        )
        .created;
        import(
            &store,
            "001-a",
            &[("T001", true, &[]), ("T002", false, &["T001"])],
        );
        assert!(start(&store, &first[1].id).is_err());

        // Ticked and not on the board is a person saying it is done.
        store.delete_task(&first[0].id).unwrap();
        assert_eq!(store.waits_on(&first[1].id).unwrap(), None);
    }

    #[test]
    fn a_dependency_the_file_ticked_is_waited_on_again_once_the_board_holds_it() {
        let store = Store::open_in_memory().unwrap();
        let lines = |ticked| {
            [
                ("T001", ticked, &[] as &[&str]),
                ("T002", false, &["T001"] as &[&str]),
            ]
        };
        let waiting = &import(&store, "001-a", &lines(true)).created[0];
        assert_eq!(store.waits_on(&waiting.id).unwrap(), None);
        // Unticked since, which files it, and it is not done.
        let filed = import(&store, "001-a", &lines(false)).created;
        let said = store.waits_on(&waiting.id).unwrap();
        assert_eq!(said.as_deref(), Some("T002 waits on T001."));
        store.delete_task(&filed[0].id).unwrap();
        let said = store.waits_on(&waiting.id).unwrap().unwrap();
        assert!(said.contains("Not on the Board: T001."), "{said}");
    }

    #[test]
    fn a_dependency_between_two_chosen_tasks_is_named_whatever_their_status() {
        let store = Store::open_in_memory().unwrap();
        let lines: [(&str, bool, &[&str]); 3] = [
            ("T001", false, &[]),
            ("T002", false, &["T001"]),
            ("T003", false, &["T002"]),
        ];
        let made = import(&store, "001-a", &lines).created;
        // The same T-ids in another feature are other Tasks.
        let other = import(&store, "002-b", &lines).created;
        let [a, b, c] = [&made[0].id, &made[1].id, &made[2].id].map(Clone::clone);
        let among = |ids: &[TaskId]| store.dependencies_among(ids).unwrap();
        assert_eq!(among(&[a.clone(), b.clone()]), [(b.clone(), a.clone())]);
        assert!(among(&[a.clone(), c]).is_empty(), "only direct ones");
        assert!(among(&[b, other[0].id.clone()]).is_empty());
    }

    #[test]
    fn an_edited_line_keeps_what_it_waited_on_and_is_counted() {
        let store = Store::open_in_memory().unwrap();
        let line = |t_id: &str, text: &str, waits: &[&str]| SpeckitLine {
            t_id: t_id.into(),
            title: t_id.into(),
            body: String::new(),
            line: format!("- [ ] {t_id} {text}"),
            ticked: false,
            depends_on: waits.iter().map(|w| w.to_string()).collect(),
            criteria: Vec::new(),
        };
        let read = |lines: &[SpeckitLine]| {
            store
                .import_speckit(&SpeckitImport {
                    project_root: "/p",
                    feature: "001-a",
                    key_prefix: "P",
                    at: tervin_core::now(),
                    lines,
                })
                .unwrap()
        };
        let first = read(&[
            line("T001", "One", &[]),
            line("T002", "Two (depends on T001)", &["T001"]),
        ]);
        let again = read(&[line("T001", "One", &[]), line("T002", "Two", &[])]);
        assert_eq!((again.already, again.changed), (2, 1));
        assert!(start(&store, &first.created[1].id).is_err());
    }

    #[test]
    fn criteria_are_written_to_the_task_named_and_to_no_other() {
        let store = Store::open_in_memory().unwrap();
        let [mine, other] = ["P-1", "P-2"].map(|key| {
            let task = a_task(key, TaskStatus::Backlog);
            store.create_task(&task, &MoveActor::Person).unwrap();
            task.id
        });
        let mut criterion = Criterion {
            id: "crit_1".into(),
            task_id: other.clone(),
            text: "It retries".into(),
            test_name: None,
            met_at: None,
            spec_criterion: None,
        };
        store.set_criteria(&mine, &[criterion.clone()]).unwrap();
        criterion.task_id = mine.clone();
        assert_eq!(store.criteria(&mine).unwrap(), [criterion]);
        assert!(store.criteria(&other).unwrap().is_empty());
    }

    #[test]
    fn a_send_back_is_not_a_start_and_meets_no_dependency() {
        let store = Store::open_in_memory().unwrap();
        let made = import(
            &store,
            "001-a",
            &[("T001", false, &[]), ("T002", false, &[])],
        )
        .created;
        for to in [TaskStatus::InProgress, TaskStatus::InReview] {
            store
                .move_task(
                    &made[1].id,
                    to,
                    &MoveActor::Person,
                    None,
                    tervin_core::now(),
                )
                .unwrap();
        }
        import(
            &store,
            "001-a",
            &[("T001", false, &[]), ("T002", false, &["T001"])],
        );
        assert!(store.waits_on(&made[1].id).unwrap().is_some());
        // Dragged back, nobody decided anything, so that is a start like any other.
        assert!(start(&store, &made[1].id).is_err());
        let reviewed = store.task(&made[1].id).unwrap().unwrap();
        let back = store
            .decide_verdict(
                &reviewed,
                None,
                Verdict::SendBack,
                Some("again"),
                true,
                tervin_core::now(),
                |_| Ok(()),
            )
            .unwrap();
        assert_eq!(back.status, TaskStatus::InProgress);
    }

    fn check(name: &str) -> ProjectGate {
        ProjectGate {
            name: name.into(),
            command: format!("run {name}"),
        }
    }

    #[test]
    fn every_project_on_the_board_is_named_once_whatever_it_has_there() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.project_roots().unwrap().is_empty());
        store
            .save_project_gates("/p", &[], &[check("test")])
            .unwrap();
        for project in ["/p", "/q"] {
            store
                .add_note(project, "me", "a note", tervin_core::now())
                .unwrap();
        }
        assert_eq!(store.project_roots().unwrap(), ["/p", "/q"]);
    }

    #[test]
    fn a_projects_checks_keep_their_order_and_are_its_own() {
        let store = Store::open_in_memory().unwrap();
        let [lint, test, build, other] = ["lint", "test", "build", "other"].map(check);
        let both = [lint, test];
        store.save_project_gates("/p", &[], &both).unwrap();
        store
            .save_project_gates("/q", &[], std::slice::from_ref(&other))
            .unwrap();
        // Read before that save, so saving it would lose what the save wrote.
        let late = store.save_project_gates("/p", &[], std::slice::from_ref(&build));
        assert!(late.unwrap_err().to_string().contains("somewhere else"));
        assert_eq!(store.project_gates("/p").unwrap(), both);
        // A shorter list leaves nothing of the longer one.
        store
            .save_project_gates("/p", &both, std::slice::from_ref(&build))
            .unwrap();
        assert_eq!(store.project_gates("/p").unwrap(), [check("build")]);
        assert_eq!(store.project_gates("/q").unwrap(), [check("other")]);
    }

    #[test]
    fn a_result_is_recorded_only_for_the_run_the_card_stands_for() {
        let (_dir, store) = store();
        let mut task = a_task("T-1", TaskStatus::InReview);
        task.thread_id = Some(ThreadId::new());
        store.create_task(&task, &MoveActor::Person).unwrap();
        let on = task.thread_id.clone().unwrap();
        let project = task.project_root.clone();
        let gate = TaskGate {
            position: 0,
            name: "test".into(),
            command: "run test".into(),
            result: GateResult::Fail,
            said: "exit 1".into(),
            output: "no".into(),
            at: tervin_core::now(),
        };
        let recorded = |run: &str| store.record_task_gate(&task.id, run, &gate).unwrap();
        store.begin_task_gates(&task.id, "one").unwrap();
        assert!(!recorded("another"));
        assert!(recorded("one"));
        let read = store.task_gates(&task.id).unwrap();
        assert_eq!(read.len(), 1);
        assert_eq!(
            (read[0].result, &*read[0].said),
            (GateResult::Fail, "exit 1")
        );
        assert_eq!(
            store.task_on_thread(&on).unwrap().map(|task| task.id),
            Some(task.id.clone())
        );

        let reviewed = store.task(&task.id).unwrap().unwrap();
        store
            .decide_verdict(
                &reviewed,
                None,
                Verdict::SendBack,
                Some("again"),
                true,
                tervin_core::now(),
                |_| Ok(()),
            )
            .unwrap();
        assert!(store.task_gates(&task.id).unwrap().is_empty());
        // The Thread is the same one, and the run that was going is about what it sent back.
        assert!(!recorded("one"));

        // So are the results of checks that are no longer the project's.
        store.begin_task_gates(&task.id, "two").unwrap();
        assert!(recorded("two"));
        store
            .save_project_gates(&project, &[], &[check("test")])
            .unwrap();
        assert!(store.task_gates(&task.id).unwrap().is_empty());
        assert!(!recorded("two"));

        // A launch that was let go and claimed again is other work too.
        store.begin_task_gates(&task.id, "three").unwrap();
        assert!(recorded("three"));
        store
            .release_task_launch(&task.id, &on, None, None)
            .unwrap();
        let free = store.task(&task.id).unwrap().unwrap();
        store
            .claim_task_launch(&free, &[], None, &ThreadId::new(), None)
            .unwrap();
        assert!(store.task_gates(&task.id).unwrap().is_empty());
    }

    #[test]
    fn a_board_written_before_the_factory_step_gains_its_tables_and_keeps_its_tasks() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("board.db");
        let store = Store::open(&path).unwrap();
        import(&store, "001-a", &[("T001", false, &[])]);
        {
            let conn = store.conn.lock();
            conn.execute_batch(
                "DROP TABLE speckit_tasks; DROP TABLE project_gates; DROP TABLE task_gates;
                 DROP TABLE task_gate_runs;",
            )
            .unwrap();
            conn.pragma_update(None, "user_version", 5).unwrap();
        }
        drop(store);
        let store = Store::open(&path).unwrap();
        assert_eq!(store.tasks(&TaskFilter::default()).unwrap().len(), 1);
        assert!(store.speckit_tasks("/p").unwrap().is_empty());
        assert!(store.project_gates("/p").unwrap().is_empty());
        assert_eq!(
            import(&store, "001-a", &[("T002", false, &[])])
                .created
                .len(),
            1
        );
    }

    #[test]
    fn a_criterion_that_cannot_be_written_leaves_no_card() {
        let store = Store::open_in_memory().unwrap();
        store
            .conn
            .lock()
            .execute_batch(
                "CREATE TRIGGER refuse BEFORE INSERT ON task_criteria WHEN NEW.text = 'boom' \
                 BEGIN SELECT RAISE(ABORT, 'refused'); END",
            )
            .unwrap();
        let criteria = ["fine", "boom"]
            .map(|text| NewCriterion {
                text: text.into(),
                test_name: None,
                spec_criterion: None,
            })
            .to_vec();
        let filed = store.file(&Filing {
            project_root: "/p",
            spec_id: None,
            plan_id: None,
            key_prefix: "P",
            actor: &MoveActor::Person,
            at: tervin_core::now(),
            cards: &[NewCard {
                criteria,
                ..a_card("A")
            }],
        });
        assert!(filed.is_err());
        assert!(store.tasks(&TaskFilter::default()).unwrap().is_empty());
    }

    /// A Spec row for a project, in the status given.
    fn a_spec(store: &Store, project_root: &str, slug: &str, status: SpecStatus) -> SpecId {
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: project_root.to_string(),
            slug: slug.to_string(),
            declared_id: None,
            title: slug.to_string(),
            status,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&spec).expect("a spec row");
        spec.id
    }

    #[test]
    fn a_plan_approved_twice_files_its_cards_once_and_hands_back_the_first_filings_cards() {
        // A double click is the case, and a retry after a failure that did commit is the
        // other one. Without an identity the second approval files the whole plan again
        // and the board holds two of everything.
        let (_dir, store) = store();
        let cards = [a_card("Mirror the table"), a_card("Write the drag")];
        let filing = |at| Filing {
            project_root: "/work/tervin",
            spec_id: None,
            plan_id: Some("thr_1@2026-09-14T09:00:00Z"),
            key_prefix: "TERV",
            actor: &MoveActor::Person,
            at,
            cards: &cards,
        };

        let first = store
            .file(&filing(tervin_core::now()))
            .expect("the plan is filed");
        assert!(!first.replayed);
        assert_eq!(first.tasks.len(), 2);

        let again = store
            .file(&filing(tervin_core::now()))
            .expect("the same plan again");
        assert!(
            again.replayed,
            "the second approval filed the plan instead of replaying it"
        );
        assert_eq!(
            again.tasks.iter().map(|t| &t.id).collect::<Vec<_>>(),
            first.tasks.iter().map(|t| &t.id).collect::<Vec<_>>(),
            "the replay handed back different cards"
        );
        assert_eq!(again.status, first.status);
        assert_eq!(
            store
                .tasks(&TaskFilter {
                    project_root: Some("/work/tervin".to_string()),
                    ..TaskFilter::default()
                })
                .expect("a listing")
                .len(),
            2,
            "the board holds two of everything"
        );

        // And a *different* plan with the same cards is a different plan: two proposals
        // that happen to say the same thing are two proposals.
        let other = store
            .file(&Filing {
                plan_id: Some("thr_1@2026-09-14T10:00:00Z"),
                ..filing(tervin_core::now())
            })
            .expect("another plan");
        assert!(!other.replayed);
        assert_eq!(other.tasks[0].key, "TERV-3");
    }

    /// The `specs` table exactly as version 3 held it, which both version-3 shapes share.
    const V3_SPECS: &str = r#"
        CREATE TABLE specs (
            id             TEXT PRIMARY KEY,
            project_root   TEXT NOT NULL DEFAULT '',
            slug           TEXT NOT NULL,
            declared_id    TEXT,
            title          TEXT NOT NULL,
            status         TEXT NOT NULL,
            repos          TEXT NOT NULL,
            execution_mode TEXT NOT NULL,
            skill_profile  TEXT,
            spec_hash      TEXT,
            created_at     TEXT NOT NULL,
            updated_at     TEXT NOT NULL,
            approved_at    TEXT
        );
        CREATE UNIQUE INDEX specs_project_slug ON specs(project_root, slug);
        INSERT INTO specs VALUES
            ('spec_old', '/work/tervin', 'work-model', NULL, 'The work model',
             'approved', '[]', 'single_agent', NULL, NULL,
             '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z');
    "#;

    #[test]
    fn a_board_stamped_three_by_the_build_with_no_plan_table_can_still_file_a_card() {
        // **The first of the two shapes that say 3**, built the way the commit that
        // introduced the number would have built it: `tasks` carries `project_root`,
        // nothing backfilled it from the Spec, there is no `plan_id` column and there is
        // no `plan_approvals` table at all.
        //
        // `migrate` returns early on a file already stamped current, so while this build
        // also said 3 such a file ran neither the revised step nor the `CREATE` batch:
        // the failure was not a missing backfill, it was every task creation failing for
        // ever.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("v3-first.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(V3_SPECS).expect("the version 3 specs");
            conn.execute_batch(
                r#"
                CREATE TABLE tasks (
                    id             TEXT PRIMARY KEY,
                    project_root   TEXT NOT NULL DEFAULT '',
                    spec_id        TEXT REFERENCES specs(id) ON DELETE SET NULL,
                    key            TEXT NOT NULL,
                    title          TEXT NOT NULL,
                    body           TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    role_id        TEXT,
                    execution_mode TEXT NOT NULL,
                    isolation      TEXT NOT NULL,
                    branch         TEXT,
                    worktree       TEXT,
                    port           INTEGER,
                    thread_id      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    archived_at    TEXT
                );
                CREATE UNIQUE INDEX tasks_project_key ON tasks(project_root, key);
                CREATE INDEX tasks_project ON tasks(project_root);
                INSERT INTO tasks VALUES
                    ('task_old', '', 'spec_old', 'T-1', 'Mirror the table', 'Both sides.',
                     'backlog', NULL, 'single_agent', 'worktree', NULL, NULL, NULL, NULL,
                     '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', NULL);
                "#,
            )
            .expect("the first version 3 tasks");
            conn.pragma_update(None, "user_version", 3)
                .expect("stamp 3");
        }

        let store = Store::open(&path).expect("bring it forward");

        // **A card can be filed at all**, which is the failure this step repairs: without
        // `plan_approvals` and `tasks.plan_id` every filing fails on a missing table and a
        // missing column.
        let cards = [a_card("Write the drag")];
        let filed = store
            .file(&Filing {
                project_root: "/work/tervin",
                spec_id: None,
                plan_id: Some("thr_1@09:00"),
                key_prefix: "TERV",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &cards,
            })
            .expect("a card can be filed");
        assert!(!filed.replayed);

        // And the plan is idempotent on this file too, which needs both of them.
        assert!(
            store
                .file(&Filing {
                    project_root: "/work/tervin",
                    spec_id: None,
                    plan_id: Some("thr_1@09:00"),
                    key_prefix: "TERV",
                    actor: &MoveActor::Person,
                    at: tervin_core::now(),
                    cards: &cards,
                })
                .expect("the same plan again")
                .replayed
        );

        // The backfill the first shape never ran.
        let owned = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("the rows");
        assert!(
            owned.iter().any(|task| task.key == "T-1"),
            "the Task whose Spec named its project was left unscoped: {owned:?}"
        );

        let conn = Connection::open(&path).expect("read it back");
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, SCHEMA_VERSION);
    }

    #[test]
    fn a_board_stamped_three_by_the_build_with_no_digest_keeps_what_its_plan_filed() {
        // **The second of the two shapes that say 3**: `tasks` has `plan_id`,
        // `plan_approvals` exists and has no `task_digest`, and a plan has already been
        // filed on it. The repair has to give that row a digest rather than leaving it
        // unable to answer "was this the same list", and it cannot invent one: the cards
        // the filing wrote carry the exact strings it was taken over.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("v3-second.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(V3_SPECS).expect("the version 3 specs");
            conn.execute_batch(
                r#"
                CREATE TABLE plan_approvals (
                    id           TEXT PRIMARY KEY,
                    project_root TEXT NOT NULL,
                    spec_id      TEXT REFERENCES specs(id) ON DELETE SET NULL,
                    status       TEXT NOT NULL,
                    approved_at  TEXT NOT NULL
                );
                INSERT INTO plan_approvals VALUES
                    ('thr_1@09:00', '/work/tervin', NULL, 'ready_for_agent',
                     '2026-09-01T00:00:00Z');

                CREATE TABLE tasks (
                    id             TEXT PRIMARY KEY,
                    project_root   TEXT NOT NULL DEFAULT '',
                    spec_id        TEXT REFERENCES specs(id) ON DELETE SET NULL,
                    key            TEXT NOT NULL,
                    title          TEXT NOT NULL,
                    body           TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    role_id        TEXT,
                    execution_mode TEXT NOT NULL,
                    isolation      TEXT NOT NULL,
                    branch         TEXT,
                    worktree       TEXT,
                    port           INTEGER,
                    thread_id      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    archived_at    TEXT,
                    plan_id        TEXT
                );
                CREATE UNIQUE INDEX tasks_project_key ON tasks(project_root, key);
                CREATE INDEX tasks_project ON tasks(project_root);
                CREATE INDEX tasks_plan ON tasks(project_root, plan_id);
                INSERT INTO tasks VALUES
                    ('task_a', '/work/tervin', NULL, 'TERV-1', 'Mirror the table',
                     'Both sides.', 'ready_for_agent', NULL, 'single_agent', 'worktree',
                     NULL, NULL, NULL, NULL, '2026-09-01T00:00:00Z',
                     '2026-09-01T00:00:00Z', NULL, 'thr_1@09:00');
                "#,
            )
            .expect("the second version 3 shape");
            conn.pragma_update(None, "user_version", 3)
                .expect("stamp 3");
        }

        let store = Store::open(&path).expect("bring it forward");

        // The same list replays, which is only possible because the digest was recomputed
        // from the card that filing wrote.
        let same = [NewCard {
            title: "Mirror the table".to_string(),
            body: "Both sides.".to_string(),
            role_id: None,
            execution_mode: None,
            isolation: Isolation::Worktree,
            criteria: Vec::new(),
        }];
        let replay = store
            .file(&Filing {
                project_root: "/work/tervin",
                spec_id: None,
                plan_id: Some("thr_1@09:00"),
                key_prefix: "TERV",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &same,
            })
            .expect("the same plan again");
        assert!(replay.replayed);
        assert_eq!(replay.tasks.len(), 1);
        assert_eq!(replay.tasks[0].key, "TERV-1");

        // And a different list under the same identity is refused rather than replayed,
        // which is the check the missing digest could not make.
        let different = [a_card("Mirror the table"), a_card("Write the drag")];
        let refused = store
            .file(&Filing {
                project_root: "/work/tervin",
                spec_id: None,
                plan_id: Some("thr_1@09:00"),
                key_prefix: "TERV",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &different,
            })
            .expect_err("a different list under one identity");
        assert!(refused.to_string().contains("different list"), "{refused}");
    }

    #[test]
    fn an_identity_presented_with_a_different_list_is_refused_rather_than_replayed() {
        // **A revised plan is a new plan**, and the identity has to be able to say so. A
        // key that has been used for one list must never quietly accept another: the
        // replay would hand back the original cards and the work somebody added would be
        // dropped without a word.
        let (_dir, store) = store();
        let under_one_identity = |cards: &[NewCard]| {
            store.file(&Filing {
                project_root: "/work/tervin",
                spec_id: None,
                plan_id: Some("thr_1@09:00"),
                key_prefix: "TERV",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards,
            })
        };

        let first = [a_card("Read the failing test"), a_card("Fix the rounding")];
        under_one_identity(&first).expect("the plan is filed");

        let revised = [
            a_card("Read the failing test"),
            a_card("Fix the rounding"),
            a_card("Re-run the suite"),
        ];
        let refused =
            under_one_identity(&revised).expect_err("a revised list under the original identity");
        assert!(refused.to_string().contains("different list"), "{refused}");

        // Nothing was filed, and the original cards are still the original cards.
        let board = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("a listing");
        assert_eq!(board.len(), 2, "the refused revision filed something");

        // A body that differs is a different list too, which a digest over a join of the
        // fields would have missed.
        let reworded = [
            NewCard {
                body: "with the tax case".to_string(),
                ..a_card("Read the failing test")
            },
            a_card("Fix the rounding"),
        ];
        assert!(under_one_identity(&reworded).is_err());
    }

    #[test]
    fn a_plan_filed_under_one_spec_is_not_replayed_under_another() {
        // The replay used to look the approval up by its identity and its project alone,
        // so the same proposal approved under a second Spec handed back the first Spec's
        // cards and the second got none. A replay that answers a question nobody asked is
        // worse than an error.
        let (_dir, store) = store();
        let a = a_spec(&store, "/work/tervin", "work-model", SpecStatus::Approved);
        let b = a_spec(&store, "/work/tervin", "the-board", SpecStatus::Approved);
        let cards = [a_card("Mirror the table")];
        let under = |spec: Option<&SpecId>| {
            store.file(&Filing {
                project_root: "/work/tervin",
                spec_id: spec,
                plan_id: Some("thr_1@09:00"),
                key_prefix: "TERV",
                actor: &MoveActor::Person,
                at: tervin_core::now(),
                cards: &cards,
            })
        };

        under(Some(&a)).expect("filed under A");

        let refused = under(Some(&b)).expect_err("the same proposal under B");
        assert!(
            refused.to_string().contains("already filed under"),
            "{refused}"
        );
        assert!(refused.to_string().contains(a.as_str()), "{refused}");

        // A Spec that is not there at all takes the same path rather than the replay's.
        assert!(under(Some(&SpecId::from_external("spec_gone"))).is_err());

        // And naming no Spec is not the same as naming the one it was filed under.
        assert!(under(None).is_err());

        // Nothing of B's exists, which is the half the refusal is for.
        let board = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("a listing");
        assert_eq!(board.len(), 1);
        assert_eq!(board[0].spec_id.as_ref(), Some(&a));
    }

    #[test]
    fn a_filing_that_fails_partway_leaves_the_board_exactly_as_it_was() {
        // Forced rather than waited for: a `plan_approvals` row is planted under the same
        // id and a *different* project, so the scoped replay lookup misses it and the
        // insert at the end of the filing hits the primary key. Every card has been
        // written by then, which is exactly the interleaving a retry after a partial
        // failure produces, and the assertion is that none of them survives.
        let (_dir, store) = store();
        store
            .conn
            .lock()
            .execute(
                "INSERT INTO plan_approvals (id, project_root, spec_id, status, approved_at)
                 VALUES (?1, ?2, NULL, ?3, ?4)",
                params![
                    "thr_1@2026-09-14T09:00:00Z",
                    "/somewhere/else",
                    TaskStatus::Backlog.as_str(),
                    "2026-09-14T09:00:00Z"
                ],
            )
            .expect("plant the clash");

        let cards = [a_card("Mirror the table"), a_card("Write the drag")];
        let refused = store.file(&Filing {
            project_root: "/work/tervin",
            spec_id: None,
            plan_id: Some("thr_1@2026-09-14T09:00:00Z"),
            key_prefix: "TERV",
            actor: &MoveActor::Person,
            at: tervin_core::now(),
            cards: &cards,
        });
        assert!(refused.is_err(), "the clashing filing was accepted");

        assert!(
            store
                .tasks(&TaskFilter {
                    project_root: Some("/work/tervin".to_string()),
                    ..TaskFilter::default()
                })
                .expect("a listing")
                .is_empty(),
            "the cards written before the failure survived it"
        );
        let transitions: i64 = store
            .conn
            .lock()
            .query_row("SELECT count(*) FROM task_transitions", [], |row| {
                row.get(0)
            })
            .expect("count the history");
        assert_eq!(
            transitions, 0,
            "a transition row outlived the card it names"
        );
    }

    #[test]
    fn the_status_a_card_is_filed_in_is_read_from_the_spec_at_the_moment_it_is_filed() {
        // **What this forces and what it does not.** `Filing` carries no status and no
        // Spec status, so a caller cannot hand over one it read earlier; this drives the
        // Spec through approval and revocation and asserts each filing answers from the
        // row as it stands. That closes the window that existed, which was a read in the
        // command layer and a write under a later lock.
        //
        // It does **not** force an interleaving between the read and the insert. Those are
        // now one `BEGIN IMMEDIATE` transaction on one connection, so an intra-process
        // interleaving is impossible rather than unlikely, and a cross-process one is
        // refused by WAL rather than committed. A test that spawned a thread and slept
        // would pass whether or not the interleaving happened, which is worse than saying
        // this plainly.
        let (_dir, store) = store();
        let spec = a_spec(&store, "/work/tervin", "work-model", SpecStatus::Clarifying);
        let cards = [a_card("Mirror the table")];
        let filing = || Filing {
            project_root: "/work/tervin",
            spec_id: Some(&spec),
            plan_id: None,
            key_prefix: "TERV",
            actor: &MoveActor::Person,
            at: tervin_core::now(),
            cards: &cards,
        };

        assert_eq!(
            store.file(&filing()).expect("filed").status,
            TaskStatus::Backlog
        );
        store
            .record_approval(&spec, "digest", tervin_core::now())
            .expect("approved");
        assert_eq!(
            store.file(&filing()).expect("filed").status,
            TaskStatus::ReadyForAgent
        );
        store
            .invalidate_approval(&spec, tervin_core::now())
            .expect("the approval comes off");
        assert_eq!(
            store.file(&filing()).expect("filed").status,
            TaskStatus::Backlog,
            "a card was filed ready for an agent under an approval that had been withdrawn"
        );
    }

    #[test]
    fn an_edit_writes_only_the_columns_it_names_and_never_the_ones_it_does_not() {
        // The interleaving, forced by taking the snapshot before the other write rather
        // than by racing for it: a caller reads the Task, something else archives it, and
        // the caller then edits the title. Writing the whole row back restores the card to
        // the board, which is what a review reproduced against the real `UPDATE`.
        let (_dir, store) = store();
        let task = a_task("TERV-1", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let snapshot = store.task(&task.id).expect("a read").expect("the task");

        let archived_at = tervin_core::now();
        store
            .archive_task(&task.id, archived_at)
            .expect("taken off the board");
        store
            .patch_task(
                &task.id,
                &TaskEdit {
                    body: Some("Expanded while it was being archived".to_string()),
                    ..TaskEdit::default()
                },
                tervin_core::now(),
            )
            .expect("a concurrent body edit");

        let after = store
            .patch_task(
                &task.id,
                &TaskEdit {
                    title: Some("Renamed".to_string()),
                    ..TaskEdit::default()
                },
                tervin_core::now(),
            )
            .expect("the title edit, made from the stale snapshot");

        assert_eq!(after.title, "Renamed");
        assert!(
            after.archived_at.is_some(),
            "a title edit put an archived card back on the board"
        );
        assert_eq!(
            after.body, "Expanded while it was being archived",
            "a title edit reverted somebody else's body edit"
        );
        // And what comes back is the row as it now stands rather than the snapshot the
        // caller started from, which is the other half of the same finding.
        assert_ne!(after.body, snapshot.body);
        assert_eq!(after.status, TaskStatus::Backlog, "an edit moved a card");

        // An edit that names nothing writes nothing, the timestamp included.
        let untouched = store
            .patch_task(&task.id, &TaskEdit::default(), tervin_core::now())
            .expect("a no-op edit");
        assert_eq!(untouched.updated_at, after.updated_at);
    }

    #[test]
    fn a_board_written_at_schema_two_keeps_its_tasks_and_gets_the_project_scoped_key() {
        // The third step against a database actually holding the shape it is for, in the
        // same spirit as the schema-1 test above and with the same caveat: the fixture is
        // written here rather than by the build that shipped schema 2.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("v2.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(
                r#"
                CREATE TABLE specs (
                    id             TEXT PRIMARY KEY,
                    project_root   TEXT NOT NULL DEFAULT '',
                    slug           TEXT NOT NULL,
                    declared_id    TEXT,
                    title          TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    repos          TEXT NOT NULL,
                    execution_mode TEXT NOT NULL,
                    skill_profile  TEXT,
                    spec_hash      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    approved_at    TEXT
                );
                CREATE UNIQUE INDEX specs_project_slug ON specs(project_root, slug);
                INSERT INTO specs VALUES
                    ('spec_old', '/work/tervin', 'work-model', NULL, 'The work model',
                     'approved', '[]', 'single_agent', NULL, NULL,
                     '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', NULL);

                CREATE TABLE tasks (
                    id             TEXT PRIMARY KEY,
                    spec_id        TEXT,
                    key            TEXT NOT NULL,
                    title          TEXT NOT NULL,
                    body           TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    role_id        TEXT,
                    execution_mode TEXT NOT NULL,
                    isolation      TEXT NOT NULL,
                    branch         TEXT,
                    worktree       TEXT,
                    port           INTEGER,
                    thread_id      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    archived_at    TEXT
                );
                CREATE UNIQUE INDEX tasks_key ON tasks(key);
                INSERT INTO tasks VALUES
                    ('task_old', NULL, 'T-1', 'Port allocation', 'Allocate a port.',
                     'in_progress', NULL, 'single_agent', 'worktree', NULL, NULL, NULL,
                     NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', NULL),
                    ('task_owned', 'spec_old', 'T-2', 'Mirror the table', 'Both sides.',
                     'backlog', NULL, 'single_agent', 'worktree', NULL, NULL, NULL,
                     NULL, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', NULL);
                "#,
            )
            .expect("the version 2 shape");
            conn.pragma_update(None, "user_version", 2)
                .expect("stamp 2");
        }

        let store = Store::open(&path).expect("bring it forward");

        // **The Task whose owner was known is on its owner's board.** Step 2 put a real
        // project root on every `specs` row, and this Task names one, so leaving it blank
        // would have hidden it from its own project's listings, counts and promotion while
        // the answer sat one join away.
        let owned = store
            .tasks(&TaskFilter {
                project_root: Some("/work/tervin".to_string()),
                ..TaskFilter::default()
            })
            .expect("the rows");
        assert_eq!(
            owned.iter().map(|t| t.key.as_str()).collect::<Vec<_>>(),
            ["T-2"],
            "a Task whose Spec named its project was left unscoped"
        );
        assert_eq!(
            owned[0].status,
            TaskStatus::Backlog,
            "the step moved a card"
        );

        // The Task with no Spec stays where it was, under the empty project root the
        // column defaults to, and is not adopted into whichever project opens the board
        // next: this build cannot know which one wrote it, and guessing is the sharing R16
        // exists to stop.
        let brought = store
            .tasks(&TaskFilter {
                project_root: Some(String::new()),
                ..TaskFilter::default()
            })
            .expect("the rows");
        assert_eq!(brought.len(), 1);
        assert_eq!(brought[0].key, "T-1");
        assert_eq!(
            brought[0].status,
            TaskStatus::InProgress,
            "the step moved somebody's card"
        );
        assert_eq!(brought[0].project_root, "");

        let conn = Connection::open(&path).expect("read it back");
        let indexes: Vec<String> = conn
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks' \
                 ORDER BY name",
            )
            .expect("a statement")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<std::result::Result<Vec<_>, _>>()
            .expect("names");
        assert!(
            indexes.contains(&"tasks_project_key".to_string()),
            "the new unique key was not created: {indexes:?}"
        );
        assert!(
            !indexes.contains(&"tasks_key".to_string()),
            "the old key-only unique index survived: {indexes:?}"
        );
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, SCHEMA_VERSION);
    }

    #[test]
    fn criteria_are_replaced_wholesale_and_go_with_the_task() {
        let (_dir, store) = store();
        let task = a_task("T-6", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let met = tervin_core::now();
        store
            .set_criteria(
                &task.id,
                &[
                    Criterion {
                        id: mint_id("crit"),
                        task_id: task.id.clone(),
                        text: "A port is allocated".to_string(),
                        test_name: Some("a_port_is_allocated".to_string()),
                        met_at: Some(met),
                        spec_criterion: None,
                    },
                    Criterion {
                        id: mint_id("crit"),
                        task_id: task.id.clone(),
                        text: "The port is released".to_string(),
                        test_name: None,
                        met_at: None,
                        spec_criterion: None,
                    },
                ],
            )
            .expect("two criteria");

        let read = store.criteria(&task.id).expect("a read");
        assert_eq!(read.len(), 2);
        assert_eq!(read.iter().filter(|c| c.met_at.is_some()).count(), 1);

        // Re-setting with one row leaves one row, because the Spec file is the
        // authority and a criterion deleted there is deleted.
        store
            .set_criteria(
                &task.id,
                &[Criterion {
                    id: mint_id("crit"),
                    task_id: task.id.clone(),
                    text: "A port is allocated".to_string(),
                    test_name: None,
                    met_at: None,
                    spec_criterion: None,
                }],
            )
            .expect("one criterion");
        assert_eq!(store.criteria(&task.id).expect("a read").len(), 1);

        store.delete_task(&task.id).expect("deleted");
        assert!(
            store.criteria(&task.id).expect("a read").is_empty(),
            "the cascade is on, so nothing is left pointing at a Task that is gone"
        );
    }

    #[test]
    fn a_gate_request_is_answered_once_and_carries_its_own_deadline_kind() {
        let (_dir, store) = store();
        let task = a_task("T-8", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let now = tervin_core::now();
        let hook = GateRequest {
            id: mint_id("gate"),
            kind: GateKind::Pr,
            task_id: Some(task.id.clone()),
            spec_id: None,
            thread_id: None,
            summary: "Approve and merge T-8".to_string(),
            deadline_kind: DeadlineKind::FailsOpen,
            requested_at: now,
            answered_at: None,
            answer: None,
        };
        let plan = GateRequest {
            id: mint_id("gate"),
            kind: GateKind::Plan,
            task_id: None,
            spec_id: None,
            thread_id: None,
            summary: "Approve the task list".to_string(),
            deadline_kind: DeadlineKind::NothingWaiting,
            requested_at: now,
            answered_at: None,
            answer: None,
        };
        store.request_gate(&hook).expect("a gate");
        store.request_gate(&plan).expect("a gate");

        let open = store.open_gates().expect("the inbox");
        assert_eq!(open.len(), 2);
        // The claim that matters: the two rows keep different deadline kinds, so the
        // inbox can say which without averaging them into one number.
        let kinds: Vec<DeadlineKind> = open.iter().map(|gate| gate.deadline_kind).collect();
        assert!(kinds.contains(&DeadlineKind::FailsOpen));
        assert!(kinds.contains(&DeadlineKind::NothingWaiting));
        assert!(open.iter().all(GateRequest::is_open));

        store
            .answer_gate(&hook.id, GateAnswer::from_verdict(Verdict::SendBack), now)
            .expect("answered");
        let answered = store.gate(&hook.id).expect("a read").expect("the gate");
        assert_eq!(answered.answer, Some(GateAnswer::SendBack));
        assert_eq!(
            answered.answer.and_then(GateAnswer::verdict),
            Some(Verdict::SendBack)
        );
        assert!(!answered.is_open());
        assert_eq!(store.open_gates().expect("the inbox").len(), 1);

        // A second answer is a different decision, not a correction of the first.
        let twice = store.answer_gate(&hook.id, GateAnswer::Approve, now);
        assert!(matches!(twice, Err(WorkError::Invalid(_))), "got {twice:?}");
        let unchanged = store.gate(&hook.id).expect("a read").expect("the gate");
        assert_eq!(unchanged.answer, Some(GateAnswer::SendBack));
    }

    #[test]
    fn a_board_file_before_the_pull_request_step_upgrades_and_its_verdicts_name_no_commit() {
        let (dir, store) = store();
        let task = a_task("T-PR", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let earlier = Connection::open(&path).expect("the board");
        earlier
            .execute_batch(
                "ALTER TABLE verdicts DROP COLUMN head; DROP TABLE pull_requests;
                 PRAGMA user_version = 5;",
            )
            .expect("the shape schema 5 wrote");
        earlier
            .execute(
                "INSERT INTO verdicts (id, task_id, verdict, actor_kind, actor_name, created_at)
                 VALUES ('vd_old', ?1, 'approve', 'person', '', ?2)",
                params![task.id.as_str(), rfc3339(&tervin_core::now())],
            )
            .expect("an approval from before the step");
        drop(earlier);

        let store = Store::open(&path).expect("the upgrade");
        assert_eq!(store.verdicts(&task.id).expect("a read")[0].head, None);
        assert_eq!(store.pull_request(&task.id).expect("a read"), None);
        for (state, number) in [
            (PullRequestState::Open, 12),
            (PullRequestState::Merged, 12),
            (PullRequestState::Closed, 13),
        ] {
            let seen = TaskPullRequest {
                number,
                url: format!("https://github.com/o/r/pull/{number}"),
                state,
            };
            store
                .note_pull_request(&task.id, Some(&seen))
                .expect("noted");
            assert_eq!(store.pull_request(&task.id).expect("a read"), Some(seen));
        }
        store.note_pull_request(&task.id, None).expect("noted");
        assert_eq!(store.pull_request(&task.id).expect("a read"), None);
    }

    #[test]
    fn a_board_file_before_the_spec_criterion_step_upgrades_with_every_criterion_unlinked() {
        let (dir, store) = store();
        let task = a_task("T-TRACE", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let earlier = Connection::open(&path).expect("the board");
        earlier
            .execute_batch(&format!(
                "ALTER TABLE task_criteria DROP COLUMN spec_criterion;
                 INSERT INTO task_criteria (id, task_id, text, test_name, met_at)
                 VALUES ('crit_old', '{}', 'It retries', NULL, NULL);
                 PRAGMA user_version = 12;",
                task.id.as_str(),
            ))
            .expect("the shape the step before wrote");
        drop(earlier);

        let store = Store::open(&path).expect("the upgrade");
        let read = store.criteria(&task.id).expect("a read");
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].text, "It retries");
        assert_eq!(read[0].spec_criterion, None);
    }

    #[test]
    fn a_criterion_saved_with_a_spec_criterion_reads_back_with_it() {
        let (_dir, store) = store();
        let task = a_task("T-LINK", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let criterion = Criterion {
            id: mint_id("crit"),
            task_id: task.id.clone(),
            text: "The row names the Task".into(),
            test_name: Some("ui/src/x.test.ts::name".into()),
            met_at: None,
            spec_criterion: Some("C1".into()),
        };
        store
            .set_criteria(&task.id, std::slice::from_ref(&criterion))
            .expect("saved");
        assert_eq!(store.criteria(&task.id).expect("a read"), [criterion]);
    }

    fn a_comment(task: &Task, line: u32, text: &str) -> LineComment {
        LineComment {
            id: mint_id("cmt"),
            task_id: task.id.clone(),
            path: "src/lib.rs".into(),
            side: crate::findings::Side::Old,
            line,
            patch: "@@ -1,2 +1,2 @@ fn parse()\n-let a = 1;\n+let a = 2;\n let b = 0;".into(),
            text: text.into(),
            created_at: tervin_core::now(),
        }
    }

    #[test]
    fn a_board_file_before_the_comments_step_upgrades_with_none() {
        let (dir, store) = store();
        let task = a_task("T-CMT", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let earlier = Connection::open(&path).expect("the board");
        earlier
            .execute_batch("DROP TABLE line_comments; PRAGMA user_version = 16;")
            .expect("the shape schema 16 wrote");
        drop(earlier);

        let store = Store::open(&path).expect("the upgrade");
        assert!(store.line_comments(&task.id).expect("a read").is_empty());
        let kept = a_comment(&task, 1, "Why?");
        store.save_line_comment(&kept).expect("kept");
        assert_eq!(store.line_comments(&task.id).expect("a read"), [kept]);
    }

    #[test]
    fn a_comment_reads_back_with_path_side_line_and_hunk_and_is_gone_once_deleted() {
        let (_dir, store) = store();
        let task = a_task("T-CMT", TaskStatus::InReview);
        let other = a_task("T-OTHER", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        store
            .create_task(&other, &MoveActor::Person)
            .expect("filed");
        let first = a_comment(&task, 1, "Why was this removed?");
        let second = a_comment(&task, 2, "And this?");
        store.save_line_comment(&first).expect("kept");
        store.save_line_comment(&second).expect("kept");
        assert_eq!(
            store.line_comments(&task.id).expect("a read"),
            [first.clone(), second.clone()]
        );
        assert!(store.line_comments(&other.id).expect("a read").is_empty());

        // Another Task's identity cannot reach this one's comment.
        assert!(!store
            .delete_line_comment(&other.id, &first.id)
            .expect("a delete"));
        assert!(store
            .delete_line_comment(&task.id, &first.id)
            .expect("a delete"));
        assert_eq!(store.line_comments(&task.id).expect("a read"), [second]);
    }

    #[test]
    fn a_deleted_task_takes_its_comments_with_it() {
        let (_dir, store) = store();
        let task = a_task("T-CMT", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        store
            .save_line_comment(&a_comment(&task, 1, "Why?"))
            .expect("kept");
        store.delete_task(&task.id).expect("deleted");
        let left: i64 = store
            .conn
            .lock()
            .query_row("SELECT count(*) FROM line_comments", [], |row| row.get(0))
            .expect("a count");
        assert_eq!(left, 0);
    }

    #[test]
    fn a_board_file_before_the_issues_step_upgrades_and_a_noted_issue_reads_back() {
        let (dir, store) = store();
        let task = a_task("T-ISSUE", TaskStatus::Ready);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let earlier = Connection::open(&path).expect("the board");
        earlier
            .execute_batch("DROP TABLE task_issues; PRAGMA user_version = 10;")
            .expect("the shape schema 10 wrote");
        drop(earlier);

        let store = Store::open(&path).expect("the upgrade");
        assert_eq!(store.issue(&task.id).expect("a read"), None);
        for closed in [false, true] {
            let seen = TaskIssue {
                number: 41,
                url: "https://github.com/o/r/issues/41".into(),
                closed,
            };
            store.note_issue(&task.id, &seen).expect("noted");
            assert_eq!(store.issue(&task.id).expect("a read"), Some(seen));
        }
    }

    #[test]
    fn a_merged_task_is_done_with_its_gate_answered_and_no_second_approval_counted() {
        let (_dir, store) = store();
        let (task, gate) = a_review_task(&store);
        store
            .record_verdict(&VerdictRecord {
                id: mint_id("vd"),
                task_id: task.id.clone(),
                verdict: Verdict::Approve,
                note: None,
                head: Some("a".repeat(40)),
                base: Some("main".into()),
                actor: MoveActor::Person,
                created_at: tervin_core::now(),
            })
            .expect("an approval of a commit");
        assert_eq!(
            store
                .task(&task.id)
                .expect("a read")
                .expect("the task")
                .status,
            TaskStatus::InReview,
            "approving a commit must not finish the Task"
        );
        let done = store
            .finish_merged(&task, tervin_core::now())
            .expect("merged");
        assert_eq!(done.status, TaskStatus::Done);
        assert!(!store
            .gate(&gate.id)
            .expect("a read")
            .expect("the gate")
            .is_open());
        let verdicts = store.verdicts(&task.id).expect("a read");
        assert_eq!(verdicts.len(), 1);
        assert_eq!(verdicts[0].head, Some("a".repeat(40)));
    }

    #[test]
    fn a_verdict_is_kept_with_its_note_and_its_actor() {
        let (_dir, store) = store();
        let task = a_task("T-9", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let now = tervin_core::now();
        store
            .record_verdict(&VerdictRecord {
                id: mint_id("vd"),
                task_id: task.id.clone(),
                verdict: Verdict::SendBack,
                note: Some("The migration needs a test against a real file".to_string()),
                head: None,
                base: None,
                actor: MoveActor::Person,
                created_at: now,
            })
            .expect("a verdict");

        let read = store.verdicts(&task.id).expect("a read");
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].verdict, Verdict::SendBack);
        assert_eq!(read[0].actor, MoveActor::Person);
        assert!(read[0]
            .note
            .as_deref()
            .is_some_and(|note| note.contains("real file")));

        // Decision 28's fallback, end to end through the table this crate owns: the
        // Thread is gone, so Send back lands the Task in `ready_for_agent`, which is one
        // of the two edges R3 adds.
        store
            .move_task(
                &task.id,
                TaskStatus::ReadyForAgent,
                &MoveActor::Verdict {
                    verdict: Verdict::SendBack,
                },
                Some("no live thread"),
                now,
            )
            .expect("the send-back fallback is a legal move");
        assert_eq!(
            store
                .task(&task.id)
                .expect("a read")
                .expect("the task")
                .status,
            TaskStatus::ReadyForAgent
        );
    }

    #[test]
    fn a_task_row_with_an_isolation_this_build_does_not_know_is_named_and_the_rest_of_the_board_opens(
    ) {
        let (dir, store) = store();
        let kept = a_task("T-1", TaskStatus::Backlog);
        let newer = a_task("T-2", TaskStatus::Backlog);
        store.create_task(&kept, &MoveActor::Person).expect("filed");
        store
            .create_task(&newer, &MoveActor::Person)
            .expect("filed");
        drop(store);

        // Stand in for a build with a tier this one has never heard of (spec 047's Pod).
        let path = dir.path().join("work.sqlite3");
        Connection::open(&path)
            .expect("the same file")
            .execute(
                "UPDATE tasks SET isolation = 'pod' WHERE id = ?1",
                params![newer.id.as_str()],
            )
            .expect("write a newer tier");

        let reopened = Store::open(&path).expect("the file is still at this version");
        let (tasks, unreadable) = reopened
            .tasks_naming_unreadable(&TaskFilter::default())
            .expect("the board opens");
        assert_eq!(
            tasks.iter().map(|t| &t.id).collect::<Vec<_>>(),
            vec![&kept.id]
        );
        match unreadable.as_slice() {
            [WorkError::Unreadable {
                table: "tasks",
                column: "isolation",
                id,
                value,
            }] => {
                assert_eq!(id, newer.id.as_str());
                assert_eq!(value, "pod");
            }
            other => panic!("the newer row should be named, got {other:?}"),
        }
        let stored: String = Connection::open(&path)
            .expect("read from outside")
            .query_row(
                "SELECT isolation FROM tasks WHERE id = ?1",
                params![newer.id.as_str()],
                |row| row.get(0),
            )
            .expect("the row");
        assert_eq!(stored, "pod", "the row was rewritten");
    }

    #[test]
    fn a_stored_status_this_build_cannot_read_is_reported_rather_than_defaulted() {
        let (dir, store) = store();
        let task = a_task("T-13", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        drop(store);

        // Stand in for a build that writes a status this one has never heard of.
        let path = dir.path().join("work.sqlite3");
        {
            let conn = Connection::open(&path).expect("the same file");
            conn.execute(
                "UPDATE tasks SET status = 'merged' WHERE id = ?1",
                params![task.id.as_str()],
            )
            .expect("write a future status");
        }

        let reopened = Store::open(&path).expect("the file is still at this version");
        match reopened.task(&task.id) {
            Err(WorkError::Unreadable {
                table,
                column,
                value,
                ..
            }) => {
                assert_eq!(table, "tasks");
                assert_eq!(column, "status");
                assert_eq!(value, "merged");
            }
            other => panic!("an unknown status should be reported, got {other:?}"),
        }
    }

    #[test]
    fn saving_a_spec_again_keeps_its_questions_and_its_tasks() {
        let (_dir, store) = store();
        let now = tervin_core::now();
        let spec = Spec {
            id: SpecId::new(),
            project_root: "/proj".to_string(),
            declared_id: None,
            slug: "ports".to_string(),
            title: "Ports".to_string(),
            status: SpecStatus::Clarifying,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&spec).expect("a spec");
        store
            .save_question(&SpecQuestion {
                id: mint_id("q"),
                spec_id: spec.id.clone(),
                text: "Which range?".to_string(),
                resolution: None,
                created_at: now,
                resolved_at: None,
                source: DecisionSource::TervinSpec,
                detail: None,
                task_id: None,
            })
            .expect("a question");
        let mut task = a_task("T-20", TaskStatus::Backlog);
        task.spec_id = Some(spec.id.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");

        // The save that does nothing. `spec_save` runs on every explicit Save, and most
        // of those change the file rather than this row.
        store.save_spec(&spec).expect("the identical spec again");

        assert_eq!(
            store.questions(&spec.id).expect("a read").len(),
            1,
            "a save that changed nothing destroyed the Spec's questions through the \
             cascade, which is what INSERT OR REPLACE does: it deletes and re-inserts"
        );
        assert_eq!(
            store
                .task(&task.id)
                .expect("a read")
                .expect("the task")
                .spec_id,
            Some(spec.id.clone()),
            "a save that changed nothing detached the Spec's Tasks through ON DELETE SET NULL"
        );

        // And the row itself is still updated in place, which is what the save is for.
        let mut renamed = spec.clone();
        renamed.title = "Port isolation".to_string();
        store.save_spec(&renamed).expect("a real edit");
        let read = store.spec(&spec.id).expect("a read").expect("the spec");
        assert_eq!(read.title, "Port isolation");
        assert_eq!(store.questions(&spec.id).expect("a read").len(), 1);
    }

    #[test]
    fn saving_a_role_again_keeps_it_assigned_to_every_task() {
        let (_dir, store) = store();
        let role = a_role("Implementer");
        store.save_role(&role).expect("a role");
        let mut task = a_task("T-21", TaskStatus::ReadyForAgent);
        task.role_id = Some(role.id.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");

        store.save_role(&role).expect("the identical role again");

        assert_eq!(
            store
                .task(&task.id)
                .expect("a read")
                .expect("the task")
                .role_id,
            Some(role.id.clone()),
            "saving a role unassigned it from every Task holding it, through \
             tasks.role_id ON DELETE SET NULL"
        );
    }

    #[test]
    fn a_name_another_role_holds_refuses_and_merges_nothing_under_one_id() {
        // **The mutation `saving_a_role_again_keeps_it_assigned_to_every_task` cannot
        // catch, and the one the unique key moving to (project_root, name) invites.**
        // That test saves the *same* Role twice, so it never collides on a name with a
        // different id, and it passes unchanged against an `ON CONFLICT(name) DO UPDATE`
        // added beside the `ON CONFLICT(id)` one — which does not delete, fires no
        // cascade, and so looks safer than `INSERT OR REPLACE` while quietly writing one
        // Role's fields over another's row and leaving two Roles under one id.
        //
        // **The create is the half that merges, and the rename is not.** With both upsert
        // clauses present, a rename still raises: the id conflict is matched first, the
        // update it performs then violates the name index, and the write fails. A *new*
        // Role whose name is taken has no id conflict to match, so the name clause is the
        // one that fires, the existing Role silently takes the new one's colour, glyph
        // and instructions, and the id the caller thinks it just created names nothing.
        // So the first half below is the load-bearing one, and it was written after a
        // rename-only version of this test passed against that exact mutation.
        //
        // Both halves assert the outcome rather than the SQL: a refusal, two rows still
        // there, neither wearing the other's values, and both Tasks still holding the
        // Role they were launched with.
        let (_dir, store) = store();
        let path = store.path().expect("a real file");

        let reviewer = Role {
            colour: "#9ece6a".to_string(),
            glyph: Some(RoleGlyph::Reviewer),
            instructions: "Read the diff.".to_string(),
            ..a_role("Reviewer")
        };
        let coder = Role {
            colour: "#7aa2f7".to_string(),
            glyph: Some(RoleGlyph::Coder),
            instructions: "Write the code.".to_string(),
            ..a_role("Coder")
        };
        store.save_role(&reviewer).expect("the first role");
        store.save_role(&coder).expect("the second role");

        let mut reviewed = a_task("T-30", TaskStatus::InReview);
        reviewed.role_id = Some(reviewer.id.clone());
        store
            .create_task(&reviewed, &MoveActor::Person)
            .expect("filed");
        let mut written = a_task("T-31", TaskStatus::InProgress);
        written.role_id = Some(coder.id.clone());
        store
            .create_task(&written, &MoveActor::Person)
            .expect("filed");

        // A Role nobody has saved before, under a name somebody has.
        let newcomer = Role {
            colour: "#e0af68".to_string(),
            glyph: Some(RoleGlyph::Planner),
            instructions: "Decide what to build.".to_string(),
            ..a_role("Reviewer")
        };
        let refused = store
            .save_role(&newcomer)
            .expect_err("a name another role in this project holds")
            .to_string();
        assert!(
            refused.contains("already called \"Reviewer\""),
            "the refusal should name the role and the collision: {refused}"
        );
        assert!(
            store.role("/proj", &newcomer.id).expect("a read").is_none(),
            "a refused create left a row behind"
        );

        // Then the same collision from the other side: an existing Role renamed onto it.
        let renamed = Role {
            name: "Reviewer".to_string(),
            ..coder.clone()
        };
        store
            .save_role(&renamed)
            .expect_err("a rename onto a name this project holds");

        // Two Roles, each still its own, and neither wearing another's values. This is
        // what a merge fails: the Reviewer row would carry the newcomer's colour, glyph
        // and instructions, or the coder's.
        let listed = store.roles("/proj").expect("the project's roles");
        assert_eq!(listed.len(), 2, "a role was merged away: {listed:?}");
        let read_reviewer = store
            .role("/proj", &reviewer.id)
            .expect("a read")
            .expect("the reviewer");
        assert_eq!(
            read_reviewer, reviewer,
            "the reviewer took another role's fields"
        );
        let read_coder = store
            .role("/proj", &coder.id)
            .expect("a read")
            .expect("the coder");
        assert_eq!(read_coder, coder, "the refused rename was written anyway");

        // And no refusal cost a Task its Role, which is what `INSERT OR REPLACE` did.
        for (task, role) in [(&reviewed, &reviewer), (&written, &coder)] {
            assert_eq!(
                store
                    .task(&task.id)
                    .expect("a read")
                    .expect("the task")
                    .role_id,
                Some(role.id.clone()),
                "{} lost its Role to a refused save",
                task.key
            );
        }

        // Read back from the file rather than from this connection, so what is asserted
        // is what was committed.
        drop(store);
        let reopened = Store::open(&path).expect("the same board again");
        assert_eq!(reopened.roles("/proj").expect("the roles").len(), 2);
        assert_eq!(
            reopened
                .role("/proj", &coder.id)
                .expect("a read")
                .expect("the coder")
                .name,
            "Coder"
        );
    }

    #[test]
    fn an_edit_keeps_the_creation_time_and_every_column_it_did_not_change() {
        // Two defects in one upsert. `created_at = excluded.created_at` meant any caller
        // that rebuilt a Role with a fresh timestamp moved the creation time forward with
        // nothing left that remembered the real one; and a caller carrying four fields
        // emptied `handoff_rules` and `subagent_policy`, which are NOT NULL and so came
        // back as an empty list and an empty string rather than as a refusal.
        let (_dir, store) = store();
        let path = store.path().expect("a real file");
        let created = Timestamp::parse_rfc3339("2026-01-02T03:04:05Z").expect("a timestamp");
        let role = Role {
            created_at: created,
            updated_at: created,
            handoff_rules: vec!["to Reviewer when tests pass".to_string()],
            subagent_policy: "one at a time".to_string(),
            ..a_role("Implementer")
        };
        store.save_role(&role).expect("a role");

        let later = tervin_core::now();
        let edited = Role {
            name: "Builder".to_string(),
            // What a caller that rebuilds the row from a form supplies: now, for both.
            created_at: later,
            updated_at: later,
            ..role.clone()
        };
        store.save_role(&edited).expect("the edit");

        drop(store);
        let reopened = Store::open(&path).expect("the same board again");
        let read = reopened
            .role("/proj", &role.id)
            .expect("a read")
            .expect("the role");
        assert_eq!(read.name, "Builder", "the edit did not take");
        assert_eq!(
            read.created_at, created,
            "the update rewrote the time the Role was created"
        );
        assert_eq!(read.updated_at, later, "the update did not move updated_at");
        assert_eq!(read.handoff_rules, role.handoff_rules);
        assert_eq!(read.subagent_policy, role.subagent_policy);
        assert_eq!(read.glyph, role.glyph);
        assert_eq!(read.colour, role.colour);
        assert_eq!(read.default_mode, role.default_mode);
        assert_eq!(read.instructions, role.instructions);
    }

    #[test]
    fn two_projects_may_each_hold_a_role_of_the_same_name() {
        // Ruling R11 at the level it is stored. The old key was the name alone, so one
        // project defining a `Reviewer` reserved the word on every board on the machine.
        let (_dir, store) = store();
        let path = store.path().expect("a real file");
        let here = a_role_in("/a", "Reviewer");
        let there = Role {
            colour: "#f7768e".to_string(),
            ..a_role_in("/b", "Reviewer")
        };
        store
            .save_role(&here)
            .expect("the first project's reviewer");
        store
            .save_role(&there)
            .expect("the second project's reviewer");

        drop(store);
        let reopened = Store::open(&path).expect("the same board again");
        let a = reopened.roles("/a").expect("the roles");
        let b = reopened.roles("/b").expect("the roles");
        assert_eq!(a.len(), 1);
        assert_eq!(b.len(), 1);
        assert_eq!(a[0].id, here.id);
        assert_eq!(b[0].id, there.id);
        assert_eq!(a[0].colour, "#7aa2f7");
        assert_eq!(b[0].colour, "#f7768e");
        // And one project cannot reach the other's by id, which is what makes a launch
        // record a Role this project's own list actually showed.
        assert!(reopened.role("/a", &there.id).expect("a read").is_none());
    }

    #[test]
    fn deleting_a_role_unassigns_it_and_answers_with_the_count_it_will_cost() {
        // R13: the schema already decided this, `tasks.role_id ... ON DELETE SET NULL`
        // with `foreign_keys` ON, so the delete does not refuse. What it owes instead is
        // the number, split, because an archived Task keeps its Role and is off the
        // board: one total would name cards the person cannot find.
        let (_dir, store) = store();
        let path = store.path().expect("a real file");
        let role = a_role("Implementer");
        store.save_role(&role).expect("a role");
        // A Role nothing holds counts zero rather than nothing: `sum` over no rows is
        // NULL, and a NULL arriving as a count would be a read error on the ordinary case.
        assert_eq!(
            store.tasks_using_role(&role.id).expect("the count"),
            RoleUsage::default()
        );

        let mut live = a_task("T-40", TaskStatus::InProgress);
        live.role_id = Some(role.id.clone());
        live.branch = Some("tervin/T-40".to_string());
        store.create_task(&live, &MoveActor::Person).expect("filed");
        let mut archived = a_task("T-41", TaskStatus::Done);
        archived.role_id = Some(role.id.clone());
        archived.archived_at = Some(tervin_core::now());
        store
            .create_task(&archived, &MoveActor::Person)
            .expect("filed");
        let mut unrelated = a_task("T-42", TaskStatus::Backlog);
        unrelated.role_id = None;
        store
            .create_task(&unrelated, &MoveActor::Person)
            .expect("filed");

        // The question the interface asks before it offers the delete.
        assert_eq!(
            store.tasks_using_role(&role.id).expect("the count"),
            RoleUsage {
                live: 1,
                archived: 1
            }
        );

        let did = store
            .delete_role("/proj", &role.id)
            .expect("the delete the schema asks for");
        assert_eq!(
            did,
            RoleUsage {
                live: 1,
                archived: 1
            },
            "the delete reported something other than what it did"
        );

        drop(store);
        let reopened = Store::open(&path).expect("the same board again");
        assert!(reopened.roles("/proj").expect("the roles").is_empty());
        // The Tasks lost the Role and nothing else: SET NULL and not CASCADE.
        let read_live = reopened
            .task(&live.id)
            .expect("a read")
            .expect("the live task");
        assert_eq!(read_live.role_id, None);
        assert_eq!(read_live.branch, Some("tervin/T-40".to_string()));
        assert_eq!(read_live.status, TaskStatus::InProgress);
        assert_eq!(
            reopened
                .task(&archived.id)
                .expect("a read")
                .expect("the archived task")
                .role_id,
            None
        );
        assert_eq!(
            reopened.transitions(&live.id).expect("history").len(),
            1,
            "the delete rewrote a Task's history"
        );
    }

    #[test]
    fn a_role_another_project_holds_is_not_this_projects_to_delete() {
        let (_dir, store) = store();
        let theirs = a_role_in("/b", "Reviewer");
        store.save_role(&theirs).expect("their role");

        let refused = store
            .delete_role("/a", &theirs.id)
            .expect_err("another project's role");
        assert!(
            matches!(&refused, WorkError::NotFound { kind, .. } if *kind == "role"),
            "{refused:?}"
        );
        assert_eq!(store.roles("/b").expect("their roles").len(), 1);
    }

    #[test]
    fn a_board_written_at_schema_four_keeps_its_roles_and_gets_the_project_scoped_key() {
        // The real fifth step, run against a database actually holding the shape it is
        // for. The fixture is written here rather than by the build that shipped schema
        // 4, which is the same weakness the schema-1 fixture above states rather than
        // glosses.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("v4.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(V3_SPECS).expect("the specs");
            conn.execute_batch(
                r#"
                CREATE TABLE roles (
                    id              TEXT PRIMARY KEY,
                    name            TEXT NOT NULL,
                    colour          TEXT NOT NULL,
                    default_mode    TEXT NOT NULL,
                    instructions    TEXT NOT NULL,
                    handoff_rules   TEXT NOT NULL,
                    subagent_policy TEXT NOT NULL,
                    created_at      TEXT NOT NULL,
                    updated_at      TEXT NOT NULL
                );
                CREATE UNIQUE INDEX roles_name ON roles(name);
                INSERT INTO roles VALUES
                    ('role_old', 'Reviewer', '#9ece6a', 'single_agent', 'Read the diff.',
                     '["to Coder"]', 'none', '2026-09-01T00:00:00Z',
                     '2026-09-02T00:00:00Z');

                CREATE TABLE tasks (
                    id             TEXT PRIMARY KEY,
                    project_root   TEXT NOT NULL DEFAULT '',
                    spec_id        TEXT REFERENCES specs(id) ON DELETE SET NULL,
                    key            TEXT NOT NULL,
                    title          TEXT NOT NULL,
                    body           TEXT NOT NULL,
                    status         TEXT NOT NULL,
                    role_id        TEXT REFERENCES roles(id) ON DELETE SET NULL,
                    execution_mode TEXT NOT NULL,
                    isolation      TEXT NOT NULL,
                    branch         TEXT,
                    worktree       TEXT,
                    port           INTEGER,
                    thread_id      TEXT,
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL,
                    archived_at    TEXT,
                    plan_id        TEXT
                );
                CREATE UNIQUE INDEX tasks_project_key ON tasks(project_root, key);
                INSERT INTO tasks VALUES
                    ('task_a', '/work/tervin', NULL, 'TERV-1', 'Mirror the table',
                     'Both sides.', 'in_review', 'role_old', 'single_agent', 'worktree',
                     NULL, NULL, NULL, NULL, '2026-09-01T00:00:00Z',
                     '2026-09-01T00:00:00Z', NULL, NULL);
                "#,
            )
            .expect("the version 4 shape");
            conn.pragma_update(None, "user_version", 4)
                .expect("stamp 4");
        }

        let store = Store::open(&path).expect("bring it forward");

        // **What a Role written before this becomes.** The empty project root, because
        // nothing on the row says which project it was for and the Tasks holding it are
        // not an answer — one Role can be held from two projects and from none. And no
        // glyph, because it chose none: not `custom`, which is a shape somebody picks.
        let brought = store.roles("/work/tervin").expect("the rows");
        assert_eq!(brought.len(), 1);
        assert_eq!(brought[0].project_root, "");
        assert_eq!(brought[0].glyph, None);
        assert_eq!(brought[0].name, "Reviewer");
        assert_eq!(brought[0].instructions, "Read the diff.");
        assert_eq!(brought[0].handoff_rules, vec!["to Coder".to_string()]);

        // Reachable from every project rather than stranded behind the empty root, which
        // is the whole difference from a Spec: a Spec row is rebuilt from its file and a
        // Role is the only copy of what somebody typed.
        assert_eq!(store.roles("/somewhere/else").expect("the rows").len(), 1);

        // And its Task still holds it: the step altered the table and never replaced it.
        assert_eq!(
            store
                .task(&TaskId::from_external("task_a".to_string()))
                .expect("a read")
                .expect("the task")
                .role_id
                .map(|id| id.as_str().to_string()),
            Some("role_old".to_string())
        );

        // Saving it under a real root is the way out, and it then belongs to one project.
        let bound = Role {
            project_root: "/work/tervin".to_string(),
            glyph: Some(RoleGlyph::Reviewer),
            ..brought[0].clone()
        };
        store.save_role(&bound).expect("bind it to this project");
        assert_eq!(
            store.roles("/somewhere/else").expect("the rows").len(),
            0,
            "a bound Role is still being offered to every other project"
        );
        assert_eq!(store.roles("/work/tervin").expect("the rows").len(), 1);

        // The key moved with it: the name-only index is gone, so two projects may now
        // each have a Reviewer, which is the whole of what the step is for.
        let conn = Connection::open(&path).expect("read it back");
        let indexes: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'roles' ORDER BY name")
            .expect("a statement")
            .query_map([], |row| row.get(0))
            .expect("rows")
            .collect::<std::result::Result<Vec<_>, _>>()
            .expect("names");
        assert!(
            indexes.contains(&"roles_project_name".to_string()),
            "the new unique key was not created: {indexes:?}"
        );
        assert!(
            !indexes.contains(&"roles_name".to_string()),
            "the old name-only unique key survived: {indexes:?}"
        );
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, SCHEMA_VERSION);
    }

    // ------------------------------------------------- spec 012: a Role's tools

    /// Three of the six kinds, `read` among them, as a Role somebody narrowed would hold.
    fn three_kinds() -> std::collections::BTreeSet<ToolKind> {
        [ToolKind::Read, ToolKind::Shell, ToolKind::Web]
            .into_iter()
            .collect()
    }

    /// A board file in the shape an earlier build left at stamp 5: every table, and a
    /// `roles` with no `tools`, holding the Roles given.
    fn a_file_before_the_tools_step(roles: &[Role]) -> (TempDir, std::path::PathBuf) {
        let (dir, store) = store();
        for role in roles {
            store.save_role(role).expect("a role row");
        }
        drop(store);
        let path = dir.path().join("work.sqlite3");
        Connection::open(&path)
            .expect("the board")
            .execute_batch(
                "ALTER TABLE roles DROP COLUMN tools;
                 ALTER TABLE roles DROP COLUMN permission;
                 PRAGMA user_version = 5;",
            )
            .expect("the shape an earlier build wrote");
        (dir, path)
    }

    #[test]
    fn a_board_file_before_the_tools_step_upgrades_and_every_role_keeps_all_six_kinds() {
        // No launch may narrow on upgrade: a Role somebody saved before tools existed
        // permitted every kind, so it holds every kind until somebody narrows it.
        let reviewer = a_role("Reviewer");
        let coder = a_role("Coder");
        let (_dir, path) = a_file_before_the_tools_step(&[reviewer.clone(), coder.clone()]);
        let store = Store::open(&path).expect("the file an earlier build stamped");

        for role in store.roles("/proj").expect("the roles") {
            assert_eq!(
                role.tools,
                ToolKind::ALL.into_iter().collect(),
                "{} came back narrower than it was saved",
                role.name
            );
        }

        // A Role nobody touched still holds all six beside the one narrowed.
        store
            .save_role(&Role {
                tools: three_kinds(),
                ..reviewer.clone()
            })
            .expect("a narrowed save on the older file");
        let read = |id: &RoleId| store.role("/proj", id).expect("a read").expect("the role");
        assert_eq!(read(&reviewer.id).tools, three_kinds());
        assert_eq!(read(&coder.id).tools, ToolKind::ALL.into_iter().collect());
        let stamp: i64 = Connection::open(&path)
            .expect("the board")
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("the stamp");
        assert_eq!(stamp, SCHEMA_VERSION, "the open left the old stamp");
    }

    #[test]
    fn a_board_file_before_permission_levels_upgrades_and_every_role_is_held_as_the_rules_say() {
        // No launch may be held differently because the app was updated (#100).
        let coder = a_role("Coder");
        let (_dir, path) = a_file_before_the_tools_step(std::slice::from_ref(&coder));
        let store = Store::open(&path).expect("the file an earlier build stamped");
        let read = || store.role("/proj", &coder.id).expect("a read").expect("it");
        assert_eq!(read().permission, PermissionLevel::AsRules);

        store
            .save_role(&Role {
                permission: PermissionLevel::Plan,
                ..coder.clone()
            })
            .expect("a stricter save");
        assert_eq!(read().permission, PermissionLevel::Plan);
    }

    #[test]
    fn a_board_file_before_token_limits_upgrades_with_every_limit_off() {
        let (dir, store) = store();
        let task = a_task("TERV-1", TaskStatus::Ready);
        store
            .create_task(&task, &MoveActor::Person)
            .expect("a task");
        let filed = task.id;
        drop(store);
        let path = dir.path().join("work.sqlite3");
        Connection::open(&path)
            .expect("the board")
            .execute_batch(
                "ALTER TABLE tasks DROP COLUMN token_limit;
                 ALTER TABLE tasks DROP COLUMN tokens_used;
                 PRAGMA user_version = 7;",
            )
            .expect("the shape the step before wrote");

        let store = Store::open(&path).expect("the upgrade");
        let used = || store.token_use(&filed).expect("a read");
        assert_eq!(used(), Some(TokenUse::default()));

        store.set_token_limit(&filed, Some(100)).expect("a limit");
        store.add_tokens(&filed, 30).expect("a report");
        store.add_tokens(&filed, 12).expect("another");
        let held = TokenUse {
            limit: Some(100),
            used: Some(42),
        };
        assert_eq!(used(), Some(held));
        store.set_token_limit(&filed, None).expect("off");
        assert_eq!(used().and_then(|u| u.limit), None);
    }

    #[test]
    fn a_token_limit_on_a_task_that_is_gone_is_refused_and_its_tokens_are_not() {
        let (_dir, store) = store();
        let gone = TaskId::from_external("task_gone");
        assert!(matches!(
            store.set_token_limit(&gone, Some(1)),
            Err(WorkError::TaskNotFound(_))
        ));
        store.add_tokens(&gone, 1).expect("an agent outliving it");
        assert_eq!(store.token_use(&gone).expect("a read"), None);
    }

    #[test]
    fn a_permission_word_this_build_does_not_know_is_reported_and_never_read_as_a_looser_level() {
        let (dir, store) = store();
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        Connection::open(dir.path().join("work.sqlite3"))
            .expect("the board")
            .execute("UPDATE roles SET permission = 'reads'", [])
            .expect("a word no build writes");
        assert!(matches!(
            store.role("/proj", &role.id),
            Err(WorkError::Unreadable {
                table: "roles",
                column: "permission",
                ..
            })
        ));
    }

    #[test]
    fn a_role_keeps_the_skills_it_names_across_a_reopen() {
        // Spec 038, part A: in the order the person chose them.
        let dir = tempfile::tempdir().expect("a directory");
        let path = dir.path().join("work.sqlite3");
        let role = Role {
            skills: vec!["review".to_string(), "pdf".to_string()],
            ..a_role("Reviewer")
        };
        Store::open(&path)
            .expect("a fresh board")
            .save_role(&role)
            .expect("saved");
        let reopened = Store::open(&path).expect("the same board again");
        assert_eq!(
            reopened
                .role("/proj", &role.id)
                .expect("a read")
                .expect("the role")
                .skills,
            ["review", "pdf"]
        );
    }

    #[test]
    fn a_board_file_before_the_skills_column_reads_every_role_as_naming_none() {
        // Step 10 on a file stamped 9: the column arrives empty for every Role there.
        let dir = tempfile::tempdir().expect("a directory");
        let path = dir.path().join("work.sqlite3");
        let role = a_role("Coder");
        Store::open(&path)
            .expect("a fresh board")
            .save_role(&role)
            .expect("saved");
        {
            let conn = Connection::open(&path).expect("the board");
            conn.execute_batch("ALTER TABLE roles DROP COLUMN skills;")
                .expect("back to the schema-9 shape");
            conn.pragma_update(None, "user_version", 9)
                .expect("stamped 9");
        }
        let store = Store::open(&path).expect("brought forward");
        let read = store
            .role("/proj", &role.id)
            .expect("a read")
            .expect("the role");
        assert!(read.skills.is_empty(), "{:?}", read.skills);
        assert_eq!(read.tools, role.tools);
    }

    #[test]
    fn a_role_edit_that_left_skills_alone_keeps_another_windows_save_of_them() {
        // #292's merge reaches the new field: an editor that opened the Role before another
        // window named a skill, and changed only the colour, keeps the skill.
        let (_dir, store) = store();
        let opened = a_role("Reviewer");
        store.save_role(&opened).expect("saved");
        let named = Role {
            skills: vec!["pdf".to_string()],
            ..opened.clone()
        };
        store
            .save_role_over(&named, &opened)
            .expect("the other window");
        let recoloured = Role {
            colour: "#ff0000".to_string(),
            ..opened.clone()
        };
        let merged = store
            .save_role_over(&recoloured, &opened)
            .expect("this window");
        assert_eq!(merged.skills, ["pdf"]);
        assert_eq!(merged.colour, "#ff0000");
        let both = Role {
            skills: vec!["review".to_string()],
            ..opened.clone()
        };
        assert!(matches!(
            store.save_role_over(&both, &opened),
            Err(WorkError::RoleChanged)
        ));
    }

    #[test]
    fn a_role_saved_with_three_kinds_reads_back_with_those_three() {
        let (_dir, store) = store();
        let role = Role {
            tools: three_kinds(),
            ..a_role("Reviewer")
        };
        store.save_role(&role).expect("a narrowed role");
        assert_eq!(
            store
                .role("/proj", &role.id)
                .expect("a read")
                .expect("the role")
                .tools,
            three_kinds()
        );
        assert_eq!(
            store.roles("/proj").expect("the roles")[0].tools,
            three_kinds()
        );
    }

    #[test]
    fn a_tool_word_outside_the_six_is_reported_and_never_dropped_or_read_as_another_kind() {
        // No build at this stamp writes "browser". Dropping it would narrow the set without
        // a word, and reading it as any of the six would widen it; the row is reported.
        let (dir, store) = store();
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        Connection::open(dir.path().join("work.sqlite3"))
            .expect("the board")
            .execute(
                r#"UPDATE roles SET tools = '["read","browser"]' WHERE id = ?1"#,
                params![role.id.as_str()],
            )
            .expect("a word no build at this stamp writes");

        for refused in [
            store.roles("/proj").map(|_| ()),
            store.role("/proj", &role.id).map(|_| ()),
        ] {
            match refused {
                Err(WorkError::Unreadable {
                    table: "roles",
                    column: "tools",
                    id,
                    value,
                }) => {
                    assert_eq!(id, role.id.as_str());
                    assert_eq!(value, "browser");
                }
                other => panic!("an unknown tool word was not reported: {other:?}"),
            }
        }
    }

    #[test]
    fn the_tool_words_are_the_vocabulary_of_the_tools_step() {
        // The six words are the tools step's. A seventh kind is a new board schema step, so
        // an older build meets it only in a file stamped above its own and refuses the file
        // rather than misreading a Role (plan.md A1, item 2).
        assert_eq!(
            serde_json::to_string(&ToolKind::ALL).expect("the words"),
            ROLE_TOOLS_DEFAULT,
            "ToolKind's words moved. A new tool word takes a board schema step of its own: \
             add the step, and change ROLE_TOOLS_DEFAULT and the batch's default with it."
        );
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        drop(Store::open(&path).expect("a fresh board"));
        let declared: String = Connection::open(&path)
            .expect("the board")
            .query_row(
                "SELECT dflt_value FROM pragma_table_info('roles') WHERE name = 'tools'",
                [],
                |row| row.get(0),
            )
            .expect("the tools column on a fresh board");
        assert_eq!(declared, format!("'{ROLE_TOOLS_DEFAULT}'"));
    }

    #[test]
    fn subagent_policy_is_kept_verbatim_through_the_step_and_a_save() {
        // `tools` decides subagents now; the policy is somebody's words, kept as written,
        // surrounding whitespace and all. The editor trims before it sends; the host does not.
        let policy = "  one, for search only\n".to_string();
        let role = Role {
            subagent_policy: policy.clone(),
            ..a_role("Coder")
        };
        let (_dir, path) = a_file_before_the_tools_step(std::slice::from_ref(&role));
        let store = Store::open(&path).expect("the file an earlier build stamped");
        let read = || {
            store
                .role("/proj", &role.id)
                .expect("a read")
                .expect("the role")
        };
        assert_eq!(
            read().subagent_policy,
            policy,
            "the step changed the policy"
        );

        store
            .save_role(&Role {
                tools: three_kinds(),
                ..read()
            })
            .expect("a save that narrows the tools");
        assert_eq!(
            read().subagent_policy,
            policy,
            "the save changed the policy"
        );
        assert_eq!(read().tools, three_kinds());
    }

    /// A second connection to `path` that takes the next schema step, as a later build
    /// would, and leaves `role` holding a word this build cannot read.
    fn a_later_build_steps(path: &Path, role: &RoleId) -> (Connection, i64) {
        let later = Connection::open(path).expect("the later build's connection");
        let next = later
            .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
            .expect("the stamp")
            + 1;
        later
            .execute_batch(&format!(
                "BEGIN IMMEDIATE;
                 UPDATE roles SET tools = '[\"read\",\"browser\"]' WHERE id = '{}';
                 PRAGMA user_version = {next};
                 COMMIT;",
                role.as_str()
            ))
            .expect("the later build's step");
        (later, next)
    }

    #[test]
    fn an_open_handle_refuses_role_reads_and_writes_once_a_later_build_has_stamped_the_file() {
        // A window keeps its board handle, and the stamp was read when it opened. A later
        // build migrates the shared file under it and saves a word this build cannot read;
        // every Role read and write from the old handle is refused in its own transaction.
        let (dir, store) = store();
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        let (later, next) = a_later_build_steps(&dir.path().join("work.sqlite3"), &role.id);

        let refused = |what: &str, answer: Result<()>| match answer {
            Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, next, "{what}"),
            other => panic!("{what} was not refused: {other:?}"),
        };
        refused("role", store.role("/proj", &role.id).map(|_| ()));
        refused("roles", store.roles("/proj").map(|_| ()));
        refused(
            "save_role",
            store.save_role(&Role {
                tools: three_kinds(),
                ..role.clone()
            }),
        );
        refused(
            "delete_role",
            store.delete_role("/proj", &role.id).map(|_| ()),
        );

        let stored: String = later
            .query_row(
                "SELECT tools FROM roles WHERE id = ?1",
                params![role.id.as_str()],
                |row| row.get(0),
            )
            .expect("the row as the later build left it");
        assert_eq!(stored, r#"["read","browser"]"#);
    }

    #[test]
    fn a_role_save_waits_for_a_migration_holding_the_lock_and_then_refuses() {
        // The write's stamp read is under the write lock: a migration that holds the lock
        // while it changes the stamp is waited for, and the save then reads the new stamp
        // and writes nothing.
        let (dir, store) = store();
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        let later = Connection::open(dir.path().join("work.sqlite3")).expect("the later build");
        later
            .execute_batch(&format!(
                "BEGIN IMMEDIATE; PRAGMA user_version = {};",
                SCHEMA_VERSION + 1
            ))
            .expect("the migration holds the write lock");

        std::thread::scope(|scope| {
            let save = scope.spawn(|| {
                store.save_role(&Role {
                    tools: three_kinds(),
                    ..role.clone()
                })
            });
            // Long enough for the save to have finished had it not waited, and far short
            // of the five-second busy timeout `configure` sets.
            std::thread::sleep(std::time::Duration::from_millis(400));
            assert!(
                !save.is_finished(),
                "the save did not wait for the migration"
            );
            later
                .execute_batch("COMMIT;")
                .expect("the migration commits");
            match save.join().expect("the save's thread") {
                Err(WorkError::FutureSchema { found, .. }) => {
                    assert_eq!(found, SCHEMA_VERSION + 1)
                }
                other => panic!("the save was not refused: {other:?}"),
            }
        });
        let stored: String = later
            .query_row(
                "SELECT tools FROM roles WHERE id = ?1",
                params![role.id.as_str()],
                |row| row.get(0),
            )
            .expect("the row");
        assert_eq!(stored, ROLE_TOOLS_DEFAULT, "the refused save wrote");
    }

    #[test]
    fn a_failing_fifth_step_leaves_a_board_at_four_with_neither_column_nor_stamp() {
        // The claim the batch, the steps and the stamp being one transaction makes,
        // asserted against this migration rather than against a simulated one: a step
        // that adds a column and then fails must leave the column behind with the
        // version it was going to be stamped with. Half of it is the damage: a file
        // holding `project_root` at user_version 4 would be offered step 5 again, and
        // `ALTER TABLE ... ADD COLUMN project_root` fails on a table that has it.
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("doomed.sqlite3");
        {
            let conn = Connection::open(&path).expect("a database");
            conn.execute_batch(
                r#"
                CREATE TABLE roles (
                    id              TEXT PRIMARY KEY,
                    name            TEXT NOT NULL,
                    colour          TEXT NOT NULL,
                    default_mode    TEXT NOT NULL,
                    instructions    TEXT NOT NULL,
                    handoff_rules   TEXT NOT NULL,
                    subagent_policy TEXT NOT NULL,
                    created_at      TEXT NOT NULL,
                    updated_at      TEXT NOT NULL
                );
                CREATE UNIQUE INDEX roles_name ON roles(name);
                "#,
            )
            .expect("the version 4 roles");
            conn.pragma_update(None, "user_version", 4)
                .expect("stamp 4");
        }

        let doomed: &[(i64, Upgrade)] = &[(
            5,
            Upgrade::Sql(
                "ALTER TABLE roles ADD COLUMN project_root TEXT NOT NULL DEFAULT '';
                 SELECT this_is_not_a_column;",
            ),
        )];
        let mut conn = Connection::open(&path).expect("open it again");
        Store::configure(&conn, Some(&path)).expect("the pragmas");
        Store::migrate(&mut conn, Some(&path), doomed).expect_err("the step is nonsense");
        drop(conn);

        let conn = Connection::open(&path).expect("read it back");
        let version: i64 = conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(version, 4, "a failed step was stamped as if it had run");
        let added: i64 = conn
            .query_row(
                "SELECT count(*) FROM pragma_table_info('roles') WHERE name = 'project_root'",
                [],
                |row| row.get(0),
            )
            .expect("ask for the column");
        assert_eq!(
            added, 0,
            "the column survived the step that failed after adding it"
        );
    }

    #[test]
    fn a_glyph_this_build_cannot_read_is_reported_rather_than_drawn_as_nothing() {
        // The five are closed in Rust rather than by a CHECK, so the thing that has to
        // hold is the read: a word a later build wrote is not "this Role has no tile",
        // and collapsing the two would make a row from the future indistinguishable from
        // one written before the column.
        let (_dir, store) = store();
        let role = a_role("Implementer");
        store.save_role(&role).expect("a role");
        store
            .conn
            .lock()
            .execute(
                "UPDATE roles SET glyph = 'archivist' WHERE id = ?1",
                params![role.id.as_str()],
            )
            .expect("a word from a later build");

        match store.role("/proj", &role.id) {
            Err(WorkError::Unreadable {
                table,
                column,
                value,
                ..
            }) => {
                assert_eq!(table, "roles");
                assert_eq!(column, "glyph");
                assert_eq!(value, "archivist");
            }
            other => panic!("an unknown glyph should be reported, got {other:?}"),
        }
    }

    #[test]
    fn a_second_spec_cannot_take_a_slug_that_is_already_in_use() {
        let (_dir, store) = store();
        let now = tervin_core::now();
        let first = Spec {
            id: SpecId::new(),
            project_root: "/proj".to_string(),
            declared_id: None,
            slug: "board".to_string(),
            title: "Board".to_string(),
            status: SpecStatus::Draft,
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            spec_hash: None,
            created_at: now,
            updated_at: now,
            approved_at: None,
        };
        store.save_spec(&first).expect("a spec");
        store
            .save_question(&SpecQuestion {
                id: mint_id("q"),
                spec_id: first.id.clone(),
                text: "Three columns?".to_string(),
                resolution: None,
                created_at: now,
                resolved_at: None,
                source: DecisionSource::TervinSpec,
                detail: None,
                task_id: None,
            })
            .expect("a question");

        let mut impostor = first.clone();
        impostor.id = SpecId::new();
        impostor.title = "A different Spec claiming the same file".to_string();

        // Refused rather than allowed. The unique index has always said so; what made it
        // advisory was INSERT OR REPLACE, which resolves a conflict on *any* uniqueness
        // constraint by deleting the row it collided with, cascades and all.
        let refused = store.save_spec(&impostor);
        assert!(
            matches!(refused, Err(WorkError::Invalid(_))),
            "a second Spec took a slug already in use, got {refused:?}"
        );
        assert_eq!(
            store
                .spec(&first.id)
                .expect("a read")
                .expect("the first spec")
                .title,
            "Board",
            "the Spec that already held the slug was replaced by the one that collided with it"
        );
        assert_eq!(store.questions(&first.id).expect("a read").len(), 1);
    }

    #[test]
    fn a_retried_gate_request_cannot_erase_an_answer_already_given() {
        let (_dir, store) = store();
        let now = tervin_core::now();
        let task = a_task("T-22", TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let request = GateRequest {
            id: mint_id("gate"),
            kind: GateKind::Spec,
            task_id: Some(task.id.clone()),
            spec_id: None,
            thread_id: None,
            summary: "Approve the spec".to_string(),
            deadline_kind: DeadlineKind::NothingWaiting,
            requested_at: now,
            answered_at: None,
            answer: None,
        };
        store.request_gate(&request).expect("a gate");
        store
            .answer_gate(&request.id, GateAnswer::Declined, now)
            .expect("a person declined it");

        // The retry. Whatever it is, it must not be a route to a different answer.
        let retried = store.request_gate(&request);
        assert!(
            matches!(retried, Err(WorkError::Invalid(_))),
            "creating a gate request whose id already exists should be refused, got {retried:?}"
        );

        let after = store.gate(&request.id).expect("a read").expect("the gate");
        assert_eq!(
            after.answer,
            Some(GateAnswer::Declined),
            "a retried creation replaced a recorded human decision with nothing"
        );
        assert!(!after.is_open(), "the retry reopened an answered request");
        assert!(
            store.open_gates().expect("the inbox").is_empty(),
            "an answered request came back into the inbox"
        );

        let contradiction = store.answer_gate(&request.id, GateAnswer::Approve, now);
        assert!(
            matches!(contradiction, Err(WorkError::Invalid(_))),
            "a second, contradictory answer was accepted, got {contradiction:?}"
        );
        assert_eq!(
            store
                .gate(&request.id)
                .expect("a read")
                .expect("the gate")
                .answer,
            Some(GateAnswer::Declined)
        );
    }

    #[test]
    fn a_failed_migration_leaves_no_tables_behind_to_be_stamped_current_later() {
        // The state this asserts is unreachable is the one that makes
        // `version_to_upgrade_from` safe: a file holding every table at `user_version` 0.
        // At schema 1 such a file was harmless, because its shape *was* version 1. **That
        // stopped being true in phase 3's fix round**, which added ruling R16's step: the
        // batch's IF NOT EXISTS would add nothing, the step would be skipped because
        // `from` already reads current, and the file would be stamped 2 holding a
        // version-1 shape, with no `project_root` column and nothing that would ever
        // offer it the step again.
        //
        // So the batch, the steps and the stamp are one transaction, and a step that
        // fails takes the tables with it. A failing step stands in for the process dying
        // partway through, which is the same interruption with a shorter test.
        //
        // **What this does not cover**, and the honest statement of it: a file that holds
        // the tables at `user_version` 0 by some route outside this crate is still
        // stamped current without being adopted. Nothing here defends against that, on
        // purpose: `block-engine`'s adoption branch handles that state, and the ruling for
        // this crate was to make the state unreachable instead. This test is the evidence
        // for "unreachable", not for "handled".
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        let mut conn = Connection::open(&path).expect("a database");
        Store::configure(&conn, Some(&path)).expect("configured");

        // A step above the current version, so a fresh file is behind it: `from` is
        // `SCHEMA_VERSION` for a file at 0, and a step numbered at or below that has
        // already been applied by definition. It was written as a literal `2` and
        // silently stopped running the day `SCHEMA_VERSION` became 2.
        let doomed: &[(i64, Upgrade)] = &[(SCHEMA_VERSION + 1, Upgrade::Sql("THIS IS NOT SQL;"))];
        let failed = Store::migrate(&mut conn, Some(&path), doomed);
        assert!(
            failed.is_err(),
            "a step of nonsense should fail the migration"
        );
        drop(conn);

        let after = Connection::open(&path).expect("read the file back");
        let tables: i64 = after
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
                [],
                |row| row.get(0),
            )
            .expect("count the tables");
        let version: i64 = after
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version");
        assert_eq!(
            (tables, version),
            (0, 0),
            "the tables and the stamp did not arrive together: this file now holds a \
             schema at user_version 0, which is the state a later version stamps current \
             without ever running the step that earns it"
        );
    }

    // ------------------------------------------------------ insights (spec 011)
    //
    // `verdict_counts` and `gate_waits`, against `review-gate.md`'s classification: every
    // selected row in exactly one count, a value that does not parse counted rather than
    // dropped, and nothing read as now.

    /// Thirty days ending at a fixed now, the window every insights test reads.
    fn window() -> (Timestamp, Timestamp) {
        let now = Timestamp::parse_rfc3339("2026-11-16T12:00:00Z").expect("a fixed now");
        (now - SignedDuration::from_hours(24 * 30), now)
    }

    /// A Task on `project`'s board, through the store's own writer.
    fn filed_in(store: &Store, project: &str, key: &str) -> Task {
        let task = a_task_in(project, key, TaskStatus::InReview);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        task
    }

    /// A verdict at a time the test chooses, through the store's own writer.
    fn verdict_at(store: &Store, task: &Task, verdict: Verdict, at: Timestamp) -> String {
        let id = mint_id("vd");
        store
            .record_verdict(&VerdictRecord {
                id: id.clone(),
                task_id: task.id.clone(),
                verdict,
                note: Some("a reason".to_string()),
                head: None,
                base: None,
                actor: MoveActor::Person,
                created_at: at,
            })
            .expect("a verdict");
        id
    }

    /// A gate on a Task, a Spec, both or neither, requested and answered when the test says.
    fn gate_at(
        store: &Store,
        task: Option<&Task>,
        spec: Option<&SpecId>,
        requested: Timestamp,
        answered: Option<Timestamp>,
    ) -> String {
        let gate = GateRequest {
            id: mint_id("gate"),
            kind: if task.is_some() {
                GateKind::Pr
            } else {
                GateKind::Spec
            },
            task_id: task.map(|task| task.id.clone()),
            spec_id: spec.cloned(),
            thread_id: None,
            summary: "Review the port allocation".to_string(),
            deadline_kind: DeadlineKind::NothingWaiting,
            requested_at: requested,
            answered_at: answered,
            answer: answered.map(|_| GateAnswer::Approved),
        };
        store.request_gate(&gate).expect("a gate");
        gate.id
    }

    /// Write a value no writer produces, on the same connection the reads use.
    fn overwrite(store: &Store, table: &str, column: &str, id: &str, value: &str) {
        store
            .conn
            .lock()
            .execute(
                &format!("UPDATE {table} SET {column} = ?2 WHERE id = ?1"),
                params![id, value],
            )
            .expect("a value no writer produces");
    }

    fn ms(n: i64) -> SignedDuration {
        SignedDuration::from_millis(n)
    }

    #[test]
    fn counts_each_outcome_of_this_project_in_the_window() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-1");
        for (verdict, n) in [
            (Verdict::Approve, 16),
            (Verdict::SendBack, 7),
            (Verdict::Reject, 2),
        ] {
            for hour in 0..n {
                verdict_at(
                    &store,
                    &task,
                    verdict,
                    since + SignedDuration::from_hours(hour + 1),
                );
            }
        }
        assert_eq!(
            store.verdict_counts("/proj", since, now).expect("counted"),
            VerdictCounts {
                approve: 16,
                send_back: 7,
                reject: 2,
                unreadable: 0,
                unscoped: 0
            }
        );
    }

    #[test]
    fn a_task_sent_back_then_approved_is_two_decisions() {
        let (_dir, store) = store();
        let task = a_task("T-TWICE", TaskStatus::InProgress);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let at = tervin_core::now();
        for verdict in [Verdict::SendBack, Verdict::Approve] {
            store
                .move_task(&task.id, TaskStatus::InReview, &MoveActor::Person, None, at)
                .expect("into review");
            let current = store.task(&task.id).expect("read").expect("the task");
            store
                .decide_verdict(&current, None, verdict, Some("a reason"), true, at, |_| {
                    Ok(())
                })
                .expect("a verdict");
        }
        let counts = store
            .verdict_counts("/proj", at - SignedDuration::from_hours(24), at + ms(1))
            .expect("counted");
        assert_eq!((counts.send_back, counts.approve, counts.reject), (1, 1, 0));
        let waits = store
            .gate_waits("/proj", at - SignedDuration::from_hours(24), at + ms(1))
            .expect("counted");
        assert_eq!(
            (waits.requests, waits.answered),
            (2, 2),
            "each entry into review is its own gate, answered by its own verdict"
        );
    }

    #[test]
    fn a_verdict_at_since_is_counted_and_one_at_now_is_not() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-EDGE");
        verdict_at(&store, &task, Verdict::Approve, since);
        verdict_at(&store, &task, Verdict::Reject, now);
        verdict_at(&store, &task, Verdict::SendBack, since - ms(1));
        let counts = store.verdict_counts("/proj", since, now).expect("counted");
        assert_eq!((counts.approve, counts.reject, counts.send_back), (1, 0, 0));
    }

    #[test]
    fn another_projects_verdicts_are_not_counted_and_a_task_with_no_project_is_unscoped() {
        let (_dir, store) = store();
        let (since, now) = window();
        let mine = filed_in(&store, "/proj", "T-MINE");
        let theirs = filed_in(&store, "/other", "T-THEIRS");
        let nobodys = filed_in(&store, "", "T-NOBODY");
        let inside = since + SignedDuration::from_hours(24);
        verdict_at(&store, &mine, Verdict::Approve, inside);
        verdict_at(&store, &theirs, Verdict::Approve, inside);
        verdict_at(&store, &nobodys, Verdict::Approve, inside);
        // At any time: a row with no project cannot be placed in a window's project either.
        verdict_at(
            &store,
            &nobodys,
            Verdict::Reject,
            since - SignedDuration::from_hours(24 * 400),
        );
        assert_eq!(
            store.verdict_counts("/proj", since, now).expect("counted"),
            VerdictCounts {
                approve: 1,
                unscoped: 2,
                ..VerdictCounts::default()
            }
        );
    }

    #[test]
    fn a_verdict_whose_time_or_word_does_not_parse_is_unreadable_and_in_no_outcome() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-ODD");
        let inside = since + SignedDuration::from_hours(24);
        let untimed = verdict_at(&store, &task, Verdict::Approve, inside);
        let unworded = verdict_at(&store, &task, Verdict::Approve, inside);
        // A gate's answer word, which is not a verdict.
        let misworded = verdict_at(&store, &task, Verdict::Approve, inside);
        overwrite(&store, "verdicts", "created_at", &untimed, "yesterday");
        overwrite(&store, "verdicts", "verdict", &unworded, "escalate");
        overwrite(&store, "verdicts", "verdict", &misworded, "approved");
        assert_eq!(
            store.verdict_counts("/proj", since, now).expect("counted"),
            VerdictCounts {
                unreadable: 3,
                ..VerdictCounts::default()
            }
        );
    }

    #[test]
    fn a_deleted_tasks_verdicts_are_gone_and_an_archived_tasks_are_counted() {
        let (_dir, store) = store();
        let (since, now) = window();
        let deleted = filed_in(&store, "/proj", "T-GONE");
        let archived = filed_in(&store, "/proj", "T-KEPT");
        let inside = since + SignedDuration::from_hours(24);
        verdict_at(&store, &deleted, Verdict::Reject, inside);
        verdict_at(&store, &archived, Verdict::Approve, inside);
        store.delete_task(&deleted.id).expect("deleted");
        store.archive_task(&archived.id, inside).expect("archived");
        let counts = store.verdict_counts("/proj", since, now).expect("counted");
        assert_eq!((counts.approve, counts.reject), (1, 0));
    }

    #[test]
    fn the_gate_median_is_over_answered_gates_and_the_open_one_is_counted() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-WAIT");
        let asked = since + SignedDuration::from_hours(24);
        for wait in [60_000, 120_000, 202_000, 240_000] {
            gate_at(&store, Some(&task), None, asked, Some(asked + ms(wait)));
        }
        gate_at(&store, Some(&task), None, asked, None);
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted"),
            GateWaits {
                requests: 5,
                answered: 4,
                open: 1,
                negative: 0,
                // 2m and 3m 22s are the middle two, and their mean is 2m 41s.
                median_ms: Some(161_000),
                unreadable: 0,
                unscoped: 0
            }
        );
    }

    #[test]
    fn an_even_count_takes_the_mean_of_the_middle_two_rounded_half_up() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-HALF");
        let asked = since + SignedDuration::from_hours(24);
        gate_at(&store, Some(&task), None, asked, Some(asked + ms(1_000)));
        gate_at(&store, Some(&task), None, asked, Some(asked + ms(1_001)));
        let waits = store.gate_waits("/proj", since, now).expect("counted");
        assert_eq!(waits.median_ms, Some(1_001));
    }

    #[test]
    fn a_task_gate_is_scoped_by_its_task_even_when_its_spec_is_another_projects() {
        let (_dir, store) = store();
        let (since, now) = window();
        let elsewhere = a_spec(&store, "/other", "elsewhere", SpecStatus::Approved);
        let task = filed_in(&store, "/proj", "T-SCOPE");
        gate_at(&store, Some(&task), Some(&elsewhere), since + ms(1), None);
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted").open,
            1
        );
        assert_eq!(
            store
                .gate_waits("/other", since, now)
                .expect("counted")
                .requests,
            0
        );
    }

    #[test]
    fn a_spec_gate_with_no_task_is_scoped_by_its_spec_and_counted_once() {
        let (_dir, store) = store();
        let (since, now) = window();
        let spec = a_spec(&store, "/proj", "design", SpecStatus::Approved);
        // Two Tasks under the Spec, so a join that fanned out would count the gate twice.
        for key in ["T-A", "T-B"] {
            let mut task = a_task_in("/proj", key, TaskStatus::InReview);
            task.spec_id = Some(spec.clone());
            store.create_task(&task, &MoveActor::Person).expect("filed");
        }
        gate_at(&store, None, Some(&spec), since + ms(1), None);
        assert_eq!(
            store
                .gate_waits("/proj", since, now)
                .expect("counted")
                .requests,
            1
        );
        assert_eq!(
            store
                .gate_waits("/other", since, now)
                .expect("counted")
                .requests,
            0
        );
    }

    #[test]
    fn a_gate_with_neither_task_nor_spec_is_unscoped() {
        let (_dir, store) = store();
        let (since, now) = window();
        gate_at(&store, None, None, since + ms(1), None);
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted"),
            GateWaits {
                unscoped: 1,
                ..GateWaits::default()
            }
        );
    }

    #[test]
    fn a_gate_whose_task_records_no_project_is_unscoped_though_its_spec_is_this_projects() {
        // Round 2 of the review: a Task's own empty root is its record, and the Spec does
        // not stand in for it.
        let (_dir, store) = store();
        let (since, now) = window();
        let spec = a_spec(&store, "/proj", "design", SpecStatus::Approved);
        let mut task = a_task_in("", "T-OLD", TaskStatus::InReview);
        task.spec_id = Some(spec.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        gate_at(&store, Some(&task), Some(&spec), since + ms(1), None);
        let waits = store.gate_waits("/proj", since, now).expect("counted");
        assert_eq!((waits.unscoped, waits.requests), (1, 0));
    }

    #[test]
    fn an_answer_before_its_request_is_negative_and_in_no_median() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-BACK");
        let asked = since + SignedDuration::from_hours(24);
        gate_at(&store, Some(&task), None, asked, Some(asked - ms(1_000)));
        // Under a millisecond before: negative, and not rounded to a zero-length wait.
        gate_at(
            &store,
            Some(&task),
            None,
            asked,
            Some(asked - SignedDuration::from_micros(500)),
        );
        gate_at(&store, Some(&task), None, asked, Some(asked + ms(2_000)));
        let waits = store.gate_waits("/proj", since, now).expect("counted");
        assert_eq!(
            (
                waits.requests,
                waits.answered,
                waits.negative,
                waits.median_ms
            ),
            (3, 1, 2, Some(2_000))
        );
    }

    #[test]
    fn a_zero_length_wait_is_answered_and_in_the_median() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-ZERO");
        let asked = since + ms(1);
        gate_at(&store, Some(&task), None, asked, Some(asked));
        let waits = store.gate_waits("/proj", since, now).expect("counted");
        assert_eq!(
            (waits.answered, waits.negative, waits.median_ms),
            (1, 0, Some(0))
        );
    }

    #[test]
    fn an_answer_at_or_after_now_leaves_the_gate_open() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-LATE");
        gate_at(&store, Some(&task), None, now - ms(5), Some(now));
        gate_at(
            &store,
            Some(&task),
            None,
            now - ms(5),
            Some(now + SignedDuration::from_hours(1)),
        );
        let waits = store.gate_waits("/proj", since, now).expect("counted");
        assert_eq!(
            (waits.requests, waits.open, waits.answered, waits.median_ms),
            (2, 2, 0, None),
            "with no gate answered before now there is no median at all"
        );
    }

    #[test]
    fn a_gate_requested_at_since_is_counted_and_one_requested_at_now_is_not() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-BOUND");
        gate_at(&store, Some(&task), None, since, None);
        gate_at(&store, Some(&task), None, now, None);
        assert_eq!(
            store
                .gate_waits("/proj", since, now)
                .expect("counted")
                .requests,
            1
        );
    }

    #[test]
    fn a_gate_requested_before_since_is_not_counted_though_answered_inside() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-BEFORE");
        gate_at(
            &store,
            Some(&task),
            None,
            since - SignedDuration::from_hours(1),
            Some(since + SignedDuration::from_hours(1)),
        );
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted"),
            GateWaits::default()
        );
    }

    #[test]
    fn a_time_that_does_not_parse_is_unreadable_and_never_read_as_now() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-UNTIMED");
        let inside = since + SignedDuration::from_hours(24);
        let unasked = gate_at(&store, Some(&task), None, inside, None);
        let unanswered = gate_at(&store, Some(&task), None, inside, Some(inside + ms(10)));
        overwrite(&store, "gate_requests", "requested_at", &unasked, "soon");
        // Read as now, this answer would leave the gate open; it is counted as unreadable.
        overwrite(&store, "gate_requests", "answered_at", &unanswered, "later");
        let untimed = verdict_at(&store, &task, Verdict::Approve, inside);
        overwrite(&store, "verdicts", "created_at", &untimed, "");
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted"),
            GateWaits {
                unreadable: 2,
                ..GateWaits::default()
            }
        );
        assert_eq!(
            store.verdict_counts("/proj", since, now).expect("counted"),
            VerdictCounts {
                unreadable: 1,
                ..VerdictCounts::default()
            }
        );
    }

    #[test]
    fn a_scoped_row_outside_the_window_with_an_unreadable_field_is_unreadable() {
        // Round 2 of the review: a value is read before the window is applied, so a row
        // whose time cannot be placed is counted even when another of its times is old.
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-OLD-ODD");
        let long_ago = since - SignedDuration::from_hours(24 * 90);
        let gate = gate_at(&store, Some(&task), None, long_ago, Some(long_ago + ms(1)));
        overwrite(&store, "gate_requests", "answered_at", &gate, "garbage");
        let verdict = verdict_at(&store, &task, Verdict::Approve, long_ago);
        overwrite(&store, "verdicts", "verdict", &verdict, "escalate");
        assert_eq!(
            store
                .gate_waits("/proj", since, now)
                .expect("counted")
                .unreadable,
            1
        );
        assert_eq!(
            store
                .verdict_counts("/proj", since, now)
                .expect("counted")
                .unreadable,
            1
        );
    }

    // ------------------------------------------- cycle time and the verdict list (011 T005, T006)

    /// A move at a time the test chooses. Written by SQL because `move_task` stamps its own
    /// legality and this read is about the times, not the moves.
    fn moved_at(store: &Store, task: &Task, to: &str, at: &str) {
        store
            .conn
            .lock()
            .execute(
                "INSERT INTO task_transitions (id, task_id, from_status, to_status, actor_kind, actor_name, at)
                 VALUES (?1, ?2, NULL, ?3, 'person', '', ?4)",
                params![mint_id("tr"), task.id.as_str(), to, at],
            )
            .expect("a move");
    }

    fn hours_after(since: Timestamp, hours: i64) -> String {
        rfc3339(&(since + SignedDuration::from_hours(hours)))
    }

    #[test]
    fn a_tasks_time_is_its_first_start_to_its_first_finish_and_a_send_back_does_not_restart_it() {
        let (_dir, store) = store();
        let (since, now) = window();
        for (key, start, done) in [("T-1", 1, 3), ("T-2", 10, 13), ("T-3", 20, 25)] {
            let task = filed_in(&store, "/proj", key);
            moved_at(&store, &task, "in_progress", &hours_after(since, start));
            moved_at(&store, &task, "in_review", &hours_after(since, start + 1));
            if key == "T-3" {
                // Sent back and started again: the clock runs on from the first start.
                moved_at(&store, &task, "in_progress", &hours_after(since, start + 2));
            }
            moved_at(&store, &task, "done", &hours_after(since, done));
            // Reopened and done again later: the first finish is the one that counts.
            moved_at(&store, &task, "in_progress", &hours_after(since, done + 1));
            moved_at(&store, &task, "done", &hours_after(since, done + 50));
        }
        assert_eq!(
            store.cycle_times("/proj", since, now).expect("read"),
            CycleTimes {
                done: 3,
                median_ms: Some(3 * 3_600_000),
                ..CycleTimes::default()
            }
        );
    }

    #[test]
    fn a_task_first_done_outside_the_window_or_not_done_is_not_counted() {
        let (_dir, store) = store();
        let (since, now) = window();
        let before = filed_in(&store, "/proj", "T-OLD");
        moved_at(&store, &before, "in_progress", &hours_after(since, -5));
        moved_at(&store, &before, "done", &hours_after(since, -1));
        moved_at(&store, &before, "done", &hours_after(since, 2));
        let open = filed_in(&store, "/proj", "T-OPEN");
        moved_at(&store, &open, "in_progress", &hours_after(since, 1));
        let at_now = filed_in(&store, "/proj", "T-NOW");
        moved_at(&store, &at_now, "in_progress", &hours_after(since, 1));
        moved_at(&store, &at_now, "done", &rfc3339(&now));
        let other = filed_in(&store, "/other", "T-ELSEWHERE");
        moved_at(&store, &other, "in_progress", &hours_after(since, 1));
        moved_at(&store, &other, "done", &hours_after(since, 2));
        assert_eq!(
            store.cycle_times("/proj", since, now).expect("read"),
            CycleTimes::default()
        );
    }

    #[test]
    fn a_task_done_without_a_start_before_it_is_unstarted_and_in_no_median() {
        let (_dir, store) = store();
        let (since, now) = window();
        let task = filed_in(&store, "/proj", "T-1");
        moved_at(&store, &task, "done", &hours_after(since, 2));
        moved_at(&store, &task, "in_progress", &hours_after(since, 3));
        assert_eq!(
            store.cycle_times("/proj", since, now).expect("read"),
            CycleTimes {
                unstarted: 1,
                ..CycleTimes::default()
            }
        );
    }

    #[test]
    fn an_unreadable_move_and_an_unscoped_task_are_counted_and_never_timed() {
        let (_dir, store) = store();
        let (since, now) = window();
        let broken = filed_in(&store, "/proj", "T-1");
        moved_at(&store, &broken, "in_progress", "yesterday");
        moved_at(&store, &broken, "done", &hours_after(since, 2));
        let loose = filed_in(&store, "", "T-2");
        moved_at(&store, &loose, "in_progress", &hours_after(since, 1));
        moved_at(&store, &loose, "done", &hours_after(since, 2));
        assert_eq!(
            store.cycle_times("/proj", since, now).expect("read"),
            CycleTimes {
                unreadable: 1,
                unscoped: 1,
                ..CycleTimes::default()
            }
        );
    }

    #[test]
    fn the_verdict_list_is_this_projects_newest_first_with_each_tasks_key_and_title() {
        let (_dir, store) = store();
        let (since, _) = window();
        let first = filed_in(&store, "/proj", "T-1");
        let second = filed_in(&store, "/proj", "T-2");
        let elsewhere = filed_in(&store, "/other", "T-9");
        let old = verdict_at(&store, &second, Verdict::SendBack, since);
        let new = verdict_at(
            &store,
            &first,
            Verdict::Approve,
            since + SignedDuration::from_hours(2),
        );
        let mid = verdict_at(
            &store,
            &second,
            Verdict::Reject,
            since + SignedDuration::from_hours(1),
        );
        verdict_at(&store, &elsewhere, Verdict::Approve, since);
        let list = store.verdict_list("/proj").expect("read");
        assert_eq!(
            list.verdicts
                .iter()
                .map(|v| v.id.as_str())
                .collect::<Vec<_>>(),
            [new.as_str(), mid.as_str(), old.as_str()]
        );
        let newest = &list.verdicts[0];
        assert_eq!(
            (
                newest.task_key.as_str(),
                newest.task_title.as_str(),
                newest.verdict,
                newest.note.as_deref()
            ),
            ("T-1", "Port allocation", Verdict::Approve, Some("a reason"))
        );
        assert_eq!(newest.actor, MoveActor::Person);
        assert_eq!((list.total, list.unreadable, list.unscoped), (3, 0, 0));
    }

    #[test]
    fn the_verdict_list_counts_what_it_cannot_place_or_read_and_keeps_the_newest_at_the_cap() {
        let (_dir, store) = store();
        let (since, _) = window();
        let task = filed_in(&store, "/proj", "T-1");
        let loose = filed_in(&store, "", "T-2");
        verdict_at(&store, &loose, Verdict::Approve, since);
        let garbled = verdict_at(&store, &task, Verdict::Approve, since);
        overwrite(&store, "verdicts", "created_at", &garbled, "not a time");
        let word = verdict_at(&store, &task, Verdict::Approve, since);
        overwrite(&store, "verdicts", "verdict", &word, "maybe");
        let mut ids = Vec::new();
        for minute in 0..(VERDICT_LIST_CAP as i64 + 2) {
            ids.push(verdict_at(
                &store,
                &task,
                Verdict::Approve,
                since + SignedDuration::from_mins(minute),
            ));
        }
        let list = store.verdict_list("/proj").expect("read");
        assert_eq!(list.verdicts.len(), VERDICT_LIST_CAP);
        assert_eq!(list.total as usize, VERDICT_LIST_CAP + 2);
        assert_eq!((list.unreadable, list.unscoped), (2, 1));
        assert_eq!(list.verdicts[0].id, *ids.last().expect("the newest"));
        assert_eq!(list.verdicts.last().expect("kept").id, ids[2]);
    }

    #[test]
    fn a_verdict_whose_text_is_not_utf8_is_unreadable_and_the_rest_are_listed() {
        // Review round 1, finding 5: SQLite keeps any bytes in a TEXT column, and one note
        // that does not decode must not take the list with it.
        let (_dir, store) = store();
        let (since, _) = window();
        let task = filed_in(&store, "/proj", "T-1");
        let kept = verdict_at(&store, &task, Verdict::Approve, since);
        let garbled = verdict_at(&store, &task, Verdict::SendBack, since);
        store
            .conn
            .lock()
            .execute(
                "UPDATE verdicts SET note = X'FF' WHERE id = ?1",
                params![garbled],
            )
            .expect("bytes no writer produces");
        let list = store.verdict_list("/proj").expect("read");
        assert_eq!(
            list.verdicts
                .iter()
                .map(|v| v.id.as_str())
                .collect::<Vec<_>>(),
            [kept.as_str()]
        );
        assert_eq!((list.total, list.unreadable), (1, 1));
    }

    /// T019's measurement, not a check: `cargo test -p tervin-work --release --lib --
    /// --ignored --nocapture times_the_insights_reads`. Ignored because a timing is a reading
    /// of one machine, and `docs/PERFORMANCE.md` records the one that was taken.
    #[test]
    #[ignore = "a measurement for docs/PERFORMANCE.md, run by hand"]
    fn times_the_insights_reads_at_one_and_ten_thousand_rows() {
        let (since, now) = window();
        for rows in [1_000_i64, 10_000] {
            let (_dir, store) = store();
            let template = filed_in(&store, "/proj", "T-0");
            // One Task per row, each with one verdict and one gate, a third of them still
            // open; written in one transaction, because ten thousand writer calls would time
            // the fsyncs rather than build the file.
            store
                .conn
                .lock()
                .execute_batch(&format!(
                    "BEGIN;
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rows})
                     INSERT INTO tasks (id, project_root, key, title, body, status,
                                        execution_mode, isolation, created_at, updated_at)
                     SELECT 'task-' || i, project_root, 'T-' || i, title, body, status,
                            execution_mode, isolation, created_at, updated_at
                       FROM n, tasks WHERE tasks.id = '{template}';
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rows})
                     INSERT INTO verdicts (id, task_id, verdict, note, actor_kind, actor_name, created_at)
                     SELECT 'vd-' || i, 'task-' || i,
                            CASE i % 3 WHEN 0 THEN 'approve' WHEN 1 THEN 'send_back' ELSE 'reject' END,
                            'a reason', 'person', 'you', '2026-11-10T09:00:00+00:00'
                       FROM n;
                     WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < {rows})
                     INSERT INTO gate_requests (id, kind, task_id, summary, deadline_kind,
                                                requested_at, answered_at, answer)
                     SELECT 'gate-' || i, 'pr', 'task-' || i, 'Review', 'nothing_waiting',
                            '2026-11-10T09:00:00+00:00',
                            CASE WHEN i % 3 = 0 THEN NULL
                                 ELSE strftime('%Y-%m-%dT%H:%M:%SZ', '2026-11-10 09:00:00',
                                               '+' || (i % 3600) || ' seconds') END,
                            CASE WHEN i % 3 = 0 THEN NULL ELSE 'approve' END
                       FROM n;
                     COMMIT;",
                    template = template.id.as_str()
                ))
                .expect("the rows");
            let time = |read: &dyn Fn()| {
                let mut runs: Vec<std::time::Duration> = (0..7)
                    .map(|_| {
                        let started = std::time::Instant::now();
                        read();
                        started.elapsed()
                    })
                    .collect();
                runs.sort();
                (runs[0], runs[3], runs[6])
            };
            let verdicts = time(&|| {
                let counts = store.verdict_counts("/proj", since, now).expect("counted");
                assert_eq!(
                    counts.approve + counts.send_back + counts.reject,
                    rows as u32
                );
            });
            let gates = time(&|| {
                let waits = store.gate_waits("/proj", since, now).expect("counted");
                assert_eq!(waits.requests, rows as u32);
            });
            println!(
                "{rows} rows: verdict_counts min/median/max {verdicts:?}; gate_waits {gates:?}"
            );
        }
    }

    #[test]
    fn an_unscoped_row_with_malformed_fields_is_only_unscoped() {
        let (_dir, store) = store();
        let (since, now) = window();
        let nobodys = filed_in(&store, "", "T-NOBODY");
        let gate = gate_at(&store, Some(&nobodys), None, since + ms(1), None);
        overwrite(&store, "gate_requests", "requested_at", &gate, "soon");
        let verdict = verdict_at(&store, &nobodys, Verdict::Approve, since + ms(1));
        overwrite(&store, "verdicts", "verdict", &verdict, "escalate");
        assert_eq!(
            store.gate_waits("/proj", since, now).expect("counted"),
            GateWaits {
                unscoped: 1,
                ..GateWaits::default()
            }
        );
        assert_eq!(
            store.verdict_counts("/proj", since, now).expect("counted"),
            VerdictCounts {
                unscoped: 1,
                ..VerdictCounts::default()
            }
        );
    }

    #[test]
    fn a_launch_finish_naming_a_role_deleted_since_the_preview_records_none_and_completes() {
        // #255: the finish wrote back the Role the preview chose, a Role deleted in another
        // window had already been cleared by `ON DELETE SET NULL`, and the foreign key then
        // refused the finish under an agent that was already running.
        let (_dir, store) = store();
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        let thread = ThreadId::new();
        let mut task = a_task("T-ROLE-GONE", TaskStatus::ReadyForAgent);
        task.role_id = Some(role.id.clone());
        task.thread_id = Some(thread.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        store
            .delete_role("/proj", &role.id)
            .expect("deleted in another window");

        let finished = store
            .finish_task_launch(
                &task.id,
                &thread,
                "task/t-role-gone",
                "/tmp/t-role-gone",
                Some(&role.id),
                Isolation::Worktree,
                &MoveActor::Person,
            )
            .expect("the finish of a running agent was refused");
        assert_eq!(finished.status, TaskStatus::InProgress);
        assert_eq!(finished.role_id, None);
    }

    #[test]
    fn a_launch_finish_naming_another_projects_role_records_none() {
        // #255, spec 005's N2: the finish writes only a Role this Task's project can see.
        let (_dir, store) = store();
        let theirs = a_role_in("/elsewhere", "Theirs");
        store.save_role(&theirs).expect("another project's role");
        let thread = ThreadId::new();
        let mut task = a_task("T-ROLE-THEIRS", TaskStatus::ReadyForAgent);
        task.thread_id = Some(thread.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");

        let finished = store
            .finish_task_launch(
                &task.id,
                &thread,
                "task/t-role-theirs",
                "/tmp/t-role-theirs",
                Some(&theirs.id),
                Isolation::Worktree,
                &MoveActor::Person,
            )
            .expect("the finish completes");
        assert_eq!(finished.role_id, None);
    }

    /// Raise the stamp past this build's from a second connection, as a later build's
    /// migration does to the shared file.
    fn migrated_by_a_later_build(dir: &TempDir) -> Connection {
        let later = Connection::open(dir.path().join("work.sqlite3")).expect("the later build");
        later
            .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("the later build's stamp");
        later
    }

    fn refused_as_later<T: std::fmt::Debug>(what: &str, answer: Result<T>) {
        match answer {
            Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, SCHEMA_VERSION + 1),
            other => panic!("{what} wrote after a later build migrated the board: {other:?}"),
        }
    }

    #[test]
    fn a_question_answered_from_an_open_window_after_a_later_build_migrated_the_board_is_refused() {
        // #249, spec 032's case: a window keeps its handle, a later build migrates the shared
        // board and records its own answers, and this window must not then answer the same
        // question by its own build's meaning of the table. The migration holds the lock
        // while it stamps, so the check is shown to run under it.
        let (dir, store) = store();
        let spec = a_spec(&store, "/proj", "decided", SpecStatus::Clarifying);
        let now = tervin_core::now();
        let question = SpecQuestion {
            id: mint_id("q"),
            spec_id: spec.clone(),
            text: "Which range?".to_string(),
            resolution: None,
            created_at: now,
            resolved_at: None,
            source: DecisionSource::TervinSpec,
            detail: None,
            task_id: None,
        };
        store.save_question(&question).expect("a question");
        let later = Connection::open(dir.path().join("work.sqlite3")).expect("the later build");
        later
            .execute_batch(&format!(
                "BEGIN IMMEDIATE; PRAGMA user_version = {};",
                SCHEMA_VERSION + 1
            ))
            .expect("the migration holds the write lock");

        std::thread::scope(|scope| {
            let answer =
                scope.spawn(|| store.resolve_question(&question.id, "From the old window", now));
            // Long enough for the write to have finished had it not waited, and far short of
            // the five-second busy timeout `configure` sets.
            std::thread::sleep(std::time::Duration::from_millis(400));
            assert!(
                !answer.is_finished(),
                "the answer did not wait for the migration"
            );
            later
                .execute_batch("COMMIT;")
                .expect("the migration commits");
            refused_as_later(
                "resolve_question",
                answer.join().expect("the answer's thread"),
            );
        });
        assert_eq!(
            store.questions(&spec).expect("the questions")[0].resolution,
            None,
            "the refused answer was written"
        );
    }

    #[test]
    fn every_board_write_refuses_after_a_later_build_migrated_the_board() {
        // #249: every write reads the stamp in its own transaction, not only the Role and
        // board-rule writes spec 012 covered. One call per public writing method.
        let (dir, store) = store();
        let now = tervin_core::now();
        let spec_id = a_spec(&store, "/proj", "written", SpecStatus::Approved);
        let spec = store.spec(&spec_id).expect("read").expect("the spec");
        let question = SpecQuestion {
            id: mint_id("q"),
            spec_id: spec_id.clone(),
            text: "Which range?".to_string(),
            resolution: None,
            created_at: now,
            resolved_at: None,
            source: DecisionSource::TervinSpec,
            detail: None,
            task_id: None,
        };
        store.save_question(&question).expect("a question");
        let role = a_role("Reviewer");
        store.save_role(&role).expect("a role");
        let thread = ThreadId::new();
        let mut task = a_task("T-STAMP", TaskStatus::InReview);
        task.thread_id = Some(thread.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let gate = open_pr_for(&store, &task);
        let before = store.task(&task.id).expect("read").expect("the task");
        let _later = migrated_by_a_later_build(&dir);

        let range = 41_000..=41_010;
        refused_as_later("save_spec", store.save_spec(&spec));
        refused_as_later(
            "adopt_spec",
            store.adopt_spec(&Spec {
                id: SpecId::new(),
                slug: "new".into(),
                ..spec.clone()
            }),
        );
        refused_as_later(
            "set_declared_id",
            store.set_declared_id(&spec_id, Some("spec_x")),
        );
        refused_as_later(
            "record_approval",
            store.record_approval(&spec_id, "digest", now),
        );
        refused_as_later(
            "invalidate_approval",
            store.invalidate_approval(&spec_id, now),
        );
        refused_as_later(
            "set_spec_status",
            store.set_spec_status(&spec_id, SpecStatus::Executing, now),
        );
        refused_as_later("save_question", store.save_question(&question));
        refused_as_later(
            "resolve_question",
            store.resolve_question(&question.id, "yes", now),
        );
        refused_as_later(
            "create_task",
            store.create_task(&a_task("T-NEW", TaskStatus::Backlog), &MoveActor::Person),
        );
        refused_as_later(
            "file",
            store.file(&Filing {
                project_root: "/proj",
                spec_id: None,
                plan_id: None,
                key_prefix: "NEW",
                actor: &MoveActor::Person,
                at: now,
                cards: &[NewCard {
                    title: "A card".into(),
                    body: String::new(),
                    role_id: None,
                    execution_mode: None,
                    isolation: Isolation::Worktree,
                    criteria: Vec::new(),
                }],
            }),
        );
        refused_as_later(
            "allocate_task_port",
            store.allocate_task_port(&task.id, range.clone(), now),
        );
        refused_as_later(
            "allocate_task_launch_port",
            store.allocate_task_launch_port(&task.id, &thread, range, now),
        );
        refused_as_later(
            "claim_task_launch",
            store.claim_task_launch(&task, &[], None, &ThreadId::new(), None),
        );
        refused_as_later(
            "release_task_launch",
            store.release_task_launch(&task.id, &thread, None, None),
        );
        refused_as_later(
            "finish_task_launch",
            store.finish_task_launch(
                &task.id,
                &thread,
                "b",
                "/tmp/w",
                None,
                Isolation::Worktree,
                &MoveActor::Person,
            ),
        );
        refused_as_later("update_task", store.update_task(&task));
        refused_as_later(
            "patch_task",
            store.patch_task(
                &task.id,
                &TaskEdit {
                    title: Some("Renamed".into()),
                    ..TaskEdit::default()
                },
                now,
            ),
        );
        refused_as_later(
            "move_task",
            store.move_task(&task.id, TaskStatus::Done, &MoveActor::Person, None, now),
        );
        refused_as_later("archive_task", store.archive_task(&task.id, now));
        refused_as_later("delete_task", store.delete_task(&task.id));
        refused_as_later("set_criteria", store.set_criteria(&task.id, &[]));
        refused_as_later("set_token_limit", store.set_token_limit(&task.id, Some(1)));
        refused_as_later("add_tokens", store.add_tokens(&task.id, 1));
        refused_as_later("save_role", store.save_role(&role));
        refused_as_later("delete_role", store.delete_role("/proj", &role.id));
        refused_as_later(
            "save_board_rule",
            store.save_board_rule(
                "/proj",
                &BoardRuleDraft {
                    id: None,
                    when_status: TaskStatus::Blocked,
                    move_to: TaskStatus::Backlog,
                    enabled: true,
                    seen_tripped_at: None,
                },
                now,
            ),
        );
        refused_as_later(
            "decide_verdict",
            store.decide_verdict(
                &task,
                Some(&gate.id),
                Verdict::Approve,
                None,
                false,
                now,
                |_| Ok(()),
            ),
        );
        refused_as_later(
            "recover_ended_return",
            store.recover_ended_return(&task, now),
        );
        refused_as_later(
            "record_verdict",
            store.record_verdict(&VerdictRecord {
                id: mint_id("verdict"),
                task_id: task.id.clone(),
                verdict: Verdict::Approve,
                note: None,
                head: None,
                base: None,
                actor: MoveActor::Person,
                created_at: now,
            }),
        );
        refused_as_later(
            "request_gate",
            store.request_gate(&GateRequest {
                id: mint_id("gate"),
                ..gate.clone()
            }),
        );
        refused_as_later("open_plan_gate", store.open_plan_gate(&thread, now));
        refused_as_later(
            "answer_gate",
            store.answer_gate(&gate.id, GateAnswer::Approved, now),
        );

        assert_eq!(
            store.task(&task.id).expect("read").expect("the task"),
            before,
            "a refused write moved the Task"
        );
        assert_eq!(
            store.spec(&spec_id).expect("read").expect("the spec"),
            spec,
            "a refused write moved the Spec"
        );
        assert_eq!(store.questions(&spec_id).expect("read")[0].resolution, None);
    }

    // ------------------------------------------------------------ spec 014: notes

    fn proposed(store: &Store, text: &str) -> MemoryNote {
        store
            .propose_note("/proj", "claude-code", text, tervin_core::now())
            .expect("a proposal")
    }

    #[test]
    fn a_board_file_before_the_memory_step_upgrades_with_no_notes() {
        let (dir, first) = store();
        let task = a_task("TSK-1", TaskStatus::Backlog);
        first
            .create_task(&task, &MoveActor::Person)
            .expect("a task");
        drop(first);
        let path = dir.path().join("work.sqlite3");
        Connection::open(&path)
            .expect("the board")
            .execute_batch("DROP TABLE memory_notes; PRAGMA user_version = 6;")
            .expect("the shape an earlier build wrote");

        let store = Store::open(&path).expect("the older file");
        assert_eq!(store.notes("/proj").expect("the notes"), vec![]);
        assert!(store.task(&task.id).expect("a read").is_some());
        proposed(&store, "The table arrived with the open.");
    }

    #[test]
    fn a_note_is_proposed_approved_or_refused_and_never_two_of_them() {
        let (_dir, store) = store();
        let refuse = NoteDecision::Refuse {
            reason: "Not true any more.".into(),
        };
        let decide = |id: &str, decision: &NoteDecision| {
            store.decide_note("/proj", id, decision, "person", tervin_core::now())
        };
        let note = proposed(&store, "Run the tests with one worker.");
        assert_eq!(note.state, NoteState::Proposed);

        let approved = decide(&note.id, &NoteDecision::Approve).expect("an approval");
        assert_eq!(approved.state, NoteState::Approved);
        assert_eq!(approved.decided_by.as_deref(), Some("person"));
        assert!(decide(&note.id, &NoteDecision::Approve).is_err());

        let taken_back = decide(&note.id, &refuse).expect("an approved note is taken back");
        assert_eq!(taken_back.state, NoteState::Refused);
        assert_eq!(taken_back.reason.as_deref(), Some("Not true any more."));
        assert!(
            decide(&note.id, &NoteDecision::Approve).is_err(),
            "a refused note came back"
        );
        assert_eq!(store.notes("/proj").expect("the notes"), vec![taken_back]);

        let other = proposed(&store, "Another.");
        assert!(
            store
                .decide_note(
                    "/elsewhere",
                    &other.id,
                    &refuse,
                    "person",
                    tervin_core::now()
                )
                .is_err(),
            "one project's person decided another project's note"
        );
        let silent = NoteDecision::Refuse {
            reason: "  ".into(),
        };
        assert!(
            decide(&other.id, &silent).is_err(),
            "a refusal with no reason"
        );
    }

    #[test]
    fn a_note_with_a_nul_or_over_the_byte_cap_is_refused_before_any_row() {
        let (_dir, store) = store();
        for text in [
            "",
            " \n ",
            "a\0b",
            "a\u{1b}[2Kb",
            "a\u{202e}b",
            "a\u{200b}b",
            "a\u{2028}# b",
            "a\u{e0041}b",
            &"x".repeat(crate::MAX_NOTE_BYTES + 1),
        ] {
            let refused = store.propose_note("/proj", "mcp", text, tervin_core::now());
            assert!(matches!(refused, Err(WorkError::Invalid(_))), "{text:?}");
        }
        assert_eq!(store.notes("/proj").expect("the notes"), vec![]);
        assert_eq!(
            proposed(&store, "one\r\ntwo\rthree").text,
            "one\ntwo\nthree"
        );
    }

    #[test]
    fn past_most_proposed_a_proposal_is_refused_with_the_count_and_no_row() {
        let (_dir, store) = store();
        for n in 0..MOST_PROPOSED {
            proposed(&store, &format!("note {n}"));
        }
        let refused = store
            .propose_note("/proj", "mcp", "one more", tervin_core::now())
            .expect_err("a refusal");
        assert!(refused.to_string().starts_with("20 notes"), "{refused}");
        assert_eq!(
            store.notes("/proj").expect("the notes").len(),
            MOST_PROPOSED
        );
        store
            .propose_note("/elsewhere", "mcp", "another project's", tervin_core::now())
            .expect("the count is one project's");
        store
            .add_note("/proj", "person", "A person's own.", tervin_core::now())
            .expect("a person is not held to it");
    }

    #[test]
    fn a_second_process_writing_one_proposal_does_not_lose_a_board_write() {
        let (dir, window) = store();
        let mcp = Store::open(&dir.path().join("work.sqlite3")).expect("a second handle");
        std::thread::scope(|scope| {
            scope.spawn(|| {
                for n in 0..MOST_PROPOSED {
                    proposed(&mcp, &format!("note {n}"));
                }
            });
            for n in 0..MOST_PROPOSED {
                let task = a_task(&format!("TSK-{n}"), TaskStatus::Backlog);
                window
                    .create_task(&task, &MoveActor::Person)
                    .expect("a task");
            }
        });
        assert_eq!(
            window.notes("/proj").expect("the notes").len(),
            MOST_PROPOSED
        );
        let filter = TaskFilter {
            project_root: Some("/proj".into()),
            ..TaskFilter::default()
        };
        assert_eq!(window.tasks(&filter).expect("tasks").len(), MOST_PROPOSED);
    }

    // ------------------------------------------------------------ spec 015: connect

    #[test]
    fn a_board_file_before_the_connect_step_upgrades_with_two_empty_tables() {
        let (dir, first) = store();
        let task = a_task("TSK-1", TaskStatus::Backlog);
        first
            .create_task(&task, &MoveActor::Person)
            .expect("a task");
        drop(first);
        let path = dir.path().join("work.sqlite3");
        Connection::open(&path)
            .expect("the board")
            .execute_batch(
                "DROP TABLE IF EXISTS integrations; DROP TABLE IF EXISTS notifications; \
                 PRAGMA user_version = 11;",
            )
            .expect("the shape an earlier build wrote");

        let store = Store::open(&path).expect("the older file");
        assert_eq!(store.integrations().expect("the integrations"), vec![]);
        assert_eq!(store.deliveries(10).expect("the deliveries"), vec![]);
        assert!(store.task(&task.id).expect("a read").is_some());
    }

    #[test]
    fn an_integration_row_stores_variable_names_and_never_a_value() {
        let (_dir, store) = store();
        let saved = store
            .save_integration_variable("github", "MY_GITHUB_TOKEN")
            .expect("a name");
        assert_eq!(saved.variable, "MY_GITHUB_TOKEN");
        assert_eq!(saved.last_test, None, "saving a name tests nothing");
        for value in [
            "ghp_abc/def",
            "https://hooks.slack.com/services/T/B/X",
            "",
            "1ABC",
            "A B",
            // A pasted GitHub token is an identifier, so the grammar alone would keep it
            // (review finding 2): a name holds no lower-case letter.
            "ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "github_pat_11AAAA",
            "my_token",
        ] {
            assert!(
                store.save_integration_variable("github", value).is_err(),
                "{value:?} was stored as a variable's name"
            );
        }
        let columns: Vec<String> = {
            let conn = store.conn.lock();
            let mut stmt = conn
                .prepare("SELECT name FROM pragma_table_info('integrations')")
                .expect("the columns");
            let names = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .expect("a query")
                .map(|name| name.expect("a name"))
                .collect();
            names
        };
        assert_eq!(
            columns,
            [
                "kind",
                "variable",
                "last_test_at",
                "last_test_words",
                "last_test_ok"
            ],
            "a column was added to integrations; say here why it cannot hold a secret"
        );

        let at = tervin_core::now();
        let tested = store
            .record_integration_test(
                "github",
                at,
                "Reached o/r with MY_GITHUB_TOKEN.",
                true,
                "MY_GITHUB_TOKEN",
                None,
            )
            .expect("a test");
        assert_eq!(tested.variable, "MY_GITHUB_TOKEN");
        let observed = tested.last_test.clone().expect("the observation");
        assert!(observed.ok);
        assert_eq!(observed.words, "Reached o/r with MY_GITHUB_TOKEN.");
        assert_eq!(store.integrations().expect("the rows"), vec![tested]);
    }

    #[test]
    fn a_test_of_one_variable_is_never_recorded_against_another() {
        // Review finding 10: a test of A that answers after B was saved must not mark B.
        let (_dir, store) = store();
        store
            .save_integration_variable("slack", "HOOK_A")
            .expect("A");
        store
            .save_integration_variable("slack", "HOOK_B")
            .expect("B");
        let late = store.record_integration_test(
            "slack",
            tervin_core::now(),
            "answered",
            true,
            "HOOK_A",
            None,
        );
        assert!(late.is_err(), "A's answer was stored against B");
        let row = store.integrations().expect("the rows").remove(0);
        assert_eq!(row.variable, "HOOK_B");
        assert_eq!(row.last_test, None);
    }

    #[test]
    fn an_answer_is_kept_only_for_the_host_it_came_from_whichever_process_saved_it() {
        // #842's review: two processes share the file, so the comparison is the write's own.
        let (dir, store) = store();
        let other = Store::open(&dir.path().join("work.sqlite3")).expect("a second process");
        let tested = |store: &Store, host| {
            let at = tervin_core::now();
            store.record_integration_test("gitlab", at, "answered", true, "GITLAB_TOKEN", host)
        };
        let (old, new) = (Some("gitlab.com"), Some("gitlab.example.com:8443"));
        store
            .save_integration("gitlab", "GITLAB_TOKEN", old)
            .expect("saved");
        let row = tested(&store, old).expect("recorded");
        assert_eq!(row.host.as_deref(), old);
        assert_eq!(row.variable, "GITLAB_TOKEN");
        let moved = other
            .save_integration("gitlab", "GITLAB_TOKEN", new)
            .expect("moved");
        assert_eq!(moved.host.as_deref(), new);
        assert_eq!(moved.last_test, None, "the old host's answer was kept");
        assert!(tested(&store, old).is_err(), "a late answer was recorded");
        assert_eq!(store.integrations().expect("the rows"), vec![moved]);

        // A refused save keeps the whole pair that was there.
        for host in ["", "a@b", "https://gitlab.com", "gitlab.com/x", "a b"] {
            let refused = store.save_integration("gitlab", "NEW_TOKEN", Some(host));
            assert!(refused.is_err(), "{host:?} was stored as a host");
        }
        let kept = store.integrations().expect("the rows").remove(0);
        assert_eq!(
            (kept.variable.as_str(), kept.host.as_deref()),
            ("GITLAB_TOKEN", new)
        );
    }

    #[test]
    fn a_delivery_row_names_its_channel_host_time_and_outcome() {
        let (_dir, store) = store();
        let first = tervin_core::now();
        let delivery = |event: &str, at, ok| Delivery {
            id: 0,
            event: event.into(),
            channel: "slack".into(),
            destination_host: "hooks.slack.com".into(),
            posted_at: at,
            outcome: if ok {
                "hooks.slack.com answered".into()
            } else {
                "hooks.slack.com answered 404: no_service".into()
            },
            ok,
            thread_id: Some("thread-1".into()),
            task_id: None,
        };
        store
            .record_delivery(&delivery("approval", first, true))
            .expect("one");
        store
            .record_delivery(&delivery(
                "run_failed",
                first + SignedDuration::from_secs(1),
                false,
            ))
            .expect("two");
        let log = store.deliveries(10).expect("the log");
        assert_eq!(log.len(), 2);
        assert_eq!(log[0].event, "run_failed", "newest first");
        assert!(!log[0].ok);
        assert_eq!(log[0].destination_host, "hooks.slack.com");
        assert_eq!(log[1].channel, "slack");
        assert_eq!(log[1].posted_at, first);
        assert_eq!(store.deliveries(1).expect("one").len(), 1);
    }

    // ------------------------------------------------------------- decisions (spec 032)

    /// A person's answer to the question `question_ref` names, on `spec`.
    fn a_decision(question_ref: &str, spec: Option<&SpecId>) -> Decision {
        Decision {
            id: crate::mint_id("dec"),
            project_root: "/proj".to_string(),
            source: DecisionSource::TervinSpec,
            question_ref: question_ref.to_string(),
            question: "Which cache?".to_string(),
            question_sha256: "ab".repeat(32),
            chosen_option: None,
            answer: "The disk one".to_string(),
            spec_id: spec.cloned(),
            task_id: None,
            unblocks: Vec::new(),
            foreign_id: None,
            written_to_file_at: None,
            actor: MoveActor::Person,
            created_at: tervin_core::now(),
        }
    }

    /// An approved Spec with one question, and the question's id.
    fn an_approved_spec_with_a_question(store: &Store) -> (SpecId, String) {
        let spec = a_spec(store, "/proj", "glow", SpecStatus::Approved);
        let now = tervin_core::now();
        let mut row = store.spec(&spec).expect("read").expect("filed");
        row.spec_hash = Some("cd".repeat(32));
        row.approved_at = Some(now);
        store.save_spec(&row).expect("approved");
        let question = SpecQuestion {
            id: crate::mint_id("specq"),
            spec_id: spec.clone(),
            text: "Which cache?".to_string(),
            resolution: None,
            created_at: now,
            resolved_at: None,
            source: DecisionSource::TervinSpec,
            detail: None,
            task_id: None,
        };
        store.save_question(&question).expect("asked");
        (spec, question.id)
    }

    #[test]
    fn a_decision_is_a_persons_answer_and_takes_its_specs_approval_off_in_the_same_write() {
        let (_dir, store) = store();
        let (spec, question) = an_approved_spec_with_a_question(&store);
        let decision = a_decision(&question, Some(&spec));
        store.record_decision(&decision).expect("recorded");

        let back = store
            .decision("/proj", DecisionSource::TervinSpec, &question)
            .expect("read")
            .expect("one row");
        assert_eq!(back, decision);
        assert_eq!(back.actor, MoveActor::Person);
        let row = store.spec(&spec).expect("read").expect("kept");
        assert_eq!(row.status, SpecStatus::Clarifying);
        assert_eq!(row.spec_hash, None);
        assert_eq!(
            store.decisions_for_spec(&spec).expect("read"),
            vec![decision]
        );
    }

    #[test]
    fn a_grills_question_is_filed_once_and_its_proof_is_written_with_the_answer_or_not_at_all() {
        let (_dir, store) = store();
        let (spec, _) = an_approved_spec_with_a_question(&store);
        let mut task = a_task("T-9", TaskStatus::InProgress);
        task.spec_id = Some(spec.clone());
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let raised = SpecQuestion {
            id: "grill:one".to_string(),
            spec_id: spec.clone(),
            text: "Which proof?".to_string(),
            resolution: None,
            created_at: tervin_core::now(),
            resolved_at: None,
            source: DecisionSource::Orbit,
            detail: Some("{}".to_string()),
            task_id: Some(task.id.clone()),
        };
        assert_eq!(
            store
                .ask_questions(&[raised.clone(), raised.clone()])
                .unwrap(),
            1
        );
        assert_eq!(store.question("grill:one").unwrap(), Some(raised.clone()));
        // An agent's question takes no approval off.
        assert_eq!(
            store.spec(&spec).unwrap().unwrap().status,
            SpecStatus::Approved
        );
        assert_eq!(
            store.open_grill_questions(&spec).unwrap(),
            [Some(task.id.clone())]
        );
        // Asked again where the claim is made: filing takes no approval off to refuse it by.
        let hash = store.spec(&spec).unwrap().unwrap().spec_hash;
        let claim = || {
            let thread = ThreadId::from_external("thr_late");
            let criteria = store.criteria(&task.id).unwrap();
            store.claim_task_launch(&task, &criteria, hash.as_deref(), &thread, None)
        };
        assert!(claim().unwrap_err().to_string().contains(QUESTIONS_OPEN));

        let mut answer = a_decision("grill:one", Some(&spec));
        answer.source = DecisionSource::Orbit;
        answer.task_id = Some(task.id.clone());
        let proof = Criterion {
            id: crate::mint_id("crit"),
            task_id: task.id.clone(),
            text: "A test on a real file".to_string(),
            test_name: None,
            met_at: None,
            spec_criterion: None,
        };
        store
            .record_decision_proving(&answer, Some(&proof))
            .unwrap();
        assert_eq!(
            store.criteria(&task.id).unwrap(),
            std::slice::from_ref(&proof)
        );
        assert!(store.open_grill_questions(&spec).unwrap().is_empty());
        // Filed again after its answer, it is neither doubled nor open again.
        assert_eq!(store.ask_questions(&[raised]).unwrap(), 0);
        assert!(store.open_grill_questions(&spec).unwrap().is_empty());

        // A second answer is refused, and its criterion with it.
        let mut again = answer.clone();
        again.id = crate::mint_id("dec");
        let second = Criterion {
            id: crate::mint_id("crit"),
            ..proof
        };
        assert!(store
            .record_decision_proving(&again, Some(&second))
            .is_err());
        assert_eq!(store.criteria(&task.id).unwrap().len(), 1);
    }

    #[test]
    fn a_second_decision_on_one_question_is_refused_and_takes_no_approval_off() {
        let (_dir, store) = store();
        let (spec, question) = an_approved_spec_with_a_question(&store);
        let first = a_decision(&question, Some(&spec));
        store.record_decision(&first).expect("recorded");
        // Approved again, so a second write that took the approval off would show.
        let mut row = store.spec(&spec).expect("read").expect("kept");
        row.status = SpecStatus::Approved;
        row.spec_hash = Some("ef".repeat(32));
        store.save_spec(&row).expect("approved again");

        let err = store
            .record_decision(&a_decision(&question, Some(&spec)))
            .expect_err("one answer per question");
        assert!(
            matches!(&err, WorkError::AlreadyDecided { at } if *at == first.created_at),
            "{err:?}"
        );
        let row = store.spec(&spec).expect("read").expect("kept");
        assert_eq!(row.status, SpecStatus::Approved);
        assert_eq!(row.spec_hash, Some("ef".repeat(32)));
        assert_eq!(store.decisions_for_spec(&spec).expect("read").len(), 1);
    }

    #[test]
    fn a_minted_id_that_collides_is_not_reported_as_already_decided() {
        let (_dir, store) = store();
        let (spec, question) = an_approved_spec_with_a_question(&store);
        let first = a_decision(&question, Some(&spec));
        store.record_decision(&first).expect("recorded");
        let mut other = a_decision("specq_other", None);
        other.id = first.id.clone();
        let err = store.record_decision(&other).expect_err("the id is taken");
        assert!(!matches!(err, WorkError::AlreadyDecided { .. }), "{err:?}");
    }

    #[test]
    fn a_decision_for_another_specs_question_writes_nothing_and_takes_no_approval_off() {
        let (_dir, store) = store();
        let (_, question) = an_approved_spec_with_a_question(&store);
        let other = a_spec(&store, "/proj", "other", SpecStatus::Approved);
        let err = store
            .record_decision(&a_decision(&question, Some(&other)))
            .expect_err("the question is another Spec's");
        assert!(matches!(err, WorkError::Invalid(_)), "{err:?}");
        assert_eq!(
            store.spec(&other).expect("read").expect("kept").status,
            SpecStatus::Approved
        );
        assert!(store.decisions_for_spec(&other).expect("read").is_empty());
    }

    #[test]
    fn a_decision_on_a_spec_that_is_gone_writes_nothing() {
        let (_dir, store) = store();
        let gone = SpecId::new();
        let mut decision = a_decision("speckit:001-x#abcdef012345", Some(&gone));
        decision.source = DecisionSource::SpeckitMarker;
        store.record_decision(&decision).expect_err("no such Spec");
        assert_eq!(
            store
                .decision(
                    "/proj",
                    DecisionSource::SpeckitMarker,
                    &decision.question_ref
                )
                .expect("read"),
            None
        );
    }

    #[test]
    fn a_decision_outlives_its_task_and_its_spec() {
        let (_dir, store) = store();
        let (spec, question) = an_approved_spec_with_a_question(&store);
        let task = a_task("TERV-1", TaskStatus::Backlog);
        store.create_task(&task, &MoveActor::Person).expect("filed");
        let mut decision = a_decision(&question, Some(&spec));
        decision.task_id = Some(task.id.clone());
        store.record_decision(&decision).expect("recorded");
        assert_eq!(store.decisions_for_task(&task.id).expect("read").len(), 1);

        store.delete_task(&task.id).expect("deleted");
        store
            .conn
            .lock()
            .execute("DELETE FROM specs WHERE id = ?1", [spec.as_str()])
            .expect("the Spec deleted");
        let kept = store
            .decision("/proj", DecisionSource::TervinSpec, &question)
            .expect("read")
            .expect("kept");
        assert_eq!((kept.spec_id, kept.task_id), (None, None));
        assert_eq!(kept.answer, decision.answer);
    }

    #[test]
    fn a_source_word_this_build_does_not_know_is_reported_and_never_read_as_another() {
        let (_dir, store) = store();
        let (spec, question) = an_approved_spec_with_a_question(&store);
        store
            .record_decision(&a_decision(&question, Some(&spec)))
            .expect("recorded");
        store
            .conn
            .lock()
            .execute("UPDATE decisions SET source = 'utopia'", [])
            .expect("a later build's word");
        let err = store.decisions_for_spec(&spec).expect_err("unreadable");
        assert!(
            matches!(
                err,
                WorkError::Unreadable {
                    column: "source",
                    ..
                }
            ),
            "{err:?}"
        );
    }

    #[test]
    fn a_spec_kit_answer_saved_into_its_file_is_marked_written_once() {
        let (_dir, store) = store();
        let mut decision = a_decision("001-x#abcdef012345", None);
        decision.source = DecisionSource::SpeckitMarker;
        store.record_decision(&decision).expect("recorded");
        let at = tervin_core::now();
        store
            .mark_decisions_written(&[decision.id.clone()], at)
            .expect("marked");
        let back = store
            .decisions_from("/proj", DecisionSource::SpeckitMarker)
            .expect("read");
        assert_eq!(back.len(), 1);
        assert_eq!(
            back[0].written_to_file_at.map(|t| rfc3339(&t)),
            Some(rfc3339(&at))
        );
    }

    #[test]
    fn a_board_at_the_schema_before_the_decision_step_opens_and_gains_the_record() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        let question;
        {
            let store = Store::open(&path).expect("a fresh board");
            (_, question) = an_approved_spec_with_a_question(&store);
        }
        {
            let conn = Connection::open(&path).expect("the file");
            conn.execute_batch("DROP TABLE decisions;")
                .expect("the previous shape");
            conn.pragma_update(None, "user_version", 15)
                .expect("stamp 15");
        }
        let store = Store::open(&path).expect("brought forward");
        assert_eq!(
            Connection::open(&path)
                .expect("the file")
                .pragma_query_value(None, "user_version", |row| row.get::<_, i64>(0))
                .expect("the stamp"),
            SCHEMA_VERSION
        );
        assert_eq!(
            store
                .decision("/proj", DecisionSource::TervinSpec, &question)
                .expect("read"),
            None
        );
        let spec = store
            .question(&question)
            .expect("read")
            .expect("kept")
            .spec_id;
        store
            .record_decision(&a_decision(&question, Some(&spec)))
            .expect("the record is there");
    }
}

#[cfg(test)]
mod migration_lock_tests {
    use super::*;
    use std::path::PathBuf;
    use tempfile::TempDir;

    /// A board one version behind: every current table, a `marks` table the stand-in
    /// step writes to, and the stamp one below [`SCHEMA_VERSION`].
    fn a_board_one_version_behind(dir: &TempDir) -> PathBuf {
        let path = dir.path().join("work.sqlite3");
        drop(Store::open(&path).expect("a fresh board"));
        let conn = Connection::open(&path).expect("the board");
        conn.execute_batch("CREATE TABLE marks (mark TEXT NOT NULL);")
            .expect("the marks table");
        conn.pragma_update(None, "user_version", SCHEMA_VERSION - 1)
            .expect("stamp it one behind");
        path
    }

    /// The step the board is behind by, which leaves one row each time it runs.
    const STEP: &[(i64, Upgrade)] = &[(
        SCHEMA_VERSION,
        Upgrade::Sql("INSERT INTO marks (mark) VALUES ('step');"),
    )];

    fn marks(path: &Path) -> Vec<String> {
        Connection::open(path)
            .expect("the board")
            .prepare("SELECT mark FROM marks ORDER BY rowid")
            .expect("a statement")
            .query_map([], |row| row.get::<_, String>(0))
            .expect("rows")
            .collect::<rusqlite::Result<Vec<_>>>()
            .expect("marks")
    }

    fn stamped(path: &Path) -> i64 {
        Connection::open(path)
            .expect("the board")
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("a user_version")
    }

    fn tables(path: &Path) -> Vec<String> {
        Connection::open(path)
            .expect("the board")
            .prepare("SELECT type || ' ' || name FROM sqlite_master ORDER BY type, name")
            .expect("a statement")
            .query_map([], |row| row.get::<_, String>(0))
            .expect("rows")
            .collect::<rusqlite::Result<Vec<_>>>()
            .expect("names")
    }

    /// Test threads that have met a held write lock, by thread name. A busy handler is a
    /// plain `fn` and can reach nothing but statics, and the tests in this binary run in
    /// parallel, so each test names its own threads and looks only for those.
    static WAITED: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

    thread_local! {
        /// How many five-millisecond retries this thread's busy handler allows: the short
        /// busy timeout each waiting opener sets on its own connection.
        static PATIENCE: std::cell::Cell<i32> = const { std::cell::Cell::new(0) };
    }

    fn note_the_wait(tries: i32) -> bool {
        if tries == 0 {
            let name = std::thread::current().name().unwrap_or("").to_string();
            WAITED.lock().expect("the list").push(name);
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        tries < PATIENCE.with(std::cell::Cell::get)
    }

    /// Open `path` as a second opener would, and migrate it by `steps`, on a connection
    /// whose busy handler says when it starts waiting and gives up after `patience`
    /// retries.
    fn open_waiting(path: &Path, patience: i32, steps: &[(i64, Upgrade)]) -> Result<()> {
        let mut conn = Connection::open(path)?;
        Store::configure(&conn, Some(path))?;
        PATIENCE.with(|p| p.set(patience));
        conn.busy_handler(Some(note_the_wait))?;
        Store::migrate(&mut conn, Some(path), steps)
    }

    /// An opener on a thread of its own, named so `until_waiting` can find it.
    fn opener(name: &str, path: &Path, patience: i32) -> std::thread::JoinHandle<Result<()>> {
        let path = path.to_path_buf();
        std::thread::Builder::new()
            .name(name.to_string())
            .spawn(move || open_waiting(&path, patience, STEP))
            .expect("a thread")
    }

    /// Block until every named thread has met the lock.
    fn until_waiting(names: &[&str]) {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
        while !names
            .iter()
            .all(|name| WAITED.lock().expect("the list").iter().any(|w| w == name))
        {
            assert!(
                std::time::Instant::now() < deadline,
                "{names:?} never reached the lock"
            );
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
    }

    /// A connection holding the write lock, standing in for whatever else is writing.
    fn holder(path: &Path) -> Connection {
        let conn = Connection::open(path).expect("the board");
        conn.execute_batch("BEGIN IMMEDIATE;").expect("the lock");
        conn
    }

    /// A patience long enough that only the holder letting go ends the wait.
    const OUTWAITS_THE_HOLDER: i32 = 6_000;

    fn the_named_sentence(path: &Path) -> String {
        format!(
            "Another connection is writing to this database ({}); nothing was changed. \
             Open it again when that finishes.",
            path.display()
        )
    }

    #[test]
    fn a_board_opener_waits_for_a_migration_in_progress_and_then_finds_it_done() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);

        // Another opener partway through the same migration: its step has run and its
        // stamp is written, and neither is committed yet.
        let migrating = holder(&path);
        migrating
            .execute_batch("INSERT INTO marks (mark) VALUES ('the first opener');")
            .expect("the first opener's step");
        migrating
            .pragma_update(None, "user_version", SCHEMA_VERSION)
            .expect("the first opener's stamp");

        let waiting = opener("board-finds-it-done", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["board-finds-it-done"]);
        migrating
            .execute_batch("COMMIT;")
            .expect("the first opener commits");

        waiting
            .join()
            .expect("the opener's thread")
            .expect("an opener that waited for the migration could not open the board");
        assert_eq!(
            marks(&path),
            ["the first opener"],
            "an opener ran a step the file had already had"
        );
        assert_eq!(stamped(&path), SCHEMA_VERSION);
    }

    #[test]
    fn a_newer_stamp_committed_while_an_opener_waits_is_refused_and_left_as_it_is() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);

        // A newer build migrating the board while this one waits.
        let newer = holder(&path);
        newer
            .pragma_update(None, "user_version", SCHEMA_VERSION + 1)
            .expect("the newer build's stamp");
        let waiting = opener("board-newer-stamp", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["board-newer-stamp"]);
        newer
            .execute_batch("COMMIT;")
            .expect("the newer build commits");
        let before = tables(&path);

        // The early, unlocked check passed: the board read one behind when the opener
        // began. Only a second look under the lock sees what the newer build committed.
        match waiting.join().expect("the opener's thread") {
            Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, SCHEMA_VERSION + 1),
            Err(other) => panic!("the wrong error came back: {other}"),
            Ok(()) => panic!("an opener migrated a board a newer build had just stamped"),
        }
        assert_eq!(
            stamped(&path),
            SCHEMA_VERSION + 1,
            "an older build stamped a newer board back"
        );
        assert!(marks(&path).is_empty(), "the step ran on a newer board");
        assert_eq!(before, tables(&path));
    }

    #[test]
    fn an_opener_that_cannot_get_the_lock_fails_by_name_and_changes_nothing() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);
        let before = tables(&path);

        let writing = holder(&path);
        // Twenty retries: a short wait, so the holder outlasts it.
        let err = open_waiting(&path, 20, STEP).expect_err("an opener got a lock that was held");
        assert!(
            matches!(err, WorkError::Busy { .. }),
            "a held lock came back as something other than the named error: {err}"
        );
        assert_eq!(err.to_string(), the_named_sentence(&path));
        drop(writing);

        assert_eq!(stamped(&path), SCHEMA_VERSION - 1, "the board was stamped");
        assert!(marks(&path).is_empty(), "the step ran");
        assert_eq!(before, tables(&path), "the board's tables changed");
    }

    /// A file not yet in WAL, a reader that outlasts the wait for the switch (#428).
    #[test]
    fn a_board_opener_whose_switch_to_wal_is_outlasted_fails_by_name() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        let reader = Connection::open(&path).expect("the file");
        reader
            .execute_batch("CREATE TABLE held (x); BEGIN; SELECT count(*) FROM held;")
            .expect("a held read");
        let err = Store::open(&path)
            .map(|_| ())
            .expect_err("the switch got past a reader");
        assert!(
            matches!(&err, WorkError::Busy { path: named } if *named == path),
            "a held read came back as something other than the named error: {err}"
        );
        let mode: String = reader
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .expect("the mode");
        assert_ne!(mode.to_lowercase(), "wal", "the header changed");
    }

    /// A writer that outlasts the wait before the first read (#428).
    #[test]
    fn a_board_opener_whose_first_read_is_outlasted_fails_by_name() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        let holder = Connection::open(&path).expect("the file");
        holder
            .execute_batch("CREATE TABLE held (x); BEGIN EXCLUSIVE; INSERT INTO held VALUES (1);")
            .expect("the lock");
        let err = Store::open(&path)
            .map(|_| ())
            .expect_err("an opener read past an exclusive lock");
        assert!(
            matches!(&err, WorkError::Busy { path: named } if *named == path),
            "a held lock came back as something other than the named error: {err}"
        );
    }

    /// Where SQLite declines WAL, a reader blocks only the migration's commit (#428).
    #[test]
    fn a_board_migration_whose_commit_is_outlasted_in_rollback_mode_fails_by_name() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);
        let reader = Connection::open(&path).expect("the board");
        reader
            .execute_batch("PRAGMA journal_mode = DELETE; BEGIN; SELECT count(*) FROM marks;")
            .expect("a held read");

        // Not `configure`d, so it stays in the mode a volume that declines WAL leaves it in.
        let mut conn = Connection::open(&path).expect("the board");
        conn.busy_timeout(std::time::Duration::from_millis(20))
            .expect("a short wait");
        let err =
            Store::migrate(&mut conn, Some(&path), STEP).expect_err("a commit got past a reader");
        assert!(
            matches!(&err, WorkError::Busy { path: named } if *named == path),
            "a held read came back as something other than the named error: {err}"
        );
        drop(reader);
        assert_eq!(stamped(&path), SCHEMA_VERSION - 1, "the board was stamped");
        assert!(marks(&path).is_empty(), "the step ran");
    }

    #[test]
    fn two_openers_of_a_board_one_version_behind_run_its_step_once() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);

        let writing = holder(&path);
        let a = opener("board-step-once-a", &path, OUTWAITS_THE_HOLDER);
        let b = opener("board-step-once-b", &path, OUTWAITS_THE_HOLDER);
        until_waiting(&["board-step-once-a", "board-step-once-b"]);
        writing.execute_batch("ROLLBACK;").expect("let go");

        a.join()
            .expect("a thread")
            .expect("the first opener failed");
        b.join()
            .expect("a thread")
            .expect("the second opener failed");
        assert_eq!(marks(&path), ["step"], "the step ran other than once");
        assert_eq!(stamped(&path), SCHEMA_VERSION);
    }

    #[test]
    fn a_second_process_holding_the_write_lock_makes_a_board_opener_fail_by_name_and_then_migrate_once_it_lets_go(
    ) {
        let sqlite3 = Path::new("/usr/bin/sqlite3");
        if !sqlite3.exists() {
            eprintln!("skipped: /usr/bin/sqlite3 is not here to be the second process");
            return;
        }
        let dir = TempDir::new().expect("a temporary directory");
        let path = a_board_one_version_behind(&dir);
        // `-bail`, so a BEGIN that fails ends the process and its output rather than leaving
        // one that holds nothing.
        let mut other = std::process::Command::new(sqlite3)
            .arg("-bail")
            .arg(&path)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("the second process");
        let mut input = other.stdin.take().expect("its input");
        let mut output = std::io::BufReader::new(other.stdout.take().expect("its output"));
        std::io::Write::write_all(&mut input, b"BEGIN IMMEDIATE;\n.print locked\n")
            .expect("ask for the lock");
        // Known held when the other process says so, after its BEGIN succeeded. A probe of
        // our own raced it: sqlite3 waits for no lock, so a BEGIN landing while the probe held
        // one failed for good, and a probe failing for another reason read as the lock held.
        let mut said = String::new();
        std::io::BufRead::read_line(&mut output, &mut said).expect("its line");
        assert_eq!(said, "locked\n", "the other process did not take the lock");

        let err =
            open_waiting(&path, 20, STEP).expect_err("an opener got a lock another process held");
        assert_eq!(err.to_string(), the_named_sentence(&path));
        assert_eq!(stamped(&path), SCHEMA_VERSION - 1, "the board was stamped");

        std::io::Write::write_all(&mut input, b"ROLLBACK;\n").expect("let go");
        drop(input);
        assert!(other.wait().expect("the second process ends").success());

        open_waiting(&path, OUTWAITS_THE_HOLDER, STEP)
            .expect("the board did not migrate once the other process let go");
        assert_eq!(marks(&path), ["step"]);
        assert_eq!(stamped(&path), SCHEMA_VERSION);
    }

    /// Stress, and named as such: it is not the proof, the deterministic tests above are.
    /// Twenty rounds of two openers released together, each on `configure`'s own
    /// five-second wait.
    #[test]
    fn stress_two_board_openers_released_together_twenty_times_run_the_step_once() {
        for round in 0..20 {
            let dir = TempDir::new().expect("a temporary directory");
            let path = a_board_one_version_behind(&dir);
            let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
            let both: Vec<_> = (0..2)
                .map(|_| {
                    let (path, barrier) = (path.clone(), barrier.clone());
                    std::thread::spawn(move || {
                        let mut conn = Connection::open(&path)?;
                        Store::configure(&conn, Some(&path))?;
                        barrier.wait();
                        Store::migrate(&mut conn, Some(&path), STEP)
                    })
                })
                .collect();
            for opened in both {
                if let Err(err) = opened.join().expect("a thread") {
                    panic!("round {round}: an opener failed: {err}");
                }
            }
            assert_eq!(marks(&path), ["step"], "round {round}");
            assert_eq!(stamped(&path), SCHEMA_VERSION, "round {round}");
        }
    }
}

/// Spec 002 US4: a route, its rating and its end, with no word of the Task in any column.
#[cfg(test)]
mod route_tests {
    use super::*;
    use crate::model::{RouteRating, RouteRecord, RouteSource};
    use tempfile::TempDir;

    fn store() -> (TempDir, Store) {
        let dir = TempDir::new().expect("a temporary directory");
        let store = Store::open(&dir.path().join("work.sqlite3")).expect("a fresh board");
        (dir, store)
    }

    fn a_route(thread: Option<&str>) -> RouteRecord {
        RouteRecord {
            id: mint_id("route"),
            project_root: "/proj".into(),
            source: if thread.is_some() {
                RouteSource::Window
            } else {
                RouteSource::Shell
            },
            thread_id: thread.map(str::to_string),
            task_id: None,
            runtime_id: "codex".into(),
            profile_id: "codex-home".into(),
            rule: "rule:debugging".into(),
            overridden_rule: None,
            cwd: "/proj".into(),
            dirty_at_start: None,
            started_at: tervin_core::now(),
            ended_at: None,
            exit_code: None,
            signal: None,
            rating: None,
            rated_at: None,
        }
    }

    /// A board an earlier build of the routing branch stamped 14 has `routes` and none of
    /// spec 045's host columns; the step that follows gives it both.
    #[test]
    fn a_board_the_routing_branch_stamped_14_gains_the_host_columns() {
        let (dir, store) = store();
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let conn = Connection::open(&path).unwrap();
        for column in [
            "host_alias",
            "remote_repo",
            "remote_worktree",
            "supervisor_session",
            "host_key_fingerprint",
            "last_seen_at",
        ] {
            conn.execute_batch(&format!("ALTER TABLE tasks DROP COLUMN {column};"))
                .unwrap();
        }
        conn.execute_batch("PRAGMA user_version = 14;").unwrap();
        drop(conn);
        drop(Store::open(&path).expect("the board upgrades"));
        let conn = Connection::open(&path).unwrap();
        let has: bool = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'host_alias'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map(|n| n == 1)
            .unwrap();
        assert!(
            has,
            "a board stamped 14 by the routing branch has no host columns"
        );
    }

    #[test]
    fn a_board_file_at_the_previous_schema_upgrades_and_keeps_every_row() {
        let (dir, store) = store();
        let task = Task {
            id: TaskId::new(),
            project_root: "/proj".into(),
            spec_id: None,
            key: "T-1".into(),
            title: "Port allocation".into(),
            body: String::new(),
            status: TaskStatus::Ready,
            role_id: None,
            execution_mode: tervin_core::ExecutionMode::SingleAgent,
            isolation: tervin_core::Isolation::Worktree,
            branch: None,
            worktree: None,
            port: None,
            thread_id: None,
            created_at: tervin_core::now(),
            updated_at: tervin_core::now(),
            archived_at: None,
        };
        store
            .create_task(&task, &crate::MoveActor::Person)
            .expect("filed");
        drop(store);
        let path = dir.path().join("work.sqlite3");
        let earlier = Connection::open(&path).expect("the board");
        earlier
            // 14: the stamp before the routes step, which a later step no longer is.
            .execute_batch("DROP TABLE routes; PRAGMA user_version = 14;")
            .expect("the shape the previous schema wrote");
        drop(earlier);
        let store = Store::open(&path).expect("the upgrade");
        assert!(store.task(&task.id).expect("a read").is_some());
        assert!(store.routes().expect("a read").is_empty());
        let route = a_route(Some("thread-1"));
        store.record_route(&route).expect("recorded");
        assert_eq!(store.routes().expect("a read"), [route]);
    }

    #[test]
    fn the_routes_table_has_no_column_for_task_or_prompt_text() {
        let (_dir, store) = store();
        let conn = store.conn.lock();
        let mut stmt = conn
            .prepare("SELECT name FROM pragma_table_info('routes') ORDER BY cid")
            .expect("the columns");
        let columns: Vec<String> = stmt
            .query_map([], |row| row.get(0))
            .expect("read")
            .collect::<std::result::Result<_, _>>()
            .expect("read");
        assert_eq!(
            columns,
            [
                "id",
                "project_root",
                "source",
                "thread_id",
                "task_id",
                "runtime_id",
                "profile_id",
                "rule",
                "overridden_rule",
                "cwd",
                "dirty_at_start",
                "started_at",
                "ended_at",
                "exit_code",
                "signal",
                "rating",
                "rated_at",
            ]
        );
    }

    #[test]
    fn a_rating_changes_its_own_row_and_nothing_else() {
        let (_dir, store) = store();
        let one = a_route(Some("thread-1"));
        let two = a_route(Some("thread-2"));
        store.record_route(&one).expect("recorded");
        store.record_route(&two).expect("recorded");
        let rated = store
            .rate_thread_route("thread-1", RouteRating::WrongAgent)
            .expect("rated");
        assert_eq!(rated.rating, Some(RouteRating::WrongAgent));
        assert!(rated.rated_at.is_some());
        assert_eq!(
            RouteRecord {
                rating: None,
                rated_at: None,
                ..rated.clone()
            },
            one
        );
        assert_eq!(store.route(&two.id).expect("a read"), Some(two.clone()));
        // A second rating replaces the first.
        let again = store.rate_route(&one.id, RouteRating::Good).expect("rated");
        assert_eq!(again.rating, Some(RouteRating::Good));
        // A rating of nothing is refused and writes nothing.
        assert!(store.rate_route("route-none", RouteRating::Good).is_err());
        assert!(store
            .rate_thread_route("thread-none", RouteRating::Good)
            .is_err());
        assert_eq!(store.routes().expect("a read").len(), 2);
    }

    #[test]
    fn deleting_one_route_leaves_the_others() {
        let (_dir, store) = store();
        let one = a_route(None);
        let two = a_route(None);
        store.record_route(&one).expect("recorded");
        store.record_route(&two).expect("recorded");
        store.delete_route(&one.id).expect("deleted");
        assert_eq!(store.routes().expect("a read"), std::slice::from_ref(&two));
        assert!(store.delete_route(&one.id).is_err(), "deleted twice");
        assert_eq!(store.clear_routes().expect("cleared"), 1);
        assert!(store.routes().expect("a read").is_empty());
    }

    #[test]
    fn a_shell_route_is_finished_with_its_exit_and_signal_and_one_thread_holds_one_row() {
        let (_dir, store) = store();
        let shell = a_route(None);
        store.record_route(&shell).expect("recorded");
        let ended = tervin_core::now();
        store
            .finish_route(&shell.id, ended, None, Some(2))
            .expect("finished");
        let read = store.route(&shell.id).expect("a read").expect("the row");
        assert_eq!(read.ended_at, Some(ended));
        assert_eq!(read.signal, Some(2));
        assert_eq!(read.exit_code, None);
        assert!(store
            .finish_route("route-none", ended, Some(0), None)
            .is_err());
        let window = a_route(Some("thread-1"));
        store.record_route(&window).expect("recorded");
        assert!(
            store.record_route(&a_route(Some("thread-1"))).is_err(),
            "a second row for one Thread"
        );
        assert_eq!(
            store.thread_route("thread-1").expect("a read"),
            Some(window)
        );
    }

    #[test]
    fn a_route_names_a_deleted_task_as_none_rather_than_failing() {
        let (_dir, store) = store();
        let mut route = a_route(None);
        route.task_id = Some(TaskId::new());
        store.record_route(&route).expect("recorded");
        assert_eq!(
            store
                .route(&route.id)
                .expect("a read")
                .expect("the row")
                .task_id,
            None
        );
    }

    #[test]
    fn open_current_creates_no_file_and_refuses_another_stamp_untouched() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        assert!(Store::open_current(&path).is_err());
        assert!(!path.exists(), "an absent board was created");

        drop(Store::open(&path).expect("a fresh board"));
        let earlier = Connection::open(&path).expect("the board");
        earlier
            .execute_batch(&format!("PRAGMA user_version = {};", SCHEMA_VERSION - 1))
            .expect("an older stamp");
        drop(earlier);
        let refused = Store::open_current(&path).err().expect("an older board");
        assert!(
            refused.to_string().contains("open Tervin once"),
            "{refused}"
        );
        let stamp: i64 = Connection::open(&path)
            .expect("the board")
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("the stamp");
        assert_eq!(stamp, SCHEMA_VERSION - 1, "the board was migrated");
    }

    #[test]
    fn open_current_leaves_a_rollback_journal_board_in_its_mode_when_a_rating_matches_nothing() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = dir.path().join("work.sqlite3");
        drop(Store::open(&path).expect("a fresh board"));
        let restored = Connection::open(&path).expect("the board");
        let mode: String = restored
            .pragma_update_and_check(None, "journal_mode", "DELETE", |row| row.get(0))
            .expect("rollback journal");
        assert_eq!(mode, "delete");
        drop(restored);

        let store = Store::open_current(&path).expect("a current board");
        assert!(store.rate_route("route-none", RouteRating::Good).is_err());
        drop(store);
        let mode: String = Connection::open(&path)
            .expect("the board")
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .expect("the mode");
        assert_eq!(
            mode, "delete",
            "the CLI's open switched the board's journal"
        );
    }

    /// Spec 030, R3.2: a claim must outlive a power loss, and nothing else on the connection
    /// may pay for it. That the disk obeys is SQLite's and the drive's to keep, not seen here.
    #[test]
    fn the_claim_leaves_the_board_connection_at_normal_after_it_commits_and_after_it_fails() {
        let (_dir, store) = store();
        let at = tervin_core::now();
        let draft = RoutineDraft {
            id: None,
            name: "Nightly".into(),
            at: "02:00".into(),
            days: vec![crate::routines::Day::Mon],
            profile_id: "p".into(),
            enabled: false,
        };
        let made = store
            .save_routine("/p", &draft, (None, None), at)
            .expect("saved");
        let on = RoutineDraft {
            id: Some(made.id),
            enabled: true,
            ..draft
        };
        let routine = store
            .save_routine("/p", &on, (None, None), at)
            .expect("turned on");
        let flushes = || {
            let conn = store.conn.lock();
            let read = |name: &str| -> i64 {
                conn.pragma_query_value(None, name, |row| row.get(0))
                    .expect("a pragma")
            };
            (
                read("synchronous"),
                read("fullfsync"),
                read("checkpoint_fullfsync"),
            )
        };
        assert_eq!(flushes(), (1, 0, 1), "NORMAL, and checkpoints flushed");
        assert!(store
            .claim_fire(&routine, "2026-11-16", at)
            .expect("claimed")
            .is_some());
        assert_eq!(flushes(), (1, 0, 1));
        store
            .conn
            .lock()
            .execute_batch("DROP TABLE routine_fire_tasks; DROP TABLE routine_fires;")
            .expect("dropped");
        store
            .claim_fire(&routine, "2026-11-17", at)
            .expect_err("no table to claim in");
        assert_eq!(flushes(), (1, 0, 1));
        assert!(
            store.conn.lock().is_autocommit(),
            "a transaction was left open"
        );
    }

    /// The order both rest on, which no test can watch a disk for. A switch turned off is
    /// here too: one a power loss turned on again would launch agents (review finding 6).
    #[test]
    fn a_claim_and_a_save_are_made_with_both_flushes_on() {
        let source = include_str!("store.rs");
        let of = |from: &str, to: &str| {
            source
                .split_once(from)
                .and_then(|(_, rest)| rest.split_once(to))
                .unwrap_or_else(|| panic!("no {from}"))
                .0
        };
        for (from, to) in [
            ("pub fn save_routine(", "pub fn routines("),
            ("pub fn claim_fire(", "pub fn record_missed("),
        ] {
            assert!(of(from, to).contains("flushed(&mut "), "{from}");
        }
        let body = of("\nfn flushed<", "\n}\n");
        let at = |text: &str| body.find(text).unwrap_or_else(|| panic!("no {text}"));
        assert!(at("\"synchronous\", \"FULL\"") < at("write(conn)"));
        assert!(at("\"fullfsync\", \"ON\"") < at("write(conn)"));
        assert!(at("write(conn)") < at("\"fullfsync\", \"OFF\""));
        assert!(at("write(conn)") < at("\"synchronous\", \"NORMAL\""));
    }
}
