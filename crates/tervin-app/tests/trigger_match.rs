//! A trigger match waits for its command to finish, and what it may then run is asked again
//! by the host where the write or the launch happens (#470, #471, #491), and an answer about
//! a `.tervin/` goes to the project that was listed (#492).

mod throwaway_home;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use tervin_app::commands::{answer_workspace_dir, open_project};
use tervin_app::state::{consent_key, AppState, Consent, MatchAct, MatchedTrigger};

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

/// Open `root` and enable its `.tervin/`, as the panel does.
fn open_and_enable(state: &Arc<AppState>, root: &Path) {
    open_project(state, root);
    state.reload_project_triggers();
    let digest = block_engine::workspace_dir::discover(root).digest;
    answer_workspace_dir(state, true, &digest, &consent_key(root)).expect("enable");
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
    assert!(matches!(consent, Consent::Given { .. }));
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

    answer_workspace_dir(&state, false, "", &consent_key(&a)).expect("withdraw");

    assert!(state.match_refusal(waiting, MatchAct::Run).is_some());
    assert!(state.match_refusal(waiting, MatchAct::StartThread).is_some());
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
    answer_workspace_dir(&state, false, "", &consent_key(&a)).expect("withdraw A");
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

    assert!(!matches!(state.match_answer(&read).0, Consent::Given { .. }));
}

#[test]
fn enabling_what_is_already_enabled_stops_nothing_that_waits() {
    let _serial = one_at_a_time();
    let (state, home) = app_state();
    let a = project(home.path(), "a", "make");
    open_and_enable(&state, &a);
    let waiting = match_now(&state);
    let digest = block_engine::workspace_dir::discover(&a).digest;
    answer_workspace_dir(&state, true, &digest, &consent_key(&a)).expect("enable again");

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
    let refused = answer_workspace_dir(&state, true, &y_digest, &consent_key(&x))
        .expect_err("a grant for X while Y is open");
    assert_eq!(refused.code, "project_changed");
    assert_eq!(
        tervin_app::state::read_consent(&state.store, &y, &y_digest),
        Consent::Unasked
    );

    // Withdraw pressed under X's listing withdraws X, and leaves Y as it was.
    open_and_enable(&state, &y);
    answer_workspace_dir(&state, false, "", &consent_key(&x)).expect("withdraw X");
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
    let refused = answer_workspace_dir(&state, false, "", "ctl.enabled").expect_err("refused");
    assert_eq!(refused.code, "not_a_project");
    assert_eq!(
        state.store.kv_get("ctl.enabled").expect("read").as_deref(),
        Some("on")
    );
}
