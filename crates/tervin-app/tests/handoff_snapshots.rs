//! A prepared packet is Tervin's record: unguessable, single use, bounded, and gone with its
//! Thread (spec 028 stage 1, redesign R2.2 and R2.4).
//!
//! Against a real `block_engine::Store` in a temporary directory. These drive
//! `commands::prepare_handoff` and `HandoffSnapshots`, the functions the `#[tauri::command]`
//! bodies call, not the commands themselves: a command needs a running Tauri app, and every
//! decision this file asserts is made in the functions it calls.

use agent_runtime::handoff::MAX_CARRIED_BRIEFING;
use block_engine::Store;
use jiff::SignedDuration;
use parking_lot::RwLock;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tervin_app::commands::{prepare_handoff, prepare_handoff_with};
use tervin_app::handoff_snapshots::{sha256_hex, HandoffSnapshots, Snapshot, MAX_SNAPSHOTS};
use tervin_core::events::OutputStream;
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{EventPayload, TervinEvent, ThreadId, Tier};

fn store() -> (tempfile::TempDir, Store) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("tervin.db")).unwrap();
    (dir, store)
}

fn no_sessions() -> RwLock<HashMap<ThreadId, ()>> {
    RwLock::new(HashMap::new())
}

fn agent() -> AgentIdentity {
    AgentIdentity::new("codex", "Codex", Tier::Structured)
}

/// A recorded Thread: its row and a first prompt.
fn recorded(store: &Store, prompt: &str) -> ThreadId {
    let thread = Thread::new(agent(), "/tmp", "a task");
    store.upsert_thread(&thread).unwrap();
    append(
        store,
        &thread.id,
        EventPayload::UserPrompted {
            text: prompt.into(),
            attached: None,
        },
    );
    thread.id
}

fn append(store: &Store, id: &ThreadId, payload: EventPayload) {
    let event = TervinEvent::new(agent(), "row", payload).with_thread(id.clone());
    store.append_event(&event, None).unwrap();
}

/// What a test can hold: the shape, and no repeats over ten thousand. That the 128 bits are
/// random rests on construction (`getrandom::fill` of 16 bytes), which no output can prove.
#[test]
fn a_snapshot_id_is_32_lowercase_hex_characters_and_ten_thousand_never_repeat() {
    let ids: HashSet<String> = (0..10_000)
        .map(|_| {
            Snapshot::new(ThreadId::new(), String::new(), tervin_core::now())
                .unwrap()
                .id
        })
        .collect();
    assert_eq!(ids.len(), 10_000);
    for id in ids.iter().take(50) {
        assert_eq!(id.len(), 32, "{id}");
        assert!(id
            .chars()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
    }
}

#[test]
fn a_prepared_packet_is_kept_exactly_and_taken_once() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let id = recorded(&store, "fix the flaky test");
    let response = prepare_handoff(&store, &snapshots, &id, &Default::default()).unwrap();

    let snapshot = snapshots.take(&response.snapshot_id).expect("kept");
    assert_eq!(snapshot.snapshot().text, response.prompt);
    assert_eq!(snapshot.snapshot().sha256, sha256_hex(&response.prompt));
    assert_eq!(snapshot.snapshot().from_thread, id);
    assert!(
        snapshots.take(&response.snapshot_id).is_none(),
        "taken twice"
    );
    assert!(
        snapshots.take(&"f".repeat(32)).is_none(),
        "an id never issued"
    );
}

#[test]
fn a_ninth_snapshot_evicts_the_oldest() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let id = recorded(&store, "a task");
    let ids: Vec<String> = (0..=MAX_SNAPSHOTS)
        .map(|_| {
            prepare_handoff(&store, &snapshots, &id, &Default::default())
                .unwrap()
                .snapshot_id
        })
        .collect();
    assert_eq!(snapshots.guard().len(), MAX_SNAPSHOTS);
    assert!(snapshots.take(&ids[0]).is_none(), "the oldest survived");
    assert!(snapshots.take(&ids[MAX_SNAPSHOTS]).is_some());
}

#[test]
fn forgetting_a_thread_removes_its_snapshots_and_no_others() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let gone = recorded(&store, "forget me");
    let kept = recorded(&store, "keep me");
    let a = prepare_handoff(&store, &snapshots, &gone, &Default::default())
        .unwrap()
        .snapshot_id;
    let b = prepare_handoff(&store, &snapshots, &kept, &Default::default())
        .unwrap()
        .snapshot_id;

    snapshots.forget_thread(&store, &gone).unwrap();
    assert!(snapshots.take(&a).is_none());
    assert!(snapshots.take(&b).is_some());
}

#[test]
fn forgetting_every_thread_removes_every_snapshot() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let id = recorded(&store, "a task");
    let a = prepare_handoff(&store, &snapshots, &id, &Default::default())
        .unwrap()
        .snapshot_id;
    snapshots.forget_all(&store).unwrap();
    assert!(snapshots.take(&a).is_none());
}

#[test]
fn preparing_a_forgotten_thread_keeps_nothing_even_while_its_agent_still_writes() {
    // Events with no row behind them prove nothing about the record that was deleted. This
    // Store refuses them for a Thread it forgot (#130); another Tervin on the same file, whose
    // agent is still running, does not know it was forgotten and appends them.
    let (dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let id = recorded(&store, "a task");
    snapshots.forget_thread(&store, &id).unwrap();
    let other = Store::open(&dir.path().join("tervin.db")).unwrap();
    append(
        &other,
        &id,
        EventPayload::AgentMessage {
            text: "still working".into(),
            is_reasoning: false,
            parent_tool_use_id: None,
        },
    );
    let error = prepare_handoff(&store, &snapshots, &id, &Default::default()).unwrap_err();
    assert_eq!(error.code, "no_events");
    assert!(snapshots.guard().is_empty());
}

#[test]
fn the_prune_names_the_threads_its_own_transaction_deleted() {
    // The mechanism the snapshot prune rests on. Asking afterwards which rows are missing can
    // be answered by a row a running pump wrote back in between; this list cannot.
    let (_dir, store) = store();
    let old = Thread::new(agent(), "/tmp", "old");
    let fresh = Thread::new(agent(), "/tmp", "fresh");
    for thread in [&old, &fresh] {
        store.upsert_thread(thread).unwrap();
    }
    let mut aged = TervinEvent::new(
        agent(),
        "row",
        EventPayload::UserPrompted {
            text: "x".into(),
            attached: None,
        },
    )
    .with_thread(old.id.clone());
    aged.ts = tervin_core::now() - SignedDuration::from_hours(24 * 40);
    store.append_event(&aged, None).unwrap();
    append(
        &store,
        &fresh.id,
        EventPayload::UserPrompted {
            text: "y".into(),
            attached: None,
        },
    );

    let (removed, deleted) = store.prune_events_reporting(30, &[]).unwrap();
    assert_eq!(removed, 1);
    assert_eq!(deleted, vec![old.id.clone()]);
}

#[test]
fn retention_spares_a_held_session_and_a_row_that_has_no_events_yet() {
    // #355. A Thread whose session the host holds and that has been quiet past the window
    // lost its events and then its row, so the window could neither draw nor end it. And a
    // row persisted at launch, before its first event, went with the sweep of rows with no
    // events; a state change only updates a row, so it never came back.
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let held = Thread::new(agent(), "/tmp", "held and quiet");
    let launching = Thread::new(agent(), "/tmp", "just launched");
    let gone = Thread::new(agent(), "/tmp", "ended long ago");
    for thread in [&held, &launching, &gone] {
        store.upsert_thread(thread).unwrap();
    }
    for id in [&held.id, &gone.id] {
        let mut aged = TervinEvent::new(
            agent(),
            "row",
            EventPayload::UserPrompted {
                text: "x".into(),
                attached: None,
            },
        )
        .with_thread(id.clone());
        aged.ts = tervin_core::now() - SignedDuration::from_hours(24 * 40);
        store.append_event(&aged, None).unwrap();
    }

    let sessions = RwLock::new(HashMap::from([(held.id.clone(), ())]));
    let removed = snapshots.prune(&store, 30, &sessions, &[]).unwrap();

    assert_eq!(removed, 1, "only the ended Thread's event goes");
    assert!(store.get_thread(&held.id).unwrap().is_some());
    assert_eq!(store.thread_events(&held.id, 10).unwrap().len(), 1);
    assert!(store.get_thread(&launching.id).unwrap().is_some());
    assert!(store.get_thread(&gone.id).unwrap().is_none());
}

#[test]
fn a_pruned_thread_loses_its_snapshots_even_while_its_pump_writes_the_row_back() {
    // A running Thread's pump upserts its row continuously, so a row deleted by the prune is
    // often back before anything could ask whether it is missing. Invalidating by "which rows
    // are gone now" lets the packet survive in those rounds; invalidating by the ids the
    // prune's own transaction deleted never does.
    let (_dir, store) = store();
    let store = Arc::new(store);
    let snapshots = HandoffSnapshots::default();
    for _ in 0..100 {
        let thread = Thread::new(agent(), "/tmp", "old work");
        store.upsert_thread(&thread).unwrap();
        let mut old = TervinEvent::new(
            agent(),
            "row",
            EventPayload::UserPrompted {
                text: "old".into(),
                attached: None,
            },
        )
        .with_thread(thread.id.clone());
        old.ts = tervin_core::now() - SignedDuration::from_hours(24 * 40);
        store.append_event(&old, None).unwrap();
        let a = prepare_handoff(&store, &snapshots, &thread.id, &Default::default())
            .unwrap()
            .snapshot_id;

        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let pump = {
            let (store, stop, thread) = (store.clone(), stop.clone(), thread.clone());
            std::thread::spawn(move || {
                while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    store.upsert_thread(&thread).unwrap();
                }
            })
        };
        snapshots.prune(&store, 30, &no_sessions(), &[]).unwrap();
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        pump.join().unwrap();
        assert!(
            snapshots.take(&a).is_none(),
            "a pruned Thread's packet survived"
        );
        store.forget_thread(&thread.id).unwrap();
    }
}

#[test]
fn an_oversized_carried_history_is_refused_and_nothing_is_kept() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    // An edited briefing (no `## Where it got to`) is carried whole, so this one is over.
    let briefing = format!(
        "You are picking up work in progress.\n\n{}",
        "an earlier agent's notes ".repeat(MAX_CARRIED_BRIEFING / 20)
    );
    let id = recorded(&store, &briefing);
    let error = prepare_handoff(&store, &snapshots, &id, &Default::default()).unwrap_err();
    assert_eq!(error.code, "carried_too_long");
    assert!(
        error.message.contains("Nothing was sent"),
        "{}",
        error.message
    );
    assert!(snapshots.guard().is_empty());
}

#[test]
fn the_estimate_in_the_response_is_the_one_the_prompt_was_cut_against() {
    let (_dir, store) = store();
    let snapshots = HandoffSnapshots::default();
    let id = recorded(&store, "run the suite");
    for i in 0..40 {
        append(
            &store,
            &id,
            EventPayload::CommandStarted {
                command: format!("step{i:02}"),
                block_id: None,
                allowed: false,
                call_id: None,
                by_person: false,
            },
        );
        append(
            &store,
            &id,
            EventPayload::CommandOutput {
                stream: OutputStream::Stdout,
                excerpt: "o".repeat(600),
                block_id: None,
                call_id: None,
            },
        );
        append(
            &store,
            &id,
            EventPayload::CommandCompleted {
                command: format!("step{i:02}"),
                exit_code: 0,
                duration_ms: 1,
                exit_code_reported: true,
                exit_observed: false,
                block_id: None,
                call_id: None,
                refused: false,
            },
        );
    }
    let response = prepare_handoff(&store, &snapshots, &id, &Default::default()).unwrap();
    assert_eq!(
        response.tokens_estimate,
        response.prompt.chars().count().div_ceil(4)
    );
    assert!(!response.cut.is_empty());
    for cut in &response.cut {
        assert!(
            response.prompt.contains(&format!("- {cut}")),
            "{cut} not in the prompt"
        );
    }
    assert_eq!(response.over_ceiling_by, None);
}

#[test]
fn a_forget_racing_a_prepare_never_leaves_a_packet_of_a_forgotten_thread() {
    // Holds the outcome over many rounds; the guarantee is the one lock both take.
    let (_dir, store) = store();
    let store = Arc::new(store);
    let snapshots = Arc::new(HandoffSnapshots::default());
    for _ in 0..200 {
        let id = recorded(&store, "a task");
        let (s1, n1, i1) = (store.clone(), snapshots.clone(), id.clone());
        let prepare =
            std::thread::spawn(move || prepare_handoff(&s1, &n1, &i1, &Default::default()).ok());
        let (s2, n2, i2) = (store.clone(), snapshots.clone(), id.clone());
        let forget = std::thread::spawn(move || n2.forget_thread(&s2, &i2).unwrap());
        let prepared = prepare.join().unwrap();
        forget.join().unwrap();
        if let Some(response) = prepared {
            assert!(
                snapshots.take(&response.snapshot_id).is_none(),
                "a packet outlived its forgotten Thread"
            );
        }
    }
}

/// T007, US3 scenario 5: a Thread with its row and no events has nothing to hand over, and no
/// packet is kept for it.
#[test]
fn an_empty_thread_has_no_packet() {
    let (_dir, store) = store();
    let thread = Thread::new(agent(), "/tmp", "a task");
    store.upsert_thread(&thread).unwrap();
    let snapshots = HandoffSnapshots::default();
    let error = prepare_handoff(&store, &snapshots, &thread.id, &HashMap::new()).unwrap_err();
    assert_eq!(error.code, "no_events");
    assert!(snapshots.guard().is_empty());
}

/// Spec 028 US3: the person's ask and typed lines are the packet's, and an ask that is blank or
/// over 400 characters is refused with nothing kept.
#[test]
fn a_supplied_ask_and_typed_lines_are_written_and_a_blank_ask_is_refused() {
    let (_dir, store) = store();
    let id = recorded(&store, "fix the parser");
    let snapshots = HandoffSnapshots::default();
    let names = HashMap::new();
    let response = prepare_handoff_with(
        &store,
        &snapshots,
        &id,
        &names,
        Some("Read the failing test first."),
        &["I did not run the benches.".to_string(), "  ".to_string()],
    )
    .unwrap();
    let ask = response.prompt.split("## Ask of next\n\n").nth(1).unwrap();
    assert!(
        ask.split("\n\n")
            .next()
            .unwrap()
            .ends_with("\nRead the failing test first."),
        "{ask}"
    );
    assert!(response
        .prompt
        .contains("## Left out\n\n- I did not run the benches.\n\n"));
    assert_eq!(response.bundle.ask_of_next, "Read the failing test first.");
    assert_eq!(response.bundle.left_out, vec!["I did not run the benches."]);

    for ask in ["", "   \n", &"x".repeat(401)] {
        let before = snapshots.guard().len();
        let error =
            prepare_handoff_with(&store, &snapshots, &id, &names, Some(ask), &[]).unwrap_err();
        assert_eq!(error.code, "packet_blank_ask");
        assert_eq!(error.message, "Write one instruction for the next agent.");
        assert_eq!(
            snapshots.guard().len(),
            before,
            "a refused ask kept a packet"
        );
    }
    // Four hundred is allowed.
    prepare_handoff_with(&store, &snapshots, &id, &names, Some(&"x".repeat(400)), &[]).unwrap();
}
