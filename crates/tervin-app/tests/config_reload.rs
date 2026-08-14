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

use agent_runtime::{McpConfig, ProfileConfig};
use session_manager::TerminalProfileConfig;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tervin_app::config_watch::{self, ConfigFile, ConfigReloaded, WatchedConfigs};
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
    _home: tempfile::TempDir,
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
    let home = tempfile::tempdir().expect("could not make a temporary home");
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

    let (tx, events) = mpsc::channel();
    config_watch::spawn(
        Arc::clone(&state),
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

    Running {
        _home: home,
        state,
        events,
        config_dir,
    }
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
