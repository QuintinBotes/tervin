//! The board rule commands' host half (spec 012, IPC B5): `board_rule_save` and
//! `board_rule_list` as the window calls them, against a real board file in a temporary
//! directory, with a real cascade tripping the rule the stale-editor tests turn on.

use serde_json::json;
use tervin_app::work::{create_task, list_board_rules, move_task, save_board_rule, TaskDraft};
use tervin_core::TaskId;
use tervin_work::{BoardRule, BoardRuleDraft, Store, TaskStatus};

const A: &str = "/project/a";
const B: &str = "/project/b";

fn board() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("work.sqlite3")).unwrap();
    (dir, store)
}

/// A draft as the window sends it, through the deserialiser the command uses.
fn draft(value: serde_json::Value) -> BoardRuleDraft {
    serde_json::from_value(value).unwrap()
}

fn save(board: &Store, project: &str, value: serde_json::Value) -> BoardRule {
    save_board_rule(board, project, &draft(value), chrono::Utc::now()).unwrap()
}

/// Two rules moving a card back and forth, and a person's move that trips the first.
fn tripped(board: &Store) -> BoardRule {
    let first = save(
        board,
        A,
        json!({"whenStatus": "ready", "moveTo": "ready_for_agent", "enabled": true}),
    );
    save(
        board,
        A,
        json!({"whenStatus": "ready_for_agent", "moveTo": "ready", "enabled": true}),
    );
    let task = create_task(
        board,
        A,
        &TaskDraft {
            spec_id: None,
            title: "Port allocation".into(),
            body: String::new(),
            role_id: None,
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    move_task(
        board,
        A,
        &TaskId::from_external(task.id.as_str()),
        TaskStatus::Ready,
        None,
    )
    .unwrap();
    let rule = list_board_rules(board, A)
        .unwrap()
        .into_iter()
        .find(|r| r.id == first.id)
        .unwrap();
    assert!(!rule.enabled && rule.tripped_at.is_some(), "{rule:?}");
    rule
}

#[test]
fn the_project_is_the_hosts_and_an_id_from_another_project_is_refused() {
    let (_dir, board) = board();
    let rule = save(
        &board,
        A,
        json!({"whenStatus": "ready", "moveTo": "blocked", "enabled": true}),
    );
    assert_eq!(rule.project_root, A);

    let refused = save_board_rule(
        &board,
        B,
        &draft(
            json!({"id": rule.id, "whenStatus": "ready", "moveTo": "backlog", "enabled": false}),
        ),
        chrono::Utc::now(),
    )
    .unwrap_err();
    assert_eq!(refused.code, "no_such_rule", "{}", refused.message);
    assert!(list_board_rules(&board, B).unwrap().is_empty());
    let kept = list_board_rules(&board, A).unwrap();
    assert_eq!(
        (kept.len(), kept[0].move_to, kept[0].enabled),
        (1, TaskStatus::Blocked, true),
        "another project's save changed the rule"
    );
    // The draft has no word for a project at all.
    assert!(serde_json::from_value::<BoardRuleDraft>(json!({
        "whenStatus": "ready", "moveTo": "blocked", "enabled": true, "projectRoot": B
    }))
    .is_err());
}

#[test]
fn a_draft_cannot_set_tripped_at_or_sub() {
    for (field, value) in [
        ("trippedAt", json!("2026-11-19T09:00:00Z")),
        ("sub", json!("Turned itself off at 09:00")),
        ("createdAt", json!("2026-11-19T09:00:00Z")),
    ] {
        let mut sent = json!({"whenStatus": "ready", "moveTo": "blocked", "enabled": true});
        sent[field] = value;
        let refused = serde_json::from_value::<BoardRuleDraft>(sent).unwrap_err();
        assert!(refused.to_string().contains(field), "{field}: {refused}");
    }
}

#[test]
fn a_stale_editor_cannot_turn_a_tripped_rule_back_on() {
    let (_dir, board) = board();
    let rule = tripped(&board);
    // An editor opened before the trip: it never saw `tripped_at`.
    let refused = save_board_rule(
        &board,
        A,
        &draft(json!({"id": rule.id, "whenStatus": "ready", "moveTo": "ready_for_agent", "enabled": true})),
        chrono::Utc::now(),
    )
    .unwrap_err();
    assert_eq!(refused.code, "board_rule_refused");
    assert!(
        refused.message.contains("after this editor opened"),
        "{}",
        refused.message
    );
    let stored = list_board_rules(&board, A)
        .unwrap()
        .into_iter()
        .find(|r| r.id == rule.id)
        .unwrap();
    assert_eq!(stored, rule, "a refused save changed the row");
}

#[test]
fn turning_a_tripped_rule_on_from_its_row_clears_the_trip() {
    let (_dir, board) = board();
    let rule = tripped(&board);
    // The row the window drew, sent back as the window sends it: the timestamp through JSON.
    let seen = serde_json::to_value(&rule).unwrap()["tripped_at"].clone();
    let on = save(
        &board,
        A,
        json!({"id": rule.id, "whenStatus": "ready", "moveTo": "ready_for_agent", "enabled": true,
               "seenTrippedAt": seen}),
    );
    assert!(on.enabled);
    assert_eq!(on.tripped_at, None);
    assert_eq!(on.sub, "");
}

#[test]
fn a_rule_targeting_in_progress_is_refused_at_save() {
    let (_dir, board) = board();
    let refused = save_board_rule(
        &board,
        A,
        &draft(json!({"whenStatus": "ready", "moveTo": "in_progress", "enabled": true})),
        chrono::Utc::now(),
    )
    .unwrap_err();
    assert_eq!(refused.code, "board_rule_refused");
    assert_eq!(
        refused.message,
        "A rule cannot launch; In progress is entered by a launch."
    );
    assert!(list_board_rules(&board, A).unwrap().is_empty());
}
