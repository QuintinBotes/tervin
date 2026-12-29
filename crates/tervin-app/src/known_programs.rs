//! Whether a name typed at a prompt is proven to be nothing (#971).
//!
//! The window underlines a program that does not exist, and a wrong "does not exist" is worse than
//! silence. So there is one question, "is it proven absent", and every way Tervin could be
//! mistaken answers no.
//!
//! The evidence is the person's own zsh, started once the way a pane starts it and asked for every
//! name it knows. The alias read (`shell_integration::ShellAliases`) is not that: it is not a login
//! shell, and it leaves out suffix aliases, builtins and names given with `hash`.

use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Once, OnceLock};
use std::time::{Duration, Instant, SystemTime};
use tervin_core::binaries::{self, Located};

/// As long as the login shell gets for its PATH: it reads the same startup files.
const ASK_LIMIT: Duration = Duration::from_secs(10);

/// A machine with everything installed has a few thousand names, about 100 KB. Past this the
/// startup files are printing something else.
const ASK_BYTES: u64 = 4 * 1024 * 1024;

/// One marked line for each name, so what a startup file prints is not taken for one. `builtin`,
/// because the person may have an alias or a function called `print`.
const QUESTION: &str = r#"builtin zmodload zsh/parameter
for n in "${(@k)aliases}" "${(@k)galiases}" "${(@k)functions}" "${(@k)commands}" "${(@k)builtins}" "${(@k)reswords}"
do builtin print -r -- $'\x01n\x01'"$n"; done
for n in "${(@k)saliases}"; do builtin print -r -- $'\x01s\x01'"$n"; done
builtin print -r -- $'\x01p\x01'"$PATH"
builtin print -r -- $'\x01z\x01'"${ZDOTDIR:-$HOME}"
builtin print -r -- $'\x01end\x01'"#;

/// What a login zsh knew when it was asked.
struct Names {
    /// Aliases, functions, programs, builtins and reserved words.
    words: HashSet<String>,
    /// Suffix aliases: `alias -s md=less` makes `notes.md` a command.
    suffixes: HashSet<String>,
    path: OsString,
    /// Where its startup files are.
    dir: PathBuf,
    asked_at: SystemTime,
}

impl Names {
    /// `None` for every answer that is not whole.
    fn ask(zsh: &OsStr, home: Option<&Path>) -> Option<Self> {
        // Before the question, so a file saved while it is answered counts as changed after it.
        let asked_at = SystemTime::now();
        let mut command = Command::new(zsh);
        command.args(["-lic", QUESTION]).stdin(Stdio::null());
        if let Some(home) = home {
            command.env("HOME", home).env_remove("ZDOTDIR");
        }
        if let Some(home) = home.map(PathBuf::from).or_else(home_dir) {
            command.current_dir(home);
        }
        let (_, out) = binaries::run_bounded(&mut command, ASK_LIMIT, ASK_BYTES).ok()?;
        let text = String::from_utf8_lossy(&out);
        let marked = |mark: &str| {
            let mark = format!("\u{1}{mark}\u{1}");
            text.lines()
                .filter_map(|line| line.strip_prefix(mark.as_str()).map(str::to_string))
                .collect::<Vec<_>>()
        };
        let [path, dir] = ["p", "z"].map(|mark| marked(mark).pop());
        let names = Self {
            words: marked("n").into_iter().collect(),
            suffixes: marked("s").into_iter().collect(),
            path: path?.into(),
            dir: dir?.into(),
            asked_at,
        };
        // The end mark says the list is whole, and `cd` that `zsh/parameter` was there to give it.
        (!marked("end").is_empty() && names.words.contains("cd")).then_some(names)
    }

    fn knows(&self, name: &str) -> bool {
        self.words.contains(name)
            || name
                .rsplit_once('.')
                .is_some_and(|(_, suffix)| self.suffixes.contains(suffix))
    }

    /// Whether a pane's zsh can know names this one did not say.
    fn may_have_missed_some(&self) -> bool {
        self.words.iter().any(|word| names_come_and_go(word)) || !self.startup_files_unchanged()
    }

    fn startup_files_unchanged(&self) -> bool {
        const SHARED: [&str; 6] = [
            "/etc/zshenv",
            "/etc/zprofile",
            "/etc/zshrc",
            "/etc/zlogin",
            "/etc/paths",
            "/etc/paths.d",
        ];
        [".zshenv", ".zprofile", ".zshrc", ".zlogin"]
            .iter()
            .map(|file| self.dir.join(file))
            .chain(home_dir().map(|home| home.join(".zshenv")))
            .chain(SHARED.map(PathBuf::from))
            .all(|file| match file.metadata().and_then(|m| m.modified()) {
                Ok(changed) => changed < self.asked_at,
                Err(e) => e.kind() == ErrorKind::NotFound,
            })
    }
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// The names of the person's zsh. Asked once in the life of the process, on a thread of its own and
/// not before the first question, so nothing is started while the switch is off. `None` until it
/// has answered, and for good if it does not.
fn names() -> Option<&'static Names> {
    static NAMES: OnceLock<Option<Names>> = OnceLock::new();
    static ASKED: Once = Once::new();
    ASKED.call_once(|| {
        std::thread::spawn(|| {
            let shell = std::env::var_os("SHELL")
                .filter(|shell| Path::new(shell).file_name() == Some(OsStr::new("zsh")));
            let _ = NAMES.set(shell.and_then(|zsh| Names::ask(&zsh, None)));
        });
    });
    NAMES.get()?.as_ref()
}

/// Whether `name`, typed in a pane's `shell` in `cwd`, is proven to be no program, alias, function,
/// builtin or folder. `false` is every other answer, "cannot tell" included.
///
/// `reachable` answers whether `cwd` is a folder the window may ask about; it runs inside the bound.
pub(crate) fn missing(
    name: String,
    shell: &str,
    cwd: PathBuf,
    reachable: impl FnOnce(&Path) -> bool + Send + 'static,
) -> bool {
    // zsh only: nothing has asked a bash what it knows.
    if shell != "zsh" || !plain(&name) {
        return false;
    }
    let Some(known) = names() else {
        return false;
    };
    proven_missing(known, &name, cwd, reachable)
}

/// The files are read on `locate_cached_over`'s worker, so a mount that does not answer costs the
/// caller `LOOKUP_DEADLINE` and one of the process's eight workers, and answers "cannot tell".
fn proven_missing(
    known: &'static Names,
    name: &str,
    cwd: PathBuf,
    reachable: impl FnOnce(&Path) -> bool + Send + 'static,
) -> bool {
    if known.knows(name) {
        return false;
    }
    let deadline = Instant::now() + binaries::LOOKUP_DEADLINE;
    let located = binaries::locate_cached_over(name, deadline, move |name, inherited, login| {
        let open = |reason: &str| Located::Unproven {
            reason: reason.to_string(),
        };
        if known.may_have_missed_some() {
            return open("the shell can know names it did not say");
        }
        // A relative entry is a folder under the pane's own, and the lookup would read Tervin's.
        let relative = |path: &OsStr| std::env::split_paths(path).any(|dir| !dir.is_absolute());
        if relative(&known.path) || inherited.is_some_and(relative) || login.is_ok_and(relative) {
            return open("PATH has a relative folder");
        }
        // `AUTO_CD` makes a folder of that name a command.
        let nothing_here = reachable(&cwd)
            && matches!(cwd.join(name).symlink_metadata(), Err(e) if e.kind() == ErrorKind::NotFound);
        if !nothing_here {
            return open("the folder has that name in it, or was not looked in");
        }
        // Installed since the shell was asked, in a folder it had on its PATH.
        if let Some(found) = binaries::resolve_in(name, &known.path) {
            return Located::OnLoginPath(found);
        }
        binaries::locate_with(name, inherited, login)
    });
    matches!(located, Some(Located::NotInstalled))
}

/// A name with nothing the shell expands and no way to be a path.
fn plain(name: &str) -> bool {
    name.len() <= 255
        && name.starts_with(|c: char| c.is_ascii_alphanumeric() || c == '_')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
}

/// A name that says the others depend on the folder, or that more of them load after startup. A
/// function's: the programs `direnv` and `mise` do nothing until their hook is in the shell.
fn names_come_and_go(word: &str) -> bool {
    const PARTS: [&str; 9] = [
        "autoenv",
        "chruby_auto",
        "nvmrc",
        "autoswitch",
        "zsh-defer",
        "zinit",
        "devbox_",
        "_direnv",
        "_mise",
    ];
    word == "chpwd"
        || word.starts_with("chpwd_")
        || word.ends_with("_hook")
        || PARTS.iter().any(|part| word.contains(part))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A real login zsh over a home of its own, or `None` where there is no zsh.
    fn asked(files: &[(&str, &str)]) -> Option<(tempfile::TempDir, &'static Names)> {
        let zsh = binaries::which("zsh")?;
        let home = tempfile::tempdir().unwrap();
        for (file, text) in files {
            std::fs::write(home.path().join(file), text).unwrap();
        }
        // The files are older than the question by more than a clock tick.
        std::thread::sleep(Duration::from_millis(20));
        let names = Names::ask(OsStr::new(&zsh), Some(home.path())).expect("zsh answers");
        Some((home, Box::leak(Box::new(names))))
    }

    fn missing_in(known: &'static Names, name: &str, cwd: &Path) -> bool {
        binaries::prime_login_search_path();
        proven_missing(known, name, cwd.to_path_buf(), |_| true)
    }

    #[test]
    fn a_name_the_login_shell_knows_by_any_means_is_not_missing() {
        let Some((home, known)) = asked(&[
            (".zprofile", "hash hashed971=/bin/echo\n"),
            (
                ".zshrc",
                "echo noise\nalias print=false\n[[ -o login ]] && alias tea971=echo\n\
                 alias -s abc971=echo\nalias -g G971='| grep'\nmkcd971() { :; }\n",
            ),
        ]) else {
            return;
        };
        for name in [
            "hashed971",
            "tea971",
            "foo.abc971",
            "G971",
            "mkcd971",
            "cd",
            "while",
            "ls",
        ] {
            assert!(known.knows(name), "{name}");
            assert!(!missing_in(known, name, home.path()), "{name}");
        }
        assert!(!known.knows("noise"));
    }

    #[test]
    fn a_name_nothing_has_is_missing_until_something_has_it() {
        let Some((home, known)) = asked(&[(".zshrc", "path+=($HOME/bin)\n")]) else {
            return;
        };
        // This machine's own `/etc` startup files can define a hook; then nothing is ever missing.
        if known.may_have_missed_some() {
            return;
        }
        assert!(missing_in(known, "claer971", home.path()));

        // A folder of that name, which `AUTO_CD` would enter.
        std::fs::create_dir(home.path().join("claer971")).unwrap();
        assert!(!missing_in(known, "claer971", home.path()));

        // Installed after the shell was asked, in a folder only its own PATH has.
        use std::os::unix::fs::PermissionsExt;
        let bin = home.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        std::fs::write(bin.join("late971"), "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(bin.join("late971"), std::fs::Permissions::from_mode(0o755))
            .unwrap();
        assert!(!missing_in(known, "late971", home.path()));

        // A folder the window may not ask about is not looked in and says nothing.
        assert!(!proven_missing(
            known,
            "other971",
            home.path().to_path_buf(),
            |_| false
        ));

        // A startup file saved since: a new pane reads it and this answer has not.
        std::fs::write(home.path().join(".zshrc"), "alias other971=ls\n").unwrap();
        assert!(!missing_in(known, "other971", home.path()));
    }

    #[test]
    fn names_that_depend_on_the_folder_or_a_relative_path_leave_it_open() {
        for rc in [
            "_direnv_hook() { :; }\n",
            "zsh-defer() { :; }\n",
            "path=(node_modules/.bin $path)\n",
        ] {
            let Some((home, known)) = asked(&[(".zshrc", rc)]) else {
                return;
            };
            assert!(!missing_in(known, "claer971", home.path()), "{rc}");
        }
    }

    #[test]
    fn a_shell_that_does_not_answer_whole_says_nothing() {
        let Some(zsh) = binaries::which("zsh") else {
            return;
        };
        let home = tempfile::tempdir().unwrap();
        std::fs::write(home.path().join(".zshrc"), "exit 0\n").unwrap();
        assert!(Names::ask(OsStr::new(&zsh), Some(home.path())).is_none());
        assert!(Names::ask(OsStr::new("/nonexistent/zsh"), None).is_none());
    }

    #[test]
    fn only_a_plain_name_in_a_zsh_is_looked_up() {
        for name in [
            "", "./x", "/bin/x", "~x", "$x", "-x", "a b", "a*", "..", "a/b",
        ] {
            assert!(!plain(name), "{name}");
        }
        assert!(plain("python3.12") && plain("g++") && plain("_x-y"));
        assert!(!missing(
            "claer971".into(),
            "bash",
            PathBuf::from("/"),
            |_| true
        ));
    }
}
