//! What the startup prune deletes when the window it prunes by cannot be read (#482).
//!
//! Driven through `AppState::new` on a database of this test's own, because the prune and
//! the reading of its window are both in there and nowhere else.

mod throwaway_home;

use block_engine::Store;
use tervin_app::state::{AppState, DEFAULT_RETENTION_DAYS, RETENTION_KEY};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, Tier};
use throwaway_home::ThrowawayHome;

/// Start on a database holding one event and one pane's output past the default window, with
/// `window` stored as the setting. What is left of each, and what startup had to say.
fn after_startup(window: Option<rusqlite::types::Value>) -> (bool, bool, Vec<String>) {
    let home = ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    tervin_core::paths::ensure_dirs().unwrap();
    let path = tervin_core::paths::workspace_db();

    let past = tervin_core::now()
        - jiff::SignedDuration::from_hours(24 * (i64::from(DEFAULT_RETENTION_DAYS) + 10));
    let thread = tervin_core::ThreadId::new();
    let mut event = TervinEvent::new(
        AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
        "summary",
        EventPayload::UserPrompted {
            text: "an old question".into(),
            attached: None,
        },
    );
    event.ts = past;
    event.thread_id = Some(thread.clone());
    let store = Store::open(&path).unwrap();
    store.append_event(&event, None).unwrap();
    store
        .save_scrollback("pane", None, None, "BUILD DONE")
        .unwrap();
    drop(store);

    let raw = rusqlite::Connection::open(&path).unwrap();
    raw.execute(
        "UPDATE pane_scrollback SET saved_at = ?1",
        [past.to_rfc3339()],
    )
    .unwrap();
    if let Some(window) = window {
        raw.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2)",
            rusqlite::params![RETENTION_KEY, window],
        )
        .unwrap();
    }
    drop(raw);

    let state = AppState::new().expect("could not build application state");
    let events = state.store.thread_events(&thread, 10).unwrap();
    let output = state.store.load_scrollback("pane", None).unwrap();
    let said = state.startup_notices.read().clone();
    (!events.is_empty(), output.is_some(), said)
}

// One test, because `HOME` is process-wide.
#[test]
fn a_window_that_cannot_be_read_deletes_nothing_and_is_said() {
    use rusqlite::types::Value;

    // The prune works, or the rest of this says nothing.
    let (events, output, said) = after_startup(None);
    assert!(!events && !output, "the default window pruned nothing");
    assert!(said.is_empty(), "{said:?}");
    let (events, output, _) = after_startup(Some(Value::Text("30".into())));
    assert!(!events && !output, "a window that was read pruned nothing");
    // The last is further back than the calendar goes, and startup panicked on it (#505).
    for longer in ["60", "0", "4294967295"] {
        let (events, output, said) = after_startup(Some(Value::Text(longer.into())));
        assert!(
            events && output,
            "a window of {longer} pruned what is inside it"
        );
        assert!(said.is_empty(), "{said:?}");
    }

    for unreadable in [Value::Text("0 days".into()), Value::Blob(vec![0xff])] {
        let (events, output, said) = after_startup(Some(unreadable.clone()));
        assert!(events, "{unreadable:?} deleted agent history");
        assert!(output, "{unreadable:?} deleted saved output");
        assert!(
            said.iter().any(|s| s.contains("Nothing was deleted")),
            "{unreadable:?} was not said: {said:?}"
        );
    }
}
