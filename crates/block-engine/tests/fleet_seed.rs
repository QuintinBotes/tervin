//! The end-to-end lane's seeded fleet (spec 010 T049) is one the product can read.
//!
//! `tests/e2e/fixtures/fleet-seed.sql` writes the `threads` and `events` tables directly, so it
//! restates their shape outside the crate that owns it. A row the store cannot decode is
//! skipped rather than reported, and the measurement would then be of a smaller graph.

use block_engine::Store;

#[test]
fn every_thread_and_event_the_fleet_seed_writes_is_read_back_by_the_store() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite3");
    let store = Store::open(&path).unwrap();

    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch(
        "CREATE TEMP TABLE fleet(threads, calls); INSERT INTO temp.fleet VALUES (50, 9);",
    )
    .unwrap();
    conn.execute_batch(include_str!("../../../tests/e2e/fixtures/fleet-seed.sql"))
        .unwrap();

    // The window asks for sixty, so fifty Threads all reach it.
    let threads = store.list_threads(60).unwrap();
    assert_eq!(threads.len(), 50);
    for thread in &threads {
        let (events, rows_read) = store.thread_events_read(&thread.id, 1000).unwrap();
        assert_eq!((events.len(), rows_read), (19, 19));
        assert_eq!(events[0].kind(), "thread.started");
        let calls = events
            .iter()
            .filter(|event| event.kind() == "tool.requested")
            .count();
        assert_eq!(calls, 9);
    }
}
