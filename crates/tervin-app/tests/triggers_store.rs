//! Where a trigger set is kept, and what happens to it on the way in and out.
//!
//! Slice 07.2. Nothing here is a fixture of the storage path: each test opens a real
//! `block_engine::Store` on a real SQLite file through the same functions the three IPC
//! commands call, and the restart claim is made the only way it can be — by closing the
//! database and opening it again. The set that comes back is compared whole, because
//! "identical" is the claim and a spot check of two fields would pass a save that
//! dropped a trigger's actions.
//!
//! What is not exercised is Tauri's own dispatch. A `#[tauri::command]` taking a
//! `State` cannot be called without a running application, so `triggers_list` and
//! `triggers_save` are tested through `AppState::save_triggers` and
//! `commands::trigger_set_refusal` — which is the whole of what those two commands do
//! either side of the `State` — while `triggers_test` takes no state and is called
//! directly. `ui/src/lib/ipc.registered.test.ts` holds the seam that says all three are
//! registered and reachable from the UI.
//!
//! `HOME` is process-wide and is what points `tervin_core::paths` at a temporary
//! directory instead of the account this runs on, so the tests that build an `AppState`
//! take a lock and hold the directory for as long as they hold the state — the same
//! arrangement, and for the same reason, as `config_reload.rs`.

mod throwaway_home;

use block_engine::trigger::{Trigger, TriggerAction, TriggerScanner, TriggerSource};
use block_engine::{CompiledTriggers, Store};
use std::sync::{Arc, Mutex, MutexGuard};
use tervin_app::commands;
use tervin_app::state::{self, AppState};

/// A database of this test's own, on disk rather than in memory.
///
/// On disk deliberately: an in-memory store cannot be closed and reopened, and
/// reopening is the whole assertion in the first test below.
struct Db {
    _dir: tempfile::TempDir,
    path: std::path::PathBuf,
}

impl Db {
    fn new() -> Self {
        let dir = tempfile::tempdir().expect("could not make a temporary directory");
        let path = dir.path().join("tervin.db");
        Self { _dir: dir, path }
    }

    fn open(&self) -> Store {
        Store::open(&self.path).expect("could not open the store")
    }
}

/// One test at a time for the ones that build an `AppState`.
///
/// `HOME` is process-wide, and without redirecting it `AppState::new` opens the
/// developer's own workspace database and writes their own config files. Two running at
/// once would each be reading the other's.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next
    // test sets `HOME` itself before touching anything, so there is no state to have
    // been corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// Application state on a home directory of this test's own.
///
/// The temporary directory comes back with it: dropping it removes the database, and a
/// state whose database has been deleted underneath it is not what any of these tests
/// mean to assert against.
fn app_state() -> (Arc<AppState>, crate::throwaway_home::ThrowawayHome) {
    let home = crate::throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let state = AppState::new().expect("could not build application state");
    (state, home)
}

/// Feed a whole output to one scanner and collect everything that fired.
fn scan(compiled: &CompiledTriggers, output: &str) -> Vec<block_engine::TriggerHit> {
    let mut scanner = TriggerScanner::new();
    let mut fired = scanner.feed(compiled, output.as_bytes());
    fired.hits.extend(scanner.finish(compiled).hits);
    fired.hits
}

fn named(id: &str, name: &str, pattern: &str) -> Trigger {
    Trigger {
        id: id.to_string(),
        name: name.to_string(),
        pattern: pattern.to_string(),
        enabled: true,
        actions: vec![TriggerAction::Highlight],
        source: TriggerSource::Global,
        tripped: None,
    }
}

#[test]
fn a_trigger_set_survives_a_restart_unchanged() {
    let db = Db::new();
    // Every field that a save could lose, in one set: a trigger switched off, an
    // action carrying a string, and the per-trigger opt-in that decides whether matched
    // output may be attached to a Thread. `attach_output` is the one that matters most
    // — a round trip that lost it by defaulting to `true` would turn a trigger the user
    // wrote into one that sends output they did not attach.
    let written = vec![
        Trigger {
            id: "t_build".to_string(),
            name: "Build failed".to_string(),
            pattern: r"^error\[E\d+\]:".to_string(),
            enabled: true,
            actions: vec![
                TriggerAction::Highlight,
                TriggerAction::Notify,
                TriggerAction::StartThread {
                    prompt: "Look at this build failure".to_string(),
                    attach_output: false,
                },
            ],
            source: TriggerSource::Global,
            tripped: None,
        },
        Trigger {
            id: "t_off".to_string(),
            name: "Deprecation warnings".to_string(),
            pattern: "is deprecated".to_string(),
            enabled: false,
            actions: vec![TriggerAction::Capture],
            source: TriggerSource::Global,
            tripped: None,
        },
    ];

    {
        let store = db.open();
        state::write_triggers(&store, &written).expect("a trigger set writes");
    }

    // A different `Store`, the same file — which is what a restart is from here.
    let store = db.open();
    let (read_back, unreadable) = state::read_triggers(&store).unwrap();
    assert!(unreadable.is_none(), "{unreadable:?}");
    assert_eq!(
        read_back, written,
        "the set that came back is not the set that went in"
    );
}

#[test]
fn a_stored_set_that_cannot_be_read_says_so_rather_than_reading_as_no_triggers() {
    // The failure this rules out: a value written by a later version, or truncated,
    // coming back as an empty list — a panel that then says "no triggers yet" to
    // someone who wrote ten, and a save that overwrites them without warning.
    let db = Db::new();
    let store = db.open();
    store
        .kv_set(state::TRIGGERS_KEY, "[{\"id\": \"t_1\", \"pattern\"")
        .expect("the settings table takes any string");

    let (triggers, unreadable) = state::read_triggers(&store).unwrap();
    assert!(triggers.is_empty(), "{triggers:?}");
    let sentence = unreadable.expect("an unreadable set has a reason");
    assert!(
        sentence.contains("could not be read") && sentence.contains("Any running are the ones"),
        "the sentence does not say what is true right now: {sentence}"
    );
    // And it says what the next save will do to the value, because until then the
    // stored bytes are still there to be recovered by hand.
    assert!(
        sentence.contains("replaces the stored set"),
        "the sentence does not say what happens next: {sentence}"
    );
    // #494: which keeps a copy, and one of every set it replaces that way.
    let damaged = store.kv_get(state::TRIGGERS_KEY).unwrap().unwrap();
    for _ in 0..2 {
        store.kv_set(state::TRIGGERS_KEY, &damaged).unwrap();
        state::write_triggers(&store, &[]).expect("a save");
    }
    state::write_triggers(&store, &[]).expect("a save over one that can be read");
    let other = rusqlite::Connection::open(&db.path).expect("a second connection");
    let kept: Vec<String> = other
        .prepare("SELECT value FROM kv WHERE key LIKE 'triggers.global.unreadable.%'")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(kept, [damaged.clone(), damaged]);
}

#[test]
fn a_read_of_the_saved_set_that_fails_is_not_an_empty_set() {
    // #473. An empty set is what the panel would draw, and its next save would put that
    // in place of the triggers the read could not reach.
    let db = Db::new();
    let store = db.open();
    state::write_triggers(&store, &[named("t_1", "Build failed", "^error:")]).expect("a write");
    // A value of a type the read does not take, which SQLite refuses as it would a page
    // it could not read.
    let other = rusqlite::Connection::open(&db.path).expect("a second connection");
    other
        .execute(
            "UPDATE kv SET value = x'ff' WHERE key = ?1",
            [state::TRIGGERS_KEY],
        )
        .expect("an update");

    let read = state::read_triggers(&store);
    assert!(read.is_err(), "a failed read came back as {read:?}");
}

#[test]
fn a_bad_pattern_saved_beside_a_good_one_is_named_and_leaves_the_good_one_running() {
    let _lock = one_at_a_time();
    let (state, _home) = app_state();

    // A set that compiles, and is running.
    let good = named("t_error", "Build failed", "^error:");
    let first = state
        .save_triggers(std::slice::from_ref(&good))
        .expect("a well-formed set saves");
    assert_eq!(first.compiled.len(), 1);
    assert!(first.problems.is_empty(), "{:?}", first.problems);

    // The user adds a second one and gets the parenthesis wrong, which is what a
    // pattern looks like most of the time it is being written.
    let bad = named("t_warn", "Warnings", "warning:(");
    let saved = state
        .save_triggers(&[good.clone(), bad.clone()])
        .expect("a set with one bad pattern in it still saves");

    // The bad one is named, with a sentence rather than a code.
    assert_eq!(saved.problems.len(), 1, "{:?}", saved.problems);
    assert_eq!(saved.problems[0].id, "t_warn");
    assert_eq!(saved.problems[0].name, "Warnings");
    assert!(
        saved.problems[0].sentence().contains("Warnings"),
        "the sentence does not name the trigger: {}",
        saved.problems[0].sentence()
    );

    // The good one is still compiled and still matching — a broken pattern beside it
    // did not take the working trigger down with it.
    assert_eq!(saved.compiled.len(), 1);
    let output = "error: disk full\nwarning:( not a pattern\ndone\n";
    let hits = scan(&state.triggers().compiled, output);
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert_eq!(hits[0].trigger_name, "Build failed");
    assert_eq!(hits[0].line, 1);

    // And the text of the broken trigger is kept, because the user is in the middle of
    // fixing it. A save that dropped it would delete what they were typing.
    let (stored, unreadable) = state::read_triggers(&state.store).unwrap();
    assert!(unreadable.is_none(), "{unreadable:?}");
    assert_eq!(stored, vec![good, bad]);
}

#[test]
fn a_stored_pattern_that_no_longer_compiles_is_a_notice_at_startup() {
    let _lock = one_at_a_time();
    let (state, home) = app_state();

    // Written straight to the database, which is the case this exists for: the pattern
    // was valid when it was saved and is not now — a `regex` upgrade, or a set copied
    // from another machine. Tervin has to open, and it has to say so.
    state::write_triggers(
        &state.store,
        &[
            named("t_ok", "Build failed", "^error:"),
            named("t_bad", "Ports", "listening on (:[0-9]+"),
        ],
    )
    .expect("a trigger set writes");
    drop(state);

    // The same home directory, so the same database: this is the next launch.
    let restarted = AppState::new().expect("could not build application state");
    let active = restarted.triggers();

    assert_eq!(active.compiled.len(), 1, "the good trigger is not running");
    assert_eq!(active.problems.len(), 1, "{:?}", active.problems);
    assert_eq!(active.problems[0].name, "Ports");

    let notices = restarted.startup_notices.read().clone();
    assert!(
        notices.iter().any(|n| n.contains("Ports")),
        "a trigger that stopped compiling was not reported: {notices:?}"
    );
    drop(home);
}

#[test]
fn a_trigger_deleted_while_the_project_reloads_stays_deleted() {
    // #474. A set that takes a while to compile, which is the time between the reload
    // reading it and putting it in force.
    let _lock = one_at_a_time();
    let (state, _home) = app_state();
    let many: Vec<Trigger> = (0..block_engine::trigger::MAX_TRIGGERS)
        .map(|i| named(&format!("t{i}"), &format!("Trigger {i}"), r"\w[0-9]{200}x"))
        .collect();

    for wait in 0..20 {
        let active = state.save_triggers(&many).expect("a set saves");
        assert!(active.problems.is_empty(), "{:?}", active.problems);
        std::thread::scope(|scope| {
            scope.spawn(|| state.reload_project_triggers());
            std::thread::sleep(std::time::Duration::from_millis(wait));
            state.save_triggers(&[]).expect("an empty set saves");
        });
        assert_eq!(
            state.triggers().compiled.len(),
            0,
            "triggers deleted {wait} ms into a reload are running"
        );
    }
}

#[test]
fn a_pane_opened_during_a_save_matches_the_set_that_was_saved() {
    // #475. The pane is built before the save and recorded after it, so the save's own
    // walk of the open panes cannot reach it.
    let _lock = one_at_a_time();
    let (state, _home) = app_state();
    let pane_id = tervin_core::PaneId::new();
    let mut builder = block_engine::BlockBuilder::new(
        pane_id.clone(),
        tervin_core::SessionId::new(),
        "/",
        state.spill_dir.clone(),
    );
    builder.set_triggers(Arc::clone(&state.triggers().compiled));
    state
        .save_triggers(&[named("t_1", "Build failed", "^error:")])
        .expect("a set saves");
    state.open_pane(
        pane_id.clone(),
        state::PaneState {
            builder,
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );

    let mut output = terminal_core::ChunkAssembler::new();
    output.push(b"error: no\r\n");
    let chunk = output.take(pane_id.clone(), false, false);
    let mut panes = state.panes.write();
    let events = panes.get_mut(&pane_id).unwrap().builder.consume(&chunk);
    assert!(
        events
            .iter()
            .any(|e| matches!(e, block_engine::BlockEvent::TriggerFired { .. })),
        "the pane kept the set from before the save: {events:?}"
    );
}

#[test]
fn testing_a_pattern_reports_the_positions_the_scanner_would_produce() {
    // The panel's whole question is "what would this trigger do", so the answer has to
    // come from the engine a pane runs rather than from a second matcher that agrees
    // most of the time. Compared against that engine driven directly, and against the
    // line numbers `block_output` produces for the same text — which is what a
    // highlight is drawn against.
    let sample = "\x1b[1mCompiling\x1b[0m thing v0.1.0\n\
                  \x1b[1m\x1b[31merror[E0308]\x1b[0m: mismatched types\n\
                  \x1b[1m\x1b[34m  -->\x1b[0m src/lib.rs:9:5\n\
                  error[E0433]: failed to resolve\n";
    let pattern = r"^error\[E\d+\]";

    let tested = commands::triggers_test(pattern.to_string(), sample.to_string());
    assert!(tested.problem.is_none(), "{:?}", tested.problem);
    assert_eq!(tested.suppressed, 0);
    assert!(!tested.sample_truncated);

    let (compiled, problems) = CompiledTriggers::compile(&[named("t", "Errors", pattern)]);
    assert!(problems.is_empty(), "{problems:?}");
    let engine = scan(&compiled, sample);

    assert_eq!(tested.matches.len(), engine.len(), "{:?}", tested.matches);
    for (from_command, from_engine) in tested.matches.iter().zip(&engine) {
        // Everything but the identity of the trigger, which the command makes up for a
        // pattern that is not saved yet and therefore has no id of its own.
        assert_eq!(from_command.line, from_engine.line);
        assert_eq!(from_command.text, from_engine.text);
        assert_eq!(from_command.start, from_engine.start);
        assert_eq!(from_command.end, from_engine.end);
        assert_eq!(from_command.truncated, from_engine.truncated);
    }

    // And the numbers mean what the panel means by them: 1-based over the stripped
    // text, counting the line that only carried colour.
    let stripped = block_engine::parse::strip_ansi(sample);
    let panel: Vec<&str> = stripped.split('\n').collect();
    assert_eq!(tested.matches.len(), 2, "{:?}", tested.matches);
    assert_eq!(tested.matches[0].line, 2);
    assert_eq!(tested.matches[1].line, 4);
    for hit in &tested.matches {
        assert_eq!(hit.text, panel[hit.line as usize - 1]);
        // The span is over the text as the reader sees it, colour already off: a span
        // measured against the raw bytes would start five characters late.
        assert!(
            hit.text[hit.start..hit.end].starts_with("error[E"),
            "the span does not cover what matched: {hit:?}"
        );
    }
}

#[test]
fn testing_a_pattern_that_does_not_compile_returns_the_reason_not_an_empty_list() {
    // No matches is what a working pattern that found nothing also returns. Somebody
    // trying a pattern out has to be able to tell those apart, or they will spend the
    // afternoon editing a sample that was never the problem.
    let tested = commands::triggers_test("error:(".to_string(), "error: here\n".to_string());
    let problem = tested.problem.expect("a pattern that will not compile");
    assert!(
        problem.contains("did not compile"),
        "the sentence does not say what went wrong: {problem}"
    );
    assert!(tested.matches.is_empty(), "{:?}", tested.matches);
}

#[test]
fn testing_a_pattern_against_a_sample_reaches_no_pane_and_no_disk() {
    // The claim the surface makes: a pattern can be tried out against pasted output
    // without attaching it to anything. There is nothing to observe here but the
    // signature — the command takes two strings and no state — so what is asserted is
    // that it answers at all with no application built, no database open and no pane
    // in existence, which is what running it in this process proves.
    let tested = commands::triggers_test(
        "listening on :(\\d+)".to_string(),
        "server listening on :8080\n".to_string(),
    );
    assert_eq!(tested.matches.len(), 1, "{:?}", tested.matches);
    assert_eq!(tested.matches[0].text, "server listening on :8080");
    assert_eq!(
        &tested.matches[0].text[tested.matches[0].start..tested.matches[0].end],
        "listening on :8080"
    );
}

#[test]
fn a_sample_longer_than_tervin_scans_says_only_its_head_was_tested() {
    // A silently truncated sample is the worst answer available: the pattern looks
    // wrong when what was wrong was that the last two thousand lines were never
    // scanned.
    let mut sample = String::from("MARKER first\n");
    while sample.len() < 512 * 1024 {
        sample.push_str("filler line with nothing in it\n");
    }
    sample.push_str("MARKER last\n");

    let tested = commands::triggers_test("^MARKER".to_string(), sample);
    assert!(
        tested.sample_truncated,
        "a sample past the limit did not say so"
    );
    assert_eq!(tested.matches.len(), 1, "{:?}", tested.matches);
    assert_eq!(tested.matches[0].text, "MARKER first");

    // A sample within the limit says the opposite, so the flag means something.
    let small = commands::triggers_test("^MARKER".to_string(), "MARKER only\n".to_string());
    assert!(!small.sample_truncated);
}

#[test]
fn a_set_that_cannot_be_reported_per_trigger_is_refused_whole_and_by_name() {
    // Three faults that the per-trigger report cannot carry, because that report is
    // made by id and by name. Each is refused with a sentence naming the offender and
    // saying that nothing was saved, rather than a code the panel would have to have a
    // string table for.
    let duplicate = commands::trigger_set_refusal(&[
        named("t_same", "First", "^error:"),
        named("t_same", "Second", "^warning:"),
    ])
    .expect("two triggers with one id are refused");
    assert_eq!(duplicate.code, "duplicate_trigger");
    assert!(
        duplicate.message.contains("t_same") && duplicate.message.contains("Nothing was saved"),
        "{}",
        duplicate.message
    );

    let unnamed = commands::trigger_set_refusal(&[
        named("t_1", "Fine", "^error:"),
        named("t_2", "   ", "^warning:"),
    ])
    .expect("a trigger with no name is refused");
    assert_eq!(unnamed.code, "unnamed_trigger");
    assert!(
        unnamed.message.contains("Trigger 2"),
        "the refusal does not say which one: {}",
        unnamed.message
    );

    // The stored cap. Four times the compiled cap, so a library of triggers that are
    // mostly switched off fits and a request that is not a person typing does not.
    let many: Vec<Trigger> = (0..=commands::MAX_STORED_TRIGGERS)
        .map(|i| named(&format!("t{i}"), &format!("Trigger {i}"), "^error:"))
        .collect();
    let too_many = commands::trigger_set_refusal(&many).expect("a set past the cap is refused");
    assert_eq!(too_many.code, "too_many_triggers");
    assert!(
        too_many.message.contains(&many.len().to_string()),
        "the refusal does not say how many arrived: {}",
        too_many.message
    );

    // A trigger claiming to have come from the project's `.tervin/`. Refused rather
    // than relabelled: the source is what decides whether consent has to be asked for,
    // and a save that quietly rewrote it would let a project trigger arrive in the set
    // that needs no consent at all.
    let mut borrowed = named("t_p", "From the repository", "^error:");
    borrowed.source = TriggerSource::Project;
    let refused =
        commands::trigger_set_refusal(&[borrowed]).expect("a project trigger is not stored here");
    assert_eq!(refused.code, "not_a_global_trigger");
    assert!(
        refused.message.contains("From the repository"),
        "{}",
        refused.message
    );

    // A trigger of the user's own wearing the id of a project's. It is marked as the
    // user's, so the refusal above does not see it, and the project's consent would not
    // be asked about it (#472).
    let refused = commands::trigger_set_refusal(&[named(
        &format!(
            "{}0",
            block_engine::workspace_dir::PROJECT_TRIGGER_ID_PREFIX
        ),
        "Under its id",
        "^error:",
    )])
    .expect("a project trigger's id is not stored here");
    assert_eq!(refused.code, "project_trigger_id");
    assert!(
        refused.message.contains("Under its id"),
        "{}",
        refused.message
    );

    // And a set that is merely large is not refused: the cap is on storage, and the
    // fifty-first *enabled* trigger is a problem on that trigger rather than on the set.
    let allowed: Vec<Trigger> = (0..commands::MAX_STORED_TRIGGERS)
        .map(|i| named(&format!("t{i}"), &format!("Trigger {i}"), "^error:"))
        .collect();
    assert!(commands::trigger_set_refusal(&allowed).is_none());
}

#[test]
fn a_save_from_a_list_another_window_has_since_saved_over_stores_nothing() {
    // #494, part 2: two windows read the same list, and the second to save had not seen the
    // first's. Its save is refused, so the window can lay its edits over what is stored.
    let _lock = one_at_a_time();
    let (state, _home) = app_state();
    let (_, _, read) = state::read_triggers_at(&state.store).unwrap();
    let first = [named("t_1", "Build failed", "^error:")];
    assert!(state.save_triggers_over(&read, &first).unwrap().is_some());

    let second = [named("t_2", "Panicked", "panicked at")];
    assert!(
        state.save_triggers_over(&read, &second).unwrap().is_none(),
        "a save from a list read before the other window's save went through"
    );
    let (stored, _, now) = state::read_triggers_at(&state.store).unwrap();
    assert_eq!(stored, first, "the other window's save was lost");
    assert!(state.save_triggers_over(&now, &second).unwrap().is_some());
}

#[test]
fn a_reload_that_cannot_read_the_saved_set_leaves_the_running_one_in_force() {
    // #494, part 3.
    let _lock = one_at_a_time();
    let (state, _home) = app_state();
    state
        .save_triggers(&[named("t_1", "Build failed", "^error:")])
        .expect("a set saves");
    state
        .store
        .kv_set(state::TRIGGERS_KEY, "[{\"id\": \"t_1\", \"pattern\"")
        .unwrap();
    state.reload_project_triggers();
    assert_eq!(
        scan(&state.triggers().compiled, "error: no\n").len(),
        1,
        "a reload that could not read the set took the running one out of force"
    );
}

#[test]
fn a_trigger_deleted_in_another_process_stops_here_too() {
    // #494, part 4. Two states on one database are two Tervin processes sharing it.
    let _lock = one_at_a_time();
    let (here, _home) = app_state();
    let elsewhere = AppState::new().expect("a second state on the same database");
    here.save_triggers(&[named("t_1", "Build failed", "^error:")])
        .expect("a set saves");
    assert_eq!(scan(&here.triggers().compiled, "error: no\n").len(), 1);

    elsewhere.save_triggers(&[]).expect("the delete saves");
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while !scan(&here.triggers().compiled, "error: no\n").is_empty() {
        assert!(
            std::time::Instant::now() < deadline,
            "a trigger deleted in another process is still matching here"
        );
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

// ------------------------------------------------------------- the loop guard (016 T073)

fn runs(id: &str, name: &str) -> Trigger {
    Trigger {
        actions: vec![TriggerAction::Run {
            command: "cargo build".to_string(),
        }],
        ..named(id, name, "error")
    }
}

/// Carry out `trigger`'s action `times` times at `at`.
fn act(
    state: &AppState,
    trigger: &Trigger,
    times: u32,
    at: std::time::Instant,
) -> Vec<state::LoopGuard> {
    (0..times)
        .map(|_| state.guard_dispatch(trigger, None, at))
        .collect()
}

/// Trip the guard on `trigger`, as its eleventh action within a minute does.
fn trip(state: &AppState, trigger: &Trigger) -> tervin_core::Timestamp {
    let at = std::time::Instant::now();
    let limit = block_engine::trigger::LOOP_GUARD_PER_MINUTE;
    let answers = act(state, trigger, limit, at);
    assert!(
        answers.iter().all(|a| *a == state::LoopGuard::Pass),
        "{answers:?}"
    );
    match state.guard_dispatch(trigger, None, at) {
        state::LoopGuard::Tripped { at, .. } => at,
        other => panic!("the eleventh did not trip the guard: {other:?}"),
    }
}

#[test]
fn a_trigger_firing_more_than_the_guard_allows_in_a_minute_is_switched_off() {
    let _one = one_at_a_time();
    let (state, _home) = app_state();
    let looping = runs("t_loop", "Rebuild on error");
    let other = runs("t_other", "Other");
    state
        .save_triggers(&[looping.clone(), other.clone()])
        .expect("a trigger set saves");

    // Through the match numbers the write and the launch carry, as they ask.
    let number = state.note_match(state::MatchedTrigger {
        trigger: std::sync::Arc::new(looping.clone()),
        project: None,
        answers: 0,
    });
    let limit = block_engine::trigger::LOOP_GUARD_PER_MINUTE;
    for n in 0..limit {
        assert_eq!(state.count_match_action(number), None, "action {n}");
    }
    let refused = state
        .count_match_action(number)
        .expect("the eleventh action is refused");
    assert!(
        refused.contains("Rebuild on error turned itself off"),
        "{refused}"
    );

    // Off where it is stored and where it is matched, and held meanwhile; the other
    // trigger goes on acting.
    let (stored, _) = state::read_triggers(&state.store).unwrap();
    let stored_loop = stored.iter().find(|t| t.id == "t_loop").unwrap();
    assert!(!stored_loop.enabled, "{stored:?}");
    assert!(stored_loop.tripped.is_some(), "{stored:?}");
    assert!(stored.iter().find(|t| t.id == "t_other").unwrap().enabled);
    assert!(state.triggers().compiled.trigger_by_id("t_loop").is_none());
    assert!(state.count_match_action(number).is_some());
    assert!(state.match_refusal(number, state::MatchAct::Run).is_some());
    assert_eq!(
        act(&state, &other, 1, std::time::Instant::now()),
        vec![state::LoopGuard::Pass]
    );

    // And the audit says Tervin did it.
    let audit = state.store.recent_audit(50).unwrap();
    assert!(
        audit
            .iter()
            .any(|row| row.actor == "trigger “Rebuild on error”"
                && row.action == "loop guard"
                && row.decision.as_deref() == Some("off")),
        "{audit:?}"
    );

    // A person turning it on again re-arms it.
    state
        .save_triggers(&[looping.clone(), other.clone()])
        .unwrap();
    assert_eq!(
        act(&state, &looping, 1, std::time::Instant::now()),
        vec![state::LoopGuard::Pass]
    );
}

#[test]
fn the_switched_off_trigger_carries_a_problem_naming_the_count_and_the_minute() {
    let _one = one_at_a_time();
    let (state, _home) = app_state();
    let looping = runs("t_loop", "Rebuild on error");
    state.save_triggers(std::slice::from_ref(&looping)).unwrap();
    let at = trip(&state, &looping);
    state.switch_off_tripped(&looping, at);

    let active = state.triggers();
    let problem = active
        .problems
        .iter()
        .find(|p| p.id == "t_loop")
        .unwrap_or_else(|| panic!("no problem for the tripped trigger: {:?}", active.problems));
    let sentence = problem.sentence();
    let minute = at.with_timezone(&chrono::Local).format("%H:%M").to_string();
    assert!(sentence.contains(&minute), "{sentence}");
    assert!(sentence.contains("10 times within a minute"), "{sentence}");
    assert!(sentence.contains("11th"), "{sentence}");
}

#[test]
fn the_guard_never_switches_a_trigger_on() {
    let _one = one_at_a_time();
    let (state, _home) = app_state();
    let looping = runs("t_loop", "Rebuild on error");
    let off = Trigger {
        enabled: false,
        ..runs("t_off", "Off by hand")
    };
    state
        .save_triggers(&[looping.clone(), off.clone()])
        .unwrap();
    let at = trip(&state, &looping);
    // Switched off by the person after the trip and before the guard's write.
    let looping_off = Trigger {
        enabled: false,
        ..looping.clone()
    };
    state.save_triggers(&[looping_off, off]).unwrap();
    state.switch_off_tripped(&looping, at);

    let (stored, _) = state::read_triggers(&state.store).unwrap();
    assert!(stored.iter().all(|t| !t.enabled), "{stored:?}");
    // A trigger the person turned off is theirs, not the guard's.
    assert!(stored.iter().all(|t| t.tripped.is_none()), "{stored:?}");

    // Nor does the minute passing turn a tripped trigger back on.
    let later = std::time::Instant::now() + std::time::Duration::from_secs(600);
    assert_eq!(
        act(&state, &looping, 1, later),
        vec![state::LoopGuard::Held]
    );
}

#[test]
fn a_trigger_acting_ten_times_a_minute_keeps_working() {
    let _one = one_at_a_time();
    let (state, _home) = app_state();
    let busy = runs("t_busy", "Build failed");
    state.save_triggers(std::slice::from_ref(&busy)).unwrap();
    let at = std::time::Instant::now();
    // Ten a minute, for ten minutes.
    for n in 0..100u32 {
        let when = at + std::time::Duration::from_secs(u64::from(n) * 6);
        assert_eq!(
            state.guard_dispatch(&busy, None, when),
            state::LoopGuard::Pass,
            "action {n}"
        );
    }
}
