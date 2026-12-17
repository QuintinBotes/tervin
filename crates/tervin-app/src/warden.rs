//! Warden, the owner's QA platform, read only by running its CLI (spec 019).
//!
//! Warden stays a separate program and its SQLite store is never opened here: the store has
//! no schema version and the test key's derivation is Warden's (owner, 2026-11-14). What this
//! module holds is what can be checked without Warden answering anything: whether a key is in
//! Warden's form, where the CLI is looked for, and the probe the Settings row draws.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tervin_core::binaries;

/// The sentence a key with no file or suite answers, rather than a hash of a bare name that
/// Warden would never find.
pub const KEY_FORM: &str = "key has no file or suite; write `<filePath>::<name>`";

/// A `--version` answers before node has finished starting anything else; ten seconds covers
/// a cold node start on a loaded machine and still frees the Settings row if the file hangs.
const VERSION_LIMIT: Duration = Duration::from_secs(10);

/// More than any version line, and small enough that a file printing forever costs nothing.
const VERSION_BYTES: u64 = 4096;

/// Whether `key` is in Warden's own form, `<filePath>::<name>` or `<suite>::<name>`
/// (`.warden/requirements.yaml`). Checked, never derived or hashed: the identity is Warden's.
pub fn key_form(key: &str) -> Result<(), &'static str> {
    match key.split_once("::") {
        Some((scope, name)) if !scope.trim().is_empty() && !name.trim().is_empty() => Ok(()),
        _ => Err(KEY_FORM),
    }
}

/// Where the Warden CLI is, by `scripts/warden.mjs`'s rule less its `--warden` flag, which the
/// host has no caller for: `$WARDEN_CLI` when set, else the sibling checkout's built bin.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Cli {
    Found(PathBuf),
    /// The one path looked at. A set `$WARDEN_CLI` naming nothing is not passed over for the
    /// sibling, because the script does not pass it over either.
    Absent(PathBuf),
}

impl Cli {
    pub fn path(&self) -> &Path {
        match self {
            Cli::Found(path) | Cli::Absent(path) => path,
        }
    }
}

pub fn resolve_cli(env: Option<&OsStr>, project_root: &Path) -> Cli {
    let path = match env.filter(|value| !value.is_empty()) {
        Some(value) => project_root.join(value),
        None => project_root
            .parent()
            .unwrap_or(project_root)
            .join("warden/packages/cli/dist/bin/warden.js"),
    };
    if path.is_file() {
        Cli::Found(path)
    } else {
        Cli::Absent(path)
    }
}

/// What a missing CLI answers, in the build instruction `scripts/warden.mjs` gives.
pub fn not_found(path: &Path) -> String {
    format!(
        "Warden CLI not found at {}; build it there with `pnpm -w build` or set WARDEN_CLI",
        path.display()
    )
}

/// The pipeline's default store, `artifacts/warden/warden.sqlite` (`warden.config.ts`).
pub fn store_path(project_root: &Path) -> PathBuf {
    project_root.join("artifacts/warden/warden.sqlite")
}

/// The Settings row. Never says connected: Tervin observed a file, and at most a version line.
#[derive(Debug, Clone, Serialize)]
pub struct Probe {
    pub cli: String,
    pub found: bool,
    pub store: String,
    /// What `node <cli> --version` printed, when it was asked and answered.
    pub version: Option<String>,
    /// Why there is no version: the build sentence, or what the run did instead.
    pub note: Option<String>,
}

/// The row for `project_root`. `check` runs `node <cli> --version` and nothing else; without
/// it no process starts, because the file is outside the project and runs as the person.
pub fn probe(env: Option<&OsStr>, project_root: &Path, node: Option<&Path>, check: bool) -> Probe {
    let cli = resolve_cli(env, project_root);
    let mut row = Probe {
        cli: cli.path().display().to_string(),
        found: matches!(cli, Cli::Found(_)),
        store: store_path(project_root).display().to_string(),
        version: None,
        note: None,
    };
    let Cli::Found(path) = cli else {
        row.note = Some(not_found(cli.path()));
        return row;
    };
    if !check {
        return row;
    }
    let Some(node) = node else {
        row.note = Some("Tervin could not find `node` to run the Warden CLI.".to_string());
        return row;
    };
    let mut command = std::process::Command::new(node);
    command.arg(&path).arg("--version");
    match binaries::run_bounded(&mut command, VERSION_LIMIT, VERSION_BYTES) {
        Ok((status, stdout)) if status.success() => {
            let text = String::from_utf8_lossy(&stdout);
            match text.lines().map(str::trim).find(|line| !line.is_empty()) {
                Some(line) => row.version = Some(line.to_string()),
                None => row.note = Some("`--version` printed nothing.".to_string()),
            }
        }
        Ok((status, _)) => {
            row.note = Some(format!(
                "`node {} --version` exited {status}.",
                path.display()
            ))
        }
        Err(binaries::RunFailure::TimedOut) => {
            row.note = Some(format!(
                "`node {} --version` did not answer within {} seconds.",
                path.display(),
                VERSION_LIMIT.as_secs()
            ))
        }
        Err(_) => {
            row.note = Some(format!(
                "`node {} --version` could not be read.",
                path.display()
            ))
        }
    }
    row
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_with_a_path_or_suite_and_a_name_is_in_wardens_form() {
        assert_eq!(key_form("ui/src/design/chrome.test.ts::a gradient"), Ok(()));
        assert_eq!(
            key_form("block-engine::parse::a_cargo_line_is_read"),
            Ok(())
        );
    }

    #[test]
    fn a_key_without_a_separator_is_refused_with_the_sentence_naming_the_form() {
        for key in ["a_bare_name", "::a name", "ui/src/a.test.ts::", "  ::  "] {
            assert_eq!(key_form(key), Err(KEY_FORM), "{key}");
        }
        assert!(KEY_FORM.contains("<filePath>::<name>"));
    }

    #[test]
    fn the_cli_is_found_by_environment_then_sibling_checkout_in_the_scripts_order() {
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        let sibling = dir.path().join("warden/packages/cli/dist/bin/warden.js");
        let named = dir.path().join("elsewhere/warden.js");
        std::fs::create_dir_all(&project).expect("project");
        for file in [&sibling, &named] {
            std::fs::create_dir_all(file.parent().expect("parent")).expect("dir");
            std::fs::write(file, "").expect("cli");
        }

        assert_eq!(
            resolve_cli(Some(named.as_os_str()), &project),
            Cli::Found(named.clone())
        );
        assert_eq!(resolve_cli(None, &project), Cli::Found(sibling.clone()));
        // An empty variable is unset, as node's `??` would not treat it but a shell export of
        // nothing means: a path of "" is the project itself, never a CLI.
        assert_eq!(
            resolve_cli(Some(OsStr::new("")), &project),
            Cli::Found(sibling.clone())
        );
        // Set and naming nothing: the sibling is not tried, as the script does not try it.
        let missing = dir.path().join("no/warden.js");
        assert_eq!(
            resolve_cli(Some(missing.as_os_str()), &project),
            Cli::Absent(missing)
        );
    }

    #[test]
    fn an_absent_cli_answers_the_path_looked_at_and_the_build_sentence() {
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        std::fs::create_dir_all(&project).expect("project");
        let looked_at = dir.path().join("warden/packages/cli/dist/bin/warden.js");

        assert_eq!(resolve_cli(None, &project), Cli::Absent(looked_at.clone()));
        let sentence = not_found(&looked_at);
        assert!(sentence.contains(&looked_at.display().to_string()));
        assert!(sentence.contains("pnpm -w build"));
        assert!(sentence.contains("WARDEN_CLI"));
    }

    /// A CLI that appends its arguments to `argv.log` beside it and prints a version.
    fn fake_cli(dir: &Path) -> PathBuf {
        let cli = dir.join("warden/packages/cli/dist/bin/warden.js");
        std::fs::create_dir_all(cli.parent().expect("parent")).expect("dir");
        std::fs::write(
            &cli,
            "require('fs').appendFileSync(__dirname + '/argv.log', \
             JSON.stringify(process.argv.slice(2)) + '\\n');\nconsole.log('0.4.2');\n",
        )
        .expect("cli");
        cli
    }

    #[test]
    fn the_probe_runs_only_version_and_names_the_cli_path_and_the_store_path() {
        let Some(node) = binaries::locate("node").path().map(Path::to_path_buf) else {
            eprintln!("node is not on PATH; the probe cannot be run");
            return;
        };
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        std::fs::create_dir_all(&project).expect("project");
        let cli = fake_cli(dir.path());
        let log = cli.with_file_name("argv.log");

        let quiet = probe(None, &project, Some(&node), false);
        assert!(!log.exists(), "a probe without check started the CLI");
        assert_eq!(quiet.version, None);

        let row = probe(None, &project, Some(&node), true);
        assert_eq!(row.cli, cli.display().to_string());
        assert_eq!(
            row.store,
            project
                .join("artifacts/warden/warden.sqlite")
                .display()
                .to_string()
        );
        assert_eq!(row.version.as_deref(), Some("0.4.2"));
        assert_eq!(
            std::fs::read_to_string(&log).expect("argv"),
            "[\"--version\"]\n"
        );
    }

    #[test]
    fn with_no_cli_the_answer_is_not_found_with_the_build_sentence() {
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        std::fs::create_dir_all(&project).expect("project");

        let row = probe(None, &project, Some(Path::new("/bin/false")), true);
        assert!(!row.found);
        assert_eq!(row.version, None);
        let note = row.note.expect("a note");
        assert!(note.contains("pnpm -w build"), "{note}");
        assert!(note.contains(&row.cli), "{note}");
    }

    #[test]
    fn the_probe_never_answers_connected() {
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        std::fs::create_dir_all(&project).expect("project");
        let absent = probe(None, &project, None, true);
        fake_cli(dir.path());
        let found = probe(None, &project, binaries::locate("node").path(), true);
        for row in [absent, found] {
            let text = serde_json::to_string(&row).expect("json").to_lowercase();
            assert!(!text.contains("connected"), "{text}");
        }
    }
}
