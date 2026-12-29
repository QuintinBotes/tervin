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

/// A `--version` answers before node has finished starting anything else; five seconds covers
/// a cold node start on a loaded machine. `run_bounded` may wait as long again for a pipe a
/// descendant still holds, so the press is answered within ten.
const VERSION_LIMIT: Duration = Duration::from_secs(5);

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
    let path = match env {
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

/// The row for `project_root`. With `shown`, the CLI path the row showed when it was pressed,
/// it runs `node <cli> --version` and nothing else, and only when that is still the path this
/// resolves to: a press is about the file the person saw. Without it no process starts, not even
/// the lookup of `node`, because the file is outside the project and runs as the person.
pub fn probe(
    env: Option<&OsStr>,
    project_root: &Path,
    node: impl FnOnce() -> Option<PathBuf>,
    shown: Option<&str>,
) -> Probe {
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
    let Some(shown) = shown else {
        return row;
    };
    if shown != row.cli {
        row.note = Some(format!(
            "Not checked: the CLI is now {}, not the {shown} that was shown.",
            row.cli
        ));
        return row;
    }
    let Some(node) = node() else {
        row.note = Some("Tervin could not find `node` to run the Warden CLI.".to_string());
        return row;
    };
    let mut command = std::process::Command::new(node);
    command.arg(&path).arg("--version");
    let asked = format!("`node {} --version`", path.display());
    row.note = Some(
        match binaries::run_bounded(&mut command, VERSION_LIMIT, VERSION_BYTES) {
            Ok((status, stdout)) if status.success() => {
                // Validated, not trusted: a banner or a sentence printed on a zero exit is not
                // a version, and the pill draws only what is one.
                match crate::toolchain::version_in(&String::from_utf8_lossy(&stdout)) {
                    Some(version) => {
                        row.version = Some(version);
                        return row;
                    }
                    None => format!("{asked} printed no version."),
                }
            }
            Ok((status, _)) => format!("{asked} exited {status}."),
            Err(binaries::RunFailure::TimedOut) => format!(
                "{asked} did not answer within {} seconds.",
                VERSION_LIMIT.as_secs()
            ),
            Err(_) => format!("{asked} could not be read."),
        },
    );
    row
}

/// A pipeline Block's trace: where `run.json` was looked for, and what it said when joined.
#[derive(Debug, Clone, Serialize)]
pub struct PipelineTrace {
    pub looked_at: String,
    pub run: Option<PipelineRun>,
}

/// What `scripts/warden.mjs` wrote, as it wrote it (FR-001). Drawn as the script's.
#[derive(Debug, Clone, Serialize)]
pub struct PipelineRun {
    pub endpoint_sentence: Option<String>,
    pub steps: Vec<TraceStepRow>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TraceStepRow {
    pub name: String,
    pub argv: Option<Vec<String>>,
    pub exit: Option<i32>,
    pub last_line: String,
    pub duration_ms: Option<i64>,
    pub refused_because: Option<String>,
}

/// The command that runs the pipeline from a checkout's root, as CLAUDE.md and `--help` write it.
const PIPELINE: [&str; 2] = ["scripts/warden.mjs", "./scripts/warden.mjs"];

/// The summary's schema; another is not this reader's to guess at.
const SUMMARY_SCHEMA: &str = "tervin.warden-run/1";

/// A summary holds one row per process the script spawned, about a dozen for a full run, each
/// well under 2 KiB with its argv; a mebibyte is hundreds of times that and still cheap to read.
const SUMMARY_BYTES: u64 = 1 << 20;

#[derive(serde::Deserialize)]
struct Summary {
    schema: String,
    started: tervin_core::Timestamp,
    ended: tervin_core::Timestamp,
    endpoint_sentence: Option<String>,
    steps: Vec<SummaryStep>,
}

#[derive(serde::Deserialize)]
struct SummaryStep {
    name: String,
    argv: Option<Vec<String>>,
    exit: Option<i32>,
    #[serde(default)]
    last_line: String,
    started: tervin_core::Timestamp,
    ended: Option<tervin_core::Timestamp>,
    refused_because: Option<String>,
}

/// The pipeline's steps for a Block whose command is `node scripts/warden.mjs ...`, from the
/// `run.json` under the default artifacts directory of the directory it ran in (FR-002): a
/// relative script path resolves against the Block's `cwd`, and the script puts its artifacts
/// beside itself. `None` for any other Block.
///
/// shortcut: a script named by any other path (`node /abs/scripts/warden.mjs`, a package
/// script) is not recognised; upgrade when someone runs it that way.
///
/// Only the default directory: a command passing `--artifacts-dir` wrote its summary elsewhere,
/// and parsing a command line to follow it would be reading wherever a line pointed.
pub fn pipeline_trace(block: &block_engine::model::Block) -> Option<PipelineTrace> {
    if !tervin_core::events::split_as_asked(&block.command)
        .1
        .is_empty()
    {
        return None;
    }
    let mut words = block.command.split_whitespace();
    let node = words.next()?;
    if Path::new(node).file_name()? != "node" || !PIPELINE.contains(&words.next()?) {
        return None;
    }
    let root = Path::new(&block.cwd);
    if !root.is_absolute() {
        return None;
    }
    let file = root.join("artifacts/warden/run.json");
    let elsewhere =
        words.any(|word| word == "--artifacts-dir" || word.starts_with("--artifacts-dir="));
    let run = if elsewhere {
        None
    } else {
        read_summary(root, block)
    };
    Some(PipelineTrace {
        looked_at: file.display().to_string(),
        run,
    })
}

/// `<root>/artifacts/warden/run.json`, each step opened relative to the directory held before
/// it and none of them through a link, the file not waited on if a pipe took its place, and
/// read to [`SUMMARY_BYTES`]. A name swapped after a check moves a name, not what is held.
fn summary_bytes(root: &Path) -> Option<Vec<u8>> {
    use std::io::Read as _;
    use std::os::fd::{AsRawFd as _, FromRawFd as _, OwnedFd};
    use std::os::unix::fs::OpenOptionsExt as _;
    let mut held = OwnedFd::from(
        std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY)
            .open(root)
            .ok()?,
    );
    let at = |dir: &OwnedFd, name: &std::ffi::CStr, flags: libc::c_int| {
        // SAFETY: `dir` is open and `name` is NUL-terminated and outlives the call.
        let fd = unsafe {
            libc::openat(
                dir.as_raw_fd(),
                name.as_ptr(),
                libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC | flags,
            )
        };
        // SAFETY: `openat` returned a descriptor that nothing else owns.
        (fd >= 0).then(|| unsafe { OwnedFd::from_raw_fd(fd) })
    };
    for name in [c"artifacts", c"warden"] {
        held = at(&held, name, libc::O_DIRECTORY)?;
    }
    let file = std::fs::File::from(at(&held, c"run.json", 0)?);
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(SUMMARY_BYTES + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64 <= SUMMARY_BYTES).then_some(bytes)
}

fn read_summary(root: &Path, block: &block_engine::model::Block) -> Option<PipelineRun> {
    let bytes = summary_bytes(root)?;
    let summary: Summary = serde_json::from_slice(&bytes).ok()?;
    // Two pipeline Blocks in one checkout write one file, each at its end, so the file is the run
    // that ended last. A run that started and ended inside this Block's span is this Block's
    // unless another started and ended inside it too and wrote after it did.
    // shortcut: that nested case is not told apart; a per-Block id the script could record would.
    let ended = block.ended_at?;
    if summary.schema != SUMMARY_SCHEMA
        || summary.started < block.started_at
        || summary.ended > ended
        || summary.ended < summary.started
    {
        return None;
    }
    Some(PipelineRun {
        endpoint_sentence: summary.endpoint_sentence,
        steps: summary
            .steps
            .into_iter()
            .map(|step| TraceStepRow {
                duration_ms: step
                    .ended
                    .map(|ended| (ended - step.started).as_millis() as i64),
                name: step.name,
                argv: step.argv,
                exit: step.exit,
                last_line: step.last_line,
                refused_because: step.refused_because,
            })
            .collect(),
    })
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
        // Set and empty names nothing, as node's `??` keeps "" and the script then refuses it;
        // the sibling is not tried.
        assert!(matches!(
            resolve_cli(Some(OsStr::new("")), &project),
            Cli::Absent(_)
        ));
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

    /// A CLI that appends its arguments to `argv.log` beside it and prints `out`.
    fn fake_cli(dir: &Path, out: &str) -> PathBuf {
        let cli = dir.join("warden/packages/cli/dist/bin/warden.js");
        std::fs::create_dir_all(cli.parent().expect("parent")).expect("dir");
        std::fs::write(
            &cli,
            format!(
                "require('fs').appendFileSync(__dirname + '/argv.log', \
                 JSON.stringify(process.argv.slice(2)) + '\\n');\nprocess.stdout.write({out:?});\n"
            ),
        )
        .expect("cli");
        cli
    }

    fn node() -> Option<PathBuf> {
        binaries::locate("node").path().map(Path::to_path_buf)
    }

    #[test]
    fn the_probe_runs_only_version_and_names_the_cli_path_and_the_store_path() {
        if node().is_none() {
            eprintln!("node is not on PATH; the probe cannot be run");
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let project = dir.path().join("tervin");
        std::fs::create_dir_all(&project).expect("project");
        let cli = fake_cli(dir.path(), "0.4.2\n");
        let log = cli.with_file_name("argv.log");
        let shown = cli.display().to_string();

        let mut looked = false;
        let quiet = probe(
            None,
            &project,
            || {
                looked = true;
                node()
            },
            None,
        );
        assert!(!looked, "a probe without a press looked for node");
        assert!(!log.exists(), "a probe without a press started the CLI");
        assert_eq!(quiet.version, None);

        // A press about a path the row no longer resolves to runs nothing.
        let stale = probe(None, &project, node, Some("/elsewhere/warden.js"));
        assert!(!log.exists(), "a stale press started the CLI");
        assert!(stale.note.expect("a note").contains("/elsewhere/warden.js"));

        let row = probe(None, &project, node, Some(&shown));
        assert_eq!(row.cli, shown);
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

        let row = probe(None, &project, || Some("/bin/false".into()), Some("x"));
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
        let absent = probe(None, &project, node, Some("x"));
        // Review finding 7: a zero exit printing a word is not a version.
        let cli = fake_cli(dir.path(), "Connected\n0.4.2\n");
        let found = probe(None, &project, node, Some(&cli.display().to_string()));
        if node().is_some() {
            assert_eq!(found.version, None);
        }
        for row in [absent, found] {
            let text = serde_json::to_string(&row).expect("json").to_lowercase();
            assert!(!text.contains("connected"), "{text}");
        }
    }
}
