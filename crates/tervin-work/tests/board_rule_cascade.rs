//! Board rules acting on a real board file (spec 012, US6; plan.md part A2).
//!
//! Every test here opens a real SQLite file in a temporary directory, because the
//! claims are about what one change's transaction commits and what a second handle on
//! the same file sees. One test runs a second process, re-executing this binary, since
//! "two windows" is two processes and not two threads.

use rusqlite::Connection;
use std::path::Path;
use tempfile::TempDir;
use tervin_core::{ExecutionMode, Isolation, TaskId, ThreadId, Timestamp, Verdict};
use tervin_work::{
    BoardRule, BoardRuleDraft, MoveActor, Store, Task, TaskStatus, WorkError, RULE_MOVES_PER_CHANGE,
};

const PROJECT: &str = "/proj";

fn board() -> (TempDir, Store) {
    let dir = TempDir::new().expect("a temporary directory");
    let store = Store::open(&dir.path().join("work.sqlite3")).expect("a fresh board");
    (dir, store)
}

fn file_of(dir: &TempDir) -> std::path::PathBuf {
    dir.path().join("work.sqlite3")
}

fn a_task(store: &Store, key: &str, status: TaskStatus) -> Task {
    let now = tervin_core::now();
    let task = Task {
        id: TaskId::new(),
        project_root: PROJECT.to_string(),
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
    };
    store
        .create_task(&task, &MoveActor::Person)
        .expect("a filed card");
    task
}

fn a_rule(store: &Store, when: TaskStatus, to: TaskStatus) -> BoardRule {
    store
        .save_board_rule(
            PROJECT,
            &BoardRuleDraft {
                id: None,
                when_status: when,
                move_to: to,
                enabled: true,
                seen_tripped_at: None,
            },
            tervin_core::now(),
        )
        .expect("a saved rule")
}

fn rule_moves(store: &Store, task: &Task) -> Vec<(TaskStatus, String)> {
    store
        .transitions(&task.id)
        .expect("a history")
        .into_iter()
        .filter_map(|t| match t.actor {
            MoveActor::Automation { rule_id } => Some((t.to_status, rule_id)),
            _ => None,
        })
        .collect()
}

fn rule_by_id(store: &Store, id: &str) -> BoardRule {
    store
        .board_rules(PROJECT)
        .expect("the rules")
        .into_iter()
        .find(|rule| rule.id == id)
        .expect("the rule is still stored")
}

#[test]
fn two_rules_moving_one_card_between_ready_and_ready_for_agent_stop_at_the_first_rules_eleventh_move(
) {
    let (dir, store) = board();
    let a = a_rule(&store, TaskStatus::Ready, TaskStatus::ReadyForAgent);
    let b = a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Ready);
    let task = a_task(&store, "AUTH-107", TaskStatus::Backlog);

    let at = tervin_core::now();
    let moved = store
        .move_task(&task.id, TaskStatus::Ready, &MoveActor::Person, None, at)
        .expect("the person's move");

    // Read back through a second handle on the file: what it sees is what committed.
    let other = Store::open(&file_of(&dir)).expect("a second handle");
    let stored = other.task(&task.id).expect("a read").expect("the card");
    assert_eq!(
        stored.status,
        TaskStatus::Ready,
        "A's 11th move was not made"
    );
    assert_eq!(
        moved, stored,
        "the move answers with the card as the cascade left it"
    );

    let history = other.transitions(&task.id).expect("a history");
    assert_eq!(
        history.len(),
        1 + 1 + 20,
        "creation, the person's move, twenty rule moves"
    );
    assert_eq!(history[1].actor, MoveActor::Person);
    let by_rule = rule_moves(&other, &task);
    assert_eq!(by_rule.iter().filter(|(_, id)| *id == a.id).count(), 10);
    assert_eq!(by_rule.iter().filter(|(_, id)| *id == b.id).count(), 10);

    assert!(!rule_by_id(&other, &a.id).enabled, "A tripped and is off");
    assert_eq!(rule_by_id(&other, &a.id).tripped_at, Some(at));
    assert!(
        rule_by_id(&other, &b.id).enabled,
        "B never reached an eleventh move"
    );
}

#[test]
fn a_tripped_rule_is_off_and_its_sub_names_the_task_the_count_and_the_minute() {
    let (_dir, store) = board();
    let a = a_rule(&store, TaskStatus::Ready, TaskStatus::ReadyForAgent);
    a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Ready);
    let task = a_task(&store, "AUTH-107", TaskStatus::Backlog);
    let at = tervin_core::now();
    store
        .move_task(&task.id, TaskStatus::Ready, &MoveActor::Person, None, at)
        .expect("the person's move");

    let tripped = rule_by_id(&store, &a.id);
    assert!(!tripped.enabled);
    let minute = at.with_timezone(&chrono::Local).format("%H:%M").to_string();
    assert_eq!(
        tripped.sub,
        format!(
            "Turned itself off at {minute}: it moved AUTH-107 {RULE_MOVES_PER_CHANGE} times after one change, and its {}th move was not made.",
            RULE_MOVES_PER_CHANGE + 1
        )
    );
}

#[test]
fn a_rule_move_is_recorded_with_the_rule_as_its_actor_and_never_as_a_person() {
    let (_dir, store) = board();
    let rule = a_rule(&store, TaskStatus::Blocked, TaskStatus::Ready);
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    store
        .move_task(
            &task.id,
            TaskStatus::Blocked,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the person's move");

    let history = store.transitions(&task.id).expect("a history");
    let last = history.last().expect("a row");
    assert_eq!(last.from_status, Some(TaskStatus::Blocked));
    assert_eq!(last.to_status, TaskStatus::Ready);
    assert_eq!(
        last.actor,
        MoveActor::Automation {
            rule_id: rule.id.clone()
        }
    );
    assert_ne!(last.actor, MoveActor::Person);
    // And the columns say so for a reader of the file that has no `MoveActor`.
    let conn = Connection::open(store.path().expect("a file")).expect("the board");
    let (kind, name): (String, String) = conn
        .query_row(
            "SELECT actor_kind, actor_name FROM task_transitions WHERE id = ?1",
            [&last.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("the row");
    assert_eq!(
        (kind.as_str(), name.as_str()),
        ("automation", rule.id.as_str())
    );
}

#[test]
fn the_first_rule_to_move_a_card_ends_the_turn_of_the_rules_after_it() {
    let (_dir, store) = board();
    let first = a_rule(&store, TaskStatus::Ready, TaskStatus::Blocked);
    a_rule(&store, TaskStatus::Ready, TaskStatus::ReadyForAgent);
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    let moved = store
        .move_task(
            &task.id,
            TaskStatus::Ready,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the person's move");
    assert_eq!(moved.status, TaskStatus::Blocked);
    assert_eq!(
        rule_moves(&store, &task),
        vec![(TaskStatus::Blocked, first.id)]
    );
}

#[test]
fn each_status_writer_returns_the_task_as_its_cascade_left_it() {
    let (_dir, store) = board();
    a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Blocked);

    // A person's move.
    let dragged = a_task(&store, "T-1", TaskStatus::Backlog);
    let moved = store
        .move_task(
            &dragged.id,
            TaskStatus::ReadyForAgent,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the move");
    assert_eq!(moved.status, TaskStatus::Blocked);
    assert_eq!(Some(moved), store.task(&dragged.id).expect("a read"));

    // A Send back with no live Thread.
    let reviewed = in_review(&store, "T-2", None);
    let returned = store
        .decide_verdict(
            &reviewed,
            None,
            Verdict::SendBack,
            Some("Fix the port."),
            false,
            tervin_core::now(),
            |_| Ok(()),
        )
        .expect("the verdict");
    assert_eq!(returned.status, TaskStatus::Blocked);
    assert_eq!(Some(returned), store.task(&reviewed.id).expect("a read"));

    // A retained Send back whose session ended during delivery.
    let live = in_review(&store, "T-3", Some(ThreadId::new()));
    let sent_back = store
        .decide_verdict(
            &live,
            None,
            Verdict::SendBack,
            Some("Fix the port."),
            true,
            tervin_core::now(),
            |_| Ok(()),
        )
        .expect("the verdict");
    assert_eq!(
        sent_back.status,
        TaskStatus::InProgress,
        "no rule may name In progress"
    );
    let recovered = store
        .recover_ended_return(&sent_back, tervin_core::now())
        .expect("the recovery");
    assert_eq!(recovered.status, TaskStatus::Blocked);
    assert_eq!(Some(recovered), store.task(&live.id).expect("a read"));
}

/// A card in Review with its Pr gate open, the way the board puts one there.
fn in_review(store: &Store, key: &str, thread: Option<ThreadId>) -> Task {
    let task = a_task(store, key, TaskStatus::InProgress);
    if let Some(thread) = thread {
        let mut claimed = task.clone();
        claimed.thread_id = Some(thread);
        store.update_task(&claimed).expect("the Thread recorded");
    }
    store
        .move_task(
            &task.id,
            TaskStatus::InReview,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("into Review")
}

#[test]
fn a_launch_and_a_creation_fire_no_rule_and_a_same_status_move_fires_none() {
    let (_dir, store) = board();
    // A rule on every status a rule may wait on, each moving somewhere legal.
    a_rule(&store, TaskStatus::Backlog, TaskStatus::Blocked);
    a_rule(&store, TaskStatus::Ready, TaskStatus::Blocked);
    a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Blocked);
    a_rule(&store, TaskStatus::Blocked, TaskStatus::Backlog);
    a_rule(&store, TaskStatus::Cancelled, TaskStatus::Backlog);

    let created = a_task(&store, "T-1", TaskStatus::ReadyForAgent);
    assert_eq!(
        store
            .task(&created.id)
            .expect("a read")
            .expect("the card")
            .status,
        TaskStatus::ReadyForAgent,
        "a creation is not a move into a status"
    );

    let same = store
        .move_task(
            &created.id,
            TaskStatus::ReadyForAgent,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("a drop back into its own column");
    assert_eq!(same.status, TaskStatus::ReadyForAgent);

    let thread = ThreadId::new();
    store
        .claim_task_launch(&same, &[], None, &thread)
        .expect("a launch claim");
    let launched = store
        .finish_task_launch(
            &created.id,
            &thread,
            "task/t-1",
            "/wt/t-1",
            None,
            Isolation::Worktree,
        )
        .expect("a launch");
    assert_eq!(launched.status, TaskStatus::InProgress);
    assert!(
        rule_moves(&store, &created).is_empty(),
        "no rule moved the card"
    );
}

#[test]
fn a_rule_naming_in_progress_or_in_review_or_ending_a_task_is_refused() {
    let (_dir, store) = board();
    let refused = |when, to| {
        store.save_board_rule(
            PROJECT,
            &BoardRuleDraft {
                id: None,
                when_status: when,
                move_to: to,
                enabled: true,
                seen_tripped_at: None,
            },
            tervin_core::now(),
        )
    };
    for (when, to, sentence) in [
        (
            TaskStatus::Ready,
            TaskStatus::InProgress,
            "A rule cannot launch; In progress is entered by a launch.",
        ),
        (
            TaskStatus::Blocked,
            TaskStatus::InProgress,
            "A rule cannot launch; In progress is entered by a launch.",
        ),
        (
            TaskStatus::Ready,
            TaskStatus::InReview,
            "A rule cannot move a Task into In review: entering it opens a verdict gate.",
        ),
        (
            TaskStatus::Ready,
            TaskStatus::Cancelled,
            "A rule cannot end a Task: Done and Cancelled are a verdict's or a person's.",
        ),
        (
            TaskStatus::InReview,
            TaskStatus::Blocked,
            "A rule cannot wait on In review: what happens there is a verdict's.",
        ),
        (
            TaskStatus::InProgress,
            TaskStatus::Blocked,
            "A rule cannot wait on In progress: a launch enters it, and a launch fires no rule.",
        ),
        (
            TaskStatus::ReadyForAgent,
            TaskStatus::Backlog,
            "The board does not allow a move from ready_for_agent to backlog.",
        ),
    ] {
        match refused(when, to) {
            Err(WorkError::Invalid(said)) => assert_eq!(said, sentence),
            other => panic!("{when:?} to {to:?} was not refused: {other:?}"),
        }
    }
    // A Done card leaves only by reopening into In progress, so no rule may wait on it.
    for to in [
        TaskStatus::Backlog,
        TaskStatus::Ready,
        TaskStatus::ReadyForAgent,
        TaskStatus::Blocked,
    ] {
        assert!(refused(TaskStatus::Done, to).is_err(), "done to {to:?}");
    }
    assert!(
        store.board_rules(PROJECT).expect("the rules").is_empty(),
        "nothing was saved"
    );
}

/// Every row of every table but the ones a cascade may write, as text.
fn everything_but_moves(path: &Path) -> Vec<String> {
    let conn = Connection::open(path).expect("the board");
    let mut out = Vec::new();
    for (table, columns) in [
        ("tasks", "id, project_root, spec_id, key, title, body, role_id, execution_mode, isolation, branch, worktree, port, thread_id, created_at, archived_at, plan_id"),
        ("gate_requests", "*"),
        ("verdicts", "*"),
        ("task_criteria", "*"),
        ("specs", "*"),
        ("roles", "*"),
        ("plan_approvals", "*"),
    ] {
        let mut stmt = conn
            .prepare(&format!("SELECT {columns} FROM {table} ORDER BY rowid"))
            .expect("a statement");
        let width = stmt.column_count();
        let rows = stmt
            .query_map([], |row| {
                let mut line = format!("{table}:");
                for i in 0..width {
                    let value: rusqlite::types::Value = row.get(i)?;
                    line.push_str(&format!(" {value:?}"));
                }
                Ok(line)
            })
            .expect("rows");
        out.extend(rows.map(|row| row.expect("a row")));
    }
    out
}

#[test]
fn a_cascade_writes_only_moves_and_the_rules_own_row() {
    let (dir, store) = board();
    let a = a_rule(&store, TaskStatus::Ready, TaskStatus::ReadyForAgent);
    a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Ready);
    // A card with a launch claim, a recorded port, a worktree and an open Review beside
    // it, so a cascade that touched any of them would show.
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    let mut held = task.clone();
    held.thread_id = Some(ThreadId::new());
    held.branch = Some("task/t-1".into());
    held.worktree = Some("/wt/t-1".into());
    store.update_task(&held).expect("launch facts");
    let reviewed = in_review(&store, "T-2", None);

    let before = everything_but_moves(&file_of(&dir));
    let transitions_before = store.transitions(&task.id).expect("a history").len();
    store
        .move_task(
            &task.id,
            TaskStatus::Ready,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the person's move");
    let after = everything_but_moves(&file_of(&dir));

    assert_eq!(
        before, after,
        "no gate, verdict, claim, worktree, port or other row changed"
    );
    let history = store.transitions(&task.id).expect("a history");
    assert!(history[transitions_before + 1..]
        .iter()
        .all(|t| matches!(t.actor, MoveActor::Automation { .. })));
    assert!(store
        .transitions(&reviewed.id)
        .expect("a history")
        .iter()
        .all(|t| !matches!(t.actor, MoveActor::Automation { .. })));
    assert!(
        !rule_by_id(&store, &a.id).enabled,
        "the rule's own row is the one other write"
    );
}

/// The source scan IPC B5 keeps as a supplementary check: the rules and the cascade that
/// acts on them name no function that requests or answers a gate, records a verdict or
/// claims a launch. The behaviour test above is the one that holds the claim.
#[test]
fn the_rules_and_their_cascade_name_no_gate_verdict_or_launch_function() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let rules = std::fs::read_to_string(src.join("board_rules.rs")).expect("board_rules.rs");
    let store = std::fs::read_to_string(src.join("store.rs")).expect("store.rs");
    let start = store.find("fn fire_board_rules(").expect("the cascade");
    let end = start + store[start..].find("\n}\n").expect("the cascade's end");
    let cascade = &store[start..end];
    for name in [
        "request_gate",
        "answer_gate",
        "insert_gate",
        "decide_verdict",
        "record_verdict",
        "claim_task_launch",
        "finish_task_launch",
    ] {
        assert!(!rules.contains(name), "board_rules.rs names {name}");
        assert!(!cascade.contains(name), "the cascade names {name}");
    }
}

#[test]
fn a_board_file_stamped_before_board_rules_still_moves_its_cards() {
    // The stamp stays at 5 until the first of 012, 030 and 031 lands, so a file an
    // earlier build stamped 5 never runs the batch and holds no `board_rules`.
    let (dir, store) = board();
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    drop(store);
    Connection::open(file_of(&dir))
        .expect("the board")
        .execute_batch("DROP TABLE board_rules;")
        .expect("the file an earlier build made");
    let store = Store::open(&file_of(&dir)).expect("the board again");
    let moved = store
        .move_task(
            &task.id,
            TaskStatus::Ready,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the move");
    assert_eq!(moved.status, TaskStatus::Ready);
}

#[test]
fn a_tripped_rule_turns_on_again_only_from_a_draft_that_saw_its_trip() {
    let (_dir, store) = board();
    let a = a_rule(&store, TaskStatus::Ready, TaskStatus::ReadyForAgent);
    a_rule(&store, TaskStatus::ReadyForAgent, TaskStatus::Ready);
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    store
        .move_task(
            &task.id,
            TaskStatus::Ready,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .expect("the person's move");
    let tripped = rule_by_id(&store, &a.id);
    let draft = |enabled, seen: Option<Timestamp>| BoardRuleDraft {
        id: Some(a.id.clone()),
        when_status: a.when_status,
        move_to: a.move_to,
        enabled,
        seen_tripped_at: seen,
    };

    // An ordinary save keeps it off and keeps the trip.
    let kept = store
        .save_board_rule(PROJECT, &draft(false, None), tervin_core::now())
        .expect("a save");
    assert!(!kept.enabled);
    assert_eq!(kept.tripped_at, tripped.tripped_at);
    assert_eq!(kept.sub, tripped.sub);

    // An editor that opened before the trip cannot turn it on.
    let minute = tripped
        .tripped_at
        .expect("a trip")
        .with_timezone(&chrono::Local)
        .format("%H:%M")
        .to_string();
    match store.save_board_rule(PROJECT, &draft(true, None), tervin_core::now()) {
        Err(WorkError::Invalid(said)) => assert_eq!(
            said,
            format!("This rule turned itself off at {minute} after this editor opened. Read its row, then turn it on again.")
        ),
        other => panic!("a stale editor turned the rule on: {other:?}"),
    }
    assert!(!rule_by_id(&store, &a.id).enabled);

    // From a row that showed the trip, it turns on and the trip is cleared.
    let on = store
        .save_board_rule(
            PROJECT,
            &draft(true, tripped.tripped_at),
            tervin_core::now(),
        )
        .expect("a save");
    assert!(on.enabled);
    assert_eq!(on.tripped_at, None);
    assert_eq!(on.sub, "");
    assert_eq!(on, rule_by_id(&store, &a.id));

    // And a rule of another project is not this one's to edit.
    assert!(store
        .save_board_rule("/elsewhere", &draft(false, None), tervin_core::now())
        .is_err());
}

/// The second window, when this binary is run as one.
const CHILD_FILE: &str = "TERVIN_BOARD_RULES_CHILD_FILE";
const CHILD_TASKS: &str = "TERVIN_BOARD_RULES_CHILD_TASKS";

#[test]
fn two_changes_from_two_handles_on_one_file_each_count_their_own_cascade() {
    if let Ok(path) = std::env::var(CHILD_FILE) {
        let store = Store::open(Path::new(&path)).expect("the child's handle");
        for id in std::env::var(CHILD_TASKS)
            .expect("the child's cards")
            .split(',')
        {
            store
                .move_task(
                    &TaskId::from_external(id),
                    TaskStatus::Blocked,
                    &MoveActor::Person,
                    None,
                    tervin_core::now(),
                )
                .expect("the child's move");
        }
        return;
    }

    let (dir, store) = board();
    let rule = a_rule(&store, TaskStatus::Blocked, TaskStatus::Ready);
    // Twelve changes in all, more than the bound, six from each process.
    let cards: Vec<Task> = (1..=12)
        .map(|n| a_task(&store, &format!("T-{n}"), TaskStatus::Backlog))
        .collect();
    let (theirs, mine) = cards.split_at(6);

    let child = std::process::Command::new(std::env::current_exe().expect("this test binary"))
        .args([
            "--exact",
            "two_changes_from_two_handles_on_one_file_each_count_their_own_cascade",
            "--nocapture",
        ])
        .env(CHILD_FILE, file_of(&dir))
        .env(
            CHILD_TASKS,
            theirs
                .iter()
                .map(|t| t.id.as_str())
                .collect::<Vec<_>>()
                .join(","),
        )
        .spawn()
        .expect("the second process");
    for task in mine {
        store
            .move_task(
                &task.id,
                TaskStatus::Blocked,
                &MoveActor::Person,
                None,
                tervin_core::now(),
            )
            .expect("this process's move");
    }
    let status = child
        .wait_with_output()
        .expect("the second process ended")
        .status;
    assert!(status.success(), "the second process failed: {status}");

    let stored = rule_by_id(&store, &rule.id);
    assert!(
        stored.enabled,
        "twelve changes are twelve cascades of one move each"
    );
    assert_eq!(stored.tripped_at, None);
    for task in &cards {
        assert_eq!(
            store
                .task(&task.id)
                .expect("a read")
                .expect("the card")
                .status,
            TaskStatus::Ready
        );
        assert_eq!(
            rule_moves(&store, task),
            vec![(TaskStatus::Ready, rule.id.clone())]
        );
    }
}

#[test]
fn an_open_handle_refuses_a_move_once_a_later_build_has_stamped_the_file() {
    // A window keeps its handle open; a later build migrates the shared file under it. The
    // cascade reads rule rows whose meaning that build may have changed, so the change is
    // refused in its own transaction rather than acted on by this build's reading.
    let (dir, store) = board();
    a_rule(&store, TaskStatus::Ready, TaskStatus::Blocked);
    let task = a_task(&store, "T-1", TaskStatus::Backlog);
    let later = Connection::open(file_of(&dir)).expect("the later build's connection");
    let stamp: i64 = later
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .expect("the stamp");
    later
        .pragma_update(None, "user_version", stamp + 1)
        .expect("the later build's step");

    match store.move_task(
        &task.id,
        TaskStatus::Ready,
        &MoveActor::Person,
        None,
        tervin_core::now(),
    ) {
        Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, stamp + 1),
        other => panic!("the move was not refused: {other:?}"),
    }
    let stored: String = later
        .query_row(
            "SELECT status FROM tasks WHERE id = ?1",
            [task.id.as_str()],
            |row| row.get(0),
        )
        .expect("the card");
    assert_eq!(stored, "backlog", "nothing was written");
}

#[test]
fn an_open_handle_refuses_board_rule_reads_and_writes_once_a_later_build_has_stamped_the_file() {
    // The Settings rows read and write rule rows by this build's meaning of them, as the
    // cascade does, so a handle opened before a later build migrated the file refuses both
    // rather than listing or editing rows past that build's step (T033).
    let (dir, store) = board();
    let rule = a_rule(&store, TaskStatus::Ready, TaskStatus::Blocked);
    let later = Connection::open(file_of(&dir)).expect("the later build's connection");
    let stamp: i64 = later
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .expect("the stamp");
    later
        .pragma_update(None, "user_version", stamp + 1)
        .expect("the later build's step");

    match store.board_rules(PROJECT) {
        Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, stamp + 1),
        other => panic!("the listing was not refused: {other:?}"),
    }
    let edit = BoardRuleDraft {
        id: Some(rule.id.clone()),
        when_status: TaskStatus::Ready,
        move_to: TaskStatus::Backlog,
        enabled: false,
        seen_tripped_at: None,
    };
    for draft in [edit.clone(), BoardRuleDraft { id: None, ..edit }] {
        match store.save_board_rule(PROJECT, &draft, tervin_core::now()) {
            Err(WorkError::FutureSchema { found, .. }) => assert_eq!(found, stamp + 1),
            other => panic!("the save was not refused: {other:?}"),
        }
    }
    let stored: (i64, String) = later
        .query_row(
            "SELECT count(*), max(move_to) FROM board_rules",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .expect("the rules");
    assert_eq!(stored, (1, "blocked".to_string()), "nothing was written");
}

#[test]
fn a_rule_saved_on_a_file_made_before_board_rules_is_refused_and_says_why() {
    // While the stamp stays at 5 such a file has no table, and this build adds none to a
    // file it did not create: the save says so rather than failing on a missing table.
    let (dir, store) = board();
    drop(store);
    Connection::open(file_of(&dir))
        .expect("the board")
        .execute_batch("DROP TABLE board_rules;")
        .expect("the file an earlier build made");
    let store = Store::open(&file_of(&dir)).expect("the board again");
    match store.save_board_rule(
        PROJECT,
        &BoardRuleDraft {
            id: None,
            when_status: TaskStatus::Ready,
            move_to: TaskStatus::Blocked,
            enabled: true,
            seen_tripped_at: None,
        },
        tervin_core::now(),
    ) {
        Err(WorkError::Invalid(why)) => assert!(why.contains("before board rules"), "{why}"),
        other => panic!("the save was not refused by name: {other:?}"),
    }
    assert_eq!(
        store.board_rules(PROJECT).expect("a board with no rules"),
        []
    );
}
