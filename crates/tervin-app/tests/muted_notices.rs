//! Which notices a mute holds back, and where a past one leads (#1011).
//!
//! On a real `AppState`, up to the call to macOS: `note` is what `notices::deliver` asks first, and
//! nothing here can raise a banner, because a test binary is not an application.

mod throwaway_home;

use block_engine::BlockBuilder;
use tervin_app::macos::notify::program::Place;
use tervin_app::macos::notify::Notification;
use tervin_app::notices::Kind;
use tervin_app::past_notices::{leads_to, note, set_muted, Opened, Source};
use tervin_app::state::{consent_key, AppState, PaneState};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{PaneId, SessionId, ThreadId, Tier};

fn open_pane(state: &AppState, cwd: &str) -> PaneId {
    let id = PaneId::new();
    let builder = BlockBuilder::new(
        id.clone(),
        SessionId::new(),
        cwd.to_string(),
        state.spill_dir.clone(),
    );
    state.panes.write().insert(
        id.clone(),
        PaneState {
            builder,
            thread_id: None,
            title: None,
            exited: false,
            supervisor_lost: None,
            window: "main".to_string(),
        },
    );
    id
}

/// One test, because `HOME` is the whole process's.
#[test]
fn a_mute_holds_back_its_own_tab_or_project_and_a_press_leads_only_to_what_is_there() {
    let home = throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());
    let state = AppState::new().expect("could not build application state");
    let folder = |name: &str| {
        let dir = home.path().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        dir.display().to_string()
    };
    let (app, api) = (folder("app"), folder("api"));
    let [first, second] = [&app, &api].map(|dir| open_pane(&state, dir));
    let places = |muted: bool| {
        let place = |pane: &PaneId, tab, muted| Place {
            pane_id: pane.to_string(),
            tab,
            pane: 1,
            ssh_profile: None,
            muted,
        };
        let now = vec![place(&first, 1, muted), place(&second, 2, false)];
        state.pane_places.lock().insert("main".into(), now);
    };
    let held = |source: &Source| {
        let notification = Notification {
            title: "a".into(),
            body: "b".into(),
            category: None,
            group: String::new(),
            id: None,
        };
        note(Some(&state), Kind::Approval, &notification, source)
    };
    let [in_first, in_second] = [&first, &second].map(Source::pane);

    places(false);
    assert!(!held(&in_first) && !held(&in_second));

    // The tab.
    places(true);
    assert!(held(&in_first) && !held(&in_second));
    places(false);

    // The project: by the pane's folder, and by the folder of a request that names no pane.
    set_muted(&state, &consent_key(std::path::Path::new(&api)), true).unwrap();
    let asked_in = |dir: &str| Source {
        dir: Some(dir.to_string()),
        ..Source::default()
    };
    assert!(!held(&in_first) && held(&in_second));
    assert!(held(&asked_in(&api)) && !held(&asked_in(&app)));
    set_muted(&state, &consent_key(std::path::Path::new(&api)), false).unwrap();
    assert!(!held(&in_second));

    // A press.
    assert_eq!(leads_to(&state, &in_first), Opened::Pane);
    state.panes.write().remove(&first);
    assert_eq!(leads_to(&state, &in_first), Opened::Gone);
    let agent = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
    let thread = Thread::new(agent, app, "one");
    state.store.upsert_thread(&thread).unwrap();
    // Its pane is closed and it is still on record.
    let from = Source {
        pane: Some(first),
        ..Source::thread(&thread.id)
    };
    let id = thread.id.to_string();
    assert_eq!(leads_to(&state, &from), Opened::Thread { id });
    let unknown = Source::thread(&ThreadId::from_external("thr_forgotten"));
    assert_eq!(leads_to(&state, &unknown), Opened::Gone);
    assert_eq!(leads_to(&state, &Source::default()), Opened::Nowhere);
}
