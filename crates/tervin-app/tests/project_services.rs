//! Slack and GitHub switched per project (#1070): what a post is about is told where it arose, and a
//! service that is off, or whose switch cannot be read, is asked nothing. Against a server on
//! loopback that records what it is sent; SCF's are in `forge_read`, `forge_stream`, `scf_act` and
//! `scf_runner`, and the `gh` that is not run is in `tab_pull_request`.

#[path = "../../tervin-connect/tests/support/servers.rs"]
mod servers;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use servers::{Http, Reply};
use tervin_app::connect::{self, Context, Event};
use tervin_app::macos::notify::SlackCells;
use tervin_app::past_notices::Source;
use tervin_app::project_extras::{
    self,
    services::{MayAsk, GITHUB, SCF, SLACK},
};
use tervin_core::binaries::LoginVar;
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{ThreadId, Tier};

struct Place {
    store: Arc<block_engine::Store>,
    board: tervin_work::Store,
    dir: tempfile::TempDir,
}

impl Place {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let store = block_engine::Store::open(&dir.path().join("workspace.db")).unwrap();
        Self {
            store: Arc::new(store),
            board: tervin_work::Store::open(&dir.path().join("board.db")).unwrap(),
            dir,
        }
    }

    /// One nobody was in, before the projects used before are worked out.
    fn fresh(&self, name: &str) -> PathBuf {
        let dir = self.dir.path().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// One with everything on.
    fn folder(&self, name: &str) -> PathBuf {
        let dir = self.fresh(name);
        self.write_row(&dir, r#"{"v":1,"base":"all","except":[]}"#);
        dir
    }

    fn switch(&self, root: &Path, extra: &str, on: bool) -> project_extras::Extras {
        let shown = project_extras::folder(root).unwrap();
        project_extras::set(&self.store, &self.board, root, &shown, extra, on).unwrap()
    }

    fn write_row(&self, root: &Path, raw: &str) {
        let folder = project_extras::folder(root).unwrap();
        let key = format!("{}{folder}", project_extras::PREFIX);
        self.store.kv_set(&key, raw).unwrap();
    }

    fn thread(&self, cwd: &Path, change: impl FnOnce(&mut Thread)) -> ThreadId {
        let agent = AgentIdentity::new("fixture", "Fixture", Tier::Structured);
        let mut thread = Thread::new(agent, cwd.to_str().unwrap(), "one");
        change(&mut thread);
        self.store.upsert_thread(&thread).unwrap();
        thread.id
    }

    fn told(&self, source: &Source) -> bool {
        connect::may_tell(&self.store, source).now().is_ok()
    }
}

fn at(dir: &Path) -> Source {
    Source {
        dir: Some(dir.to_str().unwrap().into()),
        ..Source::default()
    }
}

fn of(thread: &ThreadId) -> Source {
    Source::thread(thread)
}

/// Every event, each with its cell on.
const EVENTS: [Event; 6] = [
    Event::Approval,
    Event::RunFailed,
    Event::GateRefused,
    Event::ThreadEnd,
    Event::LongCommand,
    Event::AgentLost,
];

async fn post(
    place: &Place,
    url: &str,
    source: &Source,
    event: Event,
    meanwhile: impl Fn(),
) -> bool {
    let cells = SlackCells {
        approval: true,
        run_failed: true,
        gate_refused: true,
        thread_end: true,
        long_command: true,
        include_command: false,
    };
    let may = connect::may_tell(&place.store, source);
    let env = |_: &str| {
        meanwhile();
        Some(url.to_string())
    };
    let login = |_: &str| Ok(LoginVar::Unset);
    let context = Context::default();
    let here = |_: &str| Ok(());
    connect::deliver_with(
        &place.board,
        &may,
        event,
        &context,
        &cells,
        env,
        login,
        here,
        || true,
    )
    .await
    .is_some()
}

#[tokio::test]
async fn slack_is_told_nothing_of_a_project_it_is_off_for() {
    let place = Place::new();
    let server = Http::start(Reply::ok("ok"));
    let (off, on) = (place.folder("off"), place.folder("on"));
    place.switch(&off, SLACK, false);
    for event in EVENTS {
        assert!(!post(&place, &server.base(), &at(&off), event, || ()).await);
    }
    assert!(server.requests().is_empty());
    assert!(place.board.deliveries(10).unwrap().is_empty());
    for event in EVENTS {
        assert!(post(&place, &server.base(), &at(&on), event, || ()).await);
    }
    assert_eq!(server.requests().len(), EVENTS.len());

    // Switched off after the event, while the webhook's variable was read.
    let late = || drop(place.switch(&on, SLACK, false));
    assert!(!post(&place, &server.base(), &at(&on), Event::Approval, late).await);
    assert_eq!(server.requests().len(), EVENTS.len());
}

#[test]
fn a_post_is_about_the_project_it_arose_in_and_is_not_sent_where_none_can_be_told() {
    let place = Place::new();
    let (off, on, gone) = (
        place.folder("off"),
        place.folder("on"),
        place.dir.path().join("gone"),
    );
    place.switch(&off, SLACK, false);

    assert!(place.told(&of(&place.thread(&on, |_| ()))));
    assert!(!place.told(&of(&place.thread(&off, |_| ()))));
    // A post names its Thread, so the Thread's project counts where the command ran elsewhere.
    let thread = place.thread(&off, |_| ());
    assert!(!place.told(&Source {
        thread: Some(thread),
        ..at(&on)
    }));
    // A worktree that is gone is still of the repository it was cut from.
    let cut_from = |repo: &Path| {
        let launch = serde_json::json!({
            "profile_id": "p", "project": null, "repo": repo,
        });
        place.thread(&gone, |t| {
            t.worktree = Some(gone.to_str().unwrap().into());
            t.launch = serde_json::from_value(launch).ok();
            assert!(t.launch.is_some());
        })
    };
    assert!(!place.told(&of(&cut_from(&off))));
    assert!(place.told(&of(&cut_from(&on))));

    // Another computer's folder may have the name of one here.
    let remote = place.thread(&on, |t| t.host = "build-box".into());
    assert!(!place.told(&of(&remote)));
    assert!(!place.told(&of(&place.thread(&gone, |_| ()))));
    assert!(!place.told(&at(&gone)));
    assert!(!place.told(&Source::default()));
    // One place that cannot be told is enough, whatever the Thread's own project has.
    let thread = Some(place.thread(&on, |_| ()));
    let gone = Source {
        thread: thread.clone(),
        ..at(&gone)
    };
    let elsewhere = Source {
        thread,
        elsewhere: true,
        ..Source::default()
    };
    assert!(!place.told(&gone) && !place.told(&elsewhere));
    // Home, and what is above it, is no project and has no switch.
    assert!(place.told(&at(Path::new("/"))));
}

#[test]
fn a_new_project_has_every_service_off_and_one_used_before_has_them_on() {
    let place = Place::new();
    let (used, new) = (place.fresh("used"), place.fresh("new"));
    place
        .store
        .record_directory(used.to_str().unwrap())
        .unwrap();
    project_extras::read_used_projects(&place.store, &place.board);
    for service in [SLACK, GITHUB, SCF] {
        let may = |dir: &Path| MayAsk::of(&place.store, dir, service).now();
        assert_eq!(may(&used), Ok(()), "{service}");
        let why = may(&new).unwrap_err();
        assert!(why.contains("is off for this project"), "{why}");
        assert!(why.contains("Settings, This project"), "{why}");
        place.switch(&new, service, true);
        assert_eq!(may(&new), Ok(()), "{service}");
    }
}

#[test]
fn a_row_that_cannot_be_read_lets_no_service_be_asked_and_the_next_change_keeps_it_so() {
    let place = Place::new();
    let root = place.folder("project");
    for raw in ["{", r#"{"v":2,"base":"all","except":[]}"#] {
        place.write_row(&root, raw);
        let drawn = project_extras::of(&place.store, &root);
        assert!(!drawn.readable && drawn.services.iter().all(|s| !s.on));
        for service in [SLACK, GITHUB, SCF] {
            let why = MayAsk::of(&place.store, &root, service).now().unwrap_err();
            assert!(why.contains("could not be read"), "{why}");
        }
        // Switching a screen must not switch a service on by the way.
        let now = place.switch(&root, "screen:board", false);
        assert!(now.readable && now.services.iter().all(|s| !s.on));
        let on = place.switch(&root, GITHUB, true).services;
        let on: Vec<_> = on.iter().filter(|s| s.on).map(|s| s.id).collect();
        assert_eq!(on, [GITHUB]);
    }
}

/// A `gh` that is found in any other way asks whatever the switch says.
#[test]
fn every_gh_this_crate_finds_is_found_for_a_project() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let (mut dirs, mut found) = (vec![src], 0);
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                dirs.push(path);
                continue;
            }
            let text = std::fs::read_to_string(&path).unwrap_or_default();
            for line in text.lines().filter(|line| line.contains("Gh::find")) {
                // `read_for_tab` hands it to `for_project` for the tab's own folder.
                let asked = ["Gh::for_project(", "read_for_tab("];
                let ok = asked.iter().any(|by| line.contains(by));
                assert!(ok, "{}: {line}", path.display());
                found += 1;
            }
        }
    }
    assert_eq!(found, 3, "a new place that asks `gh` is listed here");
}

#[test]
fn no_service_is_on_before_the_projects_used_before_are_worked_out() {
    let place = Place::new();
    let root = place.fresh("project");
    let now = project_extras::of(&place.store, &root);
    assert!(!now.readable && now.screens.iter().all(|one| one.on));
    for service in [SLACK, GITHUB, SCF] {
        assert!(MayAsk::of(&place.store, &root, service).now().is_err());
    }
    let on = place.switch(&root, SLACK, true).services;
    let on: Vec<_> = on.iter().filter(|s| s.on).map(|s| s.id).collect();
    assert_eq!(on, [SLACK]);
}

#[test]
fn a_git_entry_that_is_no_file_keeps_nobody_waiting() {
    let place = Place::new();
    let root = place.folder("project");
    let made = std::process::Command::new("mkfifo")
        .arg(root.join(".git"))
        .status();
    assert!(made.unwrap().success());
    let (store, (tell, told)) = (place.store.clone(), std::sync::mpsc::channel());
    std::thread::spawn(move || tell.send(MayAsk::of(&store, &root, SLACK).now()));
    let told = told.recv_timeout(std::time::Duration::from_secs(10));
    assert_eq!(told, Ok(Ok(())), "a pipe nobody writes to was read");
}
