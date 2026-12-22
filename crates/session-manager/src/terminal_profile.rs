//! Terminal profiles: a named shell, its arguments, where it starts, what it carries
//! in the environment, and what it looks like.
//!
//! Not the same thing as an *agent* profile, and the distinction is worth holding on
//! to because both files live in the same directory and both are called "profiles".
//! [`agent_runtime::profile`] names one install or account of an agent — which `claude`
//! binary runs and under which credentials. This names one terminal: `zsh` in
//! `~/work` with `EDITOR=nvim` and a light theme, ready to open in a pane.
//!
//! [`ConnectionProfile`](crate::ConnectionProfile) is the third neighbour, and its own
//! doc says why this file exists: it deliberately holds no appearance, because "a
//! terminal profile is a separate thing that Tervin does not have yet". This is that
//! thing. A connection answers *where* a session goes, a host or a tmux session, and
//! is stored as a row in the workspace database. A terminal profile
//! answers *what a local pane is*, and is stored as TOML beside `agents.toml`, for the
//! same reason: a file a person can read, diff and commit.
//!
//! ## What the program field being optional means
//!
//! `program: None` is "whatever the user's login shell is", resolved at launch rather
//! than written down. That is deliberately not the same as recording the path of
//! `$SHELL` when the profile was saved: a shell that moves between `/usr/bin` and
//! Homebrew would otherwise leave the profile pointing at a binary that is no longer
//! there, and the failure would arrive as a pane that will not open.
//!
//! It costs one restriction, which is refused out loud rather than dropped quietly:
//! arguments need a program to belong to. See [`TerminalProfile::problem`].
//!
//! ## The environment is additions, and an empty value is an empty variable
//!
//! `env` is applied on top of the environment Tervin inherited — `terminal_core`'s PTY
//! spawn calls `Command::env` for each pair — so nothing here removes a variable, and
//! `FOO = ""` sets `FOO` to the empty string. That is the opposite of
//! `agent_runtime::runtime::LaunchConfig`, where an empty value *is* a removal, and the
//! two are easy to mix up because both are `(name, value)` lists reaching a child
//! process. A terminal profile has no removals to spell, so it does not spell one.
//!
//! The file is written owner-only for the reason `agents.toml` and `mcp.json` are:
//! `env` is exactly where somebody puts an API token by hand, and a config file left at
//! the process umask is readable by every other account on the machine.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Terminal font sizes a profile may ask for.
///
/// The workspace font-size slider's own range. A profile is an override of that
/// setting, so a profile able to ask for something the setting itself cannot produce
/// would be a size with no control that could ever undo it.
pub const FONT_SIZE_RANGE: std::ops::RangeInclusive<u16> = 9..=24;

/// One named terminal the user can open.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TerminalProfile {
    /// Stable key, used in config, in the pane record, and in a saved session.
    pub id: String,
    /// What the picker and the palette show, e.g. "Work · zsh".
    pub name: String,
    /// The program to run. Absent means the user's login shell, resolved at launch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub program: Option<String>,
    /// Arguments to the named program. Requires one; see [`Self::problem`].
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    /// Where the pane starts. `~` is expanded at launch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// Environment added on top of the inherited one. `~` is expanded in values.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    /// A theme for panes opened from this profile, overriding the workspace theme.
    ///
    /// Not validated here, and that is a boundary rather than an omission: the theme
    /// registry is in the UI, where custom themes are registered and where a
    /// contrast report can be drawn. What this crate can promise about the string is
    /// that it survived a round trip. Settings names a theme it cannot find rather
    /// than silently applying the default in its place.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub theme_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_family: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<u16>,
}

impl TerminalProfile {
    /// The profile every configuration starts with: the user's own login shell, with
    /// nothing overridden.
    ///
    /// It is what a new pane already does, written down — so the file explains itself
    /// on first read, and so the default-profile setting always has something to name.
    pub fn login_shell() -> Self {
        Self {
            id: "login-shell".to_string(),
            name: "Login shell".to_string(),
            program: None,
            args: Vec::new(),
            cwd: None,
            env: BTreeMap::new(),
            theme_id: None,
            font_family: None,
            font_size: None,
        }
    }

    /// Why this profile cannot be saved as it stands, in words for the user.
    ///
    /// The argument rule is the one that would otherwise be invisible. `pty_spawn`
    /// builds a login shell when no program is named, and a login shell's arguments are
    /// Tervin's own (`-l`, so the user's real `PATH` and prompt apply) — so arguments
    /// typed against an unnamed program reach nothing at all. Refused at the point of
    /// saving, with what to do instead, rather than accepted and quietly ignored.
    pub fn problem(&self) -> Option<String> {
        if self.id.trim().is_empty() {
            return Some("A terminal profile needs an id.".to_string());
        }
        if self.id.chars().any(char::is_whitespace) {
            return Some(format!(
                "`{}` cannot be an id: an id has no spaces in it, because it is what a \
                 saved session and the config file refer to this profile by.",
                self.id
            ));
        }
        if self.name.trim().is_empty() {
            return Some(
                "A terminal profile needs a name. It is what the picker shows.".to_string(),
            );
        }
        if self.program.as_ref().is_some_and(|p| p.trim().is_empty()) {
            return Some(
                "Name a program to run, or leave it empty to use your login shell.".to_string(),
            );
        }
        if !self.args.is_empty() && self.program.is_none() {
            return Some(
                "Arguments need a program to pass them to. Tervin starts your login shell \
                 with its own arguments, so name the shell (`zsh`, `bash`) and the \
                 arguments go to that."
                    .to_string(),
            );
        }
        for key in self.env.keys() {
            if key.trim().is_empty() || key.contains('=') {
                return Some(format!(
                    "`{key}` cannot be an environment variable name: a name has no `=` in it."
                ));
            }
        }
        if let Some(size) = self.font_size {
            if !FONT_SIZE_RANGE.contains(&size) {
                return Some(format!(
                    "{size}px is outside the {}–{}px the font-size setting offers, so nothing \
                     in Settings could undo it.",
                    FONT_SIZE_RANGE.start(),
                    FONT_SIZE_RANGE.end()
                ));
            }
        }
        None
    }

    /// What this profile opens.
    ///
    /// The directory the caller names wins: opening a profile from a pane in `~/src`
    /// means there, and the profile's own directory is the answer for the times nobody
    /// said. `~` is expanded here rather than stored expanded, so the file keeps what
    /// the user typed and a home directory that moves is still followed.
    pub fn to_launch(&self, cwd: Option<String>) -> TerminalLaunch {
        TerminalLaunch {
            description: match &self.program {
                Some(program) => format!("{} ({program})", self.name),
                None => format!("{} (your login shell)", self.name),
            },
            program: self.program.as_deref().map(expand_tilde),
            args: self.args.clone(),
            cwd: cwd.or_else(|| self.cwd.as_deref().map(expand_tilde)),
            env: self
                .env
                .iter()
                .map(|(k, v)| (k.clone(), expand_tilde(v)))
                .collect(),
        }
    }
}

/// What a terminal profile opens, with the login shell deliberately left unresolved.
///
/// Not a [`LaunchSpec`], and the difference is the one field. A `LaunchSpec` names a
/// program, because everything else that produces one, an SSH host or a tmux attach,
/// is a specific command Tervin is about to run. A terminal profile
/// that names no program means *your login shell*, and that is a question worth
/// answering when the pane opens rather than when the profile was saved: resolving
/// `$SHELL` here would write today's answer into the pane record, into the saved
/// session, and into the row Settings previews, so a shell that moved between Homebrew
/// and `/usr/bin` — or a user who changed shells — would keep opening the old one.
///
/// `terminal_core::PtyConfig::login_shell` is what answers it instead, in the same
/// process that is about to `execve`, which is the last moment the answer can still be
/// current. `pty_spawn` reaches it by exactly this absence.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TerminalLaunch {
    /// Absent means the user's login shell.
    pub program: Option<String>,
    /// Empty whenever `program` is absent: the login shell takes Tervin's own `-l`, and
    /// a profile cannot name arguments without naming what to pass them to. See
    /// [`TerminalProfile::problem`].
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub env: Vec<(String, String)>,
    /// What is being opened, for a preview and for the audit log.
    pub description: String,
}

/// The on-disk profile set.
///
/// `PartialEq` so a reload can ask whether the file now says something *different*
/// rather than merely that it was written — Tervin writes this file itself from
/// Settings, and a watcher acting on every write would answer the user's own save with
/// a reload of the value they just saved.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct TerminalProfileConfig {
    /// The profile a new pane opens with. Absent means the login shell.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_profile: Option<String>,
    #[serde(default, rename = "profile")]
    pub profiles: Vec<TerminalProfile>,
}

impl TerminalProfileConfig {
    /// Path of the profile file. Platform-dependent; see
    /// [`tervin_core::paths::config_dir`].
    pub fn path() -> PathBuf {
        tervin_core::paths::config_dir().join("terminals.toml")
    }

    /// Load profiles, falling back to the login shell.
    ///
    /// This answers the *startup* question — "what should Tervin begin with" — where a
    /// bootstrap is the only answer available. It is the wrong answer once something is
    /// already running, which is why [`Self::read`] exists beside it.
    pub fn load() -> (Self, Option<String>) {
        let path = Self::path();
        match Self::read(&path) {
            Ok(config) => (config, None),
            // No file yet is not a fault: the first run writes one.
            // A link whose target is missing is a file that cannot be read, and is said.
            Err(_) if path.symlink_metadata().is_err() => (Self::bootstrap(), None),
            Err(e) => (Self::bootstrap(), Some(e)),
        }
    }

    /// Read and parse one profile file, with no fallback of any kind.
    ///
    /// [`Self::load`] turns a malformed file into a bootstrap because at startup there
    /// is nothing else to run with. A *reload* has something else — the profiles that
    /// were working a second ago — and substituting a bootstrap there would discard a
    /// user's whole configuration the moment they saved a half-typed line. So this
    /// hands back the parser's own error, with the file named, and leaves the choice of
    /// what to keep to the caller.
    ///
    /// An empty `[[profile]]` list still yields the login-shell profile, exactly as
    /// `load` does. Startup and reload must not disagree about what an empty file
    /// means, or the picker would hold one profile until the file was next touched and
    /// none afterwards.
    pub fn read(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("{} could not be read: {e}", path.display()))?;
        let mut config = toml::from_str::<Self>(&text)
            .map_err(|e| format!("{} could not be parsed: {e}", path.display()))?;
        if config.profiles.is_empty() {
            config.profiles.push(TerminalProfile::login_shell());
        }
        Ok(config)
    }

    /// A starting configuration: the login shell, which is what a pane already does.
    pub fn bootstrap() -> Self {
        Self {
            default_profile: None,
            profiles: vec![TerminalProfile::login_shell()],
        }
    }

    /// Why this set cannot be saved as it stands, in words for the user.
    pub fn problem(&self) -> Option<String> {
        let mut seen: Vec<&str> = Vec::new();
        for profile in &self.profiles {
            if let Some(problem) = profile.problem() {
                return Some(problem);
            }
            if seen.contains(&profile.id.as_str()) {
                return Some(format!(
                    "Two profiles are called `{}`. An id is what a pane and a saved session \
                     refer to a profile by, so it has to name one of them.",
                    profile.id
                ));
            }
            seen.push(&profile.id);
        }
        if let Some(default) = self.default_profile.as_deref() {
            if !seen.contains(&default) {
                return Some(format!(
                    "`{default}` is set as the default but is not one of the profiles."
                ));
            }
        }
        None
    }

    pub fn save(&self) -> std::io::Result<PathBuf> {
        self.save_to(&Self::path())
    }

    /// Write the profile set to a given path.
    ///
    /// A parameter rather than always [`Self::path`] so what lands on disk can be
    /// asserted without writing over the developer's own configuration — the same
    /// reason `agent_runtime::ProfileConfig::save_to` takes one.
    pub fn save_to(&self, path: &Path) -> std::io::Result<PathBuf> {
        // The file is rebuilt whole from what is loaded, so one that was refused would lose the
        // hand edit it was refused for. Asked of the link itself, as `load` does.
        if path.symlink_metadata().is_ok() {
            Self::read(path).map_err(|why| {
                std::io::Error::new(
                    std::io::ErrorKind::InvalidData,
                    format!("Nothing was saved, so your edit is still in the file. Fix it and try again. {why}"),
                )
            })?;
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let text = toml::to_string_pretty(self)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
        let header = "# Tervin terminal profiles.\n\
                      #\n\
                      # Each profile is one named terminal: a program, its arguments, where it\n\
                      # starts, what it carries in the environment, and what it looks like. These\n\
                      # are not agent profiles: those are in agents.toml, and they name which\n\
                      # agent account runs rather than what a pane is.\n\
                      #\n\
                      # Leave `program` out to use your login shell. Arguments need a program to\n\
                      # pass them to, because Tervin gives the login shell its own.\n\
                      #\n\
                      # `env` is added to the environment Tervin inherited. Nothing here removes a\n\
                      # variable, and an empty value sets an empty one.\n\
                      #\n\
                      # Open one from the command palette, or set `default_profile` to have new\n\
                      # panes use it.\n\n";
        // Owner-only: `env` is where a user hand-adds a token, and a config file left at
        // the umask is readable by every other account on the machine.
        tervin_core::paths::write_private(path, format!("{header}{text}"))?;
        Ok(path.to_path_buf())
    }

    pub fn get(&self, id: &str) -> Option<&TerminalProfile> {
        self.profiles.iter().find(|p| p.id == id)
    }

    /// The profile a new pane opens with, when there is one.
    ///
    /// Deliberately not "or the first": an unset default means new panes open the login
    /// shell, and quietly promoting whichever profile happens to be first in the file
    /// would have a pane change what it runs because a profile was added above another.
    pub fn default_terminal(&self) -> Option<&TerminalProfile> {
        self.default_profile.as_deref().and_then(|id| self.get(id))
    }
}

fn expand_tilde(value: &str) -> String {
    if let Some(rest) = value.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest).display().to_string();
        }
    }
    if value == "~" {
        if let Some(home) = dirs::home_dir() {
            return home.display().to_string();
        }
    }
    value.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A directory of this run's own, so a test never writes over a real config.
    fn scratch() -> tempfile::TempDir {
        tempfile::tempdir().expect("could not make a scratch directory")
    }

    fn work_profile() -> TerminalProfile {
        let mut env = BTreeMap::new();
        env.insert("EDITOR".to_string(), "nvim".to_string());
        env.insert("PROJECT_HOME".to_string(), "~/work".to_string());
        TerminalProfile {
            id: "work".to_string(),
            name: "Work · zsh".to_string(),
            program: Some("/bin/zsh".to_string()),
            args: vec!["-l".to_string()],
            cwd: Some("~/work".to_string()),
            env,
            theme_id: Some("paper".to_string()),
            font_family: Some("Berkeley Mono".to_string()),
            font_size: Some(14),
        }
    }

    #[test]
    fn a_save_never_replaces_a_file_that_cannot_be_read() {
        let scratch = scratch();
        let dir = scratch.path();
        let path = dir.join("terminals.toml");
        let loaded = TerminalProfileConfig::bootstrap();
        loaded
            .save_to(&path)
            .expect("the first save makes the file");
        loaded.save_to(&path).expect("a readable file is replaced");

        let edit = "default_profile = \"mine\"\n[[profile]\nid = \"mine\"\n";
        std::fs::write(&path, edit).unwrap();
        let refused = loaded.save_to(&path).unwrap_err().to_string();
        assert!(refused.contains("Nothing was saved"), "{refused}");
        assert!(refused.contains("could not be parsed"), "{refused}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), edit);
    }

    #[test]
    fn a_profile_survives_the_file_with_its_environment_and_its_appearance_intact() {
        // The whole slice in one assertion: what a user typed into Settings has to come
        // back out of a hand-editable file unchanged, or the file is a lossy copy of
        // the thing it is supposed to be the record of.
        let config = TerminalProfileConfig {
            default_profile: Some("work".to_string()),
            profiles: vec![TerminalProfile::login_shell(), work_profile()],
        };
        let dir = scratch();
        let path = config
            .save_to(&dir.path().join("terminals.toml"))
            .expect("saving the profile set failed");

        let read = TerminalProfileConfig::read(&path).expect("what was written must parse");
        assert_eq!(read, config, "the file is a lossless record of the set");

        let work = read.get("work").expect("the profile is addressable by id");
        assert_eq!(work.env.get("EDITOR").map(String::as_str), Some("nvim"));
        assert_eq!(
            work.env.get("PROJECT_HOME").map(String::as_str),
            Some("~/work"),
            "the file keeps what the user typed; expansion happens at launch"
        );
        assert_eq!(work.theme_id.as_deref(), Some("paper"));
        assert_eq!(work.font_family.as_deref(), Some("Berkeley Mono"));
        assert_eq!(work.font_size, Some(14));
        assert_eq!(
            read.default_terminal().map(|p| p.id.as_str()),
            Some("work"),
            "the default survives too, or a new pane forgets it after a restart"
        );

        let text = std::fs::read_to_string(&path).expect("the file should be readable");
        assert!(
            text.contains("# Tervin terminal profiles."),
            "the file explains itself to whoever opens it:\n{text}"
        );
        assert!(
            text.contains("not agent profiles"),
            "and says which of the two files it is, since both are called profiles:\n{text}"
        );
    }

    #[test]
    fn a_malformed_file_is_reported_with_the_parser_position_and_no_bootstrap() {
        // A reload substituting a bootstrap here would discard the user's whole
        // configuration the moment they saved a half-typed line.
        let dir = scratch();
        let path = dir.path().join("terminals.toml");
        std::fs::write(&path, "default_profile = \"work\"\n[[profile]\nid = \"w")
            .expect("could not write the fixture");

        let error = TerminalProfileConfig::read(&path).expect_err("a broken file must not parse");
        assert!(
            error.contains("terminals.toml") && error.contains("could not be parsed"),
            "the message names the file and what went wrong: {error}"
        );
        assert!(
            error.contains("line 2"),
            "and carries the parser's own position, which is the part that helps: {error}"
        );
        assert!(
            !error.contains("login-shell"),
            "no bootstrap is offered in place of the file: {error}"
        );
    }

    #[test]
    fn an_empty_file_means_the_login_shell_at_startup_and_at_reload_alike() {
        // If these disagreed the picker would hold one profile until the file was next
        // touched and none afterwards.
        let dir = scratch();
        let path = dir.path().join("terminals.toml");
        std::fs::write(&path, "").expect("could not write the fixture");

        let read = TerminalProfileConfig::read(&path).expect("an empty file is not an error");
        assert_eq!(read.profiles, TerminalProfileConfig::bootstrap().profiles);
        assert!(
            read.default_profile.is_none(),
            "nothing is promoted to default on its own"
        );
    }

    #[test]
    fn a_profile_that_names_no_program_leaves_the_login_shell_to_be_resolved_at_the_pane() {
        // The absence is the mechanism: `pty_spawn` opens a login shell exactly when no
        // program is named, in the process that is about to execve. Resolving $SHELL
        // here would write today's answer into the pane record and into the saved
        // session, so changing shells would leave every profile opening the old one.
        let launch = TerminalProfile::login_shell().to_launch(None);
        assert_eq!(launch.program, None);
        assert!(launch.args.is_empty());
        assert!(launch.env.is_empty());
        assert!(
            launch.description.contains("your login shell"),
            "the preview says what will open rather than naming a binary it did not \
             resolve: {}",
            launch.description
        );
    }

    #[test]
    fn arguments_without_a_program_are_refused_rather_than_dropped() {
        // `pty_spawn` builds a login shell when no program is named, and gives it
        // Tervin's own arguments — so these would reach nothing at all.
        let mut profile = TerminalProfile::login_shell();
        profile.args = vec!["--no-rcs".to_string()];
        let problem = profile
            .problem()
            .expect("arguments with nothing to pass them to must be refused");
        assert!(
            problem.contains("name the shell"),
            "the refusal says what to do instead: {problem}"
        );

        // And naming the shell is in fact the way through.
        profile.program = Some("zsh".to_string());
        assert!(profile.problem().is_none());
        let launch = profile.to_launch(None);
        assert_eq!(launch.program.as_deref(), Some("zsh"));
        assert_eq!(launch.args, vec!["--no-rcs".to_string()]);
    }

    #[test]
    fn a_launch_expands_the_home_directory_in_the_places_a_user_types_it() {
        let home = dirs::home_dir().expect("a home directory");
        let launch = work_profile().to_launch(None);
        assert_eq!(
            launch.cwd.as_deref(),
            Some(home.join("work").display().to_string().as_str()),
            "an unexpanded ~ is a directory that does not exist, and the pane fails to open"
        );
        let project = launch
            .env
            .iter()
            .find(|(k, _)| k == "PROJECT_HOME")
            .map(|(_, v)| v.clone())
            .expect("the variable is passed through");
        assert!(
            !project.starts_with('~'),
            "tilde must be expanded: {project}"
        );
    }

    #[test]
    fn the_directory_a_pane_is_opened_from_beats_the_profile() {
        // Opening a profile from a pane in ~/src means there. The profile's own
        // directory is the answer for the times nobody said.
        let launch = work_profile().to_launch(Some("/tmp/here".to_string()));
        assert_eq!(launch.cwd.as_deref(), Some("/tmp/here"));
    }

    #[test]
    fn a_font_size_no_setting_could_undo_is_refused() {
        let mut profile = TerminalProfile::login_shell();
        profile.font_size = Some(80);
        let problem = profile.problem().expect("80px must be refused");
        assert!(
            problem.contains("9") && problem.contains("24"),
            "the refusal names the range Settings offers: {problem}"
        );
        profile.font_size = Some(14);
        assert!(profile.problem().is_none());
    }

    #[test]
    fn two_profiles_with_one_id_are_refused_because_a_pane_refers_to_one() {
        let config = TerminalProfileConfig {
            default_profile: None,
            profiles: vec![work_profile(), work_profile()],
        };
        let problem = config.problem().expect("a duplicate id must be refused");
        assert!(problem.contains("work"), "{problem}");
    }

    #[test]
    fn a_default_naming_a_profile_that_is_not_there_is_refused() {
        // Otherwise every new pane silently falls back to the login shell while
        // Settings goes on showing a default that is set.
        let config = TerminalProfileConfig {
            default_profile: Some("gone".to_string()),
            profiles: vec![TerminalProfile::login_shell()],
        };
        let problem = config
            .problem()
            .expect("a dangling default must be refused");
        assert!(problem.contains("gone"), "{problem}");
    }

    #[cfg(unix)]
    #[test]
    fn the_profile_file_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;

        // `env` is where a user hand-adds a token. At the umask this file is readable
        // by every other account on the machine.
        let dir = scratch();
        let path = TerminalProfileConfig::bootstrap()
            .save_to(&dir.path().join("terminals.toml"))
            .expect("saving the profile set failed");
        let mode = std::fs::metadata(&path)
            .expect("the file should exist")
            .permissions()
            .mode();
        assert_eq!(mode & 0o077, 0, "{} is {:o}", path.display(), mode);
    }
}
