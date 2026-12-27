//! The right spelling of a command that was mistyped (#973).
//!
//! Worked out here, from the names on this machine: the programs in the directories a shell
//! searches, the person's own aliases and functions, and the list git prints itself. Nothing is
//! run and nothing is sent. The answer is one whole command line, to be filled at a prompt and
//! read there, or none: where two names cannot be told apart by how close they are, by letters in
//! the wrong order, by which has been run or by the first letter, this module does not choose.

use std::collections::BTreeSet;
use std::path::PathBuf;

use crate::ShellAliases;

/// What a shell exits with when it found no command by that name.
pub const NOT_FOUND: i32 = 127;

/// What git exits with after naming the commands closest to one it does not have.
const GIT_UNKNOWN: i32 = 1;

/// The most edits between a git command as typed and the one git names for it. git ranks by
/// more than edits and can name something much longer; past three it is a guess about intent.
const GIT_EDITS: usize = 3;

/// Commands a shell answers itself and macOS keeps no program for, so no search finds them.
const BUILTINS: &[&str] = &[
    "exit", "export", "history", "popd", "pushd", "source", "unset",
];

/// The names a mistyped word is held against.
pub struct Names<'a> {
    /// Where programs are looked for: `tervin_core::binaries::search_dirs`.
    pub dirs: &'a [PathBuf],
    pub aliases: &'a ShellAliases,
    /// The first words of commands that worked, which settle between names as close as each other.
    pub used: &'a BTreeSet<String>,
}

/// `command` with one word put right, or `None` where nothing is close, or two things are.
///
/// `output` is what the command printed. It is anybody's text, so all it can do is name a git
/// command close to the one that was typed.
pub fn correct(command: &str, exit_code: i32, output: &str, names: &Names<'_>) -> Option<String> {
    // Several lines, or a key: `writeToPane` would refuse it anyway.
    if command.chars().any(char::is_control) {
        return None;
    }
    let command = command.trim_end();
    let first = words(command).next()?;
    let (word, right) = match exit_code {
        NOT_FOUND => (first, program(first.1, names)?),
        GIT_UNKNOWN if is_git(first.1, names.aliases) => git(command, output)?,
        _ => return None,
    };
    let (at, typed) = word;
    Some(format!(
        "{}{right}{}",
        &command[..at],
        &command[at + typed.len()..]
    ))
}

/// The words of a line and where each begins, split on blanks alone. Quoting is not read: a word
/// that turns out not to be a plain name is not corrected.
fn words(line: &str) -> impl Iterator<Item = (usize, &str)> {
    line.split(' ')
        .scan(0, |at, word| {
            let start = *at;
            *at += word.len() + 1;
            Some((start, word))
        })
        .filter(|(_, word)| !word.is_empty())
}

/// A name with nothing in it a shell reads as anything else.
fn plain(name: &str) -> bool {
    !name.starts_with('-')
        && !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
}

/// The program, alias, function or builtin `typed` was meant to be.
fn program(typed: &str, names: &Names<'_>) -> Option<String> {
    if !plain(typed) {
        return None;
    }
    // One edit up to seven letters, two from eight: with a few thousand names on a PATH, two
    // edits from a short word reach something whatever was meant.
    let edits = if typed.len() < 8 { 1 } else { 2 };
    let close = |name: &str| {
        plain(name)
            && match distance(typed, name) {
                0 => true,
                // Changing one of two letters makes any other two-letter command.
                _ if typed.len() < 3 => swapped(typed, name),
                n => n <= edits,
            }
    };
    let mut found = tervin_core::binaries::programs_named(names.dirs, close);
    let known = names.aliases.aliases.keys().chain(
        // A leading underscore is zsh's mark for a completion function, not a command.
        names
            .aliases
            .functions
            .iter()
            .filter(|f| !f.starts_with('_')),
    );
    found.extend(
        known
            .map(String::as_str)
            .chain(BUILTINS.iter().copied())
            .filter(|name| close(name))
            .map(String::from),
    );
    // It exists, so whatever was not found was something the command itself asked for.
    if found.contains(typed) {
        return None;
    }
    closest(typed, found, names.used)
}

fn is_git(word: &str, aliases: &ShellAliases) -> bool {
    word == "git" || aliases.aliases.get(word).is_some_and(|to| to == "git")
}

/// The subcommand typed, and the one git named for it.
///
/// shortcut: git's English words only, so a translated git offers nothing; read its message
/// catalogue when somebody runs one.
fn git<'a>(command: &'a str, output: &str) -> Option<((usize, &'a str), String)> {
    let mut rest = words(command).skip(1);
    let typed = loop {
        let word = rest.next()?;
        match word.1 {
            // git's own options that take the next word as their value.
            "-C" | "-c" => {
                rest.next()?;
            }
            option if option.starts_with('-') => {}
            _ => break word,
        }
    };
    // A blank git was not given as a separator moves every word after it, so the word found here
    // could be part of an option's value.
    if command[..typed.0].contains(['\\', '\'', '"', '$', '`']) {
        return None;
    }
    if !plain(typed.1) || !output.contains(&format!("git: '{}' is not a git command", typed.1)) {
        return None;
    }
    let named: BTreeSet<String> = output
        .lines()
        .skip_while(|line| {
            !line.starts_with("The most similar command") && !line.starts_with("Did you mean")
        })
        .skip(1)
        .take_while(|line| line.starts_with('\t'))
        .map(str::trim)
        .filter(|name| plain(name) && *name != typed.1 && distance(typed.1, name) <= GIT_EDITS)
        .map(String::from)
        .collect();
    Some((typed, closest(typed.1, named, &BTreeSet::new())?))
}

/// The one name nearest to what was typed, or `None` where two are as near.
fn closest(typed: &str, names: BTreeSet<String>, used: &BTreeSet<String>) -> Option<String> {
    let mut ranked: Vec<_> = names
        .into_iter()
        .map(|name| {
            let rank = (
                distance(typed, &name),
                // Two keys pressed in the wrong order is the commonest slip there is.
                !swapped(typed, &name),
                !used.contains(&name),
                name.chars().next() != typed.chars().next(),
            );
            (rank, name)
        })
        .collect();
    ranked.sort();
    match ranked.as_slice() {
        [(best, _), (next, _), ..] if best == next => None,
        _ => ranked.into_iter().next().map(|(_, name)| name),
    }
}

/// Whether the two are the same letters in another order.
fn swapped(a: &str, b: &str) -> bool {
    let sorted = |s: &str| {
        let mut letters: Vec<char> = s.chars().collect();
        letters.sort_unstable();
        letters
    };
    sorted(a) == sorted(b)
}

/// Edits between two words, a pair of neighbours in the wrong order counting as one.
fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut rows = vec![vec![0; b.len() + 1]; a.len() + 1];
    for i in 0..=a.len() {
        for j in 0..=b.len() {
            rows[i][j] = if i == 0 || j == 0 {
                i + j
            } else {
                let changed = usize::from(a[i - 1] != b[j - 1]);
                let mut best = (rows[i - 1][j] + 1)
                    .min(rows[i][j - 1] + 1)
                    .min(rows[i - 1][j - 1] + changed);
                if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                    best = best.min(rows[i - 2][j - 2] + 1);
                }
                best
            };
        }
    }
    rows[a.len()][b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    /// A PATH directory of real executable files with these names.
    fn programs(names: &[&str]) -> tempfile::TempDir {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().expect("a directory");
        for name in names {
            let path = dir.path().join(name);
            std::fs::write(&path, "#!/bin/sh\n").expect("a program");
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
                .expect("its mode");
        }
        dir
    }

    fn on_path(
        command: &str,
        programs_: &[&str],
        aliases: &ShellAliases,
        used: &[&str],
    ) -> Option<String> {
        let dir = programs(programs_);
        let used = used.iter().map(|u| u.to_string()).collect();
        let names = Names {
            dirs: &[dir.path().to_path_buf()],
            aliases,
            used: &used,
        };
        correct(command, NOT_FOUND, "", &names)
    }

    fn found(command: &str, programs: &[&str]) -> Option<String> {
        on_path(command, programs, &ShellAliases::default(), &[])
    }

    #[test]
    fn a_mistyped_program_is_put_right_and_the_rest_of_the_line_is_kept() {
        assert_eq!(
            found("gti status --short", &["git", "gtr"]).as_deref(),
            Some("git status --short")
        );
        assert_eq!(
            found("  dokcer ps", &["docker"]).as_deref(),
            Some("  docker ps")
        );
        assert_eq!(found("exprot A=1", &[]).as_deref(), Some("export A=1"));
    }

    #[test]
    fn an_alias_is_a_name_like_any_other() {
        let mut aliases = ShellAliases::default();
        aliases.aliases.insert("deploy".into(), "make ship".into());
        assert_eq!(
            on_path("delpoy now", &[], &aliases, &[]).as_deref(),
            Some("deploy now")
        );
    }

    #[test]
    fn nothing_is_said_when_nothing_is_close_or_two_names_are_as_close() {
        assert_eq!(found("frobnicate", &["git", "ls"]), None);
        assert_eq!(found("cat2", &["cat1", "cat3"]), None);
        // A two-letter word is one change from every other one.
        assert_eq!(found("rg x", &["rm"]), None);
        assert_eq!(found("sl", &["ls"]).as_deref(), Some("ls"));
    }

    #[test]
    fn of_two_names_as_close_the_one_that_has_been_run_is_offered() {
        let none = ShellAliases::default();
        assert_eq!(
            on_path("cat2 x", &["cat1", "cat3"], &none, &["cat3"]).as_deref(),
            Some("cat3 x")
        );
    }

    #[test]
    fn a_program_that_exists_and_exits_127_is_not_a_typo() {
        assert_eq!(found("npm run biuld", &["npm", "npx"]), None);
        assert_eq!(found("./deploy.sh", &["deploy.sh"]), None);
    }

    #[test]
    fn a_file_that_cannot_run_is_not_offered() {
        let dir = tempfile::tempdir().expect("a directory");
        std::fs::write(dir.path().join("git"), "").expect("a file");
        let names = Names {
            dirs: &[dir.path().to_path_buf()],
            aliases: &ShellAliases::default(),
            used: &BTreeSet::new(),
        };
        assert_eq!(correct("gti", NOT_FOUND, "", &names), None);
    }

    fn after_git(command: &str, output: &str) -> Option<String> {
        let names = Names {
            dirs: &[],
            aliases: &ShellAliases::default(),
            used: &BTreeSet::new(),
        };
        correct(command, GIT_UNKNOWN, output, &names)
    }

    #[test]
    fn the_command_a_real_git_names_is_put_in_the_line() {
        let Ok(ran) = Command::new("git")
            .args(["comit", "-m", "comit"])
            .env("LC_ALL", "C")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .current_dir(std::env::temp_dir())
            .output()
        else {
            return; // No git here.
        };
        let said = String::from_utf8_lossy(&ran.stderr);
        assert_eq!(ran.status.code(), Some(GIT_UNKNOWN), "{said}");
        assert_eq!(
            after_git("git -C comit comit -m comit", &said).as_deref(),
            Some("git -C comit commit -m comit"),
            "{said}"
        );
    }

    #[test]
    fn output_can_name_nothing_but_a_plain_command_close_to_the_one_typed() {
        let said = |named: &str| {
            format!("git: 'comit' is not a git command. See 'git --help'.\n\nThe most similar command is\n\t{named}\n")
        };
        assert_eq!(
            after_git("git comit", &said("commit")).as_deref(),
            Some("git commit")
        );
        for named in [
            "commit; reboot",
            "$(reboot)",
            "--exec",
            "push-everything",
            "comm\u{1b}it",
        ] {
            assert_eq!(after_git("git comit", &said(named)), None, "{named}");
        }
        // About another word than the one typed, or from a command that is not git.
        assert_eq!(after_git("git statsu", &said("commit")), None);
        assert_eq!(after_git("./git comit", &said("commit")), None);
    }

    #[test]
    fn a_word_inside_a_quoted_option_is_not_taken_for_the_subcommand() {
        let said = "git: 'comit' is not a git command. See 'git --help'.\n\nThe most similar command is\n\tcommit\n";
        assert_eq!(
            after_git("git -c user.name=Jo\\ comit comit -m x", said),
            None
        );
        assert_eq!(after_git("git -c 'user.name=Jo comit' comit", said), None);
        assert_eq!(
            after_git("git --no-pager comit -m 'a  b'", said).as_deref(),
            Some("git --no-pager commit -m 'a  b'")
        );
    }

    #[test]
    fn a_line_break_or_a_key_in_the_command_ends_it() {
        assert_eq!(found("gti status\nrm x", &["git"]), None);
        assert_eq!(found("gti \u{0f}", &["git"]), None);
    }
}
