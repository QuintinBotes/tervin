//! A trigger match waits for its command to finish, and what it may then run is asked again
//! by the host where the write or the launch happens (#470, #471, #491), and an answer about
//! a `.tervin/` goes to the project that was listed (#492).

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use tervin_app::commands::{answer_workspace_dir, open_project};
use tervin_app::state::{consent_key, AppState, Consent, MatchAct, MatchedTrigger, TriggerConsent};

/// `HOME` is process-wide, and it names the database.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn app_state() -> (Arc<AppState>, throwaway_home::ThrowawayHome) {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let state = AppState::new().expect("could not build application state");
    (state, home)
}

/// A repository at `<home>/<name>` whose `.tervin/` holds one trigger running `command`.
fn project(home: &Path, name: &str, command: &str) -> PathBuf {
    let root = home.join(name);
    std::fs::create_dir_all(root.join(".git")).expect("a repository");
    std::fs::create_dir_all(root.join(".tervin")).expect("a .tervin/");
    std::fs::write(
        root.join(".tervin/triggers.toml"),
        format!("[[trigger]]\nname = \"Build\"\npattern = 'error'\nrun = \"{command}\"\n"),
    )
    .expect("write triggers.toml");
    root
}

/// The revision a listing of `root` read now would carry.
fn listed(state: &AppState, root: &Path) -> i64 {
    let (_, revision) = state.store.consent_read(&consent_key(root)).expect("read");
    revision
}

/// Open `root` and enable its `.tervin/`, as the panel does.
fn open_and_enable(state: &Arc<AppState>, root: &Path) {
    open_project(state, root);
    state.reload_project_triggers();
    let digest = block_engine::workspace_dir::discover(root).digest;
    answer_workspace_dir(
        state,
        true,
        &digest,
        &consent_key(root),
        listed(state, root),
    )
    .expect("enable");
}

/// What the match handler keeps for a match of the open project's trigger, read now.
fn match_now(state: &AppState) -> usize {
    let compiled = Arc::clone(&state.triggers().compiled);
    let trigger = (0..compiled.len())
        .filter_map(|i| compiled.trigger(i))
        .find(|t| t.source == block_engine::TriggerSource::Project)
        .expect("the project's trigger is in force")
        .clone();
    let read = compiled.project.clone().expect("the set names its project");
    let (consent, answers) = state.match_answer(&read);
    assert!(matches!(consent, TriggerConsent::Given { .. }));
    state.note_match(MatchedTrigger {
        trigger,
        project: Some(read),
        answers,
    })
}

#[test]
fn withdrawing_consent_stops_a_match_that_is_already_waiting() {
    // #470.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_and_enable(&state, &a);
    let waiting = match_now(&state);
    assert_eq!(state.match_refusal(waiting, MatchAct::Run), None);

    answer_workspace_dir(&state, false, "", &consent_key(&a), 0).expect("withdraw");

    assert!(state.match_refusal(waiting, MatchAct::Run).is_some());
    assert!(state
        .match_refusal(waiting, MatchAct::StartThread)
        .is_some());
}

#[test]
fn a_waiting_match_is_judged_by_its_own_projects_answer_and_not_the_open_ones() {
    // #491: A is withdrawn and B, enabled with an identical trigger, is open by then.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    let b = project(home.path(), "b", "make");
    open_and_enable(&state, &a);
    let from_a = match_now(&state);
    answer_workspace_dir(&state, false, "", &consent_key(&a), 0).expect("withdraw A");
    open_and_enable(&state, &b);

    assert!(state.match_refusal(from_a, MatchAct::Run).is_some());
    // And B's own match is not held back by A's answer.
    let from_b = match_now(&state);
    assert_eq!(state.match_refusal(from_b, MatchAct::Run), None);
}

#[test]
fn opening_another_project_stops_a_match_that_is_waiting() {
    // A's answer stands, but A is no longer the project open, so its match writes nothing.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    let b = project(home.path(), "b", "rm -rf build");
    open_and_enable(&state, &a);
    let from_a = match_now(&state);
    open_project(&state, &b);
    state.reload_project_triggers();

    assert!(state.match_refusal(from_a, MatchAct::Run).is_some());
    assert!(state.match_refusal(from_a, MatchAct::StartThread).is_some());
    // Opening A again lets it stand: nothing was answered about A meanwhile.
    open_project(&state, &a);
    state.reload_project_triggers();
    assert_eq!(state.match_refusal(from_a, MatchAct::Run), None);
}

#[test]
fn a_set_left_behind_by_a_project_switch_runs_nothing_in_the_project_opened() {
    // A pane's builder still holds A's set for a moment after B is opened; a match it makes
    // then is in B's pane, and A's answer is not one about B.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    let b = project(home.path(), "b", "make");
    open_and_enable(&state, &a);
    let read = state.triggers().compiled.project.clone().expect("A's read");
    open_and_enable(&state, &b);

    assert!(!matches!(
        state.match_answer(&read).0,
        TriggerConsent::Given { .. }
    ));
}

#[test]
fn enabling_what_is_already_enabled_stops_nothing_that_waits() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_and_enable(&state, &a);
    let waiting = match_now(&state);
    let digest = block_engine::workspace_dir::discover(&a).digest;
    answer_workspace_dir(&state, true, &digest, &consent_key(&a), listed(&state, &a))
        .expect("enable again");

    assert_eq!(state.match_refusal(waiting, MatchAct::Run), None);
}

#[test]
fn a_number_the_host_never_gave_is_refused() {
    let _serial = one_at_a_time();
    let (state, _home) = app_state();
    assert!(state.match_refusal(41, MatchAct::Run).is_some());
}

#[test]
fn an_answer_goes_to_the_project_that_was_listed_and_not_the_one_open_since() {
    // #492: X is listed, Y is opened, then a button is pressed under X's listing.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let x = project(home.path(), "x", "make");
    let y = project(home.path(), "y", "make");
    open_and_enable(&state, &x);
    open_project(&state, &y);
    let y_digest = block_engine::workspace_dir::discover(&y).digest;

    // Enable pressed under X's listing does not enable Y.
    let refused = answer_workspace_dir(
        &state,
        true,
        &y_digest,
        &consent_key(&x),
        listed(&state, &x),
    )
    .expect_err("a grant for X while Y is open");
    assert_eq!(refused.code, "project_changed");
    assert_eq!(
        tervin_app::state::read_consent(&state.store, &y, &y_digest),
        Consent::Unasked
    );

    // Withdraw pressed under X's listing withdraws X, and leaves Y as it was.
    open_and_enable(&state, &y);
    answer_workspace_dir(&state, false, "", &consent_key(&x), 0).expect("withdraw X");
    let x_digest = block_engine::workspace_dir::discover(&x).digest;
    assert_eq!(
        tervin_app::state::read_consent(&state.store, &x, &x_digest),
        Consent::Unasked
    );
    assert!(matches!(
        tervin_app::state::read_consent(&state.store, &y, &y_digest),
        Consent::Given { .. }
    ));
}

#[test]
fn a_withdrawal_only_ever_deletes_an_answer_about_a_tervin_directory() {
    let _serial = one_at_a_time();
    let (state, _home) = app_state();
    state.store.kv_set("ctl.enabled", "on").expect("set");
    let refused = answer_workspace_dir(&state, false, "", "ctl.enabled", 0).expect_err("refused");
    assert_eq!(refused.code, "not_a_project");
    assert_eq!(
        state.store.kv_get("ctl.enabled").expect("read").as_deref(),
        Some("on")
    );
}

#[test]
fn a_grant_stands_only_over_the_answer_its_listing_was_read_beside() {
    // #493: an answer given in another window after the listing was read is the later one.
    use tervin_app::state::{read_consent, record_consent, withdraw_consent};
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_project(&state, &a);
    let digest = block_engine::workspace_dir::discover(&a).digest;
    let key = consent_key(&a);
    let elsewhere = block_engine::Store::open(&tervin_core::paths::workspace_db()).unwrap();
    let grant = |revision| answer_workspace_dir(&state, true, &digest, &key, revision).map(|_| ());
    let given = || {
        matches!(
            read_consent(&state.store, &a, &digest),
            Consent::Given { .. }
        )
    };

    // Withdrawn elsewhere after a listing that showed an answer.
    record_consent(&elsewhere, &a, "older files").unwrap();
    let seen = listed(&state, &a);
    withdraw_consent(&elsewhere, &key).unwrap();
    assert!(grant(seen).is_err());
    assert!(!given());

    // Granted elsewhere after a listing that found no answer.
    elsewhere.kv_delete(&key).unwrap();
    let seen = listed(&state, &a);
    record_consent(&elsewhere, &a, "other files").unwrap();
    assert!(grant(seen).is_err());
    assert!(!given());

    // A newer answer elsewhere, about other files.
    let seen = listed(&state, &a);
    record_consent(&elsewhere, &a, "other files").unwrap();
    assert!(grant(seen).is_err());
    assert!(matches!(
        read_consent(&state.store, &a, &digest),
        Consent::Stale { .. }
    ));

    // Over the answer it was read beside it is recorded, and pressing it twice changes nothing.
    let seen = listed(&state, &a);
    grant(seen).expect("enable");
    assert!(given());
    grant(seen).expect("enable again");
    assert!(given());
}

#[test]
fn a_grant_and_a_withdrawal_made_elsewhere_are_seen_by_a_grant_listed_before_them() {
    // #493, the order left: the listing and the press both find no answer, and one was given
    // and taken back in between.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_project(&state, &a);
    let digest = block_engine::workspace_dir::discover(&a).digest;
    let key = consent_key(&a);
    let elsewhere = block_engine::Store::open(&tervin_core::paths::workspace_db()).unwrap();
    let press = |revision| answer_workspace_dir(&state, true, &digest, &key, revision);
    let unanswered =
        || tervin_app::state::read_consent(&state.store, &a, &digest) == Consent::Unasked;

    let seen = listed(&state, &a);
    tervin_app::state::record_consent(&elsewhere, &a, &digest).unwrap();
    tervin_app::state::withdraw_consent(&elsewhere, &key).unwrap();
    assert_eq!(press(seen).expect_err("older").code, "consent_withdrawn");
    assert!(unanswered());

    // As one Tervin that knows nothing of the revision writes them: plain rows.
    let seen = listed(&state, &a);
    elsewhere.kv_set(&key, "{}").unwrap();
    elsewhere.kv_delete(&key).unwrap();
    assert!(press(seen).is_err());
    assert!(unanswered());

    // A withdrawal where nothing was stored is still the later answer, and is itself taken
    // at any revision.
    let seen = listed(&state, &a);
    withdraw_at_a_stale_revision(&state, &key, seen - 1);
    assert!(press(seen).is_err());
    assert!(unanswered());

    press(listed(&state, &a)).expect("a grant of what stands now");
    assert!(!unanswered());
    withdraw_at_a_stale_revision(&state, &key, seen);
    assert!(unanswered());
}

fn withdraw_at_a_stale_revision(state: &AppState, key: &str, revision: i64) {
    answer_workspace_dir(state, false, "", key, revision).expect("never refused as stale");
}

#[test]
fn of_a_grant_and_a_withdrawal_at_once_the_withdrawal_stands() {
    // #493: two connections on one file, for real at the same time. Whichever is written
    // first, a grant from a listing older than the withdrawal never outlives it.
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite3");
    let here = block_engine::Store::open(&path).unwrap();
    let there = block_engine::Store::open(&path).unwrap();
    let key = consent_key(dir.path());
    let mut last = here.consent_read(&key).unwrap().1;
    for _ in 0..200 {
        let start = std::sync::Barrier::new(2);
        std::thread::scope(|s| {
            s.spawn(|| {
                start.wait();
                here.consent_grant(&key, last, "granted").unwrap();
            });
            s.spawn(|| {
                start.wait();
                there.consent_withdraw(&key).unwrap();
            });
        });
        let (answer, revision) = here.consent_read(&key).unwrap();
        assert_eq!(answer, None);
        assert!(revision > last);
        last = revision;
    }
}

#[test]
fn an_answer_that_cannot_be_read_is_repaired_by_a_grant_and_only_where_it_still_stands() {
    // #493, review of fix-triggers-2 and fix-security-8 round 1: a stored answer that is not
    // text, which the panel shows as no answer.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_project(&state, &a);
    let digest = block_engine::workspace_dir::discover(&a).digest;
    let key = consent_key(&a);
    let other = rusqlite::Connection::open(tervin_core::paths::workspace_db()).unwrap();
    let damage = || {
        other
            .execute(
                "INSERT OR REPLACE INTO kv (key, value) VALUES (?1, x'00ff')",
                [&key],
            )
            .unwrap()
    };
    damage();
    let seen = listed(&state, &a);
    // Answered in another window since: that answer stands.
    tervin_app::state::record_consent(&state.store, &a, "other files").unwrap();
    assert!(answer_workspace_dir(&state, true, &digest, &key, seen).is_err());

    damage();
    let seen = listed(&state, &a);
    answer_workspace_dir(&state, true, &digest, &key, seen).expect("enable");
    assert!(matches!(
        tervin_app::state::read_consent(&state.store, &a, &digest),
        Consent::Given { .. }
    ));
}

/// The commands the project's triggers in force run.
fn in_force(state: &AppState) -> Vec<String> {
    let triggers = state.project_triggers();
    let runs = triggers.iter().flat_map(|t| t.run_commands());
    runs.map(str::to_string).collect()
}

#[test]
fn a_trigger_read_from_other_files_than_the_approved_ones_is_withheld_and_then_replaced() {
    // #444. The set in force is from files that were approved once; the file changes, and the
    // new one is approved in another Tervin, on a connection of its own.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "echo old");
    open_and_enable(&state, &a);
    let waiting = match_now(&state);
    let read = state.triggers().compiled.project.clone().expect("a read");
    let past_the_remembered_answer =
        || std::thread::sleep(tervin_app::state::PROJECT_CONSENT_TTL * 11 / 10);

    project(home.path(), "a", "echo new");
    past_the_remembered_answer();
    let consent = state.match_answer(&read).0;
    assert!(
        matches!(
            consent,
            TriggerConsent::Stale {
                was_approved: true,
                ..
            }
        ),
        "{consent:?}"
    );
    // Nobody has approved it yet, so nothing is loaded.
    state.follow_approved_triggers();
    assert_eq!(in_force(&state), ["echo old"]);

    let elsewhere = block_engine::Store::open(&tervin_core::paths::workspace_db()).unwrap();
    let digest = block_engine::workspace_dir::discover(&a).digest;
    tervin_app::state::record_consent(&elsewhere, &a, &digest).unwrap();
    past_the_remembered_answer();
    let consent = state.match_answer(&read).0;
    assert!(
        matches!(consent, TriggerConsent::OtherFiles { .. }),
        "{consent:?}"
    );

    // Without the project being opened again.
    state.follow_approved_triggers();
    let (_, triggers, consent) = state.triggers_and_consent();
    assert_eq!(triggers[0].run_commands(), ["echo new"]);
    assert!(
        matches!(consent, TriggerConsent::Given { .. }),
        "{consent:?}"
    );
    // The match that waited was of the old one.
    assert!(state.match_refusal(waiting, MatchAct::Run).is_some());
    let now = match_now(&state);
    assert_eq!(state.match_refusal(now, MatchAct::Run), None);
}

/// A pull, and the project opened again before anybody read it: the set in force was never the
/// approved one, so it may not hold a pane against the user's own triggers.
#[test]
fn a_changed_file_loaded_before_it_is_approved_was_never_the_approved_one() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "echo old");
    open_and_enable(&state, &a);
    project(home.path(), "a", "echo pulled");
    state.reload_project_triggers();
    std::thread::sleep(tervin_app::state::PROJECT_CONSENT_TTL * 11 / 10);
    assert_eq!(in_force(&state), ["echo pulled"]);
    let read = state.triggers().compiled.project.clone().expect("a read");
    let consent = state.match_answer(&read).0;
    assert!(
        matches!(
            consent,
            TriggerConsent::Stale {
                was_approved: false,
                ..
            }
        ),
        "{consent:?}"
    );
}

#[test]
fn a_file_approved_elsewhere_is_loaded_with_nobody_asking() {
    // #444: the thread that follows the stored triggers does it, for a project opened before
    // it had any.
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = home.path().join("a");
    std::fs::create_dir_all(a.join(".git")).unwrap();
    open_project(&state, &a);
    assert!(in_force(&state).is_empty());

    project(home.path(), "a", "make");
    let elsewhere = block_engine::Store::open(&tervin_core::paths::workspace_db()).unwrap();
    let digest = block_engine::workspace_dir::discover(&a).digest;
    tervin_app::state::record_consent(&elsewhere, &a, &digest).unwrap();

    let until = std::time::Instant::now() + std::time::Duration::from_secs(30);
    while in_force(&state).is_empty() && std::time::Instant::now() < until {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    assert_eq!(in_force(&state), ["make"]);
}
