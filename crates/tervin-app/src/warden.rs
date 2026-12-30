//! Warden, the owner's QA platform, read only by running its CLI (spec 019).
//!
//! Warden stays a separate program and its SQLite store is never opened here: the store has
//! no schema version and the test key's derivation is Warden's (owner, 2026-11-14). What this
//! module holds is what can be checked without Warden answering anything (whether a key is in
//! Warden's form, where the CLI is looked for, the probe the Settings row draws) and the reading
//! of its two answers, `coverage` and `gate`. Neither is worked out here: a word of Tervin's own is
//! only ever the reason there is no answer.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tervin_core::binaries;
use tervin_core::{RunId, Timestamp};
use tervin_work::traceability::{self, TestAnswer};
use tervin_work::{GateResult, ProjectGate};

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

const NO_NODE: &str = "Tervin could not find `node` to run the Warden CLI.";

fn moved(now: &str, shown: &str) -> String {
    format!("Not checked: the CLI is now {now}, not the {shown} that was shown.")
}

/// `node`, by the one lookup every launch uses. It can start the login shell, so it is called
/// only for a run that was asked for.
pub fn node() -> Option<PathBuf> {
    // Absolute, because the CLI runs in the project: a relative entry of PATH would be looked up there.
    std::path::absolute(binaries::locate("node").path()?).ok()
}

/// The Settings row. Never says connected: Tervin observed a file, and at most a version line.
#[derive(Debug, Clone, Serialize)]
pub struct Probe {
    pub cli: String,
    pub found: bool,
    pub store: String,
    /// Whether a file is at `store`. It is not opened.
    pub store_found: bool,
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
        store_found: store_path(project_root).is_file(),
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
        row.note = Some(moved(&row.cli, shown));
        return row;
    }
    let Some(node) = node() else {
        row.note = Some(NO_NODE.to_string());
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

/// `coverage` reads a store of a few thousand results and `gate` a directory of reports. Both
/// answered in under two seconds here; a minute is a machine that is busy with the suites.
const ANSWER_LIMIT: Duration = Duration::from_secs(60);

/// A hundred requirements answer in about 60 KiB. An answer cut at this bound does not parse, and
/// is said to be unread.
const ANSWER_BYTES: u64 = 8 << 20;

/// The schema `coverage` answers in; another is not this reader's to guess at.
const COVERAGE_SCHEMA: &str = "warden.coverage/1";

/// Where a requirement is linked to its tests.
const REQUIREMENTS: &str = ".warden/requirements.yaml";

/// A Warden CLI that was found, with the `node` that runs it, about one project.
pub struct Warden {
    node: PathBuf,
    cli: PathBuf,
    root: PathBuf,
}

/// A test's newest result in the store, as `coverage` prints it.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct Latest {
    pub execution_id: String,
    pub started_at: Timestamp,
    pub status: String,
    pub error: Option<String>,
}

/// What the store holds on one key.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyCoverage {
    pub key: String,
    pub requirement_ids: Vec<String>,
    pub latest: Option<Latest>,
    pub quarantined: bool,
}

/// One requirement, with Warden's own coverage word.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct RequirementCoverage {
    pub id: String,
    pub title: String,
    pub status: String,
    pub linked_keys: Vec<String>,
    pub unlinked_keys: Vec<String>,
    pub latest: Option<RequirementRun>,
}

/// The newest execution that answers a requirement.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct RequirementRun {
    pub execution_id: String,
    pub started_at: Timestamp,
}

/// One test Warden calls flaky.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all(deserialize = "camelCase"))]
pub struct FlakyKey {
    pub key: String,
    pub quarantined: bool,
    pub quarantine_events: u32,
}

/// The whole store, for Usage.
#[derive(Debug, Clone, Serialize)]
pub struct Overview {
    pub store: String,
    pub requirements: Vec<RequirementCoverage>,
    pub flaky: Vec<FlakyKey>,
}

#[derive(Deserialize)]
struct CoverageAnswer {
    schema: String,
    keys: Option<Vec<KeyCoverage>>,
    requirements: Option<Vec<RequirementCoverage>>,
    flaky: Option<Vec<FlakyKey>>,
}

/// `evaluateGate`'s answer, as `gate --json` prints it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct GateDecision {
    pub decision: String,
    pub reason: String,
}

impl GateDecision {
    /// Whether a merge may go on. An empty report is no pass (spec 019 US2), and neither is a
    /// decision this does not know.
    pub fn lets_through(&self) -> bool {
        self.decision == "PASS" || (self.decision == "WARN" && self.reason != "no tests ran")
    }
}

#[derive(Deserialize)]
struct GateReport {
    gate: GateDecision,
}

impl Warden {
    /// The CLI of `project_root`, or why there is none to ask. `shown` is the path a person saw
    /// when they pressed: another one now is not what they asked for.
    pub fn found(
        env: Option<&OsStr>,
        project_root: &Path,
        shown: Option<&str>,
        node: impl FnOnce() -> Option<PathBuf>,
    ) -> Result<Self, String> {
        let cli = match resolve_cli(env, project_root) {
            Cli::Found(path) => path,
            Cli::Absent(path) => return Err(not_found(&path)),
        };
        let now = cli.display().to_string();
        if let Some(shown) = shown.filter(|shown| *shown != now) {
            return Err(moved(&now, shown));
        }
        Ok(Self {
            node: node().ok_or(NO_NODE)?,
            cli,
            root: project_root.to_path_buf(),
        })
    }

    /// Run one command of the CLI. Answers with its JSON, or why there is none, in the CLI's own
    /// words where it had any, and with whether it ended well.
    fn ask<T: serde::de::DeserializeOwned>(
        &self,
        name: &str,
        args: &[&OsStr],
    ) -> Result<(T, bool), String> {
        let mut command = std::process::Command::new(&self.node);
        command
            .arg(&self.cli)
            .arg(name)
            .args(args)
            .arg("--json")
            .current_dir(&self.root);
        let (status, stdout, stderr) =
            binaries::run_bounded_whole_within(&mut command, ANSWER_LIMIT, ANSWER_BYTES).map_err(
                |e| match e {
                    binaries::RunFailure::TimedOut => format!(
                        "`warden {name}` did not answer within {} seconds.",
                        ANSWER_LIMIT.as_secs()
                    ),
                    _ => format!("`warden {name}` could not be run."),
                },
            )?;
        // `gate` exits 1 on a BLOCK and answers all the same, so the answer is read first.
        let read = serde_json::from_slice(&stdout).map_err(|e| {
            let words = String::from_utf8_lossy(&stderr);
            let first = words.lines().map(str::trim).find(|line| !line.is_empty());
            match first.filter(|_| !status.success()) {
                Some(line) => format!("`warden {name}` failed: {line}"),
                None => format!("`warden {name}` gave an answer Tervin cannot read ({e})."),
            }
        })?;
        Ok((read, status.success()))
    }

    fn ask_store(&self, keys: &[String]) -> Result<(PathBuf, CoverageAnswer), String> {
        let store = store_path(&self.root);
        if !store.is_file() {
            return Err(format!(
                "There is no Warden store at {}; `node scripts/warden.mjs` builds one.",
                store.display()
            ));
        }
        // One word each, so a key that begins with a dash is still a key.
        let keys: Vec<String> = keys.iter().map(|key| format!("--key={key}")).collect();
        let mut args = vec![OsStr::new("--db"), store.as_os_str()];
        args.extend(keys.iter().map(OsStr::new));
        let (answer, ended_well): (CoverageAnswer, _) = self.ask("coverage", &args)?;
        if !ended_well {
            return Err(
                "`warden coverage` answered and then failed, so its answer is not used.".into(),
            );
        }
        if answer.schema != COVERAGE_SCHEMA {
            return Err(format!(
                "`warden coverage` answered in {}, and Tervin reads {COVERAGE_SCHEMA}.",
                answer.schema
            ));
        }
        Ok((store, answer))
    }

    /// What the store holds on each of `keys`, in Warden's words for the traceability panel. A key
    /// that is not in Warden's form is answered here and never sent.
    pub fn answers(&self, keys: &[String]) -> Result<Vec<TestAnswer>, String> {
        let (sent, malformed): (Vec<_>, Vec<_>) =
            keys.iter().cloned().partition(|key| key_form(key).is_ok());
        let mut out: Vec<TestAnswer> = malformed
            .into_iter()
            .map(|key| TestAnswer {
                key,
                word: traceability::NOT_TESTED.into(),
                execution_id: None,
                at: None,
                said: Some(KEY_FORM.into()),
            })
            .collect();
        if !sent.is_empty() {
            let (_, answer) = self.ask_store(&sent)?;
            let rows = answer
                .keys
                .ok_or("`warden coverage` answered without the keys it was asked about.")?;
            if let Some(key) = sent
                .iter()
                .find(|key| !rows.iter().any(|row| row.key == **key))
            {
                return Err(format!("`warden coverage` answered without {key}."));
            }
            out.extend(rows.into_iter().map(answered));
        }
        Ok(out)
    }

    /// Every requirement in the store and every flaky test. `shown` is the store a person saw when
    /// they pressed, because two projects can share one CLI.
    pub fn overview(&self, shown: &str) -> Result<Overview, String> {
        let now = store_path(&self.root).display().to_string();
        if now != shown {
            return Err(format!(
                "Not asked: the open project's store is now {now}, not the {shown} that was shown."
            ));
        }
        let (store, answer) = self.ask_store(&[])?;
        let missing = "`warden coverage` answered without its requirements.";
        Ok(Overview {
            store: store.display().to_string(),
            requirements: answer.requirements.ok_or(missing)?,
            flaky: answer.flaky.ok_or(missing)?,
        })
    }

    /// Warden's gate over a directory of CTRF reports, under the policy of the project's own
    /// `warden.config.ts`.
    pub fn gate(&self, reports: &Path) -> Result<GateDecision, String> {
        let args = [
            OsStr::new("--reports"),
            reports.as_os_str(),
            OsStr::new("--cwd"),
            self.root.as_os_str(),
        ];
        let (GateReport { gate }, ended_well) = self.ask("gate", &args)?;
        if !ended_well && gate.lets_through() {
            return Err(format!(
                "`warden gate` answered {} and then failed, so its answer is not used.",
                gate.decision
            ));
        }
        Ok(gate)
    }
}

/// One key's word (plan.md, Words). Only a `PASS` is passing, and a failure is not softened by a
/// quarantine or a missing link.
fn answered(row: KeyCoverage) -> TestAnswer {
    let KeyCoverage {
        key,
        requirement_ids,
        latest,
        quarantined,
    } = row;
    let ended = latest.as_ref().map(|latest| match latest.status.as_str() {
        "PASS" => "passed",
        "FAIL" => "failed",
        "SKIP" => "was skipped",
        "FLAKY" => "passed only when it was run again",
        _ => "did not finish",
    });
    let status = latest.as_ref().map(|latest| latest.status.as_str());
    let (word, said) = match (status, ended) {
        (Some("FAIL"), _) => {
            let error = latest.as_ref().and_then(|latest| latest.error.as_deref());
            let first = error.and_then(|error| error.lines().find(|line| !line.trim().is_empty()));
            (
                traceability::FAILED,
                Some(format!("{key}: {}", first.map_or("failed", str::trim))),
            )
        }
        (_, ended) if requirement_ids.is_empty() => (
            traceability::UNLINKED,
            Some(format!(
                "no requirement in `{REQUIREMENTS}` names {key}, which {}",
                ended.unwrap_or("no execution in the store holds")
            )),
        ),
        (Some(_), Some(ended)) if quarantined || status == Some("FLAKY") => (
            traceability::QUARANTINED,
            Some(match quarantined {
                true => format!("Warden holds {key} in quarantine; it last {ended}"),
                false => format!("{key} {ended}"),
            }),
        ),
        (Some("PASS"), _) => (traceability::OBSERVED_PASSING, None),
        (_, Some(ended)) => (traceability::NOT_TESTED, Some(format!("{key} {ended}"))),
        (_, None) => (
            traceability::NOT_TESTED,
            Some(format!("no execution in the store holds {key}")),
        ),
    };
    TestAnswer {
        key,
        word: word.into(),
        at: latest.as_ref().map(|latest| latest.started_at),
        execution_id: latest.map(|latest| latest.execution_id),
        said,
    }
}

/// Why a row that waits for Warden's answer has none, from two looks at the disk. The store first:
/// with none there is nothing a CLI could answer, and the panel names a missing CLI itself.
pub fn unasked(env: Option<&OsStr>, project_root: &Path) -> String {
    if !store_path(project_root).is_file() {
        return traceability::NO_STORE.into();
    }
    match resolve_cli(env, project_root) {
        Cli::Absent(path) => not_found(&path),
        Cli::Found(_) => "Warden has not been asked".into(),
    }
}

/// The Run in the checkout `root` whose `run.json` names `execution`, which a row's link opens. An
/// execution's id is made from the commit and the time, so another checkout can hold the same one.
///
/// shortcut: looked for among the newest 200 Runs, and only the newest pipeline run of a checkout
/// still has its summary; an older execution has no link.
pub fn pipeline_run(store: &block_engine::Store, root: &Path, execution: &str) -> Option<RunId> {
    let root = root.canonicalize().ok()?;
    let runs = store.list_runs(None, None, 200, None).ok()?;
    runs.into_iter().find_map(|sealed| {
        let block = store.get_block(sealed.run.block_id.as_ref()?).ok()??;
        if Path::new(&block.cwd).canonicalize().ok()? != root {
            return None;
        }
        let summary = pipeline_trace(&block)?.run?;
        (summary.execution_id.as_deref() == Some(execution)).then_some(sealed.run.id)
    })
}

/// The merge queue's last check: the pipeline on the commit that would land, then Warden's gate
/// over what it converted (spec 019 US2).
pub struct QueueStep {
    env: Option<std::ffi::OsString>,
    project: PathBuf,
    /// This step's own artifacts, cleared before it runs.
    dir: PathBuf,
}

/// What a check answers with: its result, a line, and the rest.
pub type Checked = (GateResult, String, String);

impl QueueStep {
    /// Both suites in turn, in a worktree that may have nothing built yet. A project's own check
    /// has thirty minutes for one of them.
    pub const LIMIT: Duration = Duration::from_secs(2 * 60 * 60);

    /// The step for a project that has the pipeline. The project's own checkout is what says so,
    /// because a branch that could drop its own gate would not be held by it.
    pub fn of(env: Option<&OsStr>, project: &Path, dir: PathBuf) -> Option<Self> {
        let has = |file: &str| project.join(file).is_file();
        (has("scripts/warden.mjs") && has(REQUIREMENTS)).then(|| Self {
            env: env.map(OsStr::to_os_string),
            project: project.to_path_buf(),
            dir,
        })
    }

    /// The line Tervin Rules read and `/bin/sh` runs in the worktree. It writes to the store in the
    /// step's own directory, which [`Self::run`] makes from the project's.
    pub fn check(&self) -> ProjectGate {
        let cli = resolve_cli(self.env.as_deref(), &self.project);
        let words = [
            "node".into(),
            "scripts/warden.mjs".into(),
            "--suite".into(),
            "vitest,cargo,convert,ingest".into(),
            "--warden".into(),
            cli.path().display().to_string(),
            "--artifacts-dir".into(),
            self.dir.display().to_string(),
            "--e2e-reports".into(),
            self.dir.join("no-e2e").display().to_string(),
        ];
        ProjectGate {
            name: "warden".into(),
            command: words
                .map(|word| block_engine::sidecar_file::quote(&word))
                .join(" "),
        }
    }

    /// Run the step with `check`, which runs the line in `worktree` as any project check is run, or
    /// say why it was not. An absent CLI stops here, before two suites run for nothing.
    pub fn run(&self, worktree: &Path, check: impl FnOnce() -> Option<Checked>) -> Option<Checked> {
        let unverified = |said: String| Some((GateResult::Unverified, said, String::new()));
        let warden = match Warden::found(self.env.as_deref(), &self.project, None, node) {
            Ok(warden) => warden,
            Err(why) => return unverified(format!("Not run. {why}")),
        };
        // An answer an earlier step left must not be read as this one's.
        match std::fs::remove_dir_all(&self.dir) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return unverified(format!(
                    "Not run. {} could not be cleared: {e}",
                    self.dir.display()
                ))
            }
            _ => {}
        }
        // The script tests the checkout it is really in, so a link would test another one.
        let script = worktree.join("scripts/warden.mjs").canonicalize();
        let own = worktree
            .canonicalize()
            .map(|at| at.join("scripts/warden.mjs"));
        if let (Ok(script), Ok(own)) = (script, own) {
            if script != own {
                let at = script.display();
                return unverified(format!("Not run. scripts/warden.mjs is a link to {at}."));
            }
        }
        if let Err(e) = self.copy_store() {
            return unverified(format!(
                "Not run. The Warden store could not be copied: {e}"
            ));
        }
        let (result, said, output) = check()?;
        if result == GateResult::Unverified {
            return Some((result, said, output));
        }
        let (result, said, facts) = self.judge(&warden, result == GateResult::Pass, &said);
        if result == GateResult::Pass {
            // The logs of two suites, which nobody opens for a pass.
            let _ = std::fs::remove_dir_all(&self.dir);
            return Some((result, said, facts));
        }
        Some((
            result,
            said,
            format!("{facts}\n\n{output}").trim().to_string(),
        ))
    }

    /// A copy of the project's store, for a key that only the desktop lane reports is answered there
    /// and nowhere in a queued merge. A copy, because ingest also writes the branch's requirements
    /// and failures, and a branch that does not merge must not change what the project's store says.
    fn copy_store(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.dir)?;
        // The store is in WAL mode, so what was last written can still be in the file beside it.
        for end in ["", "-wal"] {
            let name = format!("warden.sqlite{end}");
            match std::fs::copy(
                store_path(&self.project).with_file_name(&name),
                self.dir.join(&name),
            ) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
        Ok(())
    }

    /// What the pipeline's summary and Warden's gate say. `green` is whether the script exited with
    /// success, and `ended` is how it did.
    fn judge(&self, warden: &Warden, green: bool, ended: &str) -> Checked {
        use std::os::unix::fs::OpenOptionsExt as _;
        let summary = std::fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(self.dir.join("run.json"))
            .ok()
            .and_then(bounded)
            .and_then(|bytes| serde_json::from_slice::<Summary>(&bytes).ok())
            .filter(|summary| summary.schema == SUMMARY_SCHEMA);
        let Some(summary) = summary else {
            let said = format!("The pipeline left no summary Tervin can read ({ended})");
            return (GateResult::Unverified, said, String::new());
        };
        // Two rows are the cargo suite's: what it links against, then the suite.
        let exit = |suite: &str| {
            let row = summary.steps.iter().rfind(|step| step.name == suite);
            row.and_then(|row| row.exit)
        };
        let both = exit("vitest") == Some(0) && exit("cargo") == Some(0);
        let exits = ["vitest", "cargo"].map(|suite| match exit(suite) {
            Some(exit) => format!("{suite}: exit {exit}"),
            None => format!("{suite}: no exit was observed"),
        });
        let facts: Vec<String> = summary.execution_id.iter().cloned().chain(exits).collect();
        let facts = facts.join(". ");
        let why = |suite: bool| {
            let of = |name: &str| ["vitest", "cargo"].contains(&name) == suite;
            let whys = summary.failures.iter().filter(|failure| of(&failure.name));
            whys.map(|failure| failure.why.as_str())
                .collect::<Vec<_>>()
                .join("; ")
        };
        let broken = why(false);
        if !broken.is_empty() {
            let said = format!("Warden's gate was not asked: {broken}");
            return (GateResult::Unverified, said, facts);
        }
        if summary.execution_id.is_none() {
            let said = "Warden's gate was not asked: `warden ingest` named no execution";
            return (GateResult::Unverified, said.into(), facts);
        }
        let gate = match warden.gate(&self.dir.join("ctrf")) {
            Ok(gate) => gate,
            Err(why) => return (GateResult::Unverified, why, facts),
        };
        let said = format!("{}: {}", gate.decision, gate.reason);
        if !gate.lets_through() {
            return (GateResult::Fail, said, facts);
        }
        // Vitest's report leaves out an error outside a test, so Warden can pass a suite that
        // exited with a failure. The exits decide and not the summary's own list of failures.
        match why(true) {
            _ if green && both => (GateResult::Pass, said, facts),
            red if red.is_empty() => {
                let said = format!("{said}. The pipeline did not pass: {ended}");
                (GateResult::Fail, said, facts)
            }
            red => (GateResult::Fail, format!("{said}. {red}"), facts),
        }
    }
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
    /// What `warden ingest` said it wrote.
    pub execution_id: Option<String>,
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
    execution_id: Option<String>,
    #[serde(default)]
    failures: Vec<SummaryFailure>,
    steps: Vec<SummaryStep>,
}

/// A step that did not do its part, and the sentence the run ended on about it.
#[derive(serde::Deserialize)]
struct SummaryFailure {
    name: String,
    why: String,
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
    bounded(at(&held, c"run.json", 0)?.into())
}

/// A summary's bytes, from a regular file no larger than [`SUMMARY_BYTES`].
fn bounded(file: std::fs::File) -> Option<Vec<u8>> {
    use std::io::Read as _;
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
        execution_id: summary.execution_id,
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
