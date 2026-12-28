//! `agents.toml`, `terminals.toml` and `mcp.json`, reloaded under a running application.
//!
//! Nothing here is a fixture of the reload path: it builds a real [`AppState`] —
//! real SQLite database, real config directory, the real startup read — starts the
//! real watcher thread on the real files, and then edits those files the way a person
//! editing them with an editor would. The one thing that is not the shipping wiring is
//! where the event goes: `run()` hands the watcher a closure that calls
//! `AppHandle::emit`, and an `AppHandle` cannot exist without a window, so these hand
//! it a channel instead. `the_desktop_app_starts_the_watcher` is what holds the other
//! side of that seam.
//!
//! The claim that matters is the second one. A reload that used the startup loader
//! would answer a half-typed line by throwing away the user's whole configuration and
//! substituting a bootstrap — the file's own contents would be gone from a running
//! Tervin before they had finished typing them. So the malformed case asserts the
//! profiles are byte-identical to what they were, not merely that something was
//! reported.

mod throwaway_home;

use agent_runtime::{McpConfig, ProfileConfig};
use session_manager::TerminalProfileConfig;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tervin_app::commands::{add_acp_agent, add_local_model};
use tervin_app::config_watch::{self, ConfigFile, ConfigReloaded, WatchedConfigs};
use tervin_app::secret_address;
use tervin_app::state::AppState;

/// The watcher interval these tests run at.
///
/// Deliberately not [`config_watch::POLL_INTERVAL`], which is chosen for how long a
/// person is willing to wait after pressing save. What is under test is the sequence —
/// see, settle, re-read, decide — and that sequence is the same at any interval, so
/// these run it at a speed a test suite can afford.
const TICK: Duration = Duration::from_millis(20);

/// How long to wait for a reload that should already have happened.
///
/// A change is acted on two ticks after it lands, so this is roughly a hundred times
/// the expected wait. It is a deadline rather than a duration: reaching it means the
/// watcher is not running at all, and the test says so rather than hanging.
const PATIENCE: Duration = Duration::from_secs(5);

/// One test at a time.
///
/// `HOME` is process-wide, and it is what points `tervin_core::paths` at a temporary
/// config directory instead of the developer's own — without which these tests would
/// open the real workspace database and rewrite the real `agents.toml`. Two running at
/// once would each be reading the other's configuration.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    // A poisoned lock only means an earlier test panicked while holding it. The next
    // test sets `HOME` itself before touching anything, so there is no state to have
    // been corrupted.
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// A running application with its three config files watched.
struct Running {
    /// Held for the test's lifetime: dropping it removes the config directory.
    _home: crate::throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    events: Receiver<ConfigReloaded>,
    config_dir: PathBuf,
}

impl Running {
    fn agents_toml(&self) -> PathBuf {
        self.config_dir.join("agents.toml")
    }

    fn terminals_toml(&self) -> PathBuf {
        self.config_dir.join("terminals.toml")
    }

    fn mcp_json(&self) -> PathBuf {
        self.config_dir.join("mcp.json")
    }

    fn write(&self, path: PathBuf, contents: &str) {
        std::fs::write(&path, contents)
            .unwrap_or_else(|e| panic!("could not write {}: {e}", path.display()));
    }

    fn profile_ids(&self) -> Vec<String> {
        self.state
            .profiles
            .read()
            .profiles
            .iter()
            .map(|p| p.id.clone())
            .collect()
    }

    fn terminal_profile_ids(&self) -> Vec<String> {
        self.state
            .terminal_profiles
            .read()
            .profiles
            .iter()
            .map(|p| p.id.clone())
            .collect()
    }

    /// The next reload of one file, or a failure saying it never came.
    fn next_reload(&self, file: ConfigFile) -> ConfigReloaded {
        let deadline = Instant::now() + PATIENCE;
        while Instant::now() < deadline {
            match self.events.recv_timeout(Duration::from_millis(50)) {
                Ok(event) if event.file == file => return event,
                // Another file moved. All three are watched by one thread, and a test
                // that took the first event to arrive would be reading `mcp.json`'s
                // answer to a question asked about `agents.toml`.
                Ok(_) => {}
                Err(_) => {}
            }
        }
        panic!("no reload of {file:?} arrived within {PATIENCE:?}");
    }

    /// Nothing further arrives about a file for as long as it takes to be sure.
    ///
    /// Several ticks rather than one: the claim is that a write which changed nothing
    /// produced no event, and one tick after the write the watcher has not even read
    /// the file yet.
    fn nothing_further(&self, file: ConfigFile) {
        let deadline = Instant::now() + TICK * 10;
        while Instant::now() < deadline {
            if let Ok(event) = self.events.recv_timeout(TICK) {
                assert!(
                    event.file != file,
                    "expected no reload of {file:?}, got {event:?}"
                );
            }
        }
    }
}

/// Start Tervin's state on a config directory of this test's own, then watch it.
fn start(agents_toml: &str, terminals_toml: &str, mcp_json: &str) -> Running {
    let mut app = start_unwatched(agents_toml, terminals_toml, mcp_json);
    app.events = watch(&app.state);
    app
}

/// [`start`] before the watcher's first look, which is where an edit and a save can meet.
fn start_unwatched(agents_toml: &str, terminals_toml: &str, mcp_json: &str) -> Running {
    let home = crate::throwaway_home::ThrowawayHome::new();
    std::env::set_var("HOME", home.path());

    let config_dir = tervin_core::paths::config_dir();
    std::fs::create_dir_all(&config_dir).expect("could not make the config directory");
    std::fs::write(config_dir.join("agents.toml"), agents_toml).expect("could not write profiles");
    std::fs::write(config_dir.join("terminals.toml"), terminals_toml)
        .expect("could not write terminal profiles");
    std::fs::write(config_dir.join("mcp.json"), mcp_json).expect("could not write mcp.json");

    // The real one. It opens a database, reads all three files, and is what every
    // command in the app is handed.
    let state = AppState::new().expect("could not build application state");

    Running {
        _home: home,
        state,
        events: mpsc::channel().1,
        config_dir,
    }
}

fn watch(state: &Arc<AppState>) -> Receiver<ConfigReloaded> {
    let (tx, events) = mpsc::channel();
    config_watch::spawn(
        Arc::clone(state),
        WatchedConfigs::new(
            ProfileConfig::path(),
            TerminalProfileConfig::path(),
            McpConfig::path(),
        ),
        TICK,
        move |event| {
            // The receiver is dropped when the test ends; the thread outlives it and
            // has nothing left to tell.
            let _ = tx.send(event);
        },
    );
    events
}

/// One terminal profile, with an id no bootstrap would ever produce.
///
/// "login-shell" is deliberately absent for the reason "claude" is absent below:
/// [`TerminalProfileConfig::bootstrap`] always contains it, so its absence here is what
/// makes "the bootstrap did not replace these" an assertion rather than a hope.
const ONE_TERMINAL: &str = r#"
default_profile = "work"

[[profile]]
id = "work"
name = "Work · zsh"
program = "/bin/zsh"
args = ["-l"]

[profile.env]
EDITOR = "nvim"
"#;

const TWO_TERMINALS: &str = r#"
default_profile = "work"

[[profile]]
id = "work"
name = "Work · zsh"
program = "/bin/zsh"
args = ["-l"]

[profile.env]
EDITOR = "nvim"

[[profile]]
id = "logs"
name = "Logs"
program = "/bin/zsh"
theme_id = "paper"
font_size = 15
"#;

/// One profile, with an id no bootstrap would ever produce.
///
/// "claude" is deliberately absent: [`ProfileConfig::bootstrap`] always contains it, so
/// its absence here is what makes "the bootstrap did not replace these" an assertion
/// rather than a hope.
const ONE_PROFILE: &str = r#"
default_profile = "writing"

[[profile]]
id = "writing"
name = "Claude · Writing"
runtime_id = "claude-code"
binary = "claude"
"#;

const TWO_PROFILES: &str = r#"
default_profile = "writing"

[[profile]]
id = "writing"
name = "Claude · Writing"
runtime_id = "claude-code"
binary = "claude"

[[profile]]
id = "review"
name = "Claude · Review"
runtime_id = "claude-code"
binary = "claude"
badge = "review"
"#;

/// The endpoint id these tests use, and it is deliberately not a shape Tervin mints.
///
/// `agents_add_local_model` gives an endpoint `<slug>-model`, and a built-in is
/// `local-<port>`. Somebody typing a `[[endpoint]]` block into this file by hand types
/// whatever they like, and that is the route under test — so "the registry has one"
/// cannot be answered here by something Tervin ships.
const ENDPOINT_ID: &str = "studio-upstairs";

const ONE_PROFILE_AND_AN_ENDPOINT: &str = r#"
default_profile = "writing"

[[profile]]
id = "writing"
name = "Claude · Writing"
runtime_id = "claude-code"
binary = "claude"

[[endpoint]]
id = "studio-upstairs"
name = "Studio upstairs"
base_url = "http://127.0.0.1:4321"
"#;

#[test]
fn an_endpoint_added_to_the_file_by_hand_is_registered_without_a_relaunch() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    assert!(
        app.state.agents.read().get(ENDPOINT_ID).is_none(),
        "the endpoint under test must not be registered before the edit, or the test \
         proves nothing"
    );

    app.write(app.agents_toml(), ONE_PROFILE_AND_AN_ENDPOINT);
    let reload = app.next_reload(ConfigFile::Profiles);
    assert!(
        reload.applied,
        "the file parsed, so it is in force: {reload:?}"
    );

    let adapter = app
        .state
        .agents
        .read()
        .get(ENDPOINT_ID)
        .expect("the endpoint the file now names has no adapter, so nothing can start it");
    assert_eq!(
        adapter.identity().display_name,
        "Studio upstairs",
        "the adapter is the one the file describes, not a built-in of the same id"
    );

    // Registered is only half of usable. A Thread comes from a profile and from nothing
    // else — `thread_start` resolves its adapter with `profile.runtime_id` — so an
    // endpoint the composer cannot list is discoverable and impossible to start, which
    // is the failure `AgentProfile::for_endpoint` exists to prevent. Settings writes
    // both records; a hand-typed `[[endpoint]]` block writes one, and `ProfileConfig`
    // supplies the other on the way in.
    let profiles = app.state.profiles.read();
    let profile = profiles
        .profiles
        .iter()
        .find(|p| p.runtime_id == ENDPOINT_ID)
        .unwrap_or_else(|| {
            panic!(
                "no profile resolves to {ENDPOINT_ID}, so the composer cannot list it: {:?}",
                profiles.profiles.iter().map(|p| &p.id).collect::<Vec<_>>()
            )
        });
    assert_eq!(profile.name, "Studio upstairs");
    assert_eq!(
        profile.endpoint.as_deref(),
        Some("http://127.0.0.1:4321"),
        "the profile has to carry the address the adapter talks to, or the picker names \
         one endpoint and the Thread reaches another"
    );
    assert!(profile.binary.is_empty(), "an endpoint launches no process");
    drop(profiles);

    // And the claim about what Tervin deliberately does not do. Dropping a live adapter
    // because a line left the file would end a Thread mid-turn to tidy a list.
    app.write(app.agents_toml(), ONE_PROFILE);
    let reload = app.next_reload(ConfigFile::Profiles);
    assert!(reload.applied, "{reload:?}");
    assert!(
        app.state.profiles.read().endpoints.is_empty(),
        "the file no longer names the endpoint, and that much did reach memory"
    );
    assert!(
        app.state.agents.read().get(ENDPOINT_ID).is_some(),
        "an adapter already registered survives its removal from the file until the \
         next launch: unregistering it would end a Thread that is using it"
    );
}

#[test]
fn an_endpoint_already_in_agents_toml_is_registered_at_startup() {
    let _serial = one_at_a_time();
    // The bug spec 27.1 was raised for, stated the way a user meets it: the endpoint is
    // gone on the next launch. Every other test of persistence builds
    // `RuntimeRegistry::new(None)` and applies the saved endpoints itself, which mirrors
    // `AppState::new` rather than exercising it — delete those two lines from `state.rs`
    // and they all still pass. This one starts the real application state over a file
    // that already has the block in it, which is what a relaunch is.
    let app = start(ONE_PROFILE_AND_AN_ENDPOINT, ONE_TERMINAL, "{}");

    let adapter = app
        .state
        .agents
        .read()
        .get(ENDPOINT_ID)
        .expect("an endpoint saved in agents.toml has no adapter after a start-up read");
    assert_eq!(adapter.identity().display_name, "Studio upstairs");
    assert!(
        app.state
            .profiles
            .read()
            .profiles
            .iter()
            .any(|p| p.runtime_id == ENDPOINT_ID),
        "and it is selectable, which being registered alone never was"
    );
}

#[test]
fn a_profile_added_to_agents_toml_reaches_the_running_app() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    assert_eq!(app.profile_ids(), ["writing"], "startup read the file");
    assert!(
        app.state.profile(Some("review")).is_none(),
        "the profile under test must not exist before the edit, or the test proves nothing"
    );

    app.write(app.agents_toml(), TWO_PROFILES);

    let event = app.next_reload(ConfigFile::Profiles);
    assert!(event.applied, "the new contents are in force: {event:?}");
    assert!(
        event.notice.is_none(),
        "a good file replacing a good file is not something to tell anyone: {event:?}"
    );
    assert!(
        event.path.ends_with("agents.toml"),
        "the event names the file it is about: {event:?}"
    );

    assert_eq!(app.profile_ids(), ["writing", "review"]);
    // Through the accessor every launch path actually uses, not only the field.
    let added = app
        .state
        .profile(Some("review"))
        .expect("the added profile is resolvable");
    assert_eq!(added.badge.as_deref(), Some("review"));
}

#[test]
fn a_malformed_agents_toml_does_not_replace_the_profiles_that_work() {
    let _serial = one_at_a_time();
    let app = start(TWO_PROFILES, ONE_TERMINAL, "{}");
    let before = app.state.profiles.read().clone();
    assert_eq!(before.profiles.len(), 2, "two profiles were working");

    // A line somebody is halfway through typing.
    app.write(
        app.agents_toml(),
        "default_profile = \"writing\"\n[[profile]\nid = \"w",
    );

    let event = app.next_reload(ConfigFile::Profiles);
    assert!(
        !event.applied,
        "a file that does not parse is not in force: {event:?}"
    );

    let after = app.state.profiles.read().clone();
    assert_eq!(
        before, after,
        "the profiles that were working must be untouched, field for field"
    );
    assert!(
        !after.profiles.iter().any(|p| p.id == "claude"),
        "the bootstrap must not have replaced them; it always contains `claude`, and \
         this file never did: {after:?}"
    );

    let notice = app
        .state
        .startup_notices
        .read()
        .iter()
        .find(|n| n.contains("agents.toml"))
        .cloned()
        .expect("a notice names the file");
    assert!(
        notice.contains("could not be parsed"),
        "the notice says what went wrong: {notice}"
    );
    assert!(
        notice.contains("line 2"),
        "the notice carries the parser's own position, which is the only part that \
         helps anyone fix it: {notice}"
    );
    assert!(
        notice.contains("still in use"),
        "the notice says the working configuration survived; an error on its own reads \
         as 'your agents are gone': {notice}"
    );
    assert_eq!(
        event.notice.as_deref(),
        Some(notice.as_str()),
        "the rail and the stored notice say the same sentence"
    );
}

#[test]
fn repairing_agents_toml_says_so_rather_than_leaving_the_error_as_the_last_word() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");

    app.write(app.agents_toml(), "[[profile]\n");
    let broken = app.next_reload(ConfigFile::Profiles);
    assert!(!broken.applied);

    app.write(app.agents_toml(), TWO_PROFILES);
    let fixed = app.next_reload(ConfigFile::Profiles);
    assert!(fixed.applied, "the repaired file is in force: {fixed:?}");
    let notice = fixed
        .notice
        .as_deref()
        .expect("recovery is reported; silence would leave the complaint as the last word");
    assert!(
        notice.contains("parses again") && notice.contains("2 agent profiles"),
        "recovery says what is now loaded: {notice}"
    );
    assert_eq!(app.profile_ids(), ["writing", "review"]);
}

/// The file is rebuilt whole from what is loaded, so a save made before the watcher has read an
/// edit would write the edit away (#1042).
#[test]
fn no_save_of_a_profile_overwrites_an_edit_tervin_has_not_read() {
    let _serial = one_at_a_time();
    let mut app = start_unwatched(ONE_PROFILE, ONE_TERMINAL, "{}");
    app.write(app.agents_toml(), TWO_PROFILES);

    let said = [
        ("Settings", save_from_settings(&app.state)),
        (
            "an ACP agent",
            add_acp_agent(&app.state, "Mine", "/bin/echo", vec![]).map(|_| ()),
        ),
        (
            "a model endpoint",
            tauri::async_runtime::block_on(add_local_model(
                &app.state,
                "Upstairs".into(),
                "http://127.0.0.1:9".into(),
                None,
                None,
            ))
            .map(|_| ()),
        ),
        (
            "a secret by address",
            secret_address::remove(&app.state, "writing", "api.example.com"),
        ),
    ];
    for (route, said) in said {
        let refused = said.expect_err(route).message;
        assert!(refused.contains("Nothing was saved"), "{route}: {refused}");
        assert_eq!(
            std::fs::read_to_string(app.agents_toml()).unwrap(),
            TWO_PROFILES,
            "{route} wrote over the edit"
        );
    }
    let agents = app.state.agents.read();
    assert!(
        agents.get("mine-acp").is_none() && agents.get("upstairs-model").is_none(),
        "an agent whose save was refused is not left registered"
    );
    drop(agents);

    // And it is read again, after which the same save goes through and keeps the edit.
    app.events = watch(&app.state);
    assert!(app.next_reload(ConfigFile::Profiles).applied);
    save_from_settings(&app.state).unwrap();
    let kept = ProfileConfig::read(&app.agents_toml()).unwrap();
    assert_eq!(kept.profiles.len(), 2);
    assert_eq!(kept.default_profile.as_deref(), None);
}

/// From the review of #1042: a file put back with the time and size of the one that was read would
/// have every save refused until somebody touched it.
#[test]
fn a_refused_save_has_the_file_read_again_though_its_time_and_size_are_the_same() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    app.write(app.agents_toml(), TWO_PROFILES);
    assert!(app.next_reload(ConfigFile::Profiles).applied);
    let at = std::fs::metadata(app.agents_toml()).unwrap().modified();

    app.write(app.agents_toml(), &TWO_PROFILES.replace("Review", "Revise"));
    let file = std::fs::File::options()
        .write(true)
        .open(app.agents_toml())
        .unwrap();
    file.set_modified(at.unwrap()).unwrap();
    // The watcher may have looked between those two, and then there is nothing left to hold here.
    if save_from_settings(&app.state).is_err() {
        assert!(app.next_reload(ConfigFile::Profiles).applied);
        save_from_settings(&app.state).unwrap();
    }
    let kept = std::fs::read_to_string(app.agents_toml()).unwrap();
    assert!(kept.contains("Revise"), "{kept}");
}

/// The file and the host agree here, and only the window is behind (#1042).
#[test]
fn a_window_that_had_not_heard_of_a_change_does_not_undo_it() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    let shown = app.state.profiles.read().clone();
    let was = tervin_app::commands::ShownProfiles {
        profiles: shown.profiles.clone(),
        default_profile: shown.default_profile.clone(),
    };
    app.write(app.agents_toml(), TWO_PROFILES);
    assert!(app.next_reload(ConfigFile::Profiles).applied);

    let refused =
        tervin_app::commands::save_profiles(&app.state, &was, shown.profiles, None).unwrap_err();
    assert_eq!(refused.code, "profiles_changed");
    assert_eq!(app.profile_ids(), ["writing", "review"]);
    assert_eq!(
        std::fs::read_to_string(app.agents_toml()).unwrap(),
        TWO_PROFILES
    );
}

/// The default taken off, which is the smallest thing Settings saves.
fn save_from_settings(state: &AppState) -> Result<(), tervin_app::commands::CommandError> {
    let shown = state.profiles.read().clone();
    secret_address::put_in_force(
        state,
        shown.replacing_profiles(shown.profiles.clone(), None),
    )
    .map(|_| ())
}

#[test]
fn rewriting_agents_toml_with_what_it_already_said_reloads_nothing() {
    // Tervin writes this file itself, from Settings. Acting on the write rather than on
    // the contents would answer every save with a reload of the value just saved, and
    // any selection the user had made would be re-derived underneath them.
    let _serial = one_at_a_time();
    let app = start(TWO_PROFILES, ONE_TERMINAL, "{}");
    app.write(app.agents_toml(), &format!("{TWO_PROFILES}\n# a comment\n"));
    app.nothing_further(ConfigFile::Profiles);
    assert_eq!(app.profile_ids(), ["writing", "review"]);
}

#[test]
fn a_malformed_mcp_json_is_reported_when_it_is_saved_rather_than_when_a_session_starts() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, r#"{"mcpServers": {}}"#);

    app.write(app.mcp_json(), r#"{"mcpServers": {"docs": }}"#);

    let event = app.next_reload(ConfigFile::Mcp);
    assert!(
        !event.applied,
        "nothing holds this file in memory, so nothing was replaced: {event:?}"
    );
    let notice = event.notice.as_deref().expect("a notice");
    assert!(
        notice.contains("mcp.json") && notice.contains("could not be parsed"),
        "{notice}"
    );
    assert!(
        notice.contains("no MCP servers"),
        "the notice says what a broken file costs, which for this file is not obvious: \
         {notice}"
    );
    assert!(
        app.state.startup_notices.read().iter().any(|n| n == notice),
        "the reason is still available to someone who opens the panel later"
    );

    // The two files are independent, and a broken one must not disturb the other.
    assert_eq!(app.profile_ids(), ["writing"]);
}

#[test]
fn a_terminal_profile_added_to_terminals_toml_reaches_the_running_app() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    assert_eq!(
        app.terminal_profile_ids(),
        ["work"],
        "startup read the file"
    );

    app.write(app.terminals_toml(), TWO_TERMINALS);

    let event = app.next_reload(ConfigFile::Terminals);
    assert!(event.applied, "the new contents are in force: {event:?}");
    assert!(
        event.notice.is_none(),
        "a good file replacing a good file is not something to tell anyone: {event:?}"
    );
    assert!(
        event.path.ends_with("terminals.toml"),
        "the event names the file it is about, and not the other TOML file beside it: \
         {event:?}"
    );

    assert_eq!(app.terminal_profile_ids(), ["work", "logs"]);
    let added = app.state.terminal_profiles.read();
    let logs = added.get("logs").expect("the added profile is resolvable");
    assert_eq!(
        logs.theme_id.as_deref(),
        Some("paper"),
        "the appearance override survives the file, or a profile stops looking like itself"
    );
    assert_eq!(logs.font_size, Some(15));
}

#[test]
fn a_malformed_terminals_toml_does_not_replace_the_profiles_that_work() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, TWO_TERMINALS, "{}");
    let before = app.state.terminal_profiles.read().clone();
    assert_eq!(
        before.profiles.len(),
        2,
        "two terminal profiles were working"
    );

    // A line somebody is halfway through typing.
    app.write(
        app.terminals_toml(),
        "default_profile = \"work\"\n[[profile]\nid = \"w",
    );

    let event = app.next_reload(ConfigFile::Terminals);
    assert!(
        !event.applied,
        "a file that does not parse is not in force: {event:?}"
    );

    let after = app.state.terminal_profiles.read().clone();
    assert_eq!(
        before, after,
        "the profiles that were working must be untouched, field for field"
    );
    assert!(
        !after.profiles.iter().any(|p| p.id == "login-shell"),
        "the bootstrap must not have replaced them; it always contains `login-shell`, \
         and this file never did: {after:?}"
    );

    let notice = app
        .state
        .startup_notices
        .read()
        .iter()
        .find(|n| n.contains("terminals.toml"))
        .cloned()
        .expect("a notice names the file");
    assert!(
        notice.contains("could not be parsed") && notice.contains("line 2"),
        "the notice carries the parser's own message and position: {notice}"
    );
    assert!(
        notice.contains("still in use"),
        "the notice says the working configuration survived; an error on its own reads \
         as 'your profiles are gone': {notice}"
    );
    assert_eq!(
        event.notice.as_deref(),
        Some(notice.as_str()),
        "the rail and the stored notice say the same sentence"
    );

    // And the file beside it is undisturbed, which is the whole reason these are two
    // files rather than two sections of one.
    assert_eq!(app.profile_ids(), ["writing"]);
}

#[test]
fn repairing_terminals_toml_says_so_rather_than_leaving_the_error_as_the_last_word() {
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");

    app.write(app.terminals_toml(), "[[profile]\n");
    assert!(!app.next_reload(ConfigFile::Terminals).applied);

    app.write(app.terminals_toml(), TWO_TERMINALS);
    let fixed = app.next_reload(ConfigFile::Terminals);
    assert!(fixed.applied, "the repaired file is in force: {fixed:?}");
    let notice = fixed
        .notice
        .as_deref()
        .expect("recovery is reported; silence would leave the complaint as the last word");
    assert!(
        notice.contains("parses again") && notice.contains("2 terminal profiles"),
        "recovery says what is now loaded, in this file's own words: {notice}"
    );
    assert_eq!(app.terminal_profile_ids(), ["work", "logs"]);
}

#[test]
fn the_desktop_app_starts_the_watcher() {
    // Every other test in this file spawns the watcher itself, so all of them would
    // still pass if `run()` never started one and no edit ever reloaded anything in the
    // shipped application. This is the same class of check as
    // `ui/src/lib/ipc.registered.test.ts`: a fact about wiring, read from the source at
    // the moment the wiring would be forgotten.
    let lib = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs");
    let text = std::fs::read_to_string(&lib).unwrap_or_else(|e| panic!("{}: {e}", lib.display()));
    assert!(
        text.contains("config_watch::spawn("),
        "run() must start the config watcher, or an edit to agents.toml does nothing \
         in the shipped app"
    );
    assert!(
        text.contains("config_watch::RELOADED_EVENT"),
        "the watcher's events must be emitted, or the reload happens where nobody sees it"
    );
}

#[test]
fn a_font_size_saved_in_settings_toml_reaches_the_store_and_a_typo_changes_nothing() {
    // #333. The window reads these rows again on an applied reload.
    let _serial = one_at_a_time();
    let app = start(ONE_PROFILE, ONE_TERMINAL, "{}");
    let settings = app.config_dir.join("settings.toml");
    assert!(settings.exists(), "the first launch writes a file to edit");
    let font = || {
        let raw = app
            .state
            .store
            .kv_get("appearance")
            .unwrap()
            .unwrap_or_default();
        serde_json::from_str::<serde_json::Value>(&raw)
            .ok()
            .and_then(|v| v["fontSize"].as_i64())
    };

    app.write(settings.clone(), "# mine\n[appearance]\nfontSize = 18\n");
    assert!(app.next_reload(ConfigFile::Settings).applied);
    assert_eq!(font(), Some(18));

    app.write(
        settings.clone(),
        "[appearance]\nfontSize = 20\nfontSise = 12\n",
    );
    let refused = app.next_reload(ConfigFile::Settings);
    assert!(!refused.applied);
    let notice = refused.notice.expect("the typo is named");
    assert!(notice.contains("line 3: `appearance.fontSise`"), "{notice}");
    assert_eq!(font(), Some(18), "nothing in the file was applied");
}
