//! Spec 015, US2: which events reach which channel, and that every post is recorded.

#[path = "../../tervin-connect/tests/support/servers.rs"]
mod servers;

use std::path::Path;
use std::sync::Arc;

use block_engine::run::Gate;
use servers::{Http, Reply};
use tervin_app::connect::{self, Context, Event};
use tervin_app::macos::notify::SlackCells;
use tervin_app::project_extras::services::{MayAsk, SLACK};
use tervin_core::binaries::LoginVar;
use tervin_core::ThreadState;

/// For something in no project, which no switch is kept for.
fn may() -> MayAsk {
    let store = Arc::new(block_engine::Store::open_in_memory().unwrap());
    MayAsk::of(&store, Path::new("/"), SLACK)
}

fn board() -> (tempfile::TempDir, tervin_work::Store) {
    let dir = tempfile::tempdir().unwrap();
    let board = tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap();
    (dir, board)
}

fn context() -> Context {
    Context {
        thread_id: Some("thread-1".into()),
        thread_title: Some("Fix the flaky test".into()),
        task_key: Some("TRV-12".into()),
        deadline_kind: None,
        command: Some("rm -rf build".into()),
    }
}

fn all_on() -> SlackCells {
    SlackCells {
        approval: true,
        run_failed: true,
        gate_refused: true,
        thread_end: true,
        long_command: true,
        include_command: false,
    }
}

fn no_login(_: &str) -> Result<LoginVar, String> {
    Ok(LoginVar::Unset)
}

#[test]
fn a_gate_refusal_posts_once_per_enforced_deny_and_never_for_an_observed_one() {
    assert_eq!(
        connect::gate_event(&Gate::EnforcedDeny),
        Some(Event::GateRefused)
    );
    for gate in [
        Gate::Observed,
        Gate::Ungated,
        Gate::EnforcedAllow,
        Gate::EnforcedUnanswered,
        Gate::Unreadable,
    ] {
        assert_eq!(
            connect::gate_event(&gate),
            None,
            "{gate:?} posted as a refusal"
        );
    }
}

#[test]
fn run_failed_posts_on_failed_and_thread_ended_on_the_other_three_states() {
    assert_eq!(
        connect::thread_event(ThreadState::Failed),
        Some(Event::RunFailed)
    );
    for state in [
        ThreadState::Completed,
        ThreadState::Interrupted,
        ThreadState::Disconnected,
    ] {
        assert_eq!(
            connect::thread_event(state),
            Some(Event::ThreadEnd),
            "{state:?}"
        );
    }
    assert_eq!(connect::thread_event(ThreadState::Executing), None);
}

#[tokio::test]
async fn an_approval_request_reaches_every_on_channel_exactly_once() {
    let (_dir, board) = board();
    let server = Http::start(Reply::ok("ok"));
    let url = server.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let delivered = connect::deliver_with(
        &board,
        &may(),
        Event::Approval,
        &context(),
        &all_on(),
        env,
        no_login,
        |_| Ok(()),
        || true,
    )
    .await
    .expect("a delivery");
    assert!(delivered.ok);
    assert_eq!(server.requests().len(), 1, "one post per on-channel");
    let text: serde_json::Value = serde_json::from_slice(&server.requests()[0].body).unwrap();
    let text = text["text"].as_str().unwrap();
    assert!(
        text.contains("Approval requested") && text.contains("TRV-12"),
        "{text}"
    );
    assert!(
        !text.contains("rm -rf build"),
        "the command went without its switch: {text}"
    );
    assert_eq!(board.deliveries(10).unwrap().len(), 1);
}

#[tokio::test]
async fn a_cell_that_is_off_sends_nothing_and_records_nothing() {
    let (_dir, board) = board();
    let server = Http::start(Reply::ok("ok"));
    let url = server.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let off = SlackCells::default();
    for event in [
        Event::Approval,
        Event::RunFailed,
        Event::GateRefused,
        Event::ThreadEnd,
        Event::LongCommand,
    ] {
        assert!(connect::deliver_with(
            &board,
            &may(),
            event,
            &context(),
            &off,
            &env,
            no_login,
            |_| Ok(()),
            || true
        )
        .await
        .is_none());
    }
    assert!(server.requests().is_empty());
    assert!(board.deliveries(10).unwrap().is_empty());
}

#[tokio::test]
async fn every_delivery_is_recorded_with_its_destination_and_outcome() {
    let (_dir, board) = board();
    let refused = Http::start(Reply::status(404, "no_service"));
    let url = refused.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    connect::deliver_with(
        &board,
        &may(),
        Event::RunFailed,
        &context(),
        &all_on(),
        env,
        no_login,
        |_| Ok(()),
        || true,
    )
    .await
    .expect("recorded");
    // No webhook at all is a delivery that failed, and it is recorded as one.
    connect::deliver_with(
        &board,
        &may(),
        Event::GateRefused,
        &context(),
        &all_on(),
        |_| None,
        no_login,
        |_| Ok(()),
        || true,
    )
    .await
    .expect("recorded");
    let log = board.deliveries(10).unwrap();
    assert_eq!(log.len(), 2);
    assert_eq!(log[0].event, "gate_refused");
    assert!(!log[0].ok);
    assert_eq!(
        log[0].outcome,
        "SLACK_WEBHOOK_URL is not set in your environment"
    );
    assert_eq!(log[1].event, "run_failed");
    assert_eq!(log[1].outcome, "hooks.slack.com answered 404: no_service");
    assert!(log
        .iter()
        .all(|d| d.channel == "slack" && d.destination_host == "hooks.slack.com"));
    assert_eq!(log[1].thread_id.as_deref(), Some("thread-1"));
}

#[tokio::test]
async fn with_include_command_text_on_the_post_carries_it() {
    let (_dir, board) = board();
    let server = Http::start(Reply::ok("ok"));
    let url = server.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let cells = SlackCells {
        include_command: true,
        ..all_on()
    };
    connect::deliver_with(
        &board,
        &may(),
        Event::GateRefused,
        &context(),
        &cells,
        env,
        no_login,
        |_| Ok(()),
        || true,
    )
    .await
    .unwrap();
    let body: serde_json::Value = serde_json::from_slice(&server.requests()[0].body).unwrap();
    assert!(body["text"].as_str().unwrap().contains("rm -rf build"));
}

#[test]
fn a_refusal_that_reaches_no_channel_is_still_in_the_ledger() {
    // The Ledger row is written by `ledger::record_refusal` before any channel is asked,
    // and the dispatcher holds no Ledger handle at all: with every cell off the row is
    // there and nothing was posted.
    let dir = tempfile::tempdir().unwrap();
    let ledger = block_engine::Store::open(&dir.path().join("tervin.sqlite3")).unwrap();
    let thread = tervin_core::ThreadId::new();
    let ground = rules_engine::Ground {
        cwd: "/tmp".into(),
        ..Default::default()
    };
    tervin_app::ledger::record_refusal(
        &ledger,
        tervin_core::RunId::new(),
        &thread,
        "claude-code",
        "rm -rf /",
        "/tmp",
        &ground,
        Gate::EnforcedDeny,
    )
    .unwrap();
    assert_eq!(
        connect::gate_event(&Gate::EnforcedDeny),
        Some(Event::GateRefused)
    );
    assert!(connect::post_for(Event::GateRefused, &context(), &SlackCells::default()).is_none());
    assert_eq!(ledger.all_runs().unwrap().len(), 1);
}

#[tokio::test]
async fn an_approval_answered_before_the_post_is_not_posted() {
    // Review finding 8: the request is checked again just before the send.
    let (_dir, board) = board();
    let server = Http::start(Reply::ok("ok"));
    let url = server.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let sent = connect::deliver_with(
        &board,
        &may(),
        Event::Approval,
        &context(),
        &all_on(),
        env,
        no_login,
        |_| Ok(()),
        || false,
    )
    .await;
    assert!(sent.is_none());
    assert!(server.requests().is_empty());
    assert!(board.deliveries(10).unwrap().is_empty());
}

#[tokio::test]
async fn an_unreadable_slack_setting_sends_nothing_to_the_default_variable() {
    // Review finding 3: a board that cannot say which variable was named must not fall
    // back to the default one, which may be another channel's.
    let (dir, board) = board();
    board
        .save_integration_variable("slack", "PRIVATE_ALERTS")
        .unwrap();
    board
        .save_integration_variable("github", "GITHUB_TOKEN")
        .unwrap();
    rusqlite::Connection::open(dir.path().join("board.sqlite3"))
        .unwrap()
        .execute(
            "UPDATE integrations SET last_test_at = 'not a time' WHERE kind = 'github'",
            [],
        )
        .unwrap();
    let server = Http::start(Reply::ok("ok"));
    let url = server.base();
    let env = move |name: &str| (name == "SLACK_WEBHOOK_URL").then(|| url.clone());
    let sent = connect::deliver_with(
        &board,
        &may(),
        Event::Approval,
        &context(),
        &all_on(),
        env,
        no_login,
        |_| Ok(()),
        || true,
    )
    .await
    .expect("a failed delivery");
    assert!(!sent.ok);
    assert!(
        server.requests().is_empty(),
        "the default variable's webhook was posted to"
    );
}

#[test]
fn a_long_command_never_carries_its_text() {
    // Review finding 6: a Block's command line can be written by a program in the pane.
    let cells = SlackCells {
        include_command: true,
        ..all_on()
    };
    let post = connect::post_for(Event::LongCommand, &context(), &cells).unwrap();
    assert_eq!(post.command, None);
    assert!(connect::post_for(Event::GateRefused, &context(), &cells)
        .unwrap()
        .command
        .is_some());
}

#[test]
fn only_a_shell_command_is_command_text() {
    // Review finding 5: a tool's input (a search, a URL, JSON) is not what the switch names.
    assert!(connect::is_command_text(&rules_engine::ActionKind::Command));
    for kind in [
        rules_engine::ActionKind::ToolCall,
        rules_engine::ActionKind::FileWrite,
        rules_engine::ActionKind::FileDelete,
        rules_engine::ActionKind::NetworkRequest,
    ] {
        assert!(!connect::is_command_text(&kind), "{kind:?}");
    }
}
