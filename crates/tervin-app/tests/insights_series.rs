//! `insights_series` (spec 011): verdict outcomes and board gate waits for the open project
//! over one window, and what the host refuses or keeps to itself on the way.
//!
//! Driven through `work::read_insights`, the command's body, for the reason
//! `roles_and_what_a_delete_costs.rs` gives: a command takes a `State`, a `State` exists only
//! inside a webview call, and a rule only a command can reach is a rule no test can drive. The
//! wrapper adds the project key, `tervin_core::now()` and the blocking pool, nothing else.
//!
//! A real board file in a real temporary directory throughout. Values no board writer produces,
//! and a dropped table, are written on that same file through a second connection.
//!
//! **The store's own tests hold the classification** (`tervin-work`'s `store.rs`, the insights
//! section): scope precedence, each exclusion, the median. What is here is what the host
//! decides: the window, the refusal, a member failing alone, what text leaves, and that the
//! MCP server does not offer it.

use jiff::SignedDuration;
use serde_json::json;
use tervin_app::routines::{RoutineOutcomes, ThreadNow};
use tervin_app::work::{
    self, InsightsSeries, Member, CYCLES_UNREAD, GATES_UNREAD, REFUSED_WINDOW, ROUTINES_UNREAD,
    VERDICTS_UNREAD, VERDICT_LIST_UNREAD,
};
use tervin_core::Timestamp;
use tervin_work::{
    mint_id, CycleTimes, Day, DeadlineKind, ExecutionMode, FireOutcome, FireTaskOutcome,
    GateAnswer, GateKind, GateRequest, GateWaits, Isolation, MoveActor, RoutineDraft,
    RoutineFireTask, Store as Board, Task, TaskId, TaskStatus, Verdict, VerdictCounts,
    VerdictRecord,
};

const PROJECT: &str = "/work/tervin";

/// Text no answer may carry, planted in every stored field a read passes near.
const SENTINEL: &str = "SENTINEL-c0ffee";

struct Fixture {
    dir: tempfile::TempDir,
    board: Board,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("a temporary directory");
        let board = Board::open(&dir.path().join("board.sqlite3")).expect("a board");
        Self { dir, board }
    }

    /// The board's own file, through a second connection, for what no writer produces.
    fn sql(&self, statement: &str) {
        rusqlite::Connection::open(self.dir.path().join("board.sqlite3"))
            .expect("the board's file")
            .execute_batch(statement)
            .expect("the statement");
    }

    fn task(&self, project: &str, key: &str, title: &str) -> Task {
        let now = tervin_core::now();
        let task = Task {
            id: TaskId::new(),
            project_root: project.to_string(),
            spec_id: None,
            key: key.to_string(),
            title: title.to_string(),
            body: String::new(),
            status: TaskStatus::InReview,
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
        self.board
            .create_task(&task, &MoveActor::Person)
            .expect("filed");
        task
    }

    fn verdict(&self, task: &Task, verdict: Verdict, at: Timestamp, note: &str) -> String {
        let id = mint_id("vd");
        self.board
            .record_verdict(&VerdictRecord {
                id: id.clone(),
                task_id: task.id.clone(),
                verdict,
                note: Some(note.to_string()),
                head: None,
                base: None,
                actor: MoveActor::Person,
                created_at: at,
            })
            .expect("a verdict");
        id
    }

    fn gate(&self, task: &Task, requested: Timestamp, answered: Option<Timestamp>, summary: &str) {
        self.board
            .request_gate(&GateRequest {
                id: mint_id("gate"),
                kind: GateKind::Pr,
                task_id: Some(task.id.clone()),
                spec_id: None,
                thread_id: None,
                summary: summary.to_string(),
                deadline_kind: DeadlineKind::NothingWaiting,
                requested_at: requested,
                answered_at: answered,
                answer: answered.map(|_| GateAnswer::Approve),
            })
            .expect("a gate");
    }
}

fn at(rfc3339: &str) -> Timestamp {
    Timestamp::parse_rfc3339(rfc3339).expect("a fixed instant")
}

fn read(fixture: &Fixture, since: &str, now: Timestamp) -> InsightsSeries {
    work::read_insights(&fixture.board, PROJECT, since, now, |_| ThreadNow::Other)
        .expect("answered")
}

fn verdicts(answer: &InsightsSeries) -> VerdictCounts {
    match &answer.verdicts {
        Member::Ok(counts) => *counts,
        Member::Failed(why) => panic!("the verdicts failed: {why}"),
    }
}

fn gate_waits(answer: &InsightsSeries) -> GateWaits {
    match &answer.gate_waits {
        Member::Ok(waits) => *waits,
        Member::Failed(why) => panic!("the gates failed: {why}"),
    }
}

/// What a refusal says, which must be the one fixed sentence and its code.
fn refused(fixture: &Fixture, since: &str, now: Timestamp) -> (String, String) {
    let error = work::read_insights(&fixture.board, PROJECT, since, now, |_| ThreadNow::Other)
        .expect_err("a window this command refuses");
    (error.code, error.message)
}

#[test]
fn the_specs_figures_come_through_the_commands_own_path() {
    let fixture = Fixture::new();
    let now = at("2026-11-16T12:00:00Z");
    let task = fixture.task(PROJECT, "T-1", "Port allocation");
    let inside = at("2026-11-10T09:00:00Z");
    for (verdict, n) in [
        (Verdict::Approve, 16),
        (Verdict::SendBack, 7),
        (Verdict::Reject, 2),
    ] {
        for _ in 0..n {
            fixture.verdict(&task, verdict, inside, "why");
        }
    }
    for wait in [60_000, 120_000, 202_000, 240_000] {
        fixture.gate(
            &task,
            inside,
            Some(inside + SignedDuration::from_millis(wait)),
            "review",
        );
    }
    fixture.gate(&task, inside, None, "review");

    let answer = read(&fixture, "2026-10-17T00:00:00+02:00", now);
    let counts = verdicts(&answer);
    assert_eq!(
        (counts.approve, counts.send_back, counts.reject),
        (16, 7, 2),
        "16, 7 and 2 of 25"
    );
    let waits = gate_waits(&answer);
    assert_eq!(
        (waits.requests, waits.answered, waits.open, waits.median_ms),
        (5, 4, 1, Some(161_000)),
        "a median of 2m 41s over 4 answered of 5 requests"
    );
    // The wire shape the window reads: externally tagged, snake_case.
    let wire = serde_json::to_value(&answer).expect("serialised");
    assert_eq!(wire["verdicts"]["ok"]["send_back"], json!(7));
    assert_eq!(wire["gate_waits"]["ok"]["median_ms"], json!(161_000));
}

#[test]
fn two_spellings_of_one_instant_are_one_window() {
    let fixture = Fixture::new();
    let now = at("2026-11-16T12:00:00Z");
    let task = fixture.task(PROJECT, "T-1", "Port allocation");
    // At the first instant of the window, and a millisecond before it.
    fixture.verdict(&task, Verdict::Approve, at("2026-10-17T22:00:00Z"), "why");
    fixture.verdict(
        &task,
        Verdict::Reject,
        at("2026-10-17T21:59:59.999Z"),
        "why",
    );
    let local = read(&fixture, "2026-10-18T00:00:00+02:00", now);
    let utc = read(&fixture, "2026-10-17T22:00:00Z", now);
    assert_eq!(local, utc);
    assert_eq!((verdicts(&local).approve, verdicts(&local).reject), (1, 0));
}

#[test]
fn a_since_that_does_not_parse_is_not_before_now_or_spans_more_than_31_days_is_refused_in_one_sentence(
) {
    let fixture = Fixture::new();
    let now = at("2026-11-16T12:00:00Z");
    for since in [
        "yesterday",
        "2026-11-01",
        SENTINEL,
        "2026-11-16T12:00:00Z",
        "2026-11-16T13:00:00Z",
        "2026-10-16T11:59:59.999Z",
    ] {
        let (code, message) = refused(&fixture, since, now);
        assert_eq!(code, "invalid_request", "{since}");
        assert_eq!(message, REFUSED_WINDOW, "{since}");
        assert!(!message.contains(since), "the refusal echoed {since}");
    }
}

#[test]
fn a_span_of_exactly_744_hours_is_accepted_and_one_beyond_it_refused() {
    let fixture = Fixture::new();
    let now = at("2026-11-16T12:00:00Z");
    // 744 hours before noon on the 16th is noon on 2026-10-16.
    read(&fixture, "2026-10-16T12:00:00Z", now);
    let (code, _) = refused(&fixture, "2026-10-16T11:59:59.999Z", now);
    assert_eq!(code, "invalid_request");
}

#[test]
fn a_30_day_window_across_a_daylight_saving_change_is_accepted() {
    // Berlin: the last 30 local days on 2026-11-15, read a millisecond before midnight, run
    // from midnight on 17 October in summer time across the change of 25 October. That is
    // 721 hours less a millisecond, which the bound is argued to admit.
    let fixture = Fixture::new();
    let now = at("2026-11-15T23:59:59.999+01:00");
    let since = "2026-10-17T00:00:00+02:00";
    assert_eq!(
        now - at(since),
        SignedDuration::from_hours(721) - SignedDuration::from_millis(1)
    );
    read(&fixture, since, now);
}

#[test]
fn one_member_failing_leaves_the_other_answered_and_says_only_its_own_sentence() {
    let now = at("2026-11-16T12:00:00Z");
    let since = "2026-10-20T00:00:00Z";
    let inside = at("2026-11-10T09:00:00Z");

    let fixture = Fixture::new();
    let task = fixture.task(PROJECT, "T-1", "Port allocation");
    fixture.verdict(&task, Verdict::Approve, inside, "why");
    fixture.gate(&task, inside, None, "review");
    fixture.sql("DROP TABLE verdicts;");
    let answer = read(&fixture, since, now);
    assert_eq!(answer.verdicts, Member::Failed(VERDICTS_UNREAD));
    assert_eq!(gate_waits(&answer).open, 1);

    let fixture = Fixture::new();
    let task = fixture.task(PROJECT, "T-1", "Port allocation");
    fixture.verdict(&task, Verdict::Approve, inside, "why");
    fixture.gate(&task, inside, None, "review");
    fixture.sql("DROP TABLE gate_requests;");
    let answer = read(&fixture, since, now);
    assert_eq!(answer.gate_waits, Member::Failed(GATES_UNREAD));
    assert_eq!(verdicts(&answer).approve, 1);
}

#[test]
fn nothing_returned_carries_stored_text_on_success_or_failure() {
    let fixture = Fixture::new();
    let now = at("2026-11-16T12:00:00Z");
    let since = "2026-10-20T00:00:00Z";
    let inside = at("2026-11-10T09:00:00Z");
    let mine = fixture.task(PROJECT, "T-1", SENTINEL);
    let theirs = fixture.task(&format!("/{SENTINEL}"), "T-2", SENTINEL);
    fixture.verdict(&mine, Verdict::Approve, inside, SENTINEL);
    fixture.verdict(&theirs, Verdict::Approve, inside, SENTINEL);
    let untimed = fixture.verdict(&mine, Verdict::Approve, inside, SENTINEL);
    let unworded = fixture.verdict(&mine, Verdict::Approve, inside, SENTINEL);
    fixture.gate(
        &mine,
        inside,
        Some(inside + SignedDuration::from_secs(5)),
        SENTINEL,
    );
    fixture.sql(&format!(
        "UPDATE verdicts SET created_at = '{SENTINEL}' WHERE id = '{untimed}';
         UPDATE verdicts SET verdict = '{SENTINEL}' WHERE id = '{unworded}';"
    ));

    let answer = read(&fixture, since, now);
    assert_eq!(
        verdicts(&answer).unreadable,
        2,
        "the planted rows were read"
    );
    let wire = serde_json::to_string(&answer).expect("serialised");
    assert!(!wire.contains(SENTINEL), "{wire}");

    fixture.sql("DROP TABLE verdicts; DROP TABLE gate_requests;");
    let failed = read(&fixture, since, now);
    assert_eq!(failed.verdicts, Member::Failed(VERDICTS_UNREAD));
    assert_eq!(failed.gate_waits, Member::Failed(GATES_UNREAD));
    let wire = serde_json::to_string(&failed).expect("serialised");
    assert!(!wire.contains(SENTINEL), "{wire}");
}

#[test]
fn the_mcp_server_offers_no_such_tool() {
    let listed = tervin_app::mcp_server::tools();
    let names: Vec<&str> = listed
        .as_array()
        .expect("a list of tools")
        .iter()
        .filter_map(|tool| tool["name"].as_str())
        .collect();
    assert!(
        !names.iter().any(|name| name.contains("insights")),
        "{names:?}"
    );

    let store = block_engine::Store::open_in_memory().expect("a ledger");
    let answer = tervin_app::mcp_server::call_tool(
        &store,
        &tervin_app::mcp_server::Caller::new("".into(), "".into()),
        "insights_series",
        &json!({}),
    );
    assert_eq!(answer.result["isError"], json!(true));
    assert!(answer.recorded.is_none());
}

/// A move at a time the test chooses, on the board's own file.
fn moved(fixture: &Fixture, task: &Task, to: &str, at: &str) {
    fixture.sql(&format!(
        "INSERT INTO task_transitions (id, task_id, from_status, to_status, actor_kind, actor_name, at)
         VALUES ('{}', '{}', NULL, '{to}', 'person', '', '{at}');",
        mint_id("tr"),
        task.id.as_str()
    ));
}

#[test]
fn how_long_tasks_took_comes_through_the_commands_own_path_and_fails_alone() {
    // Spec 011 T006: first start to first finish, windowed by the finish.
    let now = at("2026-11-16T12:00:00Z");
    let since = "2026-10-20T00:00:00Z";
    let fixture = Fixture::new();
    let task = fixture.task(PROJECT, "T-1", "Port allocation");
    moved(&fixture, &task, "in_progress", "2026-11-10T09:00:00Z");
    moved(&fixture, &task, "in_progress", "2026-11-10T10:00:00Z");
    moved(&fixture, &task, "done", "2026-11-10T11:30:00Z");
    fixture.verdict(&task, Verdict::Approve, at("2026-11-10T11:00:00Z"), "why");
    let answer = read(&fixture, since, now);
    assert_eq!(
        answer.cycle_times,
        Member::Ok(CycleTimes {
            done: 1,
            median_ms: Some(9_000_000),
            ..CycleTimes::default()
        })
    );
    let wire = serde_json::to_value(&answer).expect("serialised");
    assert_eq!(wire["cycle_times"]["ok"]["median_ms"], json!(9_000_000));

    fixture.sql("DROP TABLE task_transitions;");
    let answer = read(&fixture, since, now);
    assert_eq!(answer.cycle_times, Member::Failed(CYCLES_UNREAD));
    assert_eq!(verdicts(&answer).approve, 1);
}

#[test]
fn the_verdict_list_is_the_open_projects_and_a_failed_read_says_one_fixed_sentence() {
    // Spec 011 T005: History's list of verdicts. It is the record a person searches, so a
    // verdict's note and its Task's title are in it; a failure carries none of them.
    let fixture = Fixture::new();
    let mine = fixture.task(PROJECT, "T-1", "Port allocation");
    let theirs = fixture.task("/elsewhere", "T-2", SENTINEL);
    fixture.verdict(
        &mine,
        Verdict::SendBack,
        at("2026-11-10T09:00:00Z"),
        "tests fail",
    );
    fixture.verdict(
        &theirs,
        Verdict::Approve,
        at("2026-11-10T10:00:00Z"),
        SENTINEL,
    );
    let list = work::read_verdicts(&fixture.board, PROJECT).expect("read");
    let wire = serde_json::to_value(&list).expect("serialised");
    assert_eq!(wire["total"], json!(1));
    assert_eq!(wire["verdicts"][0]["task_key"], json!("T-1"));
    assert_eq!(wire["verdicts"][0]["task_title"], json!("Port allocation"));
    assert_eq!(wire["verdicts"][0]["verdict"], json!("send_back"));
    assert_eq!(wire["verdicts"][0]["note"], json!("tests fail"));
    assert_eq!(wire["verdicts"][0]["actor"], json!({ "kind": "person" }));
    assert!(!wire.to_string().contains(SENTINEL), "{wire}");

    fixture.sql("DROP TABLE verdicts;");
    let error = work::read_verdicts(&fixture.board, PROJECT).expect_err("no table");
    assert_eq!(
        (error.code.as_str(), error.message.as_str()),
        ("board_unreadable", VERDICT_LIST_UNREAD)
    );
}

#[test]
fn the_mcp_server_offers_no_verdict_list() {
    let names = tervin_app::mcp_server::tools().to_string();
    assert!(!names.contains("verdict_recent"), "{names}");
}

#[test]
fn routine_outcomes_counts_fired_launched_held_refused_failed_missed() {
    let fixture = Fixture::new();
    let board = &fixture.board;
    let draft = RoutineDraft {
        id: None,
        name: "Nightly".into(),
        at: "02:00".into(),
        days: vec![Day::Tue],
        profile_id: "p".into(),
        enabled: false,
    };
    let saved = at("2026-11-01T00:00:00Z");
    let on = |project: &str| {
        let made = board.save_routine(project, &draft, (None, None), saved);
        let on = RoutineDraft {
            id: Some(made.expect("a routine").id),
            enabled: true,
            ..draft.clone()
        };
        board
            .save_routine(project, &on, (None, None), saved)
            .expect("turned on")
    };
    let routine = on(PROJECT);
    // Another project's, and one before the window: neither is counted.
    let elsewhere = on("/work/other");
    let claim = |routine, key: &str, when: &str| {
        board
            .claim_fire(routine, key, at(when))
            .expect("claimed")
            .expect("free")
    };
    claim(&elsewhere, "2026-11-10", "2026-11-10T02:00:00Z");
    claim(&routine, "2026-11-03", "2026-11-03T02:00:00Z");

    let fire = claim(&routine, "2026-11-10", "2026-11-10T02:00:00Z");
    for (thread, outcome) in [
        (Some("fine"), FireTaskOutcome::Launched),
        (Some("asking"), FireTaskOutcome::Launched),
        (Some("broke"), FireTaskOutcome::Launched),
        (Some("gone"), FireTaskOutcome::Launched),
        (None, FireTaskOutcome::Refused),
        (Some("never"), FireTaskOutcome::Failed),
    ] {
        board
            .record_fire_task(
                &fire,
                &RoutineFireTask {
                    task_id: TaskId::new(),
                    outcome,
                    reason: None,
                    thread_id: thread.map(str::to_string),
                },
            )
            .expect("recorded");
    }
    let ended = at("2026-11-10T02:01:00Z");
    board
        .end_fire(&fire, FireOutcome::Fired, None, 0, ended)
        .expect("ended");
    let refused = claim(&routine, "2026-11-11", "2026-11-11T02:00:00Z");
    board
        .end_fire(&refused, FireOutcome::Refused, Some("no agent"), 0, ended)
        .expect("ended");
    board
        .record_missed(&routine, "2026-11-12", "", at("2026-11-12T09:00:00Z"))
        .expect("missed");

    // Tervin went away in the middle of this one.
    claim(&routine, "2026-11-13", "2026-11-13T02:00:00Z");

    let now = at("2026-11-16T12:00:00Z");
    let thread_now = |thread: &str| match thread {
        "asking" => ThreadNow::Held,
        "broke" => ThreadNow::Failed,
        "gone" => ThreadNow::Unread,
        _ => ThreadNow::Other,
    };
    let read = || work::read_insights(board, PROJECT, "2026-11-09T00:00:00Z", now, thread_now);
    assert_eq!(
        read().expect("answered").routine_outcomes,
        Member::Ok(vec![RoutineOutcomes {
            routine_id: routine.id.clone(),
            name: "Nightly".into(),
            fired: 1,
            missed: 1,
            unfinished: 1,
            launched: 4,
            held: 1,
            failed: 1,
            unread: 1,
            refused: 2,
            not_started: 1,
        }])
    );
    fixture.sql("DROP TABLE routine_fire_tasks; DROP TABLE routine_fires;");
    assert_eq!(
        read().expect("answered").routine_outcomes,
        Member::Failed(ROUTINES_UNREAD)
    );
}
