//! Traces read the real ledger and event store, with unrelated records present.
use block_engine::{
    model::Block,
    run::{Actor, Gate, Outcome, Run, SealedRun, Verification},
    Store,
};
use tervin_app::work::{list_runs, read_run_trace, render_run_trace_markdown, RunFilter};
use tervin_core::{
    thread::{AgentIdentity, Thread},
    BlockId, EventPayload, PaneId, RunId, SessionId, TaskId, TervinEvent,
};

struct Fixture {
    store: Store,
    selected: SealedRun,
    other: SealedRun,
    block: Block,
    same_thread_block: Block,
    other_block: Block,
    event: TervinEvent,
    other_event: TervinEvent,
}

impl Fixture {
    fn new() -> Self {
        let store = Store::open_in_memory().unwrap();
        let thread = Thread::new(AgentIdentity::tervin(), "/fixture", "selected thread");
        let other_thread = Thread::new(AgentIdentity::tervin(), "/fixture", "unrelated thread");
        store.upsert_thread(&thread).unwrap();
        store.upsert_thread(&other_thread).unwrap();
        let mut block = Block::new(
            PaneId::new(),
            SessionId::new(),
            "selected command",
            "/fixture",
            "local",
        );
        block.thread_id = Some(thread.id.clone());
        block.output.inline = b"selected output\n```\n# forged heading\n".to_vec();
        block.output.total_bytes = block.output.inline.len() as u64;
        let mut same_thread_block = block.clone();
        same_thread_block.id = BlockId::new();
        same_thread_block.command = "another command in selected thread".into();
        let mut other_block = block.clone();
        other_block.id = BlockId::new();
        other_block.thread_id = Some(other_thread.id.clone());
        other_block.command = "unrelated command".into();
        for b in [&block, &same_thread_block, &other_block] {
            store.upsert_block(b).unwrap();
        }
        let old = tervin_core::now() - jiff::SignedDuration::from_hours(24 * 90);
        let mut event = TervinEvent::new(
            AgentIdentity::tervin(),
            "selected event before the run",
            EventPayload::RuntimeUnclassified {
                source_type: "unmodelled fixture".into(),
            },
        )
        .with_thread(thread.id.clone());
        event.ts = old;
        let mut other_event = TervinEvent::new(
            AgentIdentity::tervin(),
            "unrelated event",
            EventPayload::RuntimeUnclassified {
                source_type: "unrelated payload".into(),
            },
        )
        .with_thread(other_thread.id.clone());
        other_event.ts = old;
        store
            .append_event(&event, Some("raw selected payload"))
            .unwrap();
        store
            .append_event(&other_event, Some("raw unrelated payload"))
            .unwrap();
        let mut run = Run {
            id: RunId::new(),
            parent_id: None,
            actor: Actor::Agent {
                runtime_id: "fixture".into(),
            },
            intent: "selected intent\n```\n# injected title".into(),
            cwd: "/fixture".into(),
            repo_root: Some("/fixture".into()),
            worktree: Some(String::new()),
            branch: None,
            started_at: tervin_core::now(),
            ended_at: tervin_core::now(),
            exit_code: Some(0),
            outcome: Outcome::Ok,
            gate: Gate::Observed,
            thread_id: Some(thread.id),
            block_id: Some(block.id.clone()),
            cost_json: Some(" { \"tokens\" : 7 } \n".into()),
            task_id: Some(TaskId::from_external("task_selected")),
            spec_hash: Some("spec-selected".into()),
            role_id: None,
            role_name: None,
        };
        let selected = store.append_run(&run).unwrap();
        run.id = RunId::new();
        run.parent_id = Some(selected.run.id.clone());
        run.thread_id = Some(other_thread.id);
        run.block_id = Some(other_block.id.clone());
        run.intent = "unrelated run".into();
        run.task_id = Some(TaskId::from_external("task_other"));
        run.spec_hash = Some("spec-other".into());
        let other = store.append_run(&run).unwrap();
        assert_ne!(
            selected.run.thread_id, other.run.thread_id,
            "fixture must have two Threads"
        );
        assert_ne!(
            block.id, other_block.id,
            "fixture must have an unrelated Block"
        );
        assert_ne!(
            block.id, same_thread_block.id,
            "fixture must have another Block on the selected Thread"
        );
        assert_ne!(event.id, other_event.id, "fixture must have two events");
        assert_eq!(
            store.recent_runs(10).unwrap().len(),
            2,
            "fixture must hold two Runs"
        );
        Self {
            store,
            selected,
            other,
            block,
            same_thread_block,
            other_block,
            event,
            other_event,
        }
    }
}

#[test]
fn a_trace_reads_only_the_named_run_its_one_block_and_its_threads_events_without_a_time_window() {
    let f = Fixture::new();
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert_eq!(trace.run, f.selected);
    assert_eq!(trace.block.as_ref().unwrap().id, f.block.id);
    assert_eq!(
        trace.events.iter().map(|e| &e.id).collect::<Vec<_>>(),
        vec![&f.event.id]
    );
    assert!(
        trace.events[0].ts < trace.run.run.started_at,
        "a Thread event is not bounded by this Run's time"
    );
    assert!(trace.thread_present);
    assert_eq!(trace.event_rows_read, 1);
    let encoded = serde_json::to_string(&trace).unwrap();
    for excluded in [
        f.other.run.id.as_str(),
        f.other_block.id.as_str(),
        f.same_thread_block.id.as_str(),
        f.other_event.id.as_str(),
    ] {
        assert!(
            !encoded.contains(excluded),
            "unrelated record leaked into trace: {excluded}"
        );
    }
}

#[test]
fn reading_a_trace_preserves_canonical_bytes_and_does_not_change_the_ledger() {
    let f = Fixture::new();
    let before = f.store.all_runs().unwrap();
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert_eq!(
        trace.run.run.seal(&trace.run.prev_hash),
        f.selected.run.seal(&f.selected.prev_hash)
    );
    assert_eq!(
        trace.run.run.worktree,
        Some(String::new()),
        "present empty is not absence"
    );
    assert_eq!(
        trace.run.run.cost_json.as_deref(),
        Some(" { \"tokens\" : 7 } \n")
    );
    assert_eq!(trace.run.hash, f.selected.hash);
    assert_eq!(f.store.all_runs().unwrap(), before);
    assert!(
        matches!(f.store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 2)
    );
}

#[test]
fn retention_leaves_the_sealed_run_and_block_without_claiming_nothing_happened() {
    let f = Fixture::new();
    assert_eq!(f.store.prune_events(30).unwrap(), 2);
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert_eq!(trace.run, f.selected);
    assert_eq!(trace.block.as_ref().unwrap().id, f.block.id);
    assert!(trace.events.is_empty());
    assert!(!trace.thread_present);
    assert_eq!(trace.event_rows_read, 0);
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("Retention can remove Thread events"));
    assert!(!markdown.contains("Nothing happened"));
    assert!(!markdown.contains(f.other.run.id.as_str()));
}

#[test]
fn a_full_thread_event_page_reports_its_bound_instead_of_claiming_a_complete_trace() {
    let f = Fixture::new();
    let initial = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert_eq!(
        initial.event_limit, 1000,
        "fixture exercises the advertised cap"
    );
    for index in 1..=initial.event_limit {
        let mut event = f.event.clone();
        event.id = tervin_core::EventId::new();
        event.summary = format!("selected event {index}");
        f.store.append_event(&event, None).unwrap();
    }
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert_eq!(trace.event_rows_read, 1000);
    assert_eq!(trace.events.len(), 1000);
    assert!(trace.event_limit_reached);
    assert!(!trace
        .events
        .iter()
        .any(|e| e.summary == "selected event 1000"));
    assert!(!trace.events.iter().any(|e| e.id == f.other_event.id));
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("Read 1000 Thread event rows (limit 1000)"));
    assert!(markdown.contains("The read reached its limit; more Thread events may exist"));
}

#[test]
fn an_ok_run_with_no_exit_status_says_the_success_was_not_seen() {
    let f = Fixture::new();
    let markdown = |exit_code| {
        let mut run = f.selected.run.clone();
        run.id = RunId::new();
        run.outcome = block_engine::run::Outcome::Ok;
        run.exit_code = exit_code;
        let sealed = f.store.append_run(&run).unwrap();
        let trace = read_run_trace(&f.store, &sealed.run.id).unwrap();
        render_run_trace_markdown(&trace).unwrap()
    };
    assert!(markdown(None).contains("No exit status was recorded"));
    assert!(!markdown(Some(0)).contains("No exit status was recorded"));
}

#[test]
fn absent_links_do_not_borrow_a_block_or_events_from_another_record() {
    let f = Fixture::new();
    let mut run = f.selected.run.clone();
    run.id = RunId::new();
    run.block_id = None;
    run.thread_id = None;
    run.task_id = None;
    run.spec_hash = None;
    run.cost_json = None;
    let sealed = f.store.append_run(&run).unwrap();
    let trace = read_run_trace(&f.store, &sealed.run.id).unwrap();
    assert!(trace.block.is_none());
    assert!(trace.events.is_empty());
    assert_eq!(trace.event_rows_read, 0);
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("No Block was recorded for this Run"));
    assert!(markdown.contains("No Thread was recorded for this Run"));
    assert!(markdown.contains("No Task was recorded on this Run."));
    assert!(markdown.contains("No Spec was recorded on this Run."));
    assert!(markdown.contains("No cost was recorded on this Run."));
    assert!(markdown.contains("Tervin records no link from one Run to another"));
    assert!(
        !markdown.contains("phase "),
        "a build plan's words are not the reader's"
    );
    for excluded in [
        f.block.id.as_str(),
        f.other_block.id.as_str(),
        f.other_event.id.as_str(),
    ] {
        assert!(
            !markdown.contains(excluded),
            "absent link borrowed {excluded}"
        );
    }
}

#[test]
fn a_missing_named_block_is_distinct_from_a_run_that_never_named_one() {
    let f = Fixture::new();
    let mut run = f.selected.run.clone();
    run.id = RunId::new();
    run.block_id = Some(BlockId::from_external("block_missing"));
    let sealed = f.store.append_run(&run).unwrap();
    let trace = read_run_trace(&f.store, &sealed.run.id).unwrap();
    assert!(trace.block.is_none());
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("The Block this Run names is unavailable"));
    assert!(!markdown.contains("No Block was recorded for this Run"));
}

#[test]
fn markdown_renders_observed_as_unenforceable_and_preserves_only_the_trace_data() {
    let f = Fixture::new();
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("Gate: observed. Enforceable: false."));
    assert!(markdown.contains("These are the Thread's events, not events attributed to this Run"));
    assert!(markdown.contains("Read 1 Thread event rows (limit 1000)"));
    assert!(markdown.contains("Seals are included, not verified by this read"));
    assert!(!markdown.contains("approved"));
    assert!(!markdown.contains(f.other.run.id.as_str()));
    assert!(!markdown.contains(f.other_block.id.as_str()));
    assert!(!markdown.contains(f.other_event.id.as_str()));
    assert!(!markdown.contains(f.same_thread_block.id.as_str()));
    // The exported JSON is the assembly, and parsing it back is stronger evidence than
    // finding one title in a document that might silently omit the remaining fields.
    let json = markdown
        .split("```json\n")
        .nth(1)
        .expect("one fenced trace JSON")
        .split("\n```\n")
        .next()
        .unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(json).unwrap(),
        serde_json::to_value(&trace).unwrap()
    );
    assert!(!markdown
        .lines()
        .any(|line| line == "# injected title" || line == "# forged heading"));
}

#[test]
fn an_unknown_run_is_refused_instead_of_returning_the_latest_run() {
    let f = Fixture::new();
    let error = read_run_trace(&f.store, &RunId::from_external("run_missing")).unwrap_err();
    assert_eq!(error.code, "no_such_run");
}

#[test]
fn list_filter_rejects_invalid_bounds_and_cursors_without_returning_an_unfiltered_list() {
    let f = Fixture::new();
    let mut filter = RunFilter {
        task_id: None,
        spec_hash: None,
        limit: 1,
        cursor: None,
    };
    let first = list_runs(&f.store, &filter).unwrap();
    assert_eq!(first, vec![f.other.clone()]);
    filter.cursor = Some(first[0].seq.to_string());
    assert_eq!(list_runs(&f.store, &filter).unwrap(), vec![f.selected]);
    for cursor in ["", "0", "-1", "1 OR 1=1", "9223372036854775808"] {
        filter.cursor = Some(cursor.into());
        assert_eq!(
            list_runs(&f.store, &filter).unwrap_err().code,
            "invalid_run_filter"
        );
    }
    filter.cursor = None;
    for limit in [0, 201, u32::MAX] {
        filter.limit = limit;
        assert_eq!(
            list_runs(&f.store, &filter).unwrap_err().code,
            "invalid_run_filter"
        );
    }
}

#[test]
fn markdown_marks_a_thread_action_observed_when_rules_could_not_stop_it() {
    let f = Fixture::new();
    let command = TervinEvent::new(
        AgentIdentity::tervin(),
        "a command Rules only observed",
        EventPayload::CommandProposed {
            command: "observed command".into(),
            cwd: None,
            risk: tervin_core::RiskAssessment::unclassifiable("runtime supplied no gate"),
        },
    )
    .with_thread(f.selected.run.thread_id.clone().unwrap());
    // The request's own interceptability is also evidence. A disagreeing risk report
    // cannot promote a request the runtime explicitly said Tervin cannot intercept.
    let request = TervinEvent::new(
        AgentIdentity::tervin(),
        "a permission request outside Tervin's gate",
        EventPayload::PermissionRequested {
            request_id: tervin_core::RequestId::new(),
            action: "observed request".into(),
            risk: tervin_core::RiskAssessment::benign(),
            interceptable: false,
            unconfirmed: false,
        },
    )
    .with_thread(f.selected.run.thread_id.clone().unwrap());
    f.store.append_event(&command, None).unwrap();
    f.store.append_event(&request, None).unwrap();
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(markdown.contains("Thread event 2: observed. Enforceable: false."));
    assert!(markdown.contains("Thread event 3: observed. Enforceable: false."));
    assert!(!markdown.contains(f.other_event.id.as_str()));
}

#[test]
fn a_trace_of_an_older_row_says_no_role_was_recorded() {
    // Every row written before spec 005, and every row with no Role behind it.
    let f = Fixture::new();
    let trace = read_run_trace(&f.store, &f.selected.run.id).unwrap();
    assert!(trace.run.run.role_name.is_none());
    let markdown = render_run_trace_markdown(&trace).unwrap();
    assert!(
        markdown.contains("No Role was recorded on this Run."),
        "{markdown}"
    );
    assert!(!markdown.contains("A Role was recorded at launch"));
}
