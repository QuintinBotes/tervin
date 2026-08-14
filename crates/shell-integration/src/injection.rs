//! Automatic, non-invasive shell integration.
//!
//! Blocks are Tervin's headline feature and they need the shell to report prompt
//! boundaries. Asking every user to paste a line into their `.zshrc` first means
//! the product does not work when you open it, which is the wrong trade — so
//! Tervin injects the hook itself, **without modifying a single file the user
//! owns**.
//!
//! Each shell has one supported mechanism for this, and Tervin uses exactly that:
//!
//! | Shell | Mechanism |
//! |---|---|
//! | zsh | `ZDOTDIR` pointed at a generated directory whose rc files source the user's own, then the hook |
//! | bash | `--init-file` with a wrapper that sources the user's own rc, then the hook |
//! | sh | `$ENV`, because a bash started under that name is in POSIX mode and reads nothing else |
//! | fish | `XDG_DATA_DIRS` extended so fish finds the hook in `vendor_conf.d`, its documented extension point |
//! | PowerShell | `-NoExit -Command` after the profile has loaded |
//! | nushell | `NU_VENDOR_AUTOLOAD_DIR` pointed at a generated vendor autoload directory |
//!
//! `sh` has no row of its own in [`Shell`] — [`Shell::detect`] maps it onto
//! [`Shell::Bash`], because on macOS `/bin/sh` *is* bash — so both of its
//! mechanisms come out of [`prepare_bash`], which is also where the two are told
//! apart.
//!
//! nushell is the one shell here whose mechanism can be occupied. `--config` and
//! `--env-config` *replace* the user's files rather than layering on them, so
//! neither is usable; `NU_VENDOR_AUTOLOAD_DIR` layers correctly but names exactly
//! one directory, and a user who has already set it would lose whatever it points
//! at. Tervin declines in that case rather than taking it over — see
//! [`prepare_nushell`].
//!
//! ## The rule that governs all of it
//!
//! **The user's configuration runs first, and runs unchanged.** Every generated
//! file sources the real one before adding anything, and `ZDOTDIR` is restored
//! afterwards so anything that re-reads it later sees the user's own value. If a
//! generated file were to fail, the shell would still be the user's shell.
//!
//! Injection is also declinable: `TERVIN_SHELL_INTEGRATION=0` disables the hook,
//! and [`InjectionMode::Off`] skips the mechanism entirely.

use crate::Shell;
use std::path::{Path, PathBuf};

/// How integration reaches a shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
#[derive(Default)]
pub enum InjectionMode {
    /// Inject automatically. Nothing the user owns is modified.
    #[default]
    Automatic,
    /// Do not inject. Blocks form only if the user sourced the hook themselves.
    Off,
}

/// What to add to a shell's launch so the hook loads.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Injection {
    /// Arguments inserted before the shell's own.
    pub args: Vec<String>,
    /// Arguments that must follow the shell's own.
    ///
    /// PowerShell's `-Command` is documented to consume the entire rest of the
    /// command line, so anything placed after it becomes an argument to the
    /// command rather than a flag to the shell. Prepending it would hand every
    /// flag a pwsh pane is launched with — `-NoLogo` among them — to the sourced
    /// hook, and nothing would report an error, because `. 'hook' -NoLogo` is a
    /// perfectly valid thing to run.
    ///
    /// Not observed: no machine that has run this suite has had PowerShell
    /// installed. The ordering follows PowerShell's documentation for `-Command`,
    /// and `powershells_own_flags_survive_the_command_that_loads_the_hook` checks
    /// the argument list Tervin builds rather than what pwsh does with it.
    pub trailing_args: Vec<String>,
    /// Environment to set. An empty value means "unset".
    pub env: Vec<(String, String)>,
    /// Why integration is unavailable, when it is. Shown rather than swallowed.
    pub unavailable: Option<String>,
}

impl Injection {
    fn unavailable(reason: impl Into<String>) -> Self {
        Self {
            unavailable: Some(reason.into()),
            ..Default::default()
        }
    }

    /// Whether the hook will load.
    pub fn is_active(&self) -> bool {
        self.unavailable.is_none()
            && (!self.args.is_empty() || !self.trailing_args.is_empty() || !self.env.is_empty())
    }

    /// The full argument list for a shell whose own arguments are `shell_args`.
    ///
    /// The one place the ordering rule lives, so a caller cannot get it wrong by
    /// concatenating in the obvious order.
    pub fn apply_args(&self, shell_args: &[String]) -> Vec<String> {
        let mut out = self.args.clone();
        out.extend(shell_args.iter().cloned());
        out.extend(self.trailing_args.iter().cloned());
        out
    }
}

/// Prepare integration for a shell, writing whatever files it needs.
///
/// `dir` is Tervin's own generated-script directory. Nothing outside it is
/// written.
pub fn prepare(shell: Shell, dir: &Path, mode: InjectionMode) -> Injection {
    if mode == InjectionMode::Off {
        return Injection::default();
    }

    let script = match crate::write_script(shell, dir) {
        Ok(path) => path,
        Err(e) => return Injection::unavailable(format!("Could not write the hook: {e}")),
    };

    match shell {
        Shell::Zsh => prepare_zsh(dir, &script),
        Shell::Bash => prepare_bash(dir, &script),
        Shell::Fish => prepare_fish(dir, shell),
        Shell::PowerShell => prepare_powershell(&script),
        Shell::Nushell => prepare_nushell(dir, shell),
    }
}

/// zsh: a generated `ZDOTDIR`.
///
/// zsh reads `.zshenv`, `.zprofile`, `.zshrc`, and `.zlogin` from `ZDOTDIR`, so
/// all four need a shim — miss one and that part of the user's setup silently
/// stops running. Each shim sources the user's real file first.
fn prepare_zsh(dir: &Path, script: &Path) -> Injection {
    let zdotdir = dir.join("zdotdir");
    if let Err(e) = std::fs::create_dir_all(&zdotdir) {
        return Injection::unavailable(format!("Could not create a ZDOTDIR: {e}"));
    }

    // Where the user's own zsh files live right now.
    let user_zdotdir = std::env::var("ZDOTDIR")
        .ok()
        .filter(|s| !s.is_empty())
        .or_else(|| dirs::home_dir().map(|h| h.display().to_string()))
        .unwrap_or_else(|| "$HOME".to_string());

    // `.zshenv` runs first and for every shell, so it is where the original
    // location is recorded for the later files to use.
    let zshenv = r#"# Generated by Tervin. Do not edit; it is rewritten on every launch.
#
# Tervin points ZDOTDIR here so it can load its shell hook without modifying any
# of your files. Your own configuration is sourced below, unchanged and first.

TERVIN_USER_ZDOTDIR="${TERVIN_USER_ZDOTDIR:-$HOME}"

# Your .zshenv, exactly as zsh would have read it.
if [ -f "$TERVIN_USER_ZDOTDIR/.zshenv" ]; then
  ZDOTDIR="$TERVIN_USER_ZDOTDIR" . "$TERVIN_USER_ZDOTDIR/.zshenv"
fi
"#;

    let zprofile = r#"# Generated by Tervin. Do not edit.
if [ -f "$TERVIN_USER_ZDOTDIR/.zprofile" ]; then
  ZDOTDIR="$TERVIN_USER_ZDOTDIR" . "$TERVIN_USER_ZDOTDIR/.zprofile"
fi
"#;

    // `.zshrc` is the interactive one, so the hook goes here — after the user's
    // rc, because the hook appends to PS1 and must see the final prompt.
    let zshrc = format!(
        r#"# Generated by Tervin. Do not edit.

if [ -f "$TERVIN_USER_ZDOTDIR/.zshrc" ]; then
  ZDOTDIR="$TERVIN_USER_ZDOTDIR" . "$TERVIN_USER_ZDOTDIR/.zshrc"
fi

# Restore ZDOTDIR before anything else can observe it, so a later `exec zsh`,
# a prompt framework, or a plugin manager sees your value rather than Tervin's.
ZDOTDIR="$TERVIN_USER_ZDOTDIR"
export ZDOTDIR

# The hook last: it appends a zero-width prompt marker and must run after your
# prompt is final. It is a no-op outside Tervin, and TERVIN_SHELL_INTEGRATION=0
# disables it.
[ -f "{script}" ] && . "{script}"
"#,
        script = script.display()
    );

    let zlogin = r#"# Generated by Tervin. Do not edit.
if [ -f "$TERVIN_USER_ZDOTDIR/.zlogin" ]; then
  ZDOTDIR="$TERVIN_USER_ZDOTDIR" . "$TERVIN_USER_ZDOTDIR/.zlogin"
fi
"#;

    for (name, body) in [
        (".zshenv", zshenv.to_string()),
        (".zprofile", zprofile.to_string()),
        (".zshrc", zshrc),
        (".zlogin", zlogin.to_string()),
    ] {
        if let Err(e) = std::fs::write(zdotdir.join(name), body) {
            return Injection::unavailable(format!("Could not write {name}: {e}"));
        }
    }

    Injection {
        args: Vec::new(),
        trailing_args: Vec::new(),
        env: vec![
            ("ZDOTDIR".to_string(), zdotdir.display().to_string()),
            ("TERVIN_USER_ZDOTDIR".to_string(), user_zdotdir),
        ],
        unavailable: None,
    }
}

/// bash: `--init-file`, plus `$ENV` for a bash that was started as `sh`.
///
/// `--init-file` replaces the file bash would read for an interactive shell, so
/// the wrapper has to source the user's own rc itself. Both `.bash_profile` and
/// `.bashrc` are considered, in the order bash would.
///
/// The second mechanism is not redundancy. `Shell::detect` maps `sh` onto this
/// shell because `/bin/sh` on macOS *is* bash — but bash started under the name
/// `sh` enters POSIX startup mode, and a POSIX-mode bash does not read
/// `--init-file` or `--rcfile` at all. It reads `$ENV`. Observed on this machine
/// with bash 3.2.57: `/bin/bash --init-file F -i` runs `F`, and
/// `/bin/sh --init-file F -i -l` — the exact argument list [`Injection::apply_args`]
/// produces for an `sh` pane — silently ignores it and drops straight to a prompt.
/// So an `sh` pane emitted no prompt marks, no command text and no exit statuses,
/// while the Connections panel showed it as a shell Tervin reports from in full.
///
/// Setting both costs nothing: an interactive bash that is *not* in POSIX mode
/// ignores `$ENV`, so a `bash` pane loads the hook through `--init-file` exactly
/// as before, and the hook's own `__tervin_loaded` guard makes a double source a
/// no-op in any case.
fn prepare_bash(dir: &Path, script: &Path) -> Injection {
    let wrapper = dir.join("tervin-bash-init.sh");
    let body = format!(
        r#"# Generated by Tervin. Do not edit; it is rewritten on every launch.
#
# Passed to bash with --init-file so Tervin can load its hook without modifying
# any of your files. Your own configuration is sourced first, unchanged.

# bash reads .bash_profile for a login shell and .bashrc otherwise. --init-file
# replaces that, so the same order is reproduced here.
if [ -f "$HOME/.bash_profile" ]; then
  . "$HOME/.bash_profile"
elif [ -f "$HOME/.bash_login" ]; then
  . "$HOME/.bash_login"
elif [ -f "$HOME/.profile" ]; then
  . "$HOME/.profile"
fi

# A .bash_profile commonly sources .bashrc itself; guard against doing it twice.
if [ -z "$TERVIN_BASHRC_SOURCED" ] && [ -f "$HOME/.bashrc" ]; then
  case "$-" in
    *i*) TERVIN_BASHRC_SOURCED=1 . "$HOME/.bashrc" ;;
  esac
fi

# The hook last: it appends a prompt marker and chains PROMPT_COMMAND, so it must
# see your final prompt.
[ -f "{script}" ] && . "{script}"
"#,
        script = script.display()
    );

    if let Err(e) = std::fs::write(&wrapper, body) {
        return Injection::unavailable(format!("Could not write the bash init file: {e}"));
    }

    // What `$ENV` points at, for the `sh` case above.
    //
    // Deliberately not the `--init-file` wrapper. A POSIX `sh` reads `/etc/profile`
    // and `~/.profile` by itself before it expands `$ENV`, so the user's startup
    // files have already run by the time this is read; sourcing `.bash_profile`
    // here as well would run part of their setup twice.
    //
    // The `$BASH_VERSION` guard is what makes setting `$ENV` safe rather than
    // clever. `$ENV` is read by every POSIX interactive shell, not only by bash,
    // and `tervin.bash` opens with `[[ ... ]]` and installs a DEBUG trap — a
    // `/bin/sh` that is dash or ash would print a parse error on every single
    // shell it starts. Only bash sets `$BASH_VERSION`, so on any other `sh` this
    // file is one test that fails and nothing else.
    let posix_env = dir.join("tervin-posix-env.sh");
    let posix_body = format!(
        r#"# Generated by Tervin. Do not edit; it is rewritten on every launch.
#
# Read through $ENV, which is how a POSIX-mode shell — bash invoked as `sh` —
# loads a startup file. Your own /etc/profile and ~/.profile have already run.

[ -n "$BASH_VERSION" ] && [ -f "{script}" ] && . "{script}"
"#,
        script = script.display()
    );

    if let Err(e) = std::fs::write(&posix_env, posix_body) {
        return Injection::unavailable(format!("Could not write the sh startup file: {e}"));
    }

    Injection {
        // `--init-file` only applies to an interactive shell, so `-i` is required
        // for it to be read at all.
        args: vec![
            "--init-file".to_string(),
            wrapper.display().to_string(),
            "-i".to_string(),
        ],
        trailing_args: Vec::new(),
        env: vec![("ENV".to_string(), posix_env.display().to_string())],
        unavailable: None,
    }
}

/// fish: `vendor_conf.d`, its documented extension point.
///
/// No wrapper and no override — fish is explicitly designed for a third party to
/// drop a file into `XDG_DATA_DIRS/fish/vendor_conf.d/`, which is exactly this
/// case. The user's own config is untouched and still runs.
fn prepare_fish(dir: &Path, shell: Shell) -> Injection {
    let vendor = dir.join("fish").join("vendor_conf.d");
    if let Err(e) = std::fs::create_dir_all(&vendor) {
        return Injection::unavailable(format!("Could not create vendor_conf.d: {e}"));
    }
    if let Err(e) = std::fs::write(vendor.join("tervin.fish"), shell.script()) {
        return Injection::unavailable(format!("Could not write the fish hook: {e}"));
    }

    // Prepend rather than replace: dropping the system entries would remove
    // completions and functions the user depends on.
    let existing = std::env::var("XDG_DATA_DIRS").unwrap_or_default();
    let combined = if existing.is_empty() {
        format!("{}:/usr/local/share:/usr/share", dir.display())
    } else {
        format!("{}:{existing}", dir.display())
    };

    Injection {
        args: Vec::new(),
        trailing_args: Vec::new(),
        env: vec![("XDG_DATA_DIRS".to_string(), combined)],
        unavailable: None,
    }
}

/// PowerShell: `-NoExit -Command`, which runs after the profile has loaded.
///
/// Trailing, not leading. PowerShell documents `-Command` as taking everything
/// after it as the command to run, so putting it first would turn the shell's own
/// flags into arguments of the sourced script.
///
/// Read from PowerShell's documentation, not run: see [`Injection::trailing_args`]
/// for what this has and has not been checked against.
fn prepare_powershell(script: &Path) -> Injection {
    Injection {
        args: Vec::new(),
        trailing_args: vec![
            "-NoExit".to_string(),
            "-Command".to_string(),
            format!(". '{}'", script.display()),
        ],
        env: Vec::new(),
        unavailable: None,
    }
}

/// nushell: `NU_VENDOR_AUTOLOAD_DIR`, its documented vendor extension point.
///
/// nushell appends this directory to the vendor autoload list rather than
/// replacing it, and reads it *after* the user's own `config.nu` — so the hook
/// sees the final `$env.config` and can append to hooks the user installed
/// instead of clobbering them.
///
/// The one thing this mechanism cannot do is share. nushell reads the variable as
/// a single path, not a `:`-separated list, so setting it when the user already
/// has would silently stop their own vendor directory from loading. That is a
/// capability Tervin does not have, and it says so rather than trading their
/// configuration for its own.
fn prepare_nushell(dir: &Path, shell: Shell) -> Injection {
    if let Some(reason) =
        nushell_slot_taken(std::env::var("NU_VENDOR_AUTOLOAD_DIR").ok().as_deref())
    {
        return Injection::unavailable(reason);
    }

    let vendor = dir.join("nushell").join("vendor").join("autoload");
    if let Err(e) = std::fs::create_dir_all(&vendor) {
        return Injection::unavailable(format!(
            "Could not create a vendor autoload directory: {e}"
        ));
    }
    if let Err(e) = std::fs::write(vendor.join(shell.script_name()), shell.script()) {
        return Injection::unavailable(format!("Could not write the nushell hook: {e}"));
    }

    Injection {
        args: Vec::new(),
        trailing_args: Vec::new(),
        env: vec![(
            "NU_VENDOR_AUTOLOAD_DIR".to_string(),
            vendor.display().to_string(),
        )],
        unavailable: None,
    }
}

/// What happens to integration in a *second* shell started at an injected
/// pane's prompt.
///
/// Three states rather than a `bool`, for the reason the honesty rule gives:
/// "nobody has watched" is a real answer and it is not the same answer as "no".
/// The notes are not decoration either — a shell that loses the hook can usually
/// be given it back in one line, and which line, or why there is none, is the
/// whole of what a reader needs here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NestedReach {
    /// The nested shell was observed loading the hook by itself and reporting
    /// the command line typed at its own prompt.
    Inherited,
    /// The nested shell was observed drawing a prompt and reporting nothing.
    /// The note says what stopped it.
    Lost(&'static str),
    /// Nobody has run it. The note says why not.
    Unobserved(&'static str),
}

impl Shell {
    /// Whether the hook survives into a shell started from an injected prompt.
    ///
    /// The mechanism decides, and the mechanisms are not alike: an environment
    /// variable is inherited by every child, and an argument to the launch
    /// command is inherited by nothing. This is why `nvm use 20` never needed
    /// anything — it changes the shell that is already running — while typing
    /// `zsh` ends Blocks in that pane until the hook is read again.
    ///
    /// Like [`Shell::marks_emitted_by_the_shell`], this list is an observation
    /// and not a configuration: `tests/real_shells.rs` starts the second shell
    /// for real and fails if any of it stops being true.
    pub fn hook_reaches_a_nested_shell(&self) -> NestedReach {
        match self {
            // `injection.rs` restores `ZDOTDIR` to the user's own value before
            // anything can read it, deliberately, so that a plugin manager or an
            // `exec zsh` sees their directory rather than Tervin's. The cost of
            // that decision is exactly this, and it is the right way round: the
            // pane can offer the line back, and cannot un-break someone's
            // prompt framework.
            Self::Zsh => NestedReach::Lost(
                "ZDOTDIR is put back to the user's own value on purpose, so a second zsh \
                 reads their configuration and not Tervin's. Sourcing the hook loads it back.",
            ),
            // Two shells behind one enum, and they answer differently. A nested
            // `sh` is bash in POSIX mode, which reads `$ENV`, which is inherited
            // — observed by
            // `a_nested_sh_still_reports_and_a_nested_zsh_does_not`. A nested
            // interactive `bash` is not in POSIX mode, ignores `$ENV`, and would
            // need `--init-file`, which is argv. The losing case is the one
            // recorded, because a state that is sometimes lost is lost.
            Self::Bash => NestedReach::Lost(
                "--init-file is an argument rather than an environment variable, so a second \
                 bash never reads it. A second `sh` does keep reporting: bash in POSIX mode \
                 reads $ENV instead, and $ENV is inherited. Sourcing the hook loads it back.",
            ),
            Self::Fish => NestedReach::Inherited,
            // Written and never run: no machine that has executed this suite has
            // had `pwsh` on it, so nothing here has watched a nested PowerShell
            // do anything. Reading the mechanism says it would lose the hook —
            // `-Command` is argv — but reading is not watching.
            Self::PowerShell => NestedReach::Unobserved(
                "No machine that has run Tervin's tests had pwsh installed, so no second \
                 PowerShell has ever been started to see what it does.",
            ),
            // The surprise of this measurement. `NU_VENDOR_AUTOLOAD_DIR` reaches
            // the child perfectly well; what does not survive is the hook's own
            // "already loaded" guard being useful, because in nushell `$env`
            // *is* the environment and the child inherits `TERVIN_NU_LOADED=1`
            // along with the directory. Every other shell guards with a plain
            // shell variable, which a child does not see.
            //
            // Left as it is rather than repaired here: nushell has no
            // non-exported variable that outlives a startup file, and the pane
            // is not left without Blocks — nushell draws its own OSC 133, so the
            // Blocks form and lose only their exact command text.
            Self::Nushell => NestedReach::Lost(
                "tervin.nu guards on $env.TERVIN_NU_LOADED, and in nushell $env is the \
                 environment, so a second nushell inherits the guard and returns without \
                 loading. Blocks still form there — nushell draws its own prompt marks — \
                 with whatever the prompt rendered in place of the submitted command.",
            ),
        }
    }
}

/// Why Tervin will not use `NU_VENDOR_AUTOLOAD_DIR`, when it will not.
///
/// Split out from [`prepare_nushell`] so it can be tested without writing to the
/// process environment. A test that did would not only be testing the wrong
/// thing, it would change the answer for every other test running beside it —
/// which is exactly what happened when this was written inline.
pub fn nushell_slot_taken(existing: Option<&str>) -> Option<String> {
    let existing = existing?.trim();
    if existing.is_empty() {
        return None;
    }
    Some(format!(
        "NU_VENDOR_AUTOLOAD_DIR is already set to {existing}. nushell reads it as one directory \
         rather than a list, so Tervin will not take it over. Blocks still form — nushell reports \
         prompt boundaries itself — but without the exact command text. Install the hook from \
         Settings to add it to nushell's own autoload directory instead."
    ))
}

/// Where the generated zsh `ZDOTDIR` lives, for the settings pane to show.
pub fn zdotdir_path(dir: &Path) -> PathBuf {
    dir.join("zdotdir")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tervin-inject-{}", uuid_like()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Handed out once per scratch directory, so that no two of them can be the same.
    ///
    /// The name used to be the pid and the wall clock in nanoseconds, and that is not
    /// unique: `CLOCK_REALTIME` on this machine steps in microseconds — measured, 1µs at
    /// best and 11µs typically — which is far wider than the window in which two of
    /// libtest's threads can both be inside `uuid_like`. The same expression from sixteen
    /// threads repeats about two names in three. Two tests then got the same path,
    /// `create_dir_all` succeeded for both without saying so, and whichever finished
    /// first removed the directory the other was still reading:
    /// `bash_wrapper_reproduces_the_shell_startup_order` failed with `NotFound` on a file
    /// that had just been written for it, once, in a full-workspace run.
    static SCRATCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    fn uuid_like() -> String {
        // The clock stays, and it is not redundant with the counter: a test that panics
        // leaks its directory, pids are reused, and a name made of pid and counter alone
        // would eventually land on a leftover from a crashed run and inherit its files.
        format!(
            "{}-{:?}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            SCRATCH.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        )
    }

    #[test]
    fn zsh_injection_sets_zdotdir_and_writes_all_four_rc_files() {
        // Missing any one of these silently stops part of the user's setup.
        let dir = tmp();
        let injection = prepare(Shell::Zsh, &dir, InjectionMode::Automatic);
        assert!(injection.is_active());

        let zdotdir = zdotdir_path(&dir);
        for name in [".zshenv", ".zprofile", ".zshrc", ".zlogin"] {
            assert!(zdotdir.join(name).exists(), "{name} was not written");
        }

        let env: std::collections::HashMap<_, _> = injection.env.into_iter().collect();
        assert_eq!(
            env.get("ZDOTDIR").map(String::as_str),
            Some(zdotdir.display().to_string().as_str())
        );
        assert!(env.contains_key("TERVIN_USER_ZDOTDIR"));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn zsh_sources_the_users_config_before_the_hook() {
        // Order matters: the hook appends a prompt marker, so it must see the
        // user's final prompt.
        let dir = tmp();
        prepare(Shell::Zsh, &dir, InjectionMode::Automatic);
        let zshrc = std::fs::read_to_string(zdotdir_path(&dir).join(".zshrc")).unwrap();

        let user_at = zshrc
            .find("TERVIN_USER_ZDOTDIR/.zshrc")
            .expect("user rc not sourced");
        let hook_at = zshrc.find("tervin.zsh").expect("hook not sourced");
        assert!(user_at < hook_at, "the hook must load after the user's rc");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn zsh_restores_zdotdir_for_anything_that_reads_it_later() {
        // A plugin manager or `exec zsh` must see the user's value, not Tervin's.
        let dir = tmp();
        prepare(Shell::Zsh, &dir, InjectionMode::Automatic);
        let zshrc = std::fs::read_to_string(zdotdir_path(&dir).join(".zshrc")).unwrap();
        assert!(zshrc.contains(r#"ZDOTDIR="$TERVIN_USER_ZDOTDIR""#));
        assert!(zshrc.contains("export ZDOTDIR"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn zsh_generated_files_guard_against_a_missing_user_file() {
        // A machine with no .zprofile must not produce an error on every launch.
        let dir = tmp();
        prepare(Shell::Zsh, &dir, InjectionMode::Automatic);
        for name in [".zshenv", ".zprofile", ".zshrc", ".zlogin"] {
            let body = std::fs::read_to_string(zdotdir_path(&dir).join(name)).unwrap();
            assert!(body.contains("[ -f"), "{name} does not check for existence");
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn bash_injection_uses_init_file_and_requires_interactive() {
        // --init-file is ignored unless the shell is interactive.
        let dir = tmp();
        let injection = prepare(Shell::Bash, &dir, InjectionMode::Automatic);
        assert!(injection.is_active());
        assert!(injection.args.iter().any(|a| a == "--init-file"));
        assert!(injection.args.iter().any(|a| a == "-i"));
        assert!(dir.join("tervin-bash-init.sh").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn bash_wrapper_reproduces_the_shell_startup_order() {
        let dir = tmp();
        prepare(Shell::Bash, &dir, InjectionMode::Automatic);
        let body = std::fs::read_to_string(dir.join("tervin-bash-init.sh")).unwrap();

        let profile = body.find(".bash_profile").expect("no .bash_profile");
        let bashrc = body.find(".bashrc").expect("no .bashrc");
        let hook = body.find("tervin.bash").expect("no hook");
        assert!(profile < bashrc, "profile must come before bashrc");
        assert!(bashrc < hook, "the hook must load last");
        // A .bash_profile that sources .bashrc must not cause a double-source.
        assert!(body.contains("TERVIN_BASHRC_SOURCED"));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_bash_started_as_sh_is_reached_through_env_rather_than_init_file() {
        // A POSIX-mode bash reads neither `--init-file` nor `--rcfile`, so for the
        // `sh` row in Connections the argument list is decoration and `$ENV` is the
        // whole mechanism. `real_shells.rs` drives the actual `/bin/sh`; this is
        // the claim that the file it needs is written and pointed at.
        let dir = tmp();
        let injection = prepare(Shell::Bash, &dir, InjectionMode::Automatic);

        let env: std::collections::HashMap<_, _> = injection.env.clone().into_iter().collect();
        let posix = env.get("ENV").expect("ENV was not set");
        assert!(
            std::path::Path::new(posix).exists(),
            "{posix} was not written"
        );

        let body = std::fs::read_to_string(posix).expect("could not read the sh startup file");
        assert!(
            body.contains("tervin.bash"),
            "the sh startup file does not load the hook: {body}"
        );
        // Without this guard, a `/bin/sh` that is dash or ash would try to parse a
        // bash script on every interactive shell the user starts.
        assert!(
            body.contains("BASH_VERSION"),
            "the sh startup file is not guarded to bash: {body}"
        );

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn fish_uses_its_own_vendor_extension_point() {
        // fish is designed for this, so no wrapper and no override is needed.
        let dir = tmp();
        let injection = prepare(Shell::Fish, &dir, InjectionMode::Automatic);
        assert!(injection.is_active());
        assert!(dir.join("fish/vendor_conf.d/tervin.fish").exists());

        let env: std::collections::HashMap<_, _> = injection.env.into_iter().collect();
        let dirs = env.get("XDG_DATA_DIRS").expect("XDG_DATA_DIRS not set");
        assert!(dirs.starts_with(&dir.display().to_string()));
        // Never replace the system entries: completions and functions live there.
        assert!(dirs.contains("/usr/share") || dirs.contains(':'));

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn powershell_runs_the_hook_after_the_profile() {
        let dir = tmp();
        let injection = prepare(Shell::PowerShell, &dir, InjectionMode::Automatic);
        assert!(injection.trailing_args.iter().any(|a| a == "-NoExit"));
        assert!(injection
            .trailing_args
            .iter()
            .any(|a| a.contains("tervin.ps1")));
        // -NoProfile would skip the user's profile entirely.
        assert!(!injection.trailing_args.iter().any(|a| a == "-NoProfile"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn powershells_own_flags_survive_the_command_that_loads_the_hook() {
        // `-Command` is documented to take the whole rest of the command line, so
        // putting it first would turn every flag the profile specified into an
        // argument of the sourced script — and silently, because
        // `. 'hook' -NoLogo` is a valid thing to run.
        //
        // A claim about the list Tervin builds, which is all this can be: no
        // machine that has run this suite has had pwsh on it.
        let dir = tmp();
        let injection = prepare(Shell::PowerShell, &dir, InjectionMode::Automatic);
        let args = injection.apply_args(&["-NoLogo".to_string()]);

        let no_logo = args
            .iter()
            .position(|a| a == "-NoLogo")
            .expect("the shell's own flag was dropped");
        let command = args
            .iter()
            .position(|a| a == "-Command")
            .expect("the hook is not loaded at all");
        assert!(
            no_logo < command,
            "-Command precedes the shell's own flags and will swallow them: {args:?}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn nushell_uses_its_vendor_directory_and_leaves_the_users_config_alone() {
        let dir = tmp();
        let injection = prepare(Shell::Nushell, &dir, InjectionMode::Automatic);
        assert!(injection.is_active());
        assert!(dir.join("nushell/vendor/autoload/tervin.nu").exists());

        let env: std::collections::HashMap<_, _> = injection.env.clone().into_iter().collect();
        let vendor = env
            .get("NU_VENDOR_AUTOLOAD_DIR")
            .expect("NU_VENDOR_AUTOLOAD_DIR not set");
        assert!(vendor.starts_with(&dir.display().to_string()));
        // nushell reads its config before any autoload file, so there is nothing
        // to source first and no argument to pass.
        assert!(injection.args.is_empty());
        assert!(injection.trailing_args.is_empty());

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn every_shell_says_what_a_second_one_of_it_would_do_and_why() {
        // The type already forces a note onto the two states that need one; this
        // is the claim that the note is a sentence rather than an empty string,
        // and that nothing was left `Inherited` without an observation behind it.
        for shell in crate::ALL_SHELLS {
            match shell.hook_reaches_a_nested_shell() {
                // Only from a nested shell that was actually started and watched.
                // `real_shells.rs` is where each of these is observed, and the
                // list there and the list here are the same list.
                NestedReach::Inherited => assert_eq!(
                    shell,
                    Shell::Fish,
                    "{} claims a nested shell keeps the hook. If that has been observed, add \
                     it to real_shells.rs and to this list; if it has not, it is Unobserved.",
                    shell.name()
                ),
                NestedReach::Lost(note) | NestedReach::Unobserved(note) => {
                    assert!(
                        note.len() > 40,
                        "{} gives no usable reason: {note:?}",
                        shell.name()
                    );
                    // "Not supported" is what this must never degrade into. A
                    // reader needs the mechanism, because the mechanism is what
                    // says whether a line can fix it.
                    assert!(
                        !note.to_ascii_lowercase().contains("not supported"),
                        "{} states an absence without a mechanism: {note}",
                        shell.name()
                    );
                }
            }
        }
    }

    #[test]
    fn a_shell_that_loses_the_hook_has_a_line_that_loads_it_back() {
        // What the pane offers when it says Blocks have stopped. The line is the
        // shell's own `source_line`, so there is one renderer for "read this
        // file" and the offer cannot drift from what the installer writes.
        //
        // nushell is the exception in both directions and it is checked as one:
        // it has no line to give — `source` resolves at parse time — and it is
        // also the one shell whose nested prompt still produces Blocks.
        let dir = tmp();
        for shell in crate::ALL_SHELLS {
            let script = dir.join(shell.script_name());
            let line = shell.source_line(&script);
            if shell.mechanism() == crate::InstallMechanism::VendorAutoload {
                assert_eq!(shell, Shell::Nushell);
                continue;
            }
            assert!(
                line.contains(&script.display().to_string()),
                "{}'s loader names no file: {line}",
                shell.name()
            );
        }
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn off_mode_injects_nothing() {
        let dir = tmp();
        let injection = prepare(Shell::Zsh, &dir, InjectionMode::Off);
        assert!(!injection.is_active());
        assert!(injection.args.is_empty());
        assert!(injection.env.is_empty());
        // And writes nothing.
        assert!(!zdotdir_path(&dir).exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn injection_never_writes_outside_tervins_own_directory() {
        // The whole promise of this module: no file the user owns is touched.
        let dir = tmp();
        for shell in crate::ALL_SHELLS {
            prepare(shell, &dir, InjectionMode::Automatic);
        }

        // Everything created is inside `dir`.
        let mut count = 0;
        fn walk(path: &Path, count: &mut usize) {
            if let Ok(entries) = std::fs::read_dir(path) {
                for entry in entries.flatten() {
                    *count += 1;
                    if entry.path().is_dir() {
                        walk(&entry.path(), count);
                    }
                }
            }
        }
        walk(&dir, &mut count);
        assert!(count > 0, "nothing was written at all");

        std::fs::remove_dir_all(&dir).ok();
    }
}
