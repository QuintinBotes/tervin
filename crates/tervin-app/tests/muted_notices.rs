//! Which notices a mute holds back, and where a past one leads (#1011).
//!
//! On a real `AppState`, up to the call to macOS: `note` is what `notices::deliver` asks first, and
//! nothing here can raise a banner, because a test binary is not an application.

mod throwaway_home;

use block_engine::BlockBuilder;
use tervin_app::macos::notify::program::Place;
use tervin_app::macos::notify::Notification;
use tervin_app::notices::Kind;
use tervin_app::past_notices::{
    leads_to, note, pane_gone, project_folder, set_muted, tabs_told, Opened, Source,
};
use tervin_app::state::{AppState, PaneState};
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
    let says = |window: &str, muted: bool| {
        let place = |pane: &PaneId, tab, muted| Place {
            pane_id: pane.to_string(),
            tab,
            pane: 1,
            at: None,
            ssh_profile: None,
            muted,
        };
        let now = vec![place(&first, 1, muted), place(&second, 2, false)];
        tabs_told(&state, window, &now);
    };
    let held = |source: &Source| {
        let notification = Notification {
            title: "a".into(),
            body: "b".into(),
            category: None,
            group: String::new(),
            id: None,
        };
        note(Some(&state), Kind::Approval, &notification, source).is_none()
    };
    let [in_first, in_second] = [&first, &second].map(Source::pane);

    says("main", false);
    assert!(!held(&in_first) && !held(&in_second));

    // The tab.
    says("main", true);
    assert!(held(&in_first) && !held(&in_second));
    // Another window does not speak for a pane it does not hold, and one in no window's list,
    // as while it moves, is as muted as it was.
    says("main-2", false);
    tabs_told(&state, "main", &[]);
    assert!(held(&in_first));
    says("main", false);

    // The project: by the pane's folder, and by the folder of a request that names no pane.
    set_muted(&state, &project_folder(std::path::Path::new(&api)), true).unwrap();
    let asked_in = |dir: &str| Source {
        dir: Some(dir.to_string()),
        ..Source::default()
    };
    assert!(!held(&in_first) && held(&in_second));
    assert!(held(&asked_in(&api)) && !held(&asked_in(&app)));
    set_muted(&state, &project_folder(std::path::Path::new(&api)), false).unwrap();
    assert!(!held(&in_second));

    // An agent is where it was started, whose name for its project is no folder.
    let agent = AgentIdentity::new("claude-code", "Claude Code", Tier::Structured);
    let mut thread = Thread::new(agent, api.clone(), "one");
    thread.project = Some("api".into());
    state.store.upsert_thread(&thread).unwrap();
    set_muted(&state, &project_folder(std::path::Path::new(&api)), true).unwrap();
    assert!(held(&Source::thread(&thread.id)));

    // A press.
    let to_first = |thread: Option<&ThreadId>| leads_to(&state, Some(&first), thread);
    let window = "main".to_string();
    assert_eq!(to_first(None), Opened::Pane { window });
    state.panes.write().remove(&first);
    pane_gone(&first);
    assert_eq!(to_first(None), Opened::Gone);
    // Its pane is closed and it is still on record.
    let id = thread.id.to_string();
    assert_eq!(to_first(Some(&thread.id)), Opened::Thread { id });
    let unknown = ThreadId::from_external("thr_forgotten");
    assert_eq!(leads_to(&state, None, Some(&unknown)), Opened::Gone);
    assert_eq!(leads_to(&state, None, None), Opened::Nowhere);
}
