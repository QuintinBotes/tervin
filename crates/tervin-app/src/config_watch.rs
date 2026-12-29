//! Reloading `agents.toml`, `terminals.toml` and `mcp.json` while Tervin is running, and
//! `settings.toml`, which `crate::settings_file` reads into the store's rows.
//!
//! All three are read once, at startup, and all three are files the user is invited to
//! edit by hand — Settings prints their paths and says to open them. Editing any of
//! them changed nothing until the next launch, which for a hand-edited file is close
//! enough to not having it.
//!
//! ## Keeping the last good value is the whole difficulty
//!
//! [`ProfileConfig::load`] answers a malformed file with a bootstrap and
//! [`McpConfig::load`] with an empty set. That is right at startup, where there is
//! nothing else to run with, and wrong here: reloading with those semantics would
//! replace a working configuration with a default the instant somebody saved a
//! half-typed line, and a text editor is *always* half-typed between keystrokes. So
//! the reload path goes through [`ProfileConfig::read`] and [`McpConfig::read`], which
//! have no fallback, and a failure leaves the live value exactly where it is.
//!
//! ## What each file's reload actually delivers, which is not the same thing
//!
//! `agents.toml` is held in memory: [`AppState::profiles`] is what the picker, the
//! composer and `thread_start` read, so replacing it changes the product immediately.
//! Its `[[endpoint]]` blocks are the exception to that sentence, because holding them
//! is not enough: an endpoint reaches a user only once an adapter for it is in
//! [`AppState::agents`], so a reload that applied registers what the file now names.
//! That registration only ever *adds*. An endpoint deleted from the file keeps its
//! adapter until the next launch, and the honest half of the claim is that half:
//! a picker row one entry stale is a smaller harm than an adapter taken out from under
//! a Thread that is using it.
//!
//! `terminals.toml` is held the same way, in [`AppState::terminal_profiles`], and reaches the
//! next pane rather than the ones already open. A running pane is a process that was
//! started with a program, a directory and an environment; changing what the profile
//! says cannot reach back into it, and nothing here pretends otherwise.
//!
//! `mcp.json` is not held anywhere. Every ACP session re-reads it in
//! `AcpRuntime::start`, so an edit already reaches the next session without this
//! module. What reload adds for that file is *when the user finds out it is broken* —
//! at the save, rather than when a session later turns out to have no tools. It does
//! not change a session already running, and nothing here says it does.
//!
//! ## Why a poll
//!
//! Three `stat` calls every [`POLL_INTERVAL`] and nothing else unless something moved.
//! A kernel watch (`FSEvents`, `inotify`) would be a new dependency and a per-platform
//! surface, to be woken sooner for a change a human is about to look at with their
//! eyes. Three stats per tick is still below anything measurable, which is why adding a
//! file to the list is not a decision about cost. The comparison uses modification time
//! *and* length, because a filesystem that rounds timestamps to the second will hand
//! back the same mtime for two saves a few
//! hundred milliseconds apart; an editor that writes a temporary file and renames it
//! over the original changes the inode as well, which re-stat-ing by path handles for
//! free.

use crate::state::AppState;
use agent_runtime::{McpConfig, ProfileConfig};
use serde::Serialize;
use session_manager::TerminalProfileConfig;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

/// How often the watched files are stat-ed.
///
/// Chosen for how long someone waits after pressing save, not for cost: two `stat`
/// calls per tick is below anything measurable. A change is acted on after two ticks
/// (see [`Watched::should_read`]), so this is the reload latency halved — under a second
/// end to end, which is inside the window where an edit still feels connected to its
/// result. Polling faster buys nothing, because the two things at either end of this
/// loop are an editor writing a file and a person looking at a window.
pub const POLL_INTERVAL: Duration = Duration::from_millis(400);

/// The event a reload arrives on.
///
/// Named here rather than spelled at the emit site so the string the UI listens for
/// and the string the host sends have one source.
pub const RELOADED_EVENT: &str = "config://reloaded";

/// Which file a reload is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConfigFile {
    /// `agents.toml`.
    Profiles,
    /// `terminals.toml`.
    Terminals,
    /// `mcp.json`.
    Mcp,
    /// `settings.toml` (#333).
    Settings,
}

/// One file was re-read, and this is what came of it.
#[derive(Debug, Clone, Serialize)]
pub struct ConfigReloaded {
    pub file: ConfigFile,
    /// Abbreviated for display. The real location differs by platform, so it is
    /// resolved rather than written down.
    pub path: String,
    /// Whether the file's new contents are now in force.
    ///
    /// False means the file did not parse and the configuration Tervin was already
    /// using is unchanged. The UI must not refresh anything on a false, because
    /// nothing moved.
    pub applied: bool,
    /// A sentence for the notice rail, when there is something a person needs to know.
    ///
    /// `None` for the ordinary case of a good file replaced by another good file: the
    /// list on screen updates, and a line of prose saying so every time somebody saves
    /// would be noise.
    pub notice: Option<String>,
}

/// A reload as the windows hear it.
#[derive(Debug, Clone, Serialize)]
pub struct Heard {
    #[serde(flatten)]
    pub event: ConfigReloaded,
    /// The one window that adds what a saved `settings.toml` changed to the settings history. No
    /// window made that change, and each would record it (#1022).
    pub recorder: Option<String>,
}

/// The first workspace window, or the quick terminal where it is the only one there is.
pub fn recorder(open: impl IntoIterator<Item = String>) -> Option<String> {
    open.into_iter()
        .filter(|label| crate::window::is_workspace(label) || label == crate::window::QUICK_WINDOW)
        .min_by_key(|label| {
            let quick = !crate::window::is_workspace(label);
            (quick, crate::window::number(label))
        })
}

/// Enough of a file's metadata to notice it moved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Stamp {
    mtime: SystemTime,
    len: u64,
}

fn stamp(path: &Path) -> Option<Stamp> {
    let meta = std::fs::metadata(path).ok()?;
    Some(Stamp {
        mtime: meta.modified().ok()?,
        len: meta.len(),
    })
}

/// What the watcher has established about one file.
struct Watched {
    path: PathBuf,
    /// The stamp whose contents have already been acted on.
    applied: Option<Stamp>,
    /// The stamp seen on the previous tick, whatever it was.
    seen: Option<Stamp>,
    /// Set while this file is failing to parse.
    ///
    /// Kept so recovery can be reported. A user who has been told their file is broken
    /// and then fixes it is owed the other half of that sentence; without this, the
    /// only signal that a fix worked would be the absence of a new complaint.
    failing: bool,
}

impl Watched {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            applied: None,
            seen: None,
            failing: false,
        }
    }

    /// Whether this tick should re-read the file.
    ///
    /// A change has to hold still for one tick before it is acted on. Editors do not
    /// all write a file in a single `write`, and a poll landing in the middle of one
    /// reads a truncated file, which parses as a syntax error — so without this, saving
    /// a large `agents.toml` could report a parse failure the user's file does not
    /// have. Waiting for the stamp to stop moving costs one interval and removes the
    /// whole class.
    fn should_read(&mut self) -> bool {
        let Some(now) = stamp(&self.path) else {
            // The file is not there. Deliberately neither an error nor a reset: an
            // editor that saves by writing a temporary file and renaming it over the
            // original passes through an instant where the path does not exist, and a
            // poll landing in that instant would report a file the user still has. What
            // is loaded stays in force, and the rename changes the stamp, which is what
            // a later tick acts on.
            self.seen = None;
            return false;
        };
        let held_still = self.seen == Some(now);
        self.seen = Some(now);
        if !held_still || self.applied == Some(now) {
            return false;
        }
        // Recorded before the read rather than after it, so a file that cannot be
        // parsed is reported once and not on every tick until somebody fixes it.
        self.applied = Some(now);
        true
    }
}

/// The three files, and what is known about each.
pub struct WatchedConfigs {
    profiles: Watched,
    terminals: Watched,
    mcp: Watched,
    settings: Watched,
}

impl WatchedConfigs {
    pub fn new(profiles_path: PathBuf, terminals_path: PathBuf, mcp_path: PathBuf) -> Self {
        Self {
            profiles: Watched::new(profiles_path),
            terminals: Watched::new(terminals_path),
            mcp: Watched::new(mcp_path),
            // Read again on the first ticks although startup read it: a save between the two would
            // otherwise be taken as applied. A file unchanged since then changes no row.
            settings: Watched::new(crate::settings_file::path()),
        }
    }

    /// One pass over all three files. Emits only when something is worth saying.
    fn poll(&mut self, state: &AppState, emit: &dyn Fn(ConfigReloaded)) {
        if state
            .profiles_again
            .swap(false, std::sync::atomic::Ordering::AcqRel)
        {
            self.profiles.applied = None;
        }
        if self.profiles.should_read() {
            if let Some(event) = reload_profiles(state, &mut self.profiles) {
                emit(event);
            }
        }
        if self.terminals.should_read() {
            if let Some(event) = reload_terminal_profiles(state, &mut self.terminals) {
                emit(event);
            }
        }
        if self.mcp.should_read() {
            if let Some(event) = reload_mcp(state, &mut self.mcp) {
                emit(event);
            }
        }
        if self.settings.should_read() {
            if let Some(event) = reload_settings(state, &mut self.settings) {
                emit(event);
            }
        }
    }
}

/// Re-read `agents.toml` into [`AppState::profiles`], or keep what is there.
fn reload_profiles(state: &AppState, watched: &mut Watched) -> Option<ConfigReloaded> {
    let path = tervin_core::paths::abbreviate(&watched.path);
    // Since before the file is read, so a secret pasted meanwhile is not held for what it said then.
    let _changing = state.secret_address.changing();
    match ProfileConfig::read(&watched.path) {
        Ok(config) => {
            let recovered = std::mem::replace(&mut watched.failing, false);
            // One lock rather than a read to compare and a write to replace: Settings
            // saves profiles from another thread, and between the two guards is exactly
            // where that save would be overwritten by the value it had just replaced.
            let mut live = state.profiles.write();
            let changed = *live != config;
            let count = config.profiles.len();
            // Taken before the move below and used after the lock is dropped, so the
            // profiles lock and the registry lock are never held at once — the same
            // ordering `AppState::new` takes when it applies these at startup. On the
            // endpoints having moved rather than on `changed`, so an edit to a profile
            // does not rebuild adapters that nothing in the file asked to change.
            let endpoints = (live.endpoints != config.endpoints).then(|| config.endpoints.clone());
            if changed {
                state.secret_address.keep_if_unchanged(&config);
                *live = config;
            }
            drop(live);

            if let Some(endpoints) = endpoints {
                // The profiles above are in force the instant they are stored, because
                // the surfaces that use them read this field. An endpoint is not: it is
                // an address until an adapter is registered under its id, and nothing
                // else on this path registers one. Endpoints take no arbiter — a model
                // cannot act, so there is nothing to gate — so there is nothing to
                // thread through from the application to do this here.
                //
                // Adds, and never removes. An endpoint deleted from the file keeps its
                // adapter until the next launch: dropping a live adapter out from under
                // a Thread that is mid-turn would end that Thread to tidy a list, and a
                // picker row one entry stale until relaunch is the smaller harm.
                state.agents.write().apply_saved_endpoints(&endpoints);
            }

            // A file rewritten with the contents it already had is not news. Tervin
            // writes this file itself when Settings saves, so without this every save
            // would be answered by a reload of the value the user just saved.
            if !changed && !recovered {
                return None;
            }
            let notice = recovered
                .then(|| format!("{path} parses again. {} in use.", profiles_counted(count)));
            if let Some(notice) = &notice {
                state.notice(notice.clone());
            }
            Some(ConfigReloaded {
                file: ConfigFile::Profiles,
                path,
                applied: changed,
                notice,
            })
        }
        Err(error) => {
            watched.failing = true;
            // The parser's own message, which carries the line and column, then what it
            // cost — which here is nothing, and saying so is the point. A reload that
            // reported an error without saying the old value survived would read as
            // "your agents are gone".
            let notice = format!("{error}. The agent profiles already loaded are still in use.");
            state.notice(notice.clone());
            Some(ConfigReloaded {
                file: ConfigFile::Profiles,
                path,
                applied: false,
                notice: Some(notice),
            })
        }
    }
}

/// Re-read `terminals.toml` into [`AppState::terminal_profiles`], or keep what is there.
///
/// The same shape as [`reload_profiles`], deliberately not factored together with it.
/// The two differ in every line that matters — which lock, which parser, which sentence
/// a person reads when their file stops parsing — and a generic over three closures
/// would hide exactly the part worth reading.
fn reload_terminal_profiles(state: &AppState, watched: &mut Watched) -> Option<ConfigReloaded> {
    let path = tervin_core::paths::abbreviate(&watched.path);
    match TerminalProfileConfig::read(&watched.path) {
        Ok(config) => {
            let recovered = std::mem::replace(&mut watched.failing, false);
            // One lock rather than a read to compare and a write to replace, for the
            // reason `reload_profiles` takes one: Settings saves from another thread.
            let mut live = state.terminal_profiles.write();
            let changed = *live != config;
            let count = config.profiles.len();
            if changed {
                *live = config;
            }
            drop(live);

            // A file rewritten with the contents it already had is not news; Tervin
            // writes this file itself when Settings saves.
            if !changed && !recovered {
                return None;
            }
            let notice = recovered
                .then(|| format!("{path} parses again. {} in use.", terminals_counted(count)));
            if let Some(notice) = &notice {
                state.notice(notice.clone());
            }
            Some(ConfigReloaded {
                file: ConfigFile::Terminals,
                path,
                applied: changed,
                notice,
            })
        }
        Err(error) => {
            watched.failing = true;
            // The parser's own message, then what it cost — which here is nothing, and
            // saying so is the point. An error on its own reads as "your profiles are
            // gone", and the panes already open are not affected either way: a running
            // pane is a process that was started with a program and a directory, and no
            // edit to this file reaches back into one.
            let notice = format!("{error}. The terminal profiles already loaded are still in use.");
            state.notice(notice.clone());
            Some(ConfigReloaded {
                file: ConfigFile::Terminals,
                path,
                applied: false,
                notice: Some(notice),
            })
        }
    }
}

/// Re-read `mcp.json`, which nothing holds in memory.
///
/// So there is no value to replace and nothing to refresh: this reports a file that
/// stopped parsing, and the fact that it parses again. A good file replaced by another
/// good file is silent, because no surface in Tervin would look any different — the
/// servers reach an agent when its session starts, and that read has not happened yet.
fn reload_mcp(state: &AppState, watched: &mut Watched) -> Option<ConfigReloaded> {
    let path = tervin_core::paths::abbreviate(&watched.path);
    match McpConfig::read(&watched.path) {
        Ok(config) => {
            if !std::mem::replace(&mut watched.failing, false) {
                return None;
            }
            let count = config.enabled().count();
            let notice = format!(
                "{path} parses again. A new agent session will start with {}.",
                servers_counted(count)
            );
            state.notice(notice.clone());
            Some(ConfigReloaded {
                file: ConfigFile::Mcp,
                path,
                // Nothing was replaced, because nothing held the old value. The next
                // session reads the file itself.
                applied: false,
                notice: Some(notice),
            })
        }
        Err(error) => {
            watched.failing = true;
            state.notice(error.clone());
            Some(ConfigReloaded {
                file: ConfigFile::Mcp,
                path,
                applied: false,
                notice: Some(error),
            })
        }
    }
}

/// Re-read `settings.toml` into the store's rows, or keep them as they are.
///
/// The window reads those rows once; `applied` is what tells it to read them again.
fn reload_settings(state: &AppState, watched: &mut Watched) -> Option<ConfigReloaded> {
    let path = tervin_core::paths::abbreviate(&watched.path);
    match crate::settings_file::reload(&state.store, &watched.path) {
        Ok(changed) => {
            let recovered = std::mem::replace(&mut watched.failing, false);
            if !changed && !recovered {
                return None;
            }
            let notice = recovered.then(|| format!("{path} applies again."));
            if let Some(notice) = &notice {
                state.notice(notice.clone());
            }
            Some(ConfigReloaded {
                file: ConfigFile::Settings,
                path,
                applied: changed,
                notice,
            })
        }
        Err(problems) => {
            watched.failing = true;
            let notice = crate::settings_file::refused(&watched.path, &problems);
            state.notice(notice.clone());
            Some(ConfigReloaded {
                file: ConfigFile::Settings,
                path,
                applied: false,
                notice: Some(notice),
            })
        }
    }
}

fn profiles_counted(n: usize) -> String {
    match n {
        1 => "1 agent profile".to_string(),
        n => format!("{n} agent profiles"),
    }
}

fn terminals_counted(n: usize) -> String {
    match n {
        1 => "1 terminal profile".to_string(),
        n => format!("{n} terminal profiles"),
    }
}

fn servers_counted(n: usize) -> String {
    match n {
        0 => "no MCP servers".to_string(),
        1 => "1 MCP server".to_string(),
        n => format!("{n} MCP servers"),
    }
}

/// Start watching, on a thread of its own.
///
/// Detached and unbounded, like the file-index thread it sits beside: it does nothing
/// but sleep and `stat` until the process ends, and a stop handle would be a handle
/// nobody holds.
///
/// `emit` is a closure rather than a `tauri::AppHandle` because an `AppHandle` cannot
/// exist without a running app, and a reload path that could only be exercised inside
/// one would be exercised by nothing.
pub fn spawn(
    state: Arc<AppState>,
    mut watched: WatchedConfigs,
    interval: Duration,
    emit: impl Fn(ConfigReloaded) + Send + 'static,
) {
    std::thread::spawn(move || loop {
        std::thread::sleep(interval);
        watched.poll(&state, &emit);
    });
}

#[cfg(test)]
mod tests {
    //! The decision to re-read a file, and what a re-read leaves behind, driven a tick
    //! at a time.
    //!
    //! Real files and real filesystem metadata; only the clock is replaced, by calling
    //! [`Watched::should_read`] directly instead of waiting for a thread to. That is
    //! deliberate rather than convenient: both claims below are about what happens
    //! *between* two ticks, and a test that raced a real interval against a real write
    //! would assert them only on the runs where the timing happened to line up.
    //!
    //! Nothing here builds an [`AppState`], and nothing here sets `HOME`. This is the
    //! `tervin-app` library binary — about 190 tests sharing one process and running on
    //! several threads at once — and `HOME` is process-wide: a `setenv` racing the
    //! `getenv` that `crate::path::locate` and the file-index thread are doing reallocs
    //! the environ array underneath them, and a `TempDir` that is deleted at the end of
    //! one test leaves every later reader of `dirs::home_dir()` pointed at a directory
    //! that is no longer there. `tests/config_reload.rs` is a binary of its own, where
    //! the whole process belongs to the scenario, and that is where anything needing a
    //! scratch home lives — including the endpoint reload, which used to be here.

    use super::*;

    fn scratch() -> tempfile::TempDir {
        tempfile::tempdir().expect("could not make a scratch directory")
    }

    #[test]
    fn one_window_and_never_two_records_what_settings_toml_changed() {
        let named = |open: &[&str]| recorder(open.iter().map(|l| l.to_string()));
        assert_eq!(
            named(&["quick", "main-10", "main-2"]).as_deref(),
            Some("main-2")
        );
        assert_eq!(named(&["main-2", "main"]).as_deref(), Some("main"));
        assert_eq!(named(&["sleepy", "quick"]).as_deref(), Some("quick"));
        assert_eq!(named(&["sleepy"]), None);
    }

    #[test]
    fn a_file_that_is_still_moving_is_not_read_until_it_stops() {
        // Editors do not all write a file in one `write`. A tick landing in the middle
        // of a save reads a truncated file, which parses as a syntax error — so without
        // this, saving would report a parse failure the user's file does not have.
        let dir = scratch();
        let path = dir.path().join("agents.toml");
        std::fs::write(&path, "hal").expect("write");

        let mut watched = Watched::new(path.clone());
        assert!(
            !watched.should_read(),
            "one sighting is not a file that stopped"
        );

        std::fs::write(&path, "half").expect("write");
        assert!(!watched.should_read(), "it moved since the last look");

        assert!(
            watched.should_read(),
            "unchanged for a full interval: read it"
        );
        assert!(
            !watched.should_read(),
            "and do not read the same contents twice"
        );
    }

    #[test]
    fn a_file_that_vanishes_mid_save_is_not_treated_as_a_change() {
        // An editor that saves by writing a temporary file and renaming it over the
        // original passes through an instant where the path does not exist. Reading
        // that instant as "the configuration is gone" would discard a file the user
        // still has.
        let dir = scratch();
        let path = dir.path().join("agents.toml");
        std::fs::write(&path, "before").expect("write");

        let mut watched = Watched::new(path.clone());
        assert!(!watched.should_read());
        assert!(watched.should_read(), "the file as it stands is read once");

        std::fs::remove_file(&path).expect("remove");
        assert!(!watched.should_read(), "an absent file is not a new value");
        assert!(
            !watched.should_read(),
            "and still is not, however long it is absent"
        );

        std::fs::write(&path, "after the rename").expect("write");
        assert!(!watched.should_read(), "the first sighting of the new file");
        assert!(
            watched.should_read(),
            "which is then read like any other change"
        );
    }
}
