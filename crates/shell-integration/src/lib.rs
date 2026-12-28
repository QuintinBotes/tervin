//! Optional shell integration.
//!
//! Tervin is fully functional without this. Blocks still form from process
//! boundaries; what integration adds is exactness — the literal submitted
//! command, the true exit status, and the real cwd.
//!
//! Installation is explicit. Tervin will not silently rewrite a user's shell
//! configuration: it writes the scripts, tells the user precisely what one line
//! it wants to add and where, and appends it only when asked. The insertion is
//! fenced with markers so it can be removed cleanly.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod aliases;
pub mod completion;
pub mod correction;
pub mod help_parse;
pub mod injection;
pub mod option_help;
pub mod set_up;

pub use aliases::{AppliedAlias, Expansion, ShellAliases};
pub use completion::{
    bash_completions, completions_from, completions_from_within, fish_completions,
    no_driver_completions, no_driver_completions_within, zsh_completions, CompletionError,
    CompletionShell, ShellCompletion, ShellCompletions, UndrivableShell,
};
pub use help_parse::{
    fall_back_to_help, fall_back_to_help_within, help_completions, parse_help, HelpOutcome,
    HelpParsing,
};
pub use injection::{nushell_slot_taken, prepare as prepare_injection, Injection, InjectionMode};

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Fences around Tervin's insertion, so uninstall is exact rather than a guess.
///
/// Public because a test in another crate places a hook the way this crate does
/// and must write the same fence: two spellings of it would be one more place
/// for a stale block to survive an uninstall.
pub const BEGIN_MARKER: &str = "# >>> tervin shell integration >>>";
pub const END_MARKER: &str = "# <<< tervin shell integration <<<";

#[derive(Debug, thiserror::Error)]
pub enum ShellIntegrationError {
    #[error("i/o error on {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error("could not determine the home directory")]
    NoHome,
}

type Result<T> = std::result::Result<T, ShellIntegrationError>;

fn io_err(path: impl Into<PathBuf>) -> impl FnOnce(std::io::Error) -> ShellIntegrationError {
    let path = path.into();
    move |source| ShellIntegrationError::Io { path, source }
}

/// A shell Tervin can report from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Shell {
    Zsh,
    Bash,
    Fish,
    PowerShell,
    Nushell,
}

pub const ALL_SHELLS: [Shell; 5] = [
    Shell::Zsh,
    Shell::Bash,
    Shell::Fish,
    Shell::PowerShell,
    Shell::Nushell,
];

/// How Tervin's hook gets loaded.
///
/// Two mechanisms rather than one, because nushell cannot use the first safely:
/// it resolves `source` at parse time, so a line naming a file that later moves
/// is a startup error rather than the no-op every other shell here degrades to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstallMechanism {
    /// One fenced line appended to the shell's own startup file.
    SourceLine,
    /// The whole hook written into a directory the shell reads by itself.
    ///
    /// Nothing the user owns is edited, so there is no line to go stale and no
    /// backup to take.
    VendorAutoload,
}

impl Shell {
    /// Identify a shell from an executable path or name.
    ///
    /// Returns `None` for anything unrecognised — a custom command is still
    /// hosted, just without integration signals.
    pub fn detect(program: &str) -> Option<Self> {
        let name = Path::new(program)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(program)
            .to_ascii_lowercase();
        match name.as_str() {
            "zsh" => Some(Self::Zsh),
            "bash" | "sh" => Some(Self::Bash),
            "fish" => Some(Self::Fish),
            "pwsh" | "powershell" => Some(Self::PowerShell),
            "nu" | "nushell" => Some(Self::Nushell),
            _ => None,
        }
    }

    /// How this shell loads the hook.
    pub fn mechanism(&self) -> InstallMechanism {
        match self {
            Self::Nushell => InstallMechanism::VendorAutoload,
            _ => InstallMechanism::SourceLine,
        }
    }

    /// The shell the user's environment says they use.
    pub fn from_env() -> Option<Self> {
        std::env::var("SHELL").ok().and_then(|s| Self::detect(&s))
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::Zsh => "zsh",
            Self::Bash => "bash",
            Self::Fish => "fish",
            Self::PowerShell => "PowerShell",
            Self::Nushell => "nushell",
        }
    }

    /// Filename used for the generated script.
    pub fn script_name(&self) -> &'static str {
        match self {
            Self::Zsh => "tervin.zsh",
            Self::Bash => "tervin.bash",
            Self::Fish => "tervin.fish",
            Self::PowerShell => "tervin.ps1",
            Self::Nushell => "tervin.nu",
        }
    }

    /// The script source, compiled into the binary so there is nothing to fetch.
    pub fn script(&self) -> &'static str {
        match self {
            Self::Zsh => include_str!("../assets/tervin.zsh"),
            Self::Bash => include_str!("../assets/tervin.bash"),
            Self::Fish => include_str!("../assets/tervin.fish"),
            Self::PowerShell => include_str!("../assets/tervin.ps1"),
            Self::Nushell => include_str!("../assets/tervin.nu"),
        }
    }

    /// The file a manual install writes.
    ///
    /// For every shell but nushell this is the shell's own startup file and
    /// Tervin appends one fenced line to it. For nushell it is a file inside
    /// nushell's vendor autoload directory, which Tervin writes whole — see
    /// [`InstallMechanism::VendorAutoload`] for why a line will not do.
    pub fn rc_path(&self) -> Result<PathBuf> {
        let home = dirs::home_dir().ok_or(ShellIntegrationError::NoHome)?;
        Ok(match self {
            Self::Zsh => {
                // Respect ZDOTDIR: writing to ~/.zshrc would be ignored by a
                // shell that reads its config from elsewhere.
                let base = std::env::var("ZDOTDIR")
                    .map(PathBuf::from)
                    .unwrap_or_else(|_| home.clone());
                base.join(".zshrc")
            }
            Self::Bash => {
                // Tervin runs a login shell, which reads .bash_profile; fall back
                // to .bashrc when there is no profile.
                let profile = home.join(".bash_profile");
                if profile.exists() {
                    profile
                } else {
                    home.join(".bashrc")
                }
            }
            Self::Fish => home.join(".config").join("fish").join("config.fish"),
            Self::PowerShell => home
                .join(".config")
                .join("powershell")
                .join("Microsoft.PowerShell_profile.ps1"),
            Self::Nushell => nushell_autoload_dir()?.join(Self::Nushell.script_name()),
        })
    }

    /// What a manual install would write, shown to the user before it happens.
    ///
    /// A line for the shells that take one. For nushell there is no line — the
    /// hook is the file — so this is the destination path instead, and
    /// [`Shell::mechanism`] is how a caller tells the two apart rather than
    /// guessing from the string.
    pub fn source_line(&self, script_path: &Path) -> String {
        let p = script_path.display();
        match self {
            Self::Zsh | Self::Bash => format!("[ -f \"{p}\" ] && . \"{p}\""),
            Self::Fish => format!("test -f \"{p}\"; and source \"{p}\""),
            Self::PowerShell => format!(". \"{p}\""),
            Self::Nushell => self
                .rc_path()
                .map(|p| p.display().to_string())
                .unwrap_or_else(|_| String::new()),
        }
    }
}

/// nushell's per-user vendor autoload directory.
///
/// nushell sources every `.nu` file it finds here at startup, after the user's
/// own `config.nu` — the documented extension point for a third party, and the
/// same bargain fish offers through `vendor_conf.d`.
pub fn nushell_autoload_dir() -> Result<PathBuf> {
    // `config_dir()` is `~/Library/Application Support` on macOS and `~/.config`
    // elsewhere, which is exactly where nushell looks on each.
    let base = dirs::config_dir().ok_or(ShellIntegrationError::NoHome)?;
    Ok(base.join("nushell").join("vendor").join("autoload"))
}

/// What Tervin knows about integration for one shell.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct IntegrationStatus {
    pub shell: Shell,
    /// Whether the generated script exists on disk.
    pub script_written: bool,
    pub script_path: PathBuf,
    /// Whether the startup file already sources it.
    pub installed: bool,
    pub rc_path: Option<PathBuf>,
    /// The line that would be added, for display before any write happens.
    pub proposed_line: String,
    /// How the hook loads. A UI that promised "one fenced line" for every shell
    /// would be describing a mechanism Tervin does not use for nushell.
    pub mechanism: InstallMechanism,
}

/// Have `path` hold `body`, so an upgraded Tervin ships an upgraded hook. Written only where it
/// does not already: a shell of another pane may be reading it now, and half of a startup file
/// would leave the secret for that person's own files to find.
pub(crate) fn keep_written(path: &Path, body: &str) -> std::io::Result<()> {
    if fs::read_to_string(path).is_ok_and(|now| now == body) {
        return Ok(());
    }
    fs::write(path, body)
}

/// Write the script for `shell` into `dir`, returning its path.
pub fn write_script(shell: Shell, dir: &Path) -> Result<PathBuf> {
    fs::create_dir_all(dir).map_err(io_err(dir))?;
    let path = dir.join(shell.script_name());
    keep_written(&path, shell.script()).map_err(io_err(&path))?;
    Ok(path)
}

/// Rewrite the hook an installed shell already loads, and nothing else: not the startup
/// file that names it, and no file where Tervin installed none.
pub fn refresh_installed(shell: Shell, dir: &Path) -> Result<()> {
    write_script(shell, dir)?;
    if shell.mechanism() == InstallMechanism::VendorAutoload {
        refresh_file(shell, &shell.rc_path()?)?;
    }
    Ok(())
}

/// Rewrite `path` if it is a hook Tervin wrote. The directory is the user's, and a file of
/// theirs under the same name is not ours to replace.
fn refresh_file(shell: Shell, path: &Path) -> Result<()> {
    let title = shell.script().lines().next().unwrap_or_default();
    if fs::read_to_string(path).is_ok_and(|now| now.lines().next() == Some(title)) {
        fs::write(path, shell.script()).map_err(io_err(path))?;
    }
    Ok(())
}

/// Write every script, for the settings pane's "all shells" view.
pub fn write_all_scripts(dir: &Path) -> Result<Vec<PathBuf>> {
    ALL_SHELLS
        .into_iter()
        .map(|s| write_script(s, dir))
        .collect()
}

/// Report integration state without changing anything.
pub fn status(shell: Shell, dir: &Path) -> IntegrationStatus {
    let script_path = dir.join(shell.script_name());
    let rc_path = shell.rc_path().ok();
    let installed = match shell.mechanism() {
        // The hook is the file, so its presence is the whole answer — there is no
        // line in a file the user owns to look for.
        InstallMechanism::VendorAutoload => rc_path.as_ref().is_some_and(|p| p.exists()),
        InstallMechanism::SourceLine => rc_path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .map(|c| c.contains(BEGIN_MARKER) || c.contains(shell.script_name()))
            .unwrap_or(false),
    };

    IntegrationStatus {
        shell,
        script_written: script_path.exists(),
        script_path: script_path.clone(),
        installed,
        rc_path,
        proposed_line: shell.source_line(&script_path),
        mechanism: shell.mechanism(),
    }
}

/// Result of an install attempt.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case", tag = "outcome")]
pub enum InstallOutcome {
    /// The line was appended.
    Installed { rc_path: PathBuf, line: String },
    /// Already present; nothing was written.
    AlreadyPresent { rc_path: PathBuf },
    /// The hook was written into a directory the shell reads by itself.
    ///
    /// No file the user owns was edited, so there is nothing to back up and
    /// nothing to un-append.
    VendorAutoload { path: PathBuf },
}

/// Append the source line to the shell's startup file.
///
/// Only ever appends, and only inside its own fenced region. The previous file is
/// copied to `<rc>.tervin-backup` first, so a mistake here is recoverable
/// without Tervin.
pub fn install(shell: Shell, dir: &Path) -> Result<InstallOutcome> {
    let script_path = write_script(shell, dir)?;
    let rc_path = shell.rc_path()?;

    // nushell resolves `source` while parsing, so a line pointing at a file that
    // has since moved is a startup error rather than the no-op `[ -f ]` buys
    // everywhere else. Its autoload directory takes the whole hook and needs no
    // line at all, which removes the failure instead of documenting it.
    if shell.mechanism() == InstallMechanism::VendorAutoload {
        if let Some(parent) = rc_path.parent() {
            fs::create_dir_all(parent).map_err(io_err(parent))?;
        }
        fs::write(&rc_path, shell.script()).map_err(io_err(&rc_path))?;
        return Ok(InstallOutcome::VendorAutoload { path: rc_path });
    }

    if let Some(parent) = rc_path.parent() {
        fs::create_dir_all(parent).map_err(io_err(parent))?;
    }

    let existing = fs::read_to_string(&rc_path).unwrap_or_default();
    if existing.contains(BEGIN_MARKER) {
        return Ok(InstallOutcome::AlreadyPresent { rc_path });
    }

    if !existing.is_empty() {
        let backup = rc_path.with_extension("tervin-backup");
        fs::write(&backup, &existing).map_err(io_err(&backup))?;
    }

    let line = shell.source_line(&script_path);
    let mut block = String::new();
    if !existing.is_empty() && !existing.ends_with('\n') {
        block.push('\n');
    }
    block.push_str(&format!(
        "\n{BEGIN_MARKER}\n# Added by Tervin. Remove this whole fenced block to uninstall.\n{line}\n{END_MARKER}\n"
    ));

    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&rc_path)
        .map_err(io_err(&rc_path))?;
    file.write_all(block.as_bytes()).map_err(io_err(&rc_path))?;

    Ok(InstallOutcome::Installed { rc_path, line })
}

/// Remove Tervin's fenced block from the startup file.
///
/// Returns `true` if something was removed. Lines the user wrote themselves are
/// left alone, even if they reference the script.
pub fn uninstall(shell: Shell) -> Result<bool> {
    let rc_path = shell.rc_path()?;

    // Tervin wrote this file whole, so removing it is exact. Nothing of the
    // user's was ever in it.
    if shell.mechanism() == InstallMechanism::VendorAutoload {
        if !rc_path.exists() {
            return Ok(false);
        }
        fs::remove_file(&rc_path).map_err(io_err(&rc_path))?;
        return Ok(true);
    }

    let Ok(existing) = fs::read_to_string(&rc_path) else {
        return Ok(false);
    };
    if !existing.contains(BEGIN_MARKER) {
        return Ok(false);
    }

    let mut out = String::with_capacity(existing.len());
    let mut skipping = false;
    for line in existing.lines() {
        if line.trim() == BEGIN_MARKER {
            skipping = true;
            continue;
        }
        if line.trim() == END_MARKER {
            skipping = false;
            continue;
        }
        if !skipping {
            out.push_str(line);
            out.push('\n');
        }
    }

    fs::write(&rc_path, out.trim_end().to_string() + "\n").map_err(io_err(&rc_path))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_shells_from_paths() {
        assert_eq!(Shell::detect("/bin/zsh"), Some(Shell::Zsh));
        assert_eq!(Shell::detect("/usr/local/bin/fish"), Some(Shell::Fish));
        assert_eq!(Shell::detect("pwsh"), Some(Shell::PowerShell));
        assert_eq!(
            Shell::detect("/opt/homebrew/bin/nu"),
            Some(Shell::Nushell),
            "nushell is integrated through its vendor autoload directory"
        );
        // Anything else is still hosted, just without integration.
        assert_eq!(Shell::detect("/usr/bin/python3"), None);
    }

    #[test]
    fn source_lines_guard_against_a_missing_script() {
        // A stale rc line must never break the user's shell startup.
        assert!(Shell::Zsh
            .source_line(Path::new("/tmp/tervin.zsh"))
            .contains("-f"));
        assert!(Shell::Fish
            .source_line(Path::new("/tmp/tervin.fish"))
            .contains("test -f"));
    }

    #[test]
    fn nushell_is_never_offered_a_line_it_cannot_guard() {
        // nushell resolves `source` while parsing, so a line naming a file that
        // has since moved is a startup error rather than the no-op `[ -f ]` buys
        // every other shell. Observed against nushell 0.114.1:
        //
        //   nu -c 'if ("/absent.nu" | path exists) { source "/absent.nu" }'
        //   Error: nu::parser::sourced_file_not_found
        //
        // The `if` does not save it — the parser resolves the file before the
        // condition can run. So nushell is given the whole hook in a directory it
        // reads by itself, and no line anywhere.
        assert_eq!(Shell::Nushell.mechanism(), InstallMechanism::VendorAutoload);
        let proposed = Shell::Nushell.source_line(Path::new("/tmp/tervin.nu"));
        assert!(
            !proposed.contains("source "),
            "nushell was offered a source line: {proposed}"
        );
    }

    #[test]
    fn every_script_guards_on_term_program_and_can_be_disabled() {
        // Sourcing a Tervin script under a different terminal must be a no-op.
        for shell in ALL_SHELLS {
            let src = shell.script();
            assert!(
                src.contains("TERM_PROGRAM"),
                "{} script does not guard on TERM_PROGRAM",
                shell.name()
            );
            assert!(
                src.contains("TERVIN_SHELL_INTEGRATION"),
                "{} script has no disable switch",
                shell.name()
            );
        }
    }

    #[test]
    fn a_refresh_replaces_a_hook_tervin_wrote_and_no_file_of_the_users() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tervin.nu");

        refresh_file(Shell::Nushell, &path).unwrap();
        assert!(
            !path.exists(),
            "a refresh installed a hook nobody asked for"
        );

        let theirs = "$env.EDITOR = 'vi'\n";
        fs::write(&path, theirs).unwrap();
        refresh_file(Shell::Nushell, &path).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), theirs);

        fs::write(&path, "# Tervin shell integration \u{2014} nushell\nold\n").unwrap();
        refresh_file(Shell::Nushell, &path).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), Shell::Nushell.script());
    }

    #[test]
    fn every_hook_signs_all_the_marks_the_block_engine_needs() {
        // Static, so it covers a shell this machine does not have. A mark written without
        // going through the signer counts for nothing, and `tests/real_shells.rs` is where
        // that is observed.
        for shell in ALL_SHELLS {
            let src = shell.script();
            for mark in ["133;A", "133;B", "133;C", "133;D", "7373;cmd=", "7;file://"] {
                assert!(src.contains(mark), "{} never writes {mark}", shell.name());
            }
            assert!(src.contains(";sig="), "{} signs nothing", shell.name());
            assert!(
                src.contains("TERVIN_MARK_KEY"),
                "{} never takes its secret",
                shell.name()
            );
        }
    }

    #[test]
    fn no_hook_writes_the_working_directory_or_the_host_without_encoding_or_checking_it() {
        // Static, because a regression here is one edited line in a shell script, and the
        // PTY tests in `tests/real_shells.rs` reach only the shells a machine has. Every
        // line that calls a hook's OSC writer is read for a raw directory or host; the cwd
        // report has to go through its encoder; and no part of it starts a process per
        // prompt.
        const RAW: [&str; 8] = [
            "${PWD}",
            "$PWD",
            "ProviderPath",
            "${HOST",
            "$HOST",
            "$HOSTNAME",
            "$hostname",
            "GetHostName",
        ];
        // The lines from `start` to the first line that is `close` alone.
        let body = |src: &'static str, start: &str, close: &str| -> Option<String> {
            let from = src.lines().position(|l| l.starts_with(start))?;
            Some(
                src.lines()
                    .skip(from)
                    .take_while(|l| *l != close)
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
        };
        for (shell, report, encoder, close) in [
            (
                Shell::Zsh,
                "__tervin_report_cwd()",
                "__tervin_url_encode",
                "}",
            ),
            (
                Shell::Bash,
                "__tervin_report_cwd()",
                "__tervin_url_encode",
                "}",
            ),
            (
                Shell::Fish,
                "function __tervin_report_cwd",
                "string escape --style=url",
                "end",
            ),
            (
                Shell::PowerShell,
                "function global:__Tervin-ReportCwd",
                "__Tervin-UrlEncode",
                "}",
            ),
        ] {
            let src = shell.script();
            for line in src.lines().filter(|l| {
                [
                    "__tervin_osc \"",
                    "__tervin_mark \"",
                    "__Tervin-Osc \"",
                    "__Tervin-Mark \"",
                ]
                .iter()
                .any(|writer| l.contains(writer))
            }) {
                for raw in RAW {
                    assert!(
                        !line.contains(raw),
                        "{}: `{raw}` reaches the OSC writer without the encoder or the host \
                         check: {line}",
                        shell.name()
                    );
                }
            }
            let cwd = body(src, report, close)
                .unwrap_or_else(|| panic!("{} has no `{report}`", shell.name()));
            assert!(
                cwd.contains(encoder),
                "{}'s cwd report does not call `{encoder}`:\n{cwd}",
                shell.name()
            );
            match shell {
                Shell::Zsh | Shell::Bash => {
                    let encode = body(src, "__tervin_url_encode()", "}")
                        .unwrap_or_else(|| panic!("{} has no encoder", shell.name()));
                    for part in [&cwd, &encode] {
                        // `$((` is arithmetic, which runs in the shell itself.
                        assert!(
                            !part.replace("$((", "").contains("$("),
                            "{}'s cwd report forks a subshell every prompt:\n{part}",
                            shell.name()
                        );
                    }
                }
                Shell::Fish => assert!(
                    !cwd.contains("(hostname)"),
                    "fish's cwd report runs `hostname` every prompt:\n{cwd}"
                ),
                _ => {}
            }
        }
    }

    #[test]
    fn the_nushell_hook_adds_to_the_users_hooks_and_replaces_none() {
        let src = Shell::Nushell.script();
        for list in ["pre_prompt", "pre_execution"] {
            assert!(
                src.contains(&format!("$env.config.hooks.{list} | append")),
                "the nushell hook assigns {list} instead of appending to it"
            );
        }
    }

    #[test]
    fn uninstall_removes_only_the_fenced_region() {
        let dir = std::env::temp_dir().join(format!("tervin-rc-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let rc = dir.join("rc");
        fs::write(
            &rc,
            format!(
                "export MINE=1\n{BEGIN_MARKER}\nsourced line\n{END_MARKER}\nexport ALSO_MINE=2\n"
            ),
        )
        .unwrap();

        // Exercise the same stripping logic against a temp file.
        let existing = fs::read_to_string(&rc).unwrap();
        let mut out = String::new();
        let mut skipping = false;
        for line in existing.lines() {
            if line.trim() == BEGIN_MARKER {
                skipping = true;
                continue;
            }
            if line.trim() == END_MARKER {
                skipping = false;
                continue;
            }
            if !skipping {
                out.push_str(line);
                out.push('\n');
            }
        }

        assert!(out.contains("export MINE=1"));
        assert!(out.contains("export ALSO_MINE=2"));
        assert!(!out.contains("sourced line"));
        fs::remove_dir_all(&dir).ok();
    }
}
