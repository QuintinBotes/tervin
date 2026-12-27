//! `.tervin/sidecars.toml`: programs a repository asks Tervin to keep running (spec 041).
//!
//! ```toml
//! [[sidecar]]
//! name = "indexer"
//! command = "bin/index"
//! args = ["--watch"]
//! cwd = "tools"           # inside the project; the project root when left out
//! restart = "on_failure"  # or "never", the default
//! ```
//!
//! This module reads the file's text and returns values. It starts nothing, and
//! `no_route_here_writes_or_runs_anything` in `workspace_dir.rs` scans it to keep that true:
//! the process is `tervin-app`'s `sidecar.rs`, after consent to these bytes, the external
//! control switch and Tervin Rules.
//!
//! A file whose rows Tervin cannot all use is unusable whole, never read in part. A sidecar is
//! a process started in the person's name, and a listing that dropped the row it could not read
//! would ask for consent to a file it did not describe.

use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

/// The most sidecars one file may declare: each is a process and a row in Settings, and more
/// than one screen of them is not a set anybody reviews line by line.
pub const MAX_SIDECARS: usize = 16;

/// The longest name: it is drawn before every contribution and in every audit row.
pub const MAX_NAME_CHARS: usize = 64;

/// What to do when a sidecar exits.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Restart {
    /// An exit is the end of it.
    #[default]
    Never,
    /// Started again after a failure, with the backoff `sidecar.rs` holds.
    OnFailure,
}

/// One `[[sidecar]]` row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Sidecar {
    pub name: String,
    /// The program: a name looked up on the PATH Tervin resolves, or a path, which is read
    /// against `cwd`.
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Relative to the project root, and inside it. `None` is the project root.
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub restart: Restart,
}

impl Sidecar {
    /// The command line as the person is shown it and Tervin Rules read it: every argument
    /// single-quoted where it needs to be, so what is drawn is what runs.
    pub fn command_line(&self) -> String {
        std::iter::once(&self.command)
            .chain(&self.args)
            .map(|word| quote(word))
            .collect::<Vec<_>>()
            .join(" ")
    }
}

/// One word as a shell reads it back: single-quoted where it needs to be.
pub fn quote(word: &str) -> String {
    let plain = !word.is_empty()
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_./=:,+@%".contains(c));
    if plain {
        word.to_string()
    } else {
        format!("'{}'", word.replace('\'', r"'\''"))
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    sidecar: Vec<Sidecar>,
}

/// Read `text` as `sidecars.toml`, or say in one sentence why none of it can be used.
pub fn parse(text: &str) -> Result<Vec<Sidecar>, String> {
    let file: File = toml::from_str(text).map_err(|e| e.to_string())?;
    if file.sidecar.len() > MAX_SIDECARS {
        return Err(format!(
            "declares {} sidecars. Tervin reads at most {MAX_SIDECARS} from one file, so none \
             of them were loaded",
            file.sidecar.len()
        ));
    }
    for (i, row) in file.sidecar.iter().enumerate() {
        let ordinal = i + 1;
        let named = |field: &str, value: &str| -> Result<(), String> {
            if value.trim().is_empty() {
                return Err(format!("sidecar {ordinal} has no {field}"));
            }
            // A bidi override in a name or a program turns around what the consent sheet shows.
            if value.chars().any(|c| c.is_control() || is_bidi(c)) {
                return Err(format!(
                    "sidecar {ordinal}'s {field} carries a control or direction character"
                ));
            }
            Ok(())
        };
        named("name", &row.name)?;
        named("command", &row.command)?;
        if row.name.chars().count() > MAX_NAME_CHARS || row.name.trim() != row.name {
            return Err(format!(
                "sidecar {ordinal}'s name is longer than {MAX_NAME_CHARS} characters or starts or \
                 ends with a space"
            ));
        }
        for arg in &row.args {
            if arg.chars().any(|c| c.is_control() || is_bidi(c)) {
                return Err(format!(
                    "sidecar {ordinal} ({}) has an argument carrying a control or direction \
                     character",
                    row.name
                ));
            }
        }
        if let Some(cwd) = &row.cwd {
            // Lexical here, since this module touches no file; `sidecar.rs` resolves links and
            // checks again before anything starts.
            let inside = !cwd.chars().any(|c| c.is_control() || is_bidi(c))
                && Path::new(cwd)
                    .components()
                    .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
            if !inside {
                return Err(format!(
                    "sidecar {ordinal} ({})'s cwd {cwd:?} is not inside the project",
                    row.name
                ));
            }
        }
        if let Some(first) = file.sidecar[..i].iter().position(|r| r.name == row.name) {
            return Err(format!(
                "sidecar {} and sidecar {ordinal} are both named {:?}, so neither can be told \
                 apart in a row or an audit line, and none of them were loaded",
                first + 1,
                row.name
            ));
        }
    }
    Ok(file.sidecar)
}

/// The characters that reorder text as it is drawn.
pub(crate) fn is_bidi(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sidecar_row_parses_name_command_args_cwd_and_restart() {
        let rows = parse(
            r#"
[[sidecar]]
name = "indexer"
command = "bin/index"
args = ["--watch", "two words"]
cwd = "tools"
restart = "on_failure"

[[sidecar]]
name = "plain"
command = "watcher"
"#,
        )
        .expect("a valid file");
        assert_eq!(
            rows[0],
            Sidecar {
                name: "indexer".into(),
                command: "bin/index".into(),
                args: vec!["--watch".into(), "two words".into()],
                cwd: Some("tools".into()),
                restart: Restart::OnFailure,
            }
        );
        assert_eq!(rows[0].command_line(), "bin/index --watch 'two words'");
        assert_eq!(rows[1].restart, Restart::Never);
        assert_eq!(rows[1].cwd, None);
    }

    #[test]
    fn a_cwd_outside_the_project_is_a_problem_naming_the_row() {
        for cwd in ["/etc", "../elsewhere", "tools/../../up"] {
            let text = format!(
                "[[sidecar]]\nname = \"ok\"\ncommand = \"a\"\n\n[[sidecar]]\nname = \"away\"\ncommand = \"b\"\ncwd = \"{cwd}\"\n"
            );
            let why = parse(&text).expect_err("a cwd outside the project");
            assert!(why.contains("away"), "{why}");
            assert!(why.contains("inside the project"), "{why}");
        }
    }

    #[test]
    fn two_sidecars_with_one_name_make_the_file_unusable_and_name_both() {
        let why = parse(
            "[[sidecar]]\nname = \"twin\"\ncommand = \"a\"\n\n[[sidecar]]\nname = \"other\"\ncommand = \"b\"\n\n[[sidecar]]\nname = \"twin\"\ncommand = \"c\"\n",
        )
        .expect_err("a repeated name");
        assert!(why.contains("twin"), "{why}");
        assert!(
            why.contains("sidecar 1") && why.contains("sidecar 3"),
            "{why}"
        );
    }

    #[test]
    fn an_unknown_restart_value_is_a_problem_naming_it() {
        let why = parse("[[sidecar]]\nname = \"a\"\ncommand = \"a\"\nrestart = \"always\"\n")
            .expect_err("an unknown restart");
        assert!(why.contains("always"), "{why}");
    }

    #[test]
    fn a_name_or_command_that_is_empty_or_carries_a_control_character_is_refused() {
        // TOML escapes, so the file carries the character and not a parse error.
        for (name, command) in [
            (r#""""#, r#""a""#),
            (r#""a""#, r#"" ""#),
            (r#""a\u202Eb""#, r#""a""#),
            (r#""a""#, r#""x\ny""#),
        ] {
            let text = format!("[[sidecar]]\nname = {name}\ncommand = {command}\n");
            let why = parse(&text).expect_err("refused");
            assert!(!why.contains("TOML parse error"), "{why}");
        }
    }
}
