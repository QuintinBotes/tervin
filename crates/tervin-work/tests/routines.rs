//! Routines on a real board file (spec 030 US2): what a save keeps, and the claim that makes
//! a date fire once.

use tervin_core::{TaskId, Timestamp};
use tervin_work::{
    Day, FireOutcome, FireTaskOutcome, Routine, RoutineDraft, RoutineFireTask, Store, WorkError,
};

const A: &str = "/project/a";
const B: &str = "/project/b";

fn at(text: &str) -> Timestamp {
    Timestamp::parse_rfc3339(text).unwrap()
}

fn board() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("board.sqlite3")).unwrap();
    (dir, store)
}

fn draft(of: Option<&Routine>, time: &str, enabled: bool) -> RoutineDraft {
    RoutineDraft {
        id: of.map(|r| r.id.clone()),
        name: "Nightly".into(),
        at: time.into(),
        days: vec![Day::Mon, Day::Tue],
        profile_id: "p".into(),
        enabled,
    }
}

fn save(store: &Store, draft: &RoutineDraft, when: &str) -> Routine {
    let owner = || (Some("Ada".to_string()), Some("ada@localhost".to_string()));
    // Written down first and turned on second, which is the only way one comes to be on.
    let off = RoutineDraft {
        enabled: false,
        ..draft.clone()
    };
    let saved = store.save_routine(A, &off, owner(), at(when)).unwrap();
    if !draft.enabled {
        return saved;
    }
    let on = RoutineDraft {
        id: Some(saved.id),
        ..draft.clone()
    };
    store.save_routine(A, &on, owner(), at(when)).unwrap()
}

#[test]
fn a_date_is_claimed_once_and_a_second_claim_writes_nothing() {
    let (dir, store) = board();
    let routine = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    let now = at("2026-11-17T01:00:10Z");
    let fire = store.claim_fire(&routine, "2026-11-17", now).unwrap();
    assert!(fire.is_some());
    // A second window: another connection to the same file.
    let second = Store::open(&dir.path().join("board.sqlite3")).unwrap();
    assert_eq!(
        second.claim_fire(&routine, "2026-11-17", now).unwrap(),
        None
    );
    // A missed row and a fire cannot both hold a date.
    assert!(!second
        .record_missed(&routine, "2026-11-17", "why", now)
        .unwrap());
    let newest = store.newest_fire(&routine.id).unwrap().unwrap();
    assert_eq!(Some(newest.id), fire);
    assert_eq!(newest.outcome, FireOutcome::Claimed);
    assert_eq!(newest.ended_at, None);
}

#[test]
fn a_routine_switched_off_or_changed_since_it_was_read_takes_no_date() {
    let (_dir, store) = board();
    let on = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    assert!(store.routine_stands(&on).unwrap());

    let off = save(
        &store,
        &draft(Some(&on), "02:00", false),
        "2026-11-17T00:59:00Z",
    );
    let now = at("2026-11-17T01:00:10Z");
    for read in [&on, &off] {
        assert_eq!(store.claim_fire(read, "2026-11-17", now).unwrap(), None);
        assert!(!store.record_missed(read, "2026-11-17", "why", now).unwrap());
        assert!(!store.routine_stands(read).unwrap());
    }

    let moved = save(
        &store,
        &draft(Some(&on), "03:00", true),
        "2026-11-17T01:00:00Z",
    );
    assert_eq!(store.claim_fire(&on, "2026-11-17", now).unwrap(), None);
    assert!(!store.routine_stands(&on).unwrap());
    assert!(store.routine_stands(&moved).unwrap());
    assert_eq!(store.newest_fire(&on.id).unwrap(), None);
}

#[test]
fn a_save_that_turns_one_on_changes_nothing_else_about_it() {
    // Review finding 1: an edit begun while the routine was on, saved after it was turned off
    // here or in another window, turned it on again.
    let (_dir, store) = board();
    let when = at("2026-11-16T10:00:00Z");
    let refused = |draft: &RoutineDraft| {
        let refused = store.save_routine(A, draft, (None, None), when);
        assert!(matches!(refused, Err(WorkError::Invalid(_))), "{refused:?}");
    };
    refused(&draft(None, "02:00", true));
    assert_eq!(store.routines(A).unwrap(), vec![]);

    let off = save(&store, &draft(None, "02:00", false), "2026-11-16T10:00:00Z");
    refused(&draft(Some(&off), "03:00", true));
    let mut renamed = draft(Some(&off), "02:00", true);
    renamed.name = "Other".into();
    refused(&renamed);
    assert_eq!(store.routines(A).unwrap(), vec![off]);
}

#[test]
fn turned_off_and_on_again_a_routine_is_not_the_one_that_was_read() {
    // Review finding 2: a fire under way would have gone on after the switch went off.
    let (_dir, store) = board();
    let read = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    let again = save(
        &store,
        &draft(Some(&read), "02:00", true),
        "2026-11-17T01:00:05Z",
    );
    assert!(!store.routine_stands(&read).unwrap());
    assert!(store.routine_stands(&again).unwrap());
}

#[test]
fn a_switch_does_not_reach_back() {
    let (_dir, store) = board();
    let made = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    let mut renamed = draft(Some(&made), "02:00", false);
    renamed.name = " Every night ".into();
    let renamed = save(&store, &renamed, "2026-11-16T11:00:00Z");
    assert_eq!(renamed.name, "Every night");
    assert_eq!(renamed.created_at, made.created_at);

    let moved = save(
        &store,
        &draft(Some(&made), "03:00", true),
        "2026-11-16T12:00:00Z",
    );
    assert_eq!(moved.active_since, at("2026-11-16T12:00:00Z"));
    save(
        &store,
        &draft(Some(&made), "03:00", false),
        "2026-11-16T13:00:00Z",
    );
    let back = save(
        &store,
        &draft(Some(&made), "03:00", true),
        "2026-11-16T14:00:00Z",
    );
    assert_eq!(back.active_since, at("2026-11-16T14:00:00Z"));
}

#[test]
fn another_projects_routine_is_neither_listed_nor_saved_over() {
    let (_dir, store) = board();
    let made = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    assert_eq!(store.routines(B).unwrap(), vec![]);
    let refused = store.save_routine(
        B,
        &draft(Some(&made), "04:00", true),
        (None, None),
        at("2026-11-16T11:00:00Z"),
    );
    assert!(
        matches!(refused, Err(WorkError::NotFound { .. })),
        "{refused:?}"
    );
    assert_eq!(store.routines(A).unwrap(), vec![made]);
}

#[test]
fn a_schedule_no_routine_may_hold_is_refused_and_writes_nothing() {
    let (_dir, store) = board();
    let mut nameless = draft(None, "02:00", true);
    nameless.name = "  ".into();
    let mut two_lines = draft(None, "02:00", true);
    two_lines.name = "a\nb".into();
    for bad in [draft(None, "25:00", true), nameless, two_lines] {
        let refused = store.save_routine(A, &bad, (None, None), at("2026-11-16T10:00:00Z"));
        assert!(matches!(refused, Err(WorkError::Invalid(_))), "{refused:?}");
    }
    assert_eq!(store.routines(A).unwrap(), vec![]);
}

#[test]
fn a_stored_schedule_that_does_not_read_is_listed_with_why() {
    let (dir, store) = board();
    save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    rusqlite::Connection::open(dir.path().join("board.sqlite3"))
        .unwrap()
        .execute("UPDATE routines SET config_json = '{\"at\":\"02:00\"}'", [])
        .unwrap();
    let listed = store.routines(A).unwrap();
    let why = listed[0].schedule.clone().unwrap_err();
    assert!(why.contains("never fires"), "{why}");
}

#[test]
fn a_fire_keeps_what_each_task_came_to_and_its_name_through_a_rename() {
    let (_dir, store) = board();
    let routine = save(&store, &draft(None, "02:00", true), "2026-11-16T10:00:00Z");
    let now = at("2026-11-17T01:00:10Z");
    let fire = store
        .claim_fire(&routine, "2026-11-17", now)
        .unwrap()
        .unwrap();
    let launched = RoutineFireTask {
        task_id: TaskId::from_external("t1"),
        outcome: FireTaskOutcome::Launched,
        reason: None,
        thread_id: Some("thread-1".into()),
    };
    let refused = RoutineFireTask {
        task_id: TaskId::from_external("t2"),
        outcome: FireTaskOutcome::Refused,
        reason: Some("Approve the Spec".into()),
        thread_id: None,
    };
    store.record_fire_task(&fire, &launched).unwrap();
    store.record_fire_task(&fire, &refused).unwrap();
    let ended = at("2026-11-17T01:00:20Z");
    store
        .end_fire(&fire, FireOutcome::Fired, None, 2, ended)
        .unwrap();
    // An ended fire is not ended again.
    store
        .end_fire(&fire, FireOutcome::Refused, Some("late"), 0, now)
        .unwrap();
    let mut renamed = draft(Some(&routine), "02:00", true);
    renamed.name = "Other".into();
    save(&store, &renamed, "2026-11-17T09:00:00Z");

    let kept = store.newest_fire(&routine.id).unwrap().unwrap();
    assert_eq!(kept.routine_name, "Nightly");
    assert_eq!(kept.outcome, FireOutcome::Fired);
    assert_eq!((kept.left_over, kept.ended_at), (Some(2), Some(ended)));
    assert_eq!(kept.tasks, vec![launched, refused]);

    let seen = |from: &str, to: &str| store.fires_between(A, at(from), at(to)).unwrap().len();
    assert_eq!(seen("2026-11-17T01:00:10Z", "2026-11-17T01:00:11Z"), 1);
    assert_eq!(seen("2026-11-17T01:00:11Z", "2026-11-18T00:00:00Z"), 0);
    assert_eq!(seen("2026-11-16T00:00:00Z", "2026-11-17T01:00:10Z"), 0);
}
