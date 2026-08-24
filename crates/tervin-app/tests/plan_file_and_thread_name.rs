//! Two things a person does to their own record of a Thread: read the plan file back,
//! and give the Thread a name.
//!
//! Both are driven through the extracted bodies rather than the `#[tauri::command]`
//! wrappers, for the reason `follow_project` gives one file over: a command takes a
//! `State`, a `State` exists only inside a webview call, and a rule only a command can
//! reach is a rule no test can drive. Real files in a real temporary directory and a
//! real SQLite store throughout — the thing under test is which file gets read and what
//! gets written, and a mock of either would be a mock of the answer.

use block_engine::Store;
use tervin_app::commands::{plan_file_text, rename_thread, MAX_THREAD_TITLE};
use tervin_core::events::{EventPayload, Link, TervinEvent};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::Tier;

fn agent() -> AgentIdentity {
    AgentIdentity {
        runtime_id: "claude-code".into(),
        display_name: "Claude Code".into(),
        tier: Tier::Structured,
        model: None,
        version: None,
    }
}

/// A Thread in the store, with a `plan.proposed` event linking `path` when one is given.
fn thread_with_plan(store: &Store, path: Option<&str>) -> tervin_core::ThreadId {
    let thread = Thread::new(agent(), "/tmp", "Plan a performance review");
    store.upsert_thread(&thread).expect("upsert");

    let mut event = TervinEvent::new(
        agent(),
        "Plan written",
        EventPayload::PlanProposed {
            steps: Vec::new(),
            raw_text: Some("# The plan as the agent first wrote it\n".into()),
        },
    );
    event.thread_id = Some(thread.id.clone());
    if let Some(path) = path {
        event.links.push(Link::File {
            path: path.to_string(),
            line: None,
        });
    }
    store.append_event(&event, None).expect("append");
    thread.id
}

#[test]
fn a_saved_plan_is_read_from_the_file_rather_than_from_the_event() {
    // The defect this closes: `plan_save` writes the file and appends no event, so
    // `plan.proposed`'s `raw_text` stays the agent's *first* proposal for ever. A surface
    // reconstructing from events showed a revised, saved plan as the original.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let plan = dir.path().join("plan.md");
    std::fs::write(&plan, "# The plan as the reader revised it\n").expect("write");

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));

    let read = plan_file_text(&store, &id)
        .expect("read")
        .expect("some text");
    assert_eq!(
        read, "# The plan as the reader revised it\n",
        "the file's text was not what came back, so the event won and the revision was lost"
    );
}

#[test]
fn a_thread_whose_plan_named_no_file_answers_none_rather_than_failing() {
    // `ExitPlanMode` names no file. That is an ordinary absence and the caller's answer
    // to it is to fall back to the event, so it must not arrive as an error.
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    assert!(plan_file_text(&store, &id).expect("read").is_none());
}

#[test]
fn a_plan_file_that_is_gone_answers_none_rather_than_failing() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let plan = dir.path().join("deleted.md");
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));
    assert!(plan_file_text(&store, &id).expect("read").is_none());
}

#[cfg(unix)]
#[test]
fn a_plan_path_that_has_become_a_symlink_is_not_followed() {
    // A plan path pointing somewhere else is not this Thread's plan, and following it
    // would read a file the link's author chose. `plan_save` refuses the same shape on
    // the way out; this is the same refusal on the way in.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let elsewhere = dir.path().join("somebody-elses.md");
    std::fs::write(&elsewhere, "not the plan\n").expect("write");
    let plan = dir.path().join("plan.md");
    std::os::unix::fs::symlink(&elsewhere, &plan).expect("symlink");

    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, Some(plan.to_str().unwrap()));
    assert!(
        plan_file_text(&store, &id).expect("read").is_none(),
        "a symlinked plan path was followed, so the file read was one the link chose"
    );
}

#[test]
fn a_renamed_thread_keeps_the_name_and_nothing_else_moves() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let before = store.get_thread(&id).expect("get").expect("a thread");

    let stored = rename_thread(&store, &id, "  The performance review  ").expect("rename");
    assert_eq!(stored, "The performance review", "the name was not trimmed");

    let after = store.get_thread(&id).expect("get").expect("a thread");
    assert_eq!(after.task_title, "The performance review");
    // The rest of the record is the runtime's, and a label is not a licence to touch it.
    assert_eq!(after.cwd, before.cwd);
    assert_eq!(after.agent.runtime_id, before.agent.runtime_id);
    assert_eq!(after.created_at, before.created_at);
}

#[test]
fn a_blank_name_is_refused_rather_than_drawn_as_a_gap() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let refused = rename_thread(&store, &id, "   ").expect_err("a blank name was accepted");
    assert!(
        format!("{refused:?}").contains("empty_title"),
        "the refusal did not name the reason: {refused:?}"
    );
    // And the name it had is still the name it has.
    let after = store.get_thread(&id).expect("get").expect("a thread");
    assert_eq!(after.task_title, "Plan a performance review");
}

#[test]
fn a_name_past_the_decks_column_is_refused_with_its_length() {
    let store = Store::open_in_memory().expect("a store");
    let id = thread_with_plan(&store, None);
    let long = "x".repeat(MAX_THREAD_TITLE + 1);
    let refused = rename_thread(&store, &id, &long).expect_err("an unbounded name was accepted");
    assert!(format!("{refused:?}").contains("title_too_long"));

    // The bound itself is allowed: a refusal one character early is a rule nobody can
    // predict from the message it prints.
    let at_the_bound = "y".repeat(MAX_THREAD_TITLE);
    assert!(rename_thread(&store, &id, &at_the_bound).is_ok());
}

#[test]
fn renaming_a_thread_the_workspace_has_no_record_of_is_refused_by_name() {
    let store = Store::open_in_memory().expect("a store");
    let unknown = tervin_core::ThreadId::new();
    let refused = rename_thread(&store, &unknown, "Anything").expect_err("an unknown id renamed");
    assert!(format!("{refused:?}").contains("no_such_thread"));
}
