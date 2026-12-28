//! Orbit, read from outside (spec 018).
//!
//! Orbit stays a separate process. This module reads what its CLI prints, as JSON and NDJSON,
//! and imports none of its code (Constitution V): a field Orbit adds later is ignored, and a
//! line this build cannot read is kept as it was printed rather than dropped.
//!
//! **Everything here is Orbit's report.** A timeline entry, a criterion's status and a verify
//! verdict are what Orbit says happened; Tervin held none of the actions behind them, so no
//! string here may call one gated or observed (FR-009).

use block_engine::run::Outcome;
use serde::{Deserialize, Serialize};

/// The seventeen `TimelineCategory` words of `src/observability/timeline.ts:15-32`.
pub const CATEGORIES: [&str; 17] = [
    "state",
    "route",
    "attempt",
    "worker",
    "candidate",
    "check",
    "verdict",
    "review",
    "question",
    "delivery",
    "policy",
    "cost",
    "budget",
    "recovery",
    "error",
    "decision",
    "event",
];

/// The first line of `orbit run --foreground --json` (`run.ts:117`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Started {
    pub run_id: String,
    pub mode: String,
}

/// The one object `orbit run --detach --json` prints (`run.ts:105`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Detached {
    pub run_id: String,
    pub state: String,
    pub mode: String,
    pub detached: bool,
    pub service_running: bool,
}

/// One `TimelineEntry` (`timeline.ts:34-52`), every field kept.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TimelineEntry {
    pub key: String,
    pub at: i64,
    pub time: String,
    pub event: String,
    /// Orbit's word, as written, whether or not this build knows it.
    pub category: String,
    pub kind: String,
    pub text: String,
    pub event_id: Option<i64>,
    pub data: serde_json::Value,
}

/// One line of a followed timeline.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum TimelineLine {
    Entry(TimelineEntry),
    /// A line that is not an entry, kept as printed.
    Raw(String),
}

/// One option of a question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuestionOption {
    pub label: String,
    pub description: String,
    pub consequences: String,
}

/// `{ option, reason }` on a stored question.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Recommendation {
    pub option: String,
    pub reason: String,
}

/// `{ exists, option, reason }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SafeDefault {
    pub exists: bool,
    pub option: Option<String>,
    pub reason: String,
}

/// A question Orbit holds (`src/inquisition/store.ts:42-61`), camelCase as Orbit prints it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionRecord {
    pub id: String,
    pub run_id: String,
    pub mode: String,
    pub question: String,
    pub evidence: Vec<String>,
    pub options: Vec<QuestionOption>,
    pub changes: Vec<String>,
    pub recommendation: Option<Recommendation>,
    pub safe_default: Option<SafeDefault>,
    pub material: bool,
    pub affected: Vec<String>,
    pub unblocked: Vec<String>,
    pub status: String,
    pub answer: Option<String>,
    pub answered_by: Option<String>,
    pub answered_at: Option<i64>,
    pub created_at: i64,
}

/// A question as the inquisitor answers it (`src/contract/model-outputs.ts:202-213`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InquisitorQuestion {
    pub question: String,
    pub changes: Vec<String>,
    pub evidence: Vec<String>,
    pub options: Vec<QuestionOption>,
    pub recommendation: String,
    pub recommendation_reason: String,
    pub safe_default: SafeDefault,
    pub material: bool,
    pub affected_work: Vec<String>,
    pub unblocked_work: Vec<String>,
}

/// What a Grill Thread's last message holds: the questions, and everything else as it was.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GrillReply {
    pub questions: Vec<InquisitorQuestion>,
    /// Each key other than `questions` as `(key, value)`, or the whole message as one row
    /// under the key `""` when it was not a JSON object with a readable `questions`.
    pub raw: Vec<(String, serde_json::Value)>,
}

/// One criterion of `orbit.final/1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReportCriterion {
    pub id: String,
    pub statement: String,
    pub mandatory: bool,
    pub status: String,
    #[serde(default)]
    pub artifacts: Vec<String>,
}

/// `evidence` of `orbit.final/1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReportEvidence {
    pub report_id: String,
    pub verdict: String,
    pub tree_hash: String,
    pub candidate_revision: String,
}

/// One review of `orbit.final/1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReportReview {
    pub id: String,
    pub provider: String,
    pub model: Option<String>,
    pub verdict: String,
    pub tree_hash: String,
    pub findings: u32,
}

/// `revision` of `orbit.final/1`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReportRevision {
    pub base: Option<String>,
    pub candidate: Option<String>,
    pub tree: Option<String>,
    pub branch: Option<String>,
    #[serde(default)]
    pub candidate_ref: Option<String>,
    /// The pull request a delivery opened. Whether there is one is all that is read of it.
    #[serde(default)]
    pub pull_request: Option<serde_json::Value>,
}

/// The parts of `orbit report --json` (`src/controller/report.ts:69-136`) Tervin draws.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FinalReport {
    pub schema: String,
    pub run_id: String,
    pub outcome: String,
    pub mode: String,
    #[serde(default)]
    pub criteria: Vec<ReportCriterion>,
    pub evidence: Option<ReportEvidence>,
    #[serde(default)]
    pub reviews: Vec<ReportReview>,
    pub revision: ReportRevision,
}

impl FinalReport {
    /// `base..candidate`, the range Changes reads when Orbit delivered no branch.
    pub fn range(&self) -> Option<String> {
        if self.revision.branch.is_some() {
            return None;
        }
        match (&self.revision.base, &self.revision.candidate) {
            (Some(base), Some(candidate)) => Some(format!("{base}..{candidate}")),
            _ => None,
        }
    }

    /// "K of M mandatory criteria supported", or "no evidence record" when there is none. The
    /// words are `CriterionStatus`'s (`src/evidence/types.ts`); any other is named as it came.
    pub fn evidence_sentence(&self) -> String {
        if self.evidence.is_none() {
            return "no evidence record".into();
        }
        let (mut supported, mut all) = (0, 0);
        let mut unknown = std::collections::BTreeSet::new();
        for criterion in self.criteria.iter().filter(|c| c.mandatory) {
            all += 1;
            match criterion.status.as_str() {
                "supported" => supported += 1,
                "unsupported" | "unverified" | "blocked" => {}
                other => {
                    unknown.insert(format!("{other:?}"));
                }
            }
        }
        let mut said = format!("{supported} of {all} mandatory criteria supported");
        if !unknown.is_empty() {
            let names: Vec<String> = unknown.into_iter().collect();
            said.push_str(", with statuses Tervin does not know: ");
            said.push_str(&names.join(", "));
        }
        said
    }
}

/// One criterion of `orbit verify --json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifyCriterion {
    pub id: String,
    pub status: String,
    pub mandatory: Option<bool>,
    pub statement: Option<String>,
    #[serde(default)]
    pub artifacts: Vec<String>,
}

/// `orbit verify --json` (`src/cli/commands/verify.ts:138-151`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifyReply {
    pub run_id: String,
    pub tree_hash: String,
    pub verdict: String,
    #[serde(default)]
    pub criteria: Vec<VerifyCriterion>,
    #[serde(default)]
    pub fail_reasons: Vec<String>,
    #[serde(default)]
    pub incomplete_reasons: Vec<String>,
    #[serde(default)]
    pub unverified: Vec<String>,
}

/// What `orbit verify` exited with (`exit.ts:31-34`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerifyVerdict {
    Pass,
    Fail,
    Incomplete,
    /// Any other exit: verify did not reach a verdict.
    NoVerdict,
}

/// One check of `orbit doctor --json` (`doctor.ts:63-81`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DoctorCheck {
    pub id: String,
    pub area: String,
    /// `pass`, `warn` or `fail`.
    pub status: String,
    pub summary: String,
    pub missing: Option<String>,
    pub fix: Option<String>,
}

/// `orbit doctor --json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DoctorReply {
    pub ok: bool,
    pub checks: Vec<DoctorCheck>,
}

impl DoctorReply {
    /// The checks whose status is `fail`, in Orbit's order.
    pub fn failing(&self) -> Vec<&DoctorCheck> {
        self.checks.iter().filter(|c| c.status == "fail").collect()
    }
}

/// The one word a card's pill says for an Orbit run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Pill {
    Running,
    WaitingOnYou,
    Paused,
    Failed,
}

impl Pill {
    pub fn word(self) -> &'static str {
        match self {
            Self::Running => "Running",
            Self::WaitingOnYou => "Waiting on you",
            Self::Paused => "Paused",
            Self::Failed => "Failed",
        }
    }
}

/// Orbit's ids are "safe in paths and branch names" (`src/core/ids.ts`); one that is not is
/// refused rather than joined to a directory.
pub fn is_run_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && !id.starts_with('.')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// The first line of a foreground run, when it is the `started` line and its id is one Tervin
/// can put in a path.
pub fn parse_started(line: &str) -> Option<Started> {
    #[derive(Deserialize)]
    struct Line {
        #[serde(rename = "type")]
        kind: String,
        run_id: String,
        mode: String,
    }
    let line: Line = serde_json::from_str(line.trim()).ok()?;
    (line.kind == "started" && is_run_id(&line.run_id)).then_some(Started {
        run_id: line.run_id,
        mode: line.mode,
    })
}

/// The object a detached run prints.
pub fn parse_detached(text: &str) -> Option<Detached> {
    serde_json::from_str::<Detached>(text.trim())
        .ok()
        .filter(|d| is_run_id(&d.run_id))
}

/// One line of `orbit timeline --json`.
pub fn parse_timeline_line(line: &str) -> TimelineLine {
    match serde_json::from_str::<TimelineEntry>(line) {
        Ok(entry) => TimelineLine::Entry(entry),
        Err(_) => TimelineLine::Raw(line.to_string()),
    }
}

/// Whether `category` is one of the seventeen this build knows.
pub fn known_category(category: &str) -> bool {
    CATEGORIES.contains(&category)
}

/// `orbit questions <id> --json`.
pub fn parse_questions(text: &str) -> Result<Vec<QuestionRecord>, String> {
    serde_json::from_str(text)
        .map_err(|e| format!("orbit's questions were not in the shape Tervin reads: {e}"))
}

/// A Grill Thread's last message.
pub fn parse_grill_reply(text: &str) -> GrillReply {
    let (questions, raw) = parse_reply(text);
    GrillReply { questions, raw }
}

/// The `questions` of an agent's answer and its other keys, as [`GrillReply::raw`] holds them.
pub(crate) fn parse_reply<Q: serde::de::DeserializeOwned>(
    text: &str,
) -> (Vec<Q>, Vec<(String, serde_json::Value)>) {
    let whole = || {
        let text = serde_json::Value::String(text.to_string());
        (Vec::new(), vec![(String::new(), text)])
    };
    let Ok(serde_json::Value::Object(mut object)) = serde_json::from_str(text.trim()) else {
        return whole();
    };
    let Some(questions) = object
        .remove("questions")
        .and_then(|q| serde_json::from_value::<Vec<Q>>(q).ok())
    else {
        return whole();
    };
    // `serde_json::Map` is ordered by key, so the rows are too.
    (questions, object.into_iter().collect())
}

/// `orbit report --json`.
pub fn parse_report(text: &str) -> Result<FinalReport, String> {
    let report: FinalReport = serde_json::from_str(text)
        .map_err(|e| format!("orbit's report was not in the shape Tervin reads: {e}"))?;
    if report.schema != "orbit.final/1" {
        return Err(format!(
            "orbit's report is {}, and this build reads orbit.final/1.",
            report.schema
        ));
    }
    Ok(report)
}

/// `orbit verify --json`.
pub fn parse_verify(text: &str) -> Result<VerifyReply, String> {
    serde_json::from_str(text)
        .map_err(|e| format!("orbit verify's answer was not in the shape Tervin reads: {e}"))
}

/// `orbit doctor --json`.
pub fn parse_doctor(text: &str) -> Result<DoctorReply, String> {
    serde_json::from_str(text)
        .map_err(|e| format!("orbit doctor's answer was not in the shape Tervin reads: {e}"))
}

/// A `run` or `resume` child's exit as a Ledger outcome; `None` is an exit Tervin did not see.
pub fn outcome_for_exit(code: Option<i32>) -> Outcome {
    match code {
        Some(0) => Outcome::Ok,
        // BLOCKED, CANCELLED and PAUSED: the run stopped and can go on.
        Some(10 | 13 | 20) => Outcome::Interrupted,
        Some(_) => Outcome::Failed,
        None => Outcome::Unobserved,
    }
}

/// Exit 2 is USAGE: this `orbit` does not know what it was asked, which is a version question,
/// never a failed run.
pub fn usage_sentence(code: Option<i32>, version: &str) -> Option<String> {
    (code == Some(2)).then(|| {
        format!("orbit {version} answered exit 2 (usage): it does not know what Tervin asked. Tervin reads Orbit 0.3.2 and later.")
    })
}

/// `orbit verify`'s exit as its verdict.
pub fn verify_verdict(code: Option<i32>) -> VerifyVerdict {
    match code {
        Some(0) => VerifyVerdict::Pass,
        Some(14) => VerifyVerdict::Fail,
        Some(15) => VerifyVerdict::Incomplete,
        _ => VerifyVerdict::NoVerdict,
    }
}

/// The pill for an Orbit state word and the run's open question count.
pub fn pill(state: &str, open_questions: usize) -> Pill {
    match state {
        "BLOCKED" if open_questions > 0 => Pill::WaitingOnYou,
        "BLOCKED" | "CANCELLED" => Pill::Paused,
        "SUCCEEDED" => Pill::WaitingOnYou,
        "EXHAUSTED" | "IMPOSSIBLE" => Pill::Failed,
        // Every other word is a state the run is still moving through, a later one included.
        _ => Pill::Running,
    }
}

/// The SHA-256 of `.orbit/config.yaml`'s bytes, lower-case hex.
pub fn config_digest(bytes: &[u8]) -> String {
    use sha2::Digest as _;
    sha2::Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

// ----------------------------------------------------------------------- transport

use std::collections::{BTreeMap, HashMap};
use std::ffi::OsString;
use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc, LazyLock};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use block_engine::run::{Actor, Gate, Run};
use parking_lot::Mutex;
use tervin_core::requests::{asked, Feature, To};
use tervin_core::{binaries, paths, RunId, TaskId, Timestamp, Verdict};
use tervin_work::{MoveActor, PullRequestState, Task, TaskStatus};

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::work::{project_key, task_row};

// A report can include every criterion and artifact. As for gh, a larger answer needs
// another reader. For a stream the bound applies to each line, never to the whole run.
const MAX_ANSWER: u64 = 4 * 1024 * 1024;
// A local read should be brief. Verify can run the project's checks, so it gets the
// same half hour as a project check. Neither bound limits the work of a run.
const READ: Duration = Duration::from_secs(30);
const VERIFY: Duration = Duration::from_secs(30 * 60);
// A foreground run can take hours, but Orbit owes its identity in the first minute.
const START: Duration = Duration::from_secs(60);

#[derive(Clone, Debug)]
pub struct Orbit {
    program: PathBuf,
    search: OsString,
}

impl Orbit {
    pub fn find() -> Result<Self, String> {
        Self::of(&binaries::locate("orbit"))
    }

    pub fn of(located: &binaries::Located) -> Result<Self, String> {
        let program = located.path().filter(|p| p.is_absolute()).ok_or_else(|| {
            located
                .note("orbit")
                .unwrap_or_else(|| "The Orbit binary Tervin found has a relative path.".into())
        })?;
        // A script has to find node even in a window opened from the Dock.
        let dirs = binaries::search_dirs();
        Ok(Self {
            program: program.to_path_buf(),
            search: std::env::join_paths(dirs.iter().filter(|d| d.is_absolute()))
                .map_err(|e| e.to_string())?,
        })
    }

    fn command(&self, root: &Path, args: &[String]) -> Command {
        let mut command = Command::new(&self.program);
        command
            .args(args)
            .current_dir(root)
            .env("PATH", &self.search)
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        command
    }
}

/// Tervin Rules' answer to a command a person pressed for.
pub type Permit = Arc<dyn Fn(&str) -> CommandResult<Gate> + Send + Sync>;

#[derive(Clone)]
pub struct Host {
    pub orbit: Result<Orbit, String>,
    pub board: Arc<tervin_work::Store>,
    pub store: Arc<block_engine::Store>,
    pub root: PathBuf,
    pub dir: PathBuf,
    pub permit: Permit,
    pub changed: Arc<dyn Fn() + Send + Sync>,
}

struct Answer {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

fn problem(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("orbit", why)
}

fn no_pipes() -> CommandError {
    problem("Orbit started without its pipes.")
}

impl Answer {
    fn success(self, version: &str) -> CommandResult<String> {
        if let Some(why) = usage_sentence(self.code, version) {
            return Err(problem(why));
        }
        if self.code != Some(0) {
            return Err(problem(format!(
                "Orbit {}. {}",
                self.code.map_or_else(
                    || "stopped without an exit code".into(),
                    |code| format!("exited {code}")
                ),
                self.stderr.trim()
            )));
        }
        Ok(self.stdout)
    }
}

impl Host {
    fn binary(&self) -> CommandResult<&Orbit> {
        self.orbit
            .as_ref()
            .map_err(|why| CommandError::new("orbit_absent", why))
    }

    fn args(&self, words: &[&str], flags: &[&str]) -> Vec<String> {
        let root = self.root.display().to_string();
        words
            .iter()
            .copied()
            .chain(["--repo", &root])
            .chain(flags.iter().copied())
            .chain(["--json"])
            .map(String::from)
            .collect()
    }

    async fn off_thread<T: Send + 'static>(
        &self,
        f: impl FnOnce(&Host) -> CommandResult<T> + Send + 'static,
    ) -> CommandResult<T> {
        let host = self.clone();
        blocking(move || f(&host)).await
    }

    async fn ask(&self, args: &[String]) -> CommandResult<Answer> {
        self.ask_with(args, None).await
    }

    /// [`Host::ask`], with `stdin` written to the child and closed: how `orbit decide -` is
    /// given an answer, so it is never an argument any process listing shows.
    async fn ask_with(&self, args: &[String], stdin: Option<&str>) -> CommandResult<Answer> {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        async fn read(pipe: impl tokio::io::AsyncRead + Unpin) -> CommandResult<String> {
            let mut bytes = Vec::new();
            pipe.take(MAX_ANSWER + 1).read_to_end(&mut bytes).await?;
            if bytes.len() as u64 > MAX_ANSWER {
                return Err(problem("Orbit printed more than Tervin reads."));
            }
            Ok(String::from_utf8_lossy(&bytes).into_owned())
        }
        let limit = if args[0] == "verify" { VERIFY } else { READ };
        let mut command = self.binary()?.command(&self.root, args);
        if stdin.is_some() {
            command.stdin(Stdio::piped());
        }
        let mut child = tokio::process::Command::from(command)
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| problem(format!("Orbit could not start: {e}")))?;
        // The others read what Orbit keeps on this Mac.
        if matches!(args[0].as_str(), "verify" | "doctor" | "init") {
            asked(Feature::Orbit, "orbit", To::Unknown);
        }
        if let Some(text) = stdin {
            let mut pipe = child.stdin.take().ok_or_else(no_pipes)?;
            pipe.write_all(text.as_bytes()).await?;
            drop(pipe);
        }
        let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
            return Err(no_pipes());
        };
        let talk = async {
            let (stdout, stderr, status) = tokio::join!(read(stdout), read(stderr), child.wait());
            Ok(Answer {
                code: status?.code(),
                stdout: stdout?,
                stderr: stderr?,
            })
        };
        tokio::time::timeout(limit, talk)
            .await
            .map_err(|_| problem(format!("Orbit did not answer in {} s.", limit.as_secs())))?
    }

    async fn version(&self) -> CommandResult<String> {
        let answer = self.ask(&["--version".into()]).await?;
        let version = answer.stdout.trim().to_owned();
        answer.success(&version)?;
        Ok(version)
    }
}

#[derive(Debug, Default, Serialize)]
pub struct DoctorView {
    pub version: Option<String>,
    pub ok: Option<bool>,
    pub checks: Vec<DoctorCheck>,
    pub failing: Vec<DoctorCheck>,
    pub problem: Option<String>,
}

/// `orbit doctor`. It builds the providers `.orbit/config.yaml` names and asks each for
/// its capabilities, which runs commands the file can name (a cloned file included). So
/// where the file exists doctor runs only with the digest of the file the person was
/// shown on the sheet, as a launch does.
pub async fn doctor(host: &Host, shown: Option<&str>) -> DoctorView {
    let mut view = DoctorView::default();
    let root = host.root.clone();
    let shown = shown.map(str::to_owned);
    let consent = blocking(move || match config_bytes(&root) {
        Ok(bytes) if shown.as_deref() == Some(config_digest(&bytes).as_str()) => Ok(()),
        Ok(_) => Err(CommandError::new(
            "orbit_doctor_consent",
            "orbit doctor runs the providers .orbit/config.yaml names. Read the file on a \
             Task's Run with Orbit sheet, then check Orbit there.",
        )),
        Err(e) if e.code == "orbit_no_config" => Ok(()),
        Err(e) => Err(e),
    })
    .await;
    if let Err(e) = consent {
        view.problem = Some(e.message);
        return view;
    }
    let read = async {
        let version = host.version().await?;
        view.version = Some(version.clone());
        let answer = host.ask(&host.args(&["doctor"], &[])).await?;
        // Exit 1 is the doctor answering that a check needs attention.
        let text = if answer.code == Some(1) {
            answer.stdout
        } else {
            answer.success(&version)?
        };
        parse_doctor(&text).map_err(problem)
    };
    match read.await {
        Ok(reply) => {
            view.ok = Some(reply.ok);
            view.failing = reply.failing().into_iter().cloned().collect();
            view.checks = reply.checks;
        }
        Err(e) => view.problem = Some(e.message),
    }
    view
}

#[derive(Debug, Serialize)]
pub struct InitView {
    pub config: String,
    pub exclude: String,
    pub added: Vec<String>,
    pub warnings: Vec<String>,
}

pub async fn init(host: &Host) -> CommandResult<InitView> {
    #[derive(Deserialize)]
    struct File {
        path: String,
        #[serde(default)]
        added: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Reply {
        config: File,
        exclude: File,
        warnings: Vec<String>,
    }

    host.binary()?;
    let args = host.args(&["init"], &[]);
    let line = format!("orbit {}", args.join(" "));
    host.off_thread(move |h| (h.permit)(&line)).await?;
    let answer = host.ask(&args).await?;
    let version = if answer.code == Some(2) {
        host.version().await?
    } else {
        String::new()
    };
    let reply: Reply = serde_json::from_str(&answer.success(&version)?)?;
    Ok(InitView {
        config: reply.config.path,
        exclude: reply.exclude.path,
        added: reply.exclude.added,
        warnings: reply.warnings,
    })
}

// ------------------------------------------------------------------------- consent

#[derive(Debug, Serialize)]
pub struct SheetCheck {
    pub name: String,
    pub command: String,
    /// What Orbit runs to verify a criterion, where the check names one of its own.
    pub tests_command: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Sheet {
    pub goal: String,
    /// The whole `.orbit/config.yaml` the digest is of. Orbit reads more of it than the
    /// rows above draw (other providers, reviewers, executables), so the file itself is
    /// what the person consents to.
    pub config: String,
    pub spec_path: Option<String>,
    pub argv: Vec<String>,
    pub line: String,
    pub checks: Vec<SheetCheck>,
    pub install_command: Option<String>,
    pub codex_eligible: Option<bool>,
    pub codex: String,
    pub digest: String,
    pub detach_offered: bool,
    pub leaves: Vec<String>,
    pub mode: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Shown {
    pub mode: String,
    pub digest: String,
    pub detach: bool,
    pub line: String,
    /// The goal as the sheet showed it. A Task edited since, or another Task's sheet,
    /// is refused rather than sent.
    pub goal: String,
}

#[derive(Debug, Serialize)]
pub struct Launched {
    pub run_id: String,
}

#[derive(Deserialize)]
struct Config {
    #[serde(default)]
    checks: BTreeMap<String, Check>,
    dependencies: Option<Dependencies>,
    providers: Option<Providers>,
}

#[derive(Deserialize)]
struct Check {
    command: CheckCommand,
    tests_command: Option<CheckCommand>,
}

impl CheckCommand {
    fn line(self) -> String {
        match self {
            Self::Shell(text) => text,
            Self::Argv(argv) => argv.join(" "),
        }
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum CheckCommand {
    Argv(Vec<String>),
    Shell(String),
}

#[derive(Deserialize)]
struct Dependencies {
    install_command: Option<Vec<String>>,
}
#[derive(Deserialize)]
struct Providers {
    codex: Option<Codex>,
}
#[derive(Deserialize)]
struct Codex {
    data_policy_eligible: Option<bool>,
}

fn config_bytes(root: &Path) -> CommandResult<Vec<u8>> {
    // Both names can come from a clone. Hold the directory and refuse a link or FIFO
    // before ever treating a command from this file as something a person can consent to.
    let read = || -> io::Result<Vec<u8>> {
        let dir = paths::CheckedDir::open(root, &root.join(".orbit"))?;
        let file = dir.open_file("config.yaml".as_ref())?;
        if !file.metadata()?.is_file() {
            return Err(io::Error::other("expected a regular file"));
        }
        let mut bytes = Vec::new();
        file.take(MAX_ANSWER + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_ANSWER {
            return Err(io::Error::other("the file is too large to show"));
        }
        Ok(bytes)
    };
    read().map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => CommandError::new(
            "orbit_no_config",
            "There is no .orbit/config.yaml. “Initialise Orbit here” runs orbit init to write \
             .orbit/config.yaml and update .git/info/exclude.",
        ),
        _ => unreadable(e),
    })
}

// Orbit resolves `--repo` to the Git top level and reads the configuration there. A
// project opened below it would be shown its own file while Orbit ran another.
fn top_level(root: &Path) -> CommandResult<()> {
    let out = std::process::Command::new("git")
        .arg("-C")
        .arg(root)
        .args(["rev-parse", "--show-toplevel"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| {
            problem(format!(
                "Tervin could not ask git for the repository top: {e}"
            ))
        })?;
    let top = PathBuf::from(String::from_utf8_lossy(&out.stdout).trim_end_matches('\n'));
    let same = out.status.success()
        && fs::canonicalize(&top).ok().as_deref() == fs::canonicalize(root).ok().as_deref();
    if !same {
        return Err(CommandError::new(
            "orbit_not_top_level",
            "Orbit reads .orbit/config.yaml at the repository's top level. Open the repository's \
             top folder as the project to run Orbit.",
        ));
    }
    Ok(())
}

fn unreadable(e: impl std::fmt::Display) -> CommandError {
    CommandError::new(
        "orbit_config_unreadable",
        format!("Tervin cannot read .orbit/config.yaml: {e}"),
    )
}

fn goal(host: &Host, id: &TaskId) -> CommandResult<(String, Option<String>)> {
    let task = task_row(&host.board, &project_key(&host.root), id)?;
    let spec = task
        .spec_id
        .as_ref()
        .map(|id| host.board.spec(id))
        .transpose()?
        .flatten()
        .filter(|s| s.project_root == task.project_root)
        .map(|s| format!(".tervin/specs/{}.md", s.slug));
    let mut goal = format!("{}: {}\n\n", task.key, task.title);
    if !task.body.is_empty() {
        goal.push_str(&task.body);
        goal.push_str("\n\n");
    }
    goal.push_str("Criteria:");
    for criterion in host.board.criteria(id)? {
        goal.push_str(&format!("\n- {}", criterion.text));
    }
    goal.push_str(&format!("\n\nSpec: {}", spec.as_deref().unwrap_or("none")));
    if goal.contains('\0') {
        return Err(problem(
            "Orbit's goal contains a NUL and cannot be recorded.",
        ));
    }
    Ok((goal, spec))
}

pub async fn preview(host: &Host, id: &TaskId, mode: &str, detach: bool) -> CommandResult<Sheet> {
    host.binary()?;
    if !matches!(mode, "supervised" | "autonomous") {
        return Err(CommandError::new(
            "orbit_mode",
            "Choose supervised or autonomous for Orbit.",
        ));
    }
    let id = id.clone();
    let (digest, text, config, (goal, spec_path)) = host
        .off_thread(move |host| {
            top_level(&host.root)?;
            let bytes = config_bytes(&host.root)?;
            let config: Config = serde_norway::from_slice(&bytes).map_err(unreadable)?;
            let text = String::from_utf8(bytes.clone()).map_err(unreadable)?;
            Ok((config_digest(&bytes), text, config, goal(host, &id)?))
        })
        .await?;
    let checks = config
        .checks
        .into_iter()
        .map(|(name, check)| SheetCheck {
            name,
            command: check.command.line(),
            tests_command: check.tests_command.map(CheckCommand::line),
        })
        .collect();
    let install_command = config
        .dependencies
        .and_then(|d| d.install_command)
        .map(|a| a.join(" "));
    let codex_eligible = config
        .providers
        .and_then(|p| p.codex)
        .and_then(|c| c.data_policy_eligible);
    let codex = if codex_eligible == Some(true) {
        "Codex reviews and receives sanitized code and diffs because .orbit/config.yaml sets providers.codex.data_policy_eligible: true."
    } else {
        "Nothing goes to Codex because .orbit/config.yaml does not set providers.codex.data_policy_eligible: true."
    };
    let leaves = vec![
        "The goal and the repository go to Claude through Orbit's workers; to Codex only if .orbit/config.yaml sets providers.codex.data_policy_eligible: true.".into(),
        codex.into(),
        "Orbit runs the checks and install command above on this machine.".into(),
        "Orbit's own gap G39: its live demo has run only in part against real providers.".into(),
    ];
    let detach_offered = host
        .ask(&host.args(&["service", "status"], &[]))
        .await
        .is_ok_and(|a| a.code == Some(0));
    let attachment = if detach && detach_offered {
        "--detach"
    } else {
        "--foreground"
    };
    let argv = host.args(&["run", "--goal", "-"], &["--mode", mode, attachment]);
    Ok(Sheet {
        goal,
        config: text,
        spec_path,
        line: format!("orbit {}", argv.join(" ")),
        argv,
        checks,
        install_command,
        codex_eligible,
        codex: codex.into(),
        digest,
        detach_offered,
        leaves,
        mode: mode.into(),
    })
}

// ------------------------------------------------------------- the local record

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerifyView {
    pub verdict: VerifyVerdict,
    pub sentence: String,
    pub tree_hash: Option<String>,
    pub reasons: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OpenQuestion {
    pub id: String,
    pub question: String,
    pub asked_at: Option<String>,
    /// The digest of `question`, which a Resolve sends back so Orbit is given an answer only
    /// to the words the person read (spec 032).
    #[serde(default)]
    pub text_sha256: String,
}

// Older records hold only ids. Keep those runs visible and blocked until the next refresh.
fn read_open_questions<'de, D: serde::Deserializer<'de>>(
    reader: D,
) -> Result<Vec<OpenQuestion>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Stored {
        Question(OpenQuestion),
        Id(String),
    }

    Ok(Vec::<Stored>::deserialize(reader)?
        .into_iter()
        .map(|stored| match stored {
            // Saved before the digest was kept: the words are the ones the card draws.
            Stored::Question(mut question) => {
                if question.text_sha256.is_empty() {
                    question.text_sha256 = block_engine::run::spec_hash(&question.question);
                }
                question
            }
            Stored::Id(id) => OpenQuestion {
                text_sha256: String::new(),
                question: id.clone(),
                id,
                asked_at: None,
            },
        })
        .collect())
}

#[derive(Debug, Serialize)]
pub struct RunView {
    pub task_id: TaskId,
    pub run_id: String,
    pub mode: String,
    pub state: Option<String>,
    pub pill: Pill,
    pub open_questions: Vec<OpenQuestion>,
    pub cost_usd: Option<f64>,
    pub problem: Option<String>,
    pub live: bool,
    pub resume_offered: bool,
    pub verify: Option<VerifyView>,
    /// The tree a reason was already given for at the Task's last Approve, which a merge of
    /// that tree does not ask for again.
    pub overridden_tree: Option<String>,
}

// Once a child ends its permanent record is the ledger's. Only the latest child
// needs to survive here, including its row id in case the window closes after append.
#[derive(Clone, Serialize, Deserialize)]
struct Attempt {
    row: RunId,
    started_at: Timestamp,
    line: String,
    goal: Option<String>,
    gate: Gate,
    ended: bool,
}

impl Attempt {
    fn new(line: String, goal: Option<String>, gate: Gate) -> Self {
        Self {
            row: RunId::new(),
            started_at: tervin_core::now(),
            line,
            goal,
            gate,
            ended: false,
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Record {
    root: PathBuf,
    task_id: TaskId,
    run_id: String,
    mode: String,
    version: String,
    created_at: Timestamp,
    child: Attempt,
    state: Option<String>,
    #[serde(deserialize_with = "read_open_questions")]
    open_questions: Vec<OpenQuestion>,
    cost_usd: Option<f64>,
    problem: Option<String>,
    verify: Option<VerifyView>,
    /// Orbit's own word that the run is paused, from the last status read.
    #[serde(default)]
    paused: bool,
    /// Every reason given to go on over this run's failing verify, in the line `approval`
    /// composes. A verdict note holds the same line beside whatever a person wrote.
    #[serde(default)]
    overrides: Vec<String>,
    /// `orbit report --json` as last read, for the next launch after a Send back.
    #[serde(default)]
    report: Option<String>,
}

/// Orbit's states after which a run does nothing more by itself.
fn settled(state: &str) -> bool {
    matches!(
        state,
        "SUCCEEDED" | "EXHAUSTED" | "IMPOSSIBLE" | "CANCELLED"
    )
}

/// Whether a run whose child ended may still be going on in Orbit, as a detached one does.
fn moving(state: Option<&str>) -> bool {
    state.is_none_or(|s| !settled(s) && s != "BLOCKED")
}

// The attempt is on file before its child starts, so a window that closes before the
// run's own record is saved still leaves it to be found, sealed and the card moved back.
#[derive(Serialize, Deserialize)]
struct Pending {
    root: PathBuf,
    task_id: TaskId,
    before: TaskStatus,
    child: Attempt,
}

impl Pending {
    fn name(row: &RunId) -> CommandResult<String> {
        if !is_run_id(row.as_str()) {
            return Err(problem("A ledger row id cannot name a file here."));
        }
        Ok(format!("{}.pending", row.as_str()))
    }

    fn save(&self, dir: &Path) -> CommandResult<()> {
        paths::write_private_within(
            dir.parent().unwrap_or(dir),
            &dir.join(Self::name(&self.child.row)?),
            serde_json::to_vec(self)?,
        )?;
        Ok(())
    }

    fn remove(dir: &Path, row: &RunId) {
        let removed = Self::name(row).and_then(|name| Ok(fs::remove_file(dir.join(name))?));
        if let Err(e) = removed {
            tracing::warn!("Could not remove Orbit attempt {row}: {}", e.message);
        }
    }

    fn all(dir: &Path) -> Vec<Self> {
        let Ok(entries) = fs::read_dir(dir) else {
            return Vec::new();
        };
        let read = |name: &std::ffi::OsStr| -> CommandResult<Self> {
            let held = paths::CheckedDir::open(dir.parent().unwrap_or(dir), dir)?;
            let file = held.open_file(name.as_ref())?;
            if !file.metadata()?.is_file() {
                return Err(problem("Not an Orbit attempt."));
            }
            Ok(serde_json::from_reader(BufReader::new(file))?)
        };
        entries
            .flatten()
            .map(|e| e.file_name())
            .filter(|n| n.to_str().is_some_and(|n| n.ends_with(".pending")))
            .filter_map(|n| {
                read(&n)
                    .map_err(|e| tracing::warn!("Skipped Orbit attempt {n:?}: {}", e.message))
                    .ok()
            })
            .collect()
    }
}

fn record_path(dir: &Path, id: &str) -> CommandResult<PathBuf> {
    // The same id will also be a positional argument to Orbit.
    if !is_run_id(id) || id.starts_with('-') {
        return Err(problem("Orbit gave a run id Tervin cannot use."));
    }
    Ok(dir.join(format!("{id}.json")))
}

impl Record {
    fn read(dir: &Path, id: &str) -> CommandResult<Self> {
        let path = record_path(dir, id)?;
        let held = paths::CheckedDir::open(dir.parent().unwrap_or(dir), dir)?;
        let file = held.open_file(format!("{id}.json").as_ref())?;
        if !file.metadata()?.is_file() {
            return Err(problem(format!(
                "{} is not an Orbit record.",
                path.display()
            )));
        }
        let record: Self = serde_json::from_reader(BufReader::new(file))?;
        if record.run_id != id {
            return Err(problem(format!(
                "Orbit record {} names another run.",
                path.display()
            )));
        }
        Ok(record)
    }

    fn save(&self, dir: &Path) -> CommandResult<()> {
        let path = record_path(dir, &self.run_id)?;
        paths::write_private_within(
            dir.parent().unwrap_or(dir),
            &path,
            serde_json::to_vec(self)?,
        )?;
        Ok(())
    }

    /// Whether an Approve with this note gave a reason over a verify of this tree. The note
    /// alone is text a person can write anything in, and the kept line alone can be an
    /// earlier Approve's, so it is both. Only a full object id names a tree.
    fn answered(&self, note: Option<&str>, tree: &str) -> bool {
        let over = format!(" on {tree}, as reported by orbit");
        git_service::is_object_id(tree)
            && note.is_some_and(|note| {
                self.overrides.iter().any(|kept| {
                    kept.split_once(REASON)
                        .is_some_and(|(verify, _)| verify.ends_with(&over))
                        && note.lines().any(|line| line == kept)
                })
            })
    }

    fn view(self, host: &Host) -> RunView {
        let live = LIVE
            .lock()
            .get(&(host.dir.clone(), self.task_id.clone()))
            .is_some_and(|id| id == &self.run_id);
        let state = self.state.as_deref().unwrap_or("CREATED");
        let resume_offered = !live && state == "BLOCKED" && self.open_questions.is_empty();
        // A run nothing of Tervin's is running or following has stopped, whatever its last
        // state said. A detached run is Orbit's service's to run.
        let detached = self.child.line.contains(" --detach");
        let stopped = !live && !detached && state != "BLOCKED";
        let overridden_tree = self
            .verify
            .as_ref()
            .and_then(|v| v.tree_hash.clone())
            .filter(|tree| {
                let given = approve_note(&host.board, &self.task_id);
                given.is_ok_and(|note| self.answered(note.as_deref(), tree))
            });
        RunView {
            overridden_tree,
            pill: if (self.paused || stopped) && !settled(state) {
                Pill::Paused
            } else {
                pill(state, self.open_questions.len())
            },
            live,
            resume_offered,
            task_id: self.task_id,
            run_id: self.run_id,
            mode: self.mode,
            state: self.state,
            open_questions: self.open_questions,
            cost_usd: self.cost_usd,
            problem: self.problem,
            verify: self.verify,
        }
    }
}

fn records(dir: &Path) -> CommandResult<Vec<Record>> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        other => other?,
    };
    let mut records = Vec::new();
    for entry in entries {
        let name = entry?.file_name();
        if let Some(id) = name
            .to_str()
            .and_then(|n| n.strip_suffix(".json"))
            .filter(|id| is_run_id(id) && !id.starts_with('-'))
        {
            // One damaged file must not hide every other run, nor stop every Approve
            // that reads this directory.
            match Record::read(dir, id) {
                Ok(record) => records.push(record),
                Err(e) => tracing::warn!("Skipped Orbit record {id}: {}", e.message),
            }
        }
    }
    records.sort_by_key(|r| std::cmp::Reverse(r.created_at));
    Ok(records)
}

pub fn runs(host: &Host) -> CommandResult<Vec<RunView>> {
    Ok(records(&host.dir)?
        .into_iter()
        .filter(|r| r.root == host.root)
        .map(|r| r.view(host))
        .collect())
}

// Even looking up Orbit can start a login shell. A project with no interrupted child
// and no unfinished run needs neither that lookup nor a status read at startup.
pub(crate) fn needs_reconcile(root: &Path) -> bool {
    match records(&paths::data_dir().join("orbit")) {
        Ok(records) => {
            records
                .iter()
                .any(|r| r.root == root && (!r.child.ended || moving(r.state.as_deref())))
                || Pending::all(&paths::data_dir().join("orbit"))
                    .iter()
                    .any(|p| p.root == root)
        }
        Err(e) => {
            tracing::warn!("Could not read Orbit records: {}", e.message);
            false
        }
    }
}

impl Host {
    async fn newest(&self, id: &TaskId) -> CommandResult<Record> {
        let id = id.clone();
        self.off_thread(move |host| {
            task_row(&host.board, &project_key(&host.root), &id)?;
            records(&host.dir)?
                .into_iter()
                .find(|r| r.root == host.root && r.task_id == id)
                .ok_or_else(|| CommandError::new("orbit_no_run", "This Task has no Orbit run."))
        })
        .await
    }

    // The follower and the child can finish in either order. Never write a copy
    // held across a CLI call over what the other learned in the meantime.
    fn edit(
        &self,
        id: &str,
        change: impl FnOnce(&mut Record) -> CommandResult<()>,
    ) -> CommandResult<Record> {
        let record = {
            let _lock = WRITER.lock();
            let mut r = Record::read(&self.dir, id)?;
            if r.root != self.root {
                return Err(problem("This Orbit run belongs to another project."));
            }
            change(&mut r)?;
            r.save(&self.dir)?;
            r
        };
        (self.changed)();
        Ok(record)
    }

    fn trouble(&self, id: &str, e: CommandError) {
        let result = self.edit(id, |r| {
            r.problem = Some(e.message);
            Ok(())
        });
        if let Err(e) = result {
            tracing::warn!("Could not update Orbit run {id}: {}", e.message);
        }
    }
}

static WRITER: Mutex<()> = Mutex::new(());
// What a follow reads back of its own capture to know which entries it already holds.
const MAX_CAPTURED: u64 = 64 * 1024 * 1024;
// A second press can arrive before Orbit has even given the first one an id.
// The directory scopes both registries to the store that owns the record.
static LIVE: LazyLock<Mutex<HashMap<(PathBuf, TaskId), String>>> = LazyLock::new(Mutex::default);
static THREADS: LazyLock<Mutex<HashMap<String, Vec<JoinHandle<()>>>>> =
    LazyLock::new(Mutex::default);

struct Claim {
    key: (PathBuf, TaskId),
    changed: Arc<dyn Fn() + Send + Sync>,
}

impl Claim {
    fn take(host: &Host, task: &TaskId, id: &str) -> CommandResult<Self> {
        let key = (host.dir.clone(), task.clone());
        let mut live = LIVE.lock();
        if live.contains_key(&key) {
            return Err(CommandError::new(
                "orbit_running",
                "Orbit is already running for this Task.",
            ));
        }
        live.insert(key.clone(), id.into());
        Ok(Self {
            key,
            changed: host.changed.clone(),
        })
    }
}

impl Drop for Claim {
    fn drop(&mut self) {
        LIVE.lock().remove(&self.key);
        (self.changed)();
    }
}

fn thread_key(host: &Host, id: &str) -> String {
    format!("{}:{id}", host.dir.display())
}

pub fn settle(host: &Host, id: &str) {
    let threads = THREADS
        .lock()
        .remove(&thread_key(host, id))
        .unwrap_or_default();
    for handle in threads {
        if handle.join().is_err() {
            tracing::warn!("A supervisor for Orbit run {id} stopped unexpectedly.");
        }
    }
}

fn ledger_row(
    host: &Host,
    task: &TaskId,
    child: &Attempt,
    timeline: Option<&str>,
    exit_code: Option<i32>,
    outcome: Outcome,
) -> Run {
    let mut intent = child.line.clone();
    if let Some(goal) = &child.goal {
        intent.push_str(&format!("\n\nGoal:\n{goal}"));
    }
    if let Some(id) = timeline {
        intent.push_str(&format!("\nTimeline: {id}.ndjson"));
    }
    let root = host.root.display().to_string();
    Run {
        id: child.row.clone(),
        parent_id: None,
        actor: Actor::External {
            tool: "orbit".into(),
        },
        intent,
        cwd: root.clone(),
        repo_root: Some(root),
        worktree: None,
        branch: None,
        started_at: child.started_at,
        ended_at: tervin_core::now(),
        exit_code,
        outcome,
        gate: child.gate,
        thread_id: None,
        block_id: None,
        cost_json: None,
        task_id: Some(task.clone()),
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
}

// The ledger stores the row under its id with a mark appended, so a row written just
// before Tervin stopped is found by that prefix rather than by the id on file.
fn already_sealed(host: &Host, task: &TaskId, row: &RunId) -> CommandResult<bool> {
    let mut before = None;
    loop {
        let page = host.store.list_runs(Some(task), None, 200, before)?;
        if page
            .iter()
            .any(|r| r.run.id.as_str().starts_with(row.as_str()))
        {
            return Ok(true);
        }
        match page.last() {
            Some(last) if page.len() == 200 => before = Some(last.seq),
            _ => return Ok(false),
        }
    }
}

fn seal(host: &Host, id: &str, exit_code: Option<i32>) -> CommandResult<()> {
    seal_as(host, id, exit_code, outcome_for_exit(exit_code))
}

fn seal_as(host: &Host, id: &str, exit_code: Option<i32>, outcome: Outcome) -> CommandResult<()> {
    host.edit(id, |record| {
        if record.child.ended {
            return Ok(());
        }
        if !already_sealed(host, &record.task_id, &record.child.row)? {
            host.store.append_run(&ledger_row(
                host,
                &record.task_id,
                &record.child,
                Some(id),
                exit_code,
                outcome,
            ))?;
        }
        let child = &mut record.child;
        child.ended = true;
        if let Some(why) = usage_sentence(exit_code, &record.version) {
            record.problem = Some(why);
        }
        Ok(())
    })?;
    Ok(())
}

#[doc(hidden)]
pub fn forget_end_keeping_row(host: &Host, id: &str) -> CommandResult<()> {
    host.edit(id, |record| {
        // Model a stop between the ledger's commit and the record's save.
        record.child.ended = false;
        Ok(())
    })
    .map(drop)
}

#[doc(hidden)]
pub fn forget_end(host: &Host, id: &str) -> CommandResult<()> {
    host.edit(id, |record| {
        // Model a child for which no row was ever written.
        record.child.row = RunId::new();
        record.child.ended = false;
        Ok(())
    })
    .map(drop)
}

// ------------------------------------------------------------- launch and resume

fn changed_config() -> CommandError {
    CommandError::new(
        "orbit_config_changed",
        ".orbit/config.yaml changed. Read the Orbit sheet again.",
    )
}

fn start_card(host: &Host, task: &TaskId, line: &str) -> CommandResult<(Gate, TaskStatus)> {
    let gate = (host.permit)(line)?;
    let before = task_row(&host.board, &project_key(&host.root), task)?.status;
    host.board
        .move_task(
            task,
            TaskStatus::InProgress,
            &MoveActor::Person,
            None,
            tervin_core::now(),
        )
        .map_err(|e| CommandError::new("illegal_move", e))?;
    (host.changed)();
    Ok((gate, before))
}

// Nothing Orbit was asked to do began, so the card goes back to where the press found it.
fn undo_card(host: &Host, task: &TaskId, before: TaskStatus) {
    let back = host
        .board
        .move_task(task, before, &MoveActor::Person, None, tervin_core::now());
    if let Err(e) = back {
        tracing::warn!("Could not move {task} back after Orbit did not start: {e}");
    }
    (host.changed)();
}

pub async fn launch(host: &Arc<Host>, task: &TaskId, shown: &Shown) -> CommandResult<Launched> {
    let sheet = preview(host, task, &shown.mode, shown.detach).await?;
    if sheet.digest != shown.digest {
        return Err(changed_config());
    }
    if shown.detach && !sheet.detach_offered {
        return Err(CommandError::new(
            "orbit_detach_unavailable",
            "Orbit's service is unavailable. Choose a foreground run.",
        ));
    }
    if sheet.line != shown.line {
        return Err(CommandError::new(
            "orbit_line_changed",
            "The Orbit command changed. Read the sheet again.",
        ));
    }
    if sheet.goal != shown.goal {
        return Err(CommandError::new(
            "orbit_goal_changed",
            "The Task changed since the sheet was read. Read the sheet again.",
        ));
    }
    let version = host.version().await?;
    let claim = Claim::take(host, task, "")?;
    let (gate, before) = host
        .off_thread({
            let line = sheet.line.clone();
            let task = task.clone();
            move |h| {
                let row = task_row(&h.board, &project_key(&h.root), &task)?;
                if let Some(why) = crate::work::feature_questions_open(
                    &h.board,
                    &row,
                    &crate::clarify::asked(&h.board, &h.store, &row.project_root),
                )? {
                    return Err(CommandError::new("launch_unmet", why));
                }
                start_card(h, &task, &line)
            }
        })
        .await?;
    let (host, task, detach) = (host.clone(), task.clone(), shown.detach);
    blocking(move || {
        // Rules can take time. Orbit reads the file again at launch.
        let current = config_bytes(&host.root).map(|b| config_digest(&b));
        if current.as_deref().ok() != Some(sheet.digest.as_str()) {
            undo_card(&host, &task, before);
            return Err(current.err().unwrap_or_else(changed_config));
        }
        let attempt = Attempt::new(sheet.line, Some(sheet.goal), gate);
        let pending = Pending {
            root: host.root.clone(),
            task_id: task.clone(),
            before,
            child: attempt.clone(),
        };
        if let Err(e) = pending.save(&host.dir) {
            undo_card(&host, &task, before);
            return Err(e);
        }
        // Nothing Orbit was asked to do is running: the ledger holds the attempt as failed.
        // Once Orbit gave a run id, Tervin cannot say what became of it.
        let abandon = |e: CommandError, code: Option<i32>, run: Option<&str>| {
            let outcome = if run.is_some() {
                Outcome::Unobserved
            } else {
                Outcome::Failed
            };
            let row = ledger_row(&host, &task, &attempt, run, code, outcome);
            if let Err(sealed) = host.store.append_run(&row) {
                tracing::warn!("Could not seal Orbit's refused start: {sealed}");
            } else {
                Pending::remove(&host.dir, &attempt.row);
            }
            undo_card(&host, &task, before);
            e
        };
        let mut process = match Process::spawn(&host, &sheet.argv, attempt.goal.clone()) {
            Ok(process) => process,
            Err(e) => return Err(abandon(e, None, None)),
        };
        let (run_id, state) = match process.started(detach, &version) {
            Ok(started) => started,
            Err((e, code)) => return Err(abandon(e, code, None)),
        };
        let record = Record {
            root: host.root.clone(),
            task_id: task.clone(),
            run_id: run_id.clone(),
            mode: sheet.mode,
            version,
            created_at: attempt.started_at,
            child: attempt.clone(),
            state,
            open_questions: Vec::new(),
            cost_usd: None,
            problem: None,
            verify: None,
            paused: false,
            overrides: Vec::new(),
            report: None,
        };
        // Until the record is saved, dropping the process stops the child; a detached
        // run can go on in Orbit's service.
        if let Err(e) = supervise(host.clone(), record, claim, process, true, detach) {
            return Err(abandon(e, None, Some(&run_id)));
        }
        Pending::remove(&host.dir, &attempt.row);
        Ok(Launched { run_id })
    })
    .await
}

pub async fn resume(host: &Arc<Host>, task: &TaskId) -> CommandResult<()> {
    host.binary()?;
    let record = host.newest(task).await?;
    // The person can answer outside Tervin. Only Orbit can say what is still open.
    let record = refresh_questions(host, &record).await?;
    if !record.open_questions.is_empty() {
        return Err(CommandError::new(
            "orbit_open_questions",
            "Answer Orbit's open questions before resuming.",
        ));
    }
    let claim = Claim::take(host, task, &record.run_id)?;
    if !record.child.ended {
        return Err(problem(
            "Orbit's previous child has no end in the ledger yet.",
        ));
    }
    let args = host.args(&["resume", &record.run_id], &["--foreground"]);
    let line = format!("orbit {}", args.join(" "));
    let host = host.clone();
    blocking(move || {
        let (gate, before) = start_card(&host, &record.task_id, &line)?;
        let child = Attempt::new(line, None, gate);
        let (state, paused) = (record.state.clone(), record.paused);
        // On file before the child starts, so a crash leaves an attempt with no end to seal.
        let saved = host.edit(&record.run_id, |r| {
            if !r.child.ended {
                return Err(problem(
                    "Orbit's previous child has no end in the ledger yet.",
                ));
            }
            r.child = child;
            r.problem = None;
            r.state = None;
            r.paused = false;
            // It names the candidate this Resume replaces.
            r.report = None;
            Ok(())
        });
        let record = match saved {
            Ok(record) => record,
            Err(e) => {
                undo_card(&host, &record.task_id, before);
                return Err(e);
            }
        };
        let process = match Process::spawn(&host, &args, None) {
            Ok(process) => process,
            Err(e) => {
                if let Err(sealed) = seal_as(&host, &record.run_id, None, Outcome::Failed) {
                    host.trouble(&record.run_id, sealed);
                }
                // The run is where it was, so Resume stays offered.
                let back = host.edit(&record.run_id, |r| {
                    (r.state, r.paused) = (state, paused);
                    Ok(())
                });
                if let Err(back) = back {
                    host.trouble(&record.run_id, back);
                }
                undo_card(&host, &record.task_id, before);
                return Err(e);
            }
        };
        supervise(host, record, claim, process, false, false)
    })
    .await
}

// A worker can inherit a pipe and keep it open after Orbit exits. Never wait for
// that worker to hear the child's own exit or to return a startup refusal.
const DRAIN: Duration = Duration::from_secs(2);

fn stderr(pipe: impl Read + Send + 'static) -> mpsc::Receiver<String> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let mut pipe = pipe.take(MAX_ANSWER);
        let _ = pipe.read_to_end(&mut bytes);
        let _ = tx.send(String::from_utf8_lossy(&bytes).trim().to_owned());
        let _ = io::copy(&mut pipe.into_inner(), &mut io::sink());
    });
    rx
}

struct Process {
    child: Child,
    errors: mpsc::Receiver<String>,
    first: mpsc::Receiver<io::Result<String>>,
}

impl Process {
    fn spawn(host: &Host, args: &[String], goal: Option<String>) -> CommandResult<Self> {
        let mut command = host.binary()?.command(&host.root, args);
        if goal.is_some() {
            command.stdin(Stdio::piped());
        }
        let mut child = command
            .spawn()
            .map_err(|e| CommandError::new("orbit_start", e))?;
        asked(Feature::Orbit, "orbit", To::Unknown);
        let (Some(err), Some(out)) = (child.stderr.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(no_pipes());
        };
        let errors = stderr(err);
        let stdin = child.stdin.take();
        let mut out = BufReader::new(out);
        let detach = args.iter().any(|a| a == "--detach");
        let (tx, first) = mpsc::channel();
        thread::spawn(move || {
            // The deadline covers a child that never reads stdin too. Closing it is
            // how Orbit knows the goal is complete.
            if let (Some(mut input), Some(goal)) = (stdin, goal) {
                let read = || {
                    input.write_all(goal.as_bytes())?;
                    drop(input);
                    let mut line = String::new();
                    let mut bounded = out.by_ref().take(MAX_ANSWER + 1);
                    if detach {
                        bounded.read_to_string(&mut line)?;
                    } else {
                        bounded.read_line(&mut line)?;
                    }
                    Ok(line)
                };
                let _ = tx.send(read());
            }
            // The timeline comes from the follower, but leaving this pipe full
            // would stop a foreground run before it ever reached an exit.
            let _ = io::copy(&mut out, &mut io::sink());
        });
        Ok(Self {
            child,
            errors,
            first,
        })
    }

    fn started(
        &mut self,
        detach: bool,
        version: &str,
    ) -> Result<(String, Option<String>), (CommandError, Option<i32>)> {
        let why = match self.first.recv_timeout(START) {
            Ok(Ok(line)) if line.len() as u64 > MAX_ANSWER => {
                "Orbit's first answer was too large.".into()
            }
            Ok(Ok(line)) => {
                let started = if detach {
                    parse_detached(&line).map(|d| (d.run_id, Some(d.state)))
                } else {
                    parse_started(&line).map(|s| (s.run_id, None))
                };
                if let Some(started) = started {
                    return Ok(started);
                }
                "Orbit did not return a run id.".into()
            }
            Ok(Err(e)) => format!("Tervin could not start the Orbit run: {e}."),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                format!("Orbit did not give a run id in {} s.", START.as_secs())
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => "Orbit's startup pipe closed.".into(),
        };
        let _ = self.child.kill();
        let code = self.child.wait().ok().and_then(|s| s.code());
        let why = usage_sentence(code, version).unwrap_or_else(|| {
            let error = self.errors.recv_timeout(DRAIN).unwrap_or_default();
            format!("{why} {error}").trim_end().to_string()
        });
        Err((CommandError::new("orbit_start", why), code))
    }
}

// Until the supervisor takes responsibility, an error (including a record that
// cannot be saved) must not leave the child running on its own.
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn supervise(
    host: Arc<Host>,
    mut record: Record,
    claim: Claim,
    mut process: Process,
    new: bool,
    detached: bool,
) -> CommandResult<()> {
    let id = record.run_id.clone();
    let claim = Arc::new(claim);
    LIVE.lock().insert(claim.key.clone(), id.clone());
    {
        let _lock = WRITER.lock();
        if new && record_path(&host.dir, &id)?.try_exists()? {
            return Err(problem("Orbit returned a run id already on file."));
        }
        if !new {
            // Verify may have finished while the person was waiting on Rules.
            record.verify = Record::read(&host.dir, &id)?.verify;
        }
        record.save(&host.dir)?;
    }
    (host.changed)();
    let key = thread_key(&host, &id);
    let timeline: Timeline = Arc::default();
    let (done, followed) = mpsc::channel();
    let follower = follower(host.clone(), record, claim.clone(), timeline.clone(), {
        // A detached launcher exits at once; the follow, not the child, sees the run end.
        (!detached).then_some(done)
    });
    let waiter = thread::spawn(move || {
        let _claim = claim;
        let code = process.child.wait().ok().and_then(|s| s.code());
        if let Err(e) = seal(&host, &id, code) {
            host.trouble(&id, e);
        }
        if detached {
            return;
        }
        // Orbit's follow ends only at a final or BLOCKED state, so it outlives a child
        // that paused. Stop that follow, by the handle this process holds, after a grace.
        let asked = match followed.recv_timeout(GRACE) {
            Ok(asked) => asked,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                let held = {
                    let mut slot = timeline.lock();
                    slot.1 = true;
                    slot.0.take()
                };
                if let Some(mut child) = held {
                    let _ = child.kill();
                    let _ = child.wait();
                }
                followed.recv_timeout(DRAIN).unwrap_or(false)
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => false,
        };
        // Read only now: Orbit can leave BLOCKED as the child ends, after the follow did.
        read_back(&host, &id, asked);
    });
    let mut threads = THREADS.lock();
    threads.retain(|_, jobs| jobs.iter().any(|job| !job.is_finished()));
    threads.insert(key, vec![waiter, follower]);
    Ok(())
}

// How long a follow may go on after a foreground child ends before it is stopped.
const GRACE: Duration = Duration::from_secs(5);

/// The follow's `timeline` child, and whether the waiter has stopped the follow. A follow
/// stopped before it started its child does not start one.
type Timeline = Arc<Mutex<(Option<Child>, bool)>>;

/// Follow the run's timeline. With `done`, the follow's end and whether a question came are
/// sent there; without, the follow reads the run's questions and state itself.
fn follower(
    host: Arc<Host>,
    record: Record,
    claim: Arc<Claim>,
    timeline: Timeline,
    done: Option<mpsc::Sender<bool>>,
) -> JoinHandle<()> {
    thread::spawn(move || {
        let _claim = claim;
        let mut asked = false;
        if let Err(e) = follow(&host, &record, &mut asked, &timeline) {
            host.trouble(&record.run_id, e);
        }
        match done {
            Some(done) => drop(done.send(asked)),
            None => read_back(&host, &record.run_id, asked),
        }
    })
}

fn read_back(host: &Host, id: &str, asked: bool) {
    let record = match Record::read(&host.dir, id) {
        Ok(record) => record,
        Err(e) => return host.trouble(id, e),
    };
    tauri::async_runtime::block_on(async {
        let state = match status(host, &record, true).await {
            Ok(now) => now.state,
            Err(e) => {
                host.trouble(id, e);
                None
            }
        };
        // A run that blocked again may ask what the follow never saw.
        if asked || state.as_deref() == Some("BLOCKED") {
            if let Err(e) = refresh_questions(host, &record).await {
                host.trouble(id, e);
            }
        }
    });
}

// --------------------------------------------------------------- Orbit's account

fn follow(
    host: &Host,
    record: &Record,
    asked: &mut bool,
    timeline: &Mutex<(Option<Child>, bool)>,
) -> CommandResult<()> {
    let id = &record.run_id;
    let path = record_path(&host.dir, id)?.with_extension("ndjson");
    let mut file = fs::OpenOptions::new()
        .read(true)
        .append(true)
        .create(true)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    if !file.metadata()?.is_file() {
        return Err(problem("Orbit's timeline cannot be saved here."));
    }
    // Every follow starts again from the run's first entry. One already captured by
    // an earlier follow is neither written nor counted a second time.
    let mut seen = std::collections::HashSet::new();
    for line in BufReader::new((&file).take(MAX_CAPTURED)).lines() {
        if let TimelineLine::Entry(entry) = parse_timeline_line(&line?) {
            seen.insert(entry.key);
        }
    }
    let args = host.args(&["timeline", id], &["--follow"]);
    let mut child = host.binary()?.command(&host.root, &args).spawn()?;
    let (Some(err), Some(out)) = (child.stderr.take(), child.stdout.take()) else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(no_pipes());
    };
    let errors = stderr(err);
    {
        let mut slot = timeline.lock();
        if slot.1 {
            let _ = child.kill();
            let _ = child.wait();
            return Ok(());
        }
        slot.0 = Some(child);
    }
    let mut output = BufReader::new(out);
    let mut capture = || -> CommandResult<()> {
        let mut line = Vec::new();
        loop {
            line.clear();
            let n = output
                .by_ref()
                .take(MAX_ANSWER + 1)
                .read_until(b'\n', &mut line)?;
            if n == 0 {
                break;
            }
            if n as u64 > MAX_ANSWER {
                return Err(problem("Orbit printed a timeline line too long to read."));
            }
            let text = String::from_utf8_lossy(&line).into_owned();
            let parsed = parse_timeline_line(text.trim_end_matches(['\r', '\n']));
            if let TimelineLine::Entry(entry) = &parsed {
                if !seen.insert(entry.key.clone()) {
                    continue;
                }
            }
            file.write_all(&line)?;
            if !line.ends_with(b"\n") {
                file.write_all(b"\n")?;
            }
            let TimelineLine::Entry(entry) = parsed else {
                continue;
            };
            *asked |= entry.category == "question";
            if entry.category == "cost" {
                if let Some(cost) = entry.data["cost_usd"].as_f64() {
                    host.edit(id, |r| {
                        r.cost_usd = Some(r.cost_usd.unwrap_or_default() + cost);
                        Ok(())
                    })?;
                }
            } else if entry.event == "state.transition" {
                if let Some(state) = entry
                    .text
                    .split_once(" -> ")
                    .and_then(|(_, to)| to.split([' ', ':']).next())
                    .filter(|s| !s.is_empty())
                {
                    host.edit(id, |r| {
                        r.state = Some(state.into());
                        Ok(())
                    })?;
                }
            }
        }
        Ok(())
    };
    let result = capture();
    let Some(mut child) = timeline.lock().0.take() else {
        // The waiter stopped a follow that outlived its child.
        return result;
    };
    if result.is_err() {
        let _ = child.kill();
    }
    let code = child.wait()?.code();
    result?;
    if code != Some(0) {
        let why = usage_sentence(code, &record.version).unwrap_or_else(|| {
            format!(
                "Orbit's timeline stopped. {}",
                errors.recv_timeout(DRAIN).unwrap_or_default()
            )
        });
        return Err(problem(why));
    }
    Ok(())
}

async fn questions(host: &Host, record: &Record) -> CommandResult<Vec<OpenQuestion>> {
    let args = host.args(&["questions", &record.run_id], &[]);
    let text = host.ask(&args).await?.success(&record.version)?;
    Ok(parse_questions(&text)
        .map_err(problem)?
        .into_iter()
        .filter(|q| q.run_id == record.run_id && q.status == "open")
        .map(|q| OpenQuestion {
            id: q.id,
            text_sha256: block_engine::run::spec_hash(&q.question),
            question: q.question,
            asked_at: Timestamp::from_timestamp_millis(q.created_at)
                .map(|at| at.to_rfc3339_opts(tervin_core::SecondsFormat::AutoSi, true)),
        })
        .collect())
}

/// The parts of `orbit decide --json` (`decide.ts:103`) a decision keeps.
#[derive(Deserialize)]
struct DecideReply {
    run_id: String,
    question_id: String,
    decision_id: String,
    #[serde(default)]
    chosen_option: Option<String>,
    #[serde(default)]
    unblocks: Vec<String>,
}

/// Answer one of a run's open questions through `orbit decide` (spec 032 US3).
///
/// `question_ref` is `<run>#<question>`. Orbit owns its question and records first; a
/// decision is written here only after it exits 0, with its `decision_id`, and a refusal
/// writes nothing and is Orbit's own line. No `--by`: Orbit records its own default, so the
/// board holds no login name. The chosen option is the one Orbit's reply names.
pub async fn decide(
    host: &Host,
    question_ref: &str,
    shown_sha256: &str,
    answer: &str,
) -> CommandResult<tervin_work::Decision> {
    use tervin_work::{Decision, DecisionSource, WorkError};
    let answer = answer.trim();
    host.binary()?;
    let (run, question) = question_ref
        .split_once('#')
        .ok_or_else(|| CommandError::new("no_such_question", "That names no Orbit question."))?;
    let (run, question) = (run.to_string(), question.to_string());
    let project = project_key(&host.root);
    let record = {
        let run = run.clone();
        host.off_thread(move |host| {
            records(&host.dir)?
                .into_iter()
                .find(|r| r.root == host.root && r.run_id == run)
                .ok_or_else(|| {
                    CommandError::new("orbit_no_run", "This project has no such Orbit run.")
                })
        })
        .await?
    };
    if let Some(first) = host
        .board
        .decision(&project, DecisionSource::Orbit, question_ref)
        .map_err(|e| CommandError::new("board_unreadable", e))?
    {
        return Err(crate::work::decided_at(first.created_at));
    }
    let open = questions(host, &record).await?;
    let Some(asked) = open.iter().find(|q| q.id == question) else {
        return Err(CommandError::new(
            "no_such_question",
            format!("Orbit no longer lists this question as open for run {run}. Read it again."),
        ));
    };
    if asked.text_sha256 != shown_sha256 {
        return Err(CommandError::new(
            "question_changed",
            "This question changed after it was shown. Read it again.",
        ));
    }
    let args = host.args(&["decide", &run, &question, "-"], &[]);
    let line = format!("orbit {}", args.join(" "));
    host.off_thread(move |h| (h.permit)(&line)).await?;
    let reply = host.ask_with(&args, Some(answer)).await?;
    if reply.code != Some(0) {
        let first = reply.stderr.lines().map(str::trim).find(|l| !l.is_empty());
        return Err(CommandError::new(
            "orbit_refused",
            first.map_or_else(
                || format!("Orbit exited {:?} and said nothing.", reply.code),
                String::from,
            ),
        ));
    }
    let decided: DecideReply = serde_json::from_str(reply.stdout.trim()).map_err(|e| {
        problem(format!(
            "Orbit recorded the answer, and its reply could not be read: {e}"
        ))
    })?;
    if decided.run_id != run || decided.question_id != question {
        return Err(CommandError::new(
            "orbit_reply_mismatch",
            format!(
                "Orbit answered {}#{} as {}, not this question; Tervin recorded nothing.",
                decided.run_id, decided.question_id, decided.decision_id
            ),
        ));
    }
    let decision = Decision {
        id: tervin_work::mint_id("dec"),
        project_root: project,
        source: DecisionSource::Orbit,
        question_ref: question_ref.to_string(),
        question: asked.question.clone(),
        question_sha256: asked.text_sha256.clone(),
        chosen_option: decided.chosen_option,
        answer: answer.to_string(),
        // The Task's and not its Spec's: Orbit's question is about the run, and an answer to
        // it changes nothing the Spec says, so no approval comes off.
        spec_id: None,
        task_id: Some(record.task_id.clone()),
        unblocks: decided.unblocks,
        foreign_id: Some(decided.decision_id.clone()),
        written_to_file_at: None,
        actor: MoveActor::Person,
        created_at: tervin_core::now(),
    };
    let foreign = decided.decision_id;
    let mut written = decision.clone();
    let decision = host
        .off_thread(move |h| {
            // Orbit has already recorded it; a Task deleted meanwhile must not lose the answer.
            if let Some(task) = &written.task_id {
                if h.board
                    .task(task)
                    .map_err(|e| CommandError::new("board_unreadable", e))?
                    .is_none()
                {
                    written.task_id = None;
                }
            }
            h.board
                .record_decision(&written)
                .map(|()| written)
                .map_err(|e| match e {
                    WorkError::AlreadyDecided { at } => crate::work::decided_at(at),
                    other => CommandError::new(
                        "board_unwritable",
                        format!(
                            "Orbit recorded this as {foreign}; Tervin could not record it: {other}"
                        ),
                    ),
                })
        })
        .await?;
    // Orbit took this answer, so the card drops it whether or not the re-read below works.
    let answered = question.clone();
    let id = record.run_id.clone();
    let _ = host
        .off_thread(move |h| {
            h.edit(&id, |r| {
                r.open_questions.retain(|q| q.id != answered);
                Ok(())
            })
        })
        .await;
    let _ = refresh_questions(host, &record).await;
    (host.changed)();
    Ok(decision)
}

async fn refresh_questions(host: &Host, record: &Record) -> CommandResult<Record> {
    let open = questions(host, record).await?;
    let id = record.run_id.clone();
    host.off_thread(move |h| {
        h.edit(&id, |r| {
            r.open_questions = open;
            Ok(())
        })
    })
    .await
}

fn move_card(host: &Host, task: &TaskId, state: &str) -> CommandResult<()> {
    let to = match state {
        "BLOCKED" => TaskStatus::Blocked,
        "SUCCEEDED" => TaskStatus::InReview,
        _ => return Ok(()),
    };
    let actor = MoveActor::External {
        tool: "orbit".into(),
    };
    let current = task_row(&host.board, &project_key(&host.root), task)?;
    if current.status == to {
        return Ok(());
    }
    // Orbit can have resumed while the window was closed. There is no direct
    // edge from Blocked to Review, and both moves belong to Orbit.
    if current.status == TaskStatus::Blocked && to == TaskStatus::InReview {
        host.board.move_task(
            task,
            TaskStatus::InProgress,
            &actor,
            None,
            tervin_core::now(),
        )?;
    }
    host.board
        .move_task(task, to, &actor, None, tervin_core::now())?;
    Ok(())
}

async fn status(host: &Host, record: &Record, move_task: bool) -> CommandResult<Record> {
    #[derive(Deserialize)]
    struct State {
        id: String,
        state: String,
        #[serde(default)]
        paused: bool,
    }

    // Unqualified, status lists only the ten newest runs.
    let text = host
        .ask(&host.args(&["status", &record.run_id], &[]))
        .await?
        .success(&record.version)?;
    let run: State = serde_json::from_str(&text)?;
    if run.id != record.run_id {
        return Err(problem(format!(
            "Orbit status did not answer for {}.",
            record.run_id
        )));
    }
    host.off_thread(move |h| {
        h.edit(&run.id, |r| {
            if move_task {
                if let Err(e) = move_card(h, &r.task_id, &run.state) {
                    r.problem = Some(e.message);
                }
            }
            r.state = Some(run.state);
            r.paused = run.paused;
            Ok(())
        })
    })
    .await
}

pub async fn refresh(host: &Host, task: &TaskId) -> CommandResult<RunView> {
    let record = host.newest(task).await?;
    refresh_questions(host, &record).await?;
    Ok(status(host, &record, false).await?.view(host))
}

static OPENED: LazyLock<Mutex<std::collections::HashSet<(PathBuf, PathBuf)>>> =
    LazyLock::new(Mutex::default);

/// Reconcile a project's runs the first time this process opens it, not only the project
/// open at start-up.
pub fn opened(host: &Arc<Host>) {
    let key = (host.dir.clone(), host.root.clone());
    // One that could not read a run leaves the project for the next open to try again.
    if OPENED.lock().insert(key.clone()) && !reconcile(host) {
        OPENED.lock().remove(&key);
    }
}

// A caller can already be in a runtime. Wait for a status read on its own thread so no
// executor has to drive itself.
fn status_now(host: &Host, record: &Record) -> Option<Record> {
    thread::scope(|scope| {
        scope
            .spawn(|| {
                tauri::async_runtime::block_on(async {
                    let now = status(host, record, true).await?;
                    if now.state.as_deref() == Some("BLOCKED") {
                        return refresh_questions(host, &now).await;
                    }
                    Ok(now)
                })
            })
            .join()
            .ok()
    })
    .and_then(|read| read.map_err(|e| host.trouble(&record.run_id, e)).ok())
}

/// Whether every run that needed it was sealed and read.
pub fn reconcile(host: &Arc<Host>) -> bool {
    let mut complete = true;
    for pending in Pending::all(&host.dir)
        .into_iter()
        .filter(|p| p.root == host.root)
    {
        let Ok(_claim) = Claim::take(host, &pending.task_id, "") else {
            continue;
        };
        let (task, row) = (&pending.task_id, &pending.child.row);
        // A run whose record was saved is reconciled from that record below. Read under
        // the claim: a launch saves its record before it lets the claim go.
        let Ok(now) = records(&host.dir) else {
            complete = false;
            continue;
        };
        if !now.iter().any(|r| &r.child.row == row) {
            let sealed = already_sealed(host, task, row).and_then(|done| {
                if !done {
                    let child = &pending.child;
                    let run = ledger_row(host, task, child, None, None, Outcome::Unobserved);
                    host.store.append_run(&run)?;
                }
                Ok(())
            });
            if let Err(e) = sealed {
                tracing::warn!("Could not seal Orbit attempt {row}: {}", e.message);
                complete = false;
                continue;
            }
            let at = task_row(&host.board, &project_key(&host.root), task).map(|t| t.status);
            if at.ok() == Some(TaskStatus::InProgress) {
                undo_card(host, task, pending.before);
            }
        }
        Pending::remove(&host.dir, row);
    }
    let records = match records(&host.dir) {
        Ok(records) => records,
        Err(e) => {
            tracing::warn!("Could not read Orbit records: {}", e.message);
            return false;
        }
    };
    let mut newest = std::collections::HashSet::new();
    for record in records.into_iter().filter(|r| r.root == host.root) {
        // Every child with no end is sealed; only each Task's newest run can still move.
        let newest = newest.insert(record.task_id.clone());
        let watch = newest && moving(record.state.as_deref());
        if record.child.ended && !watch {
            continue;
        }
        let id = record.run_id.clone();
        let Ok(claim) = Claim::take(host, &record.task_id, &id) else {
            continue;
        };
        if !record.child.ended {
            if let Err(e) = seal(host, &id, None) {
                host.trouble(&id, e);
                complete = false;
                continue;
            }
        }
        if !newest {
            continue;
        }
        let Some(now) = status_now(host, &record) else {
            complete = false;
            continue;
        };
        // A detached run goes on in Orbit's service after its launcher exits: follow it,
        // while that service runs. Orbit's follow ends only when the run does.
        if now.child.line.contains(" --detach") && !now.paused && moving(now.state.as_deref()) {
            let serving = thread::scope(|scope| {
                scope
                    .spawn(|| {
                        let args = host.args(&["service", "status"], &[]);
                        tauri::async_runtime::block_on(host.ask(&args))
                    })
                    .join()
                    .is_ok_and(|a| a.is_ok_and(|a| a.code == Some(0)))
            });
            if !serving {
                host.trouble(
                    &id,
                    problem("Orbit's service is not running, so Tervin is not following this run."),
                );
                continue;
            }
            let handle = follower(host.clone(), now, Arc::new(claim), Arc::default(), None);
            THREADS
                .lock()
                .entry(thread_key(host, &id))
                .or_default()
                .push(handle);
        }
    }
    complete
}

/// Keep the reason a person went on over this Task's failing Orbit verify with its newest run.
pub fn note_override(dir: &Path, root: &Path, task: &TaskId, line: &str) -> CommandResult<()> {
    let _lock = WRITER.lock();
    let Some(mut record) = records(dir)?
        .into_iter()
        .find(|r| same_root(&r.root, root) && r.task_id == *task)
    else {
        return Ok(());
    };
    record.overrides.push(line.into());
    record.save(dir)
}

/// A record of a run whose `orbit verify` gave `verify`, as a later verify leaves it.
#[doc(hidden)]
pub fn record_verified(
    dir: &Path,
    root: &Path,
    task: &TaskId,
    verify: VerifyView,
) -> CommandResult<()> {
    fs::create_dir_all(dir)?;
    Record {
        root: root.into(),
        task_id: task.clone(),
        run_id: "orb-20261217-000000-000000".into(),
        mode: "supervised".into(),
        version: String::new(),
        created_at: tervin_core::now(),
        child: Attempt {
            ended: true,
            ..Attempt::new("orbit run".into(), None, Gate::Ungated)
        },
        state: Some("SUCCEEDED".into()),
        open_questions: Vec::new(),
        cost_usd: None,
        problem: None,
        verify: Some(verify),
        paused: false,
        overrides: Vec::new(),
        report: None,
    }
    .save(dir)
}

// ----------------------------------------------------------------------- Review

#[derive(Debug, Serialize)]
pub struct Matched {
    pub criterion_id: String,
    pub text: String,
    pub status: String,
    pub artifacts: usize,
}

#[derive(Debug, Default, Serialize)]
pub struct ReportView {
    pub run_id: String,
    pub sub: String,
    pub note: String,
    pub matched: Vec<Matched>,
    pub own: usize,
    pub range: Option<String>,
    /// What Approve and merge does with this run's candidate, or why it cannot. Both absent
    /// where the work under review is not the run's.
    pub cut: Option<Cut>,
    pub cut_problem: Option<String>,
    pub problem: Option<String>,
}

/// Orbit's candidate, the branch Approve and merge cuts at it and the branch it is merged into
/// (T031). Review shows it and an Approve sends it back, so what is merged is what was shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cut {
    pub candidate: String,
    pub base: String,
    pub branch: String,
    pub into: String,
    /// The branch Orbit left the same files on, which is Orbit's and is kept.
    #[serde(default)]
    pub delivered: Option<String>,
}

/// The checkout an Approve in the merge queue rebases a candidate in (T029). Its directory's name
/// says whose it is and which commit was approved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergeCheckout {
    pub candidate: String,
    pub path: PathBuf,
    /// `None` while git has a rebase there under way.
    pub branch: Option<String>,
    pub head: Option<String>,
    /// `None` where Tervin has no record that it made this.
    pub made: Option<Made>,
}

/// What Tervin made in a merge's checkout, kept beside it: a branch or a commit that is not here
/// is somebody else's, whatever it holds, and is never deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Made {
    pub branch: String,
    /// The candidate, and what the queue's own rebases and squashes made of it.
    pub commits: Vec<String>,
}

impl MergeCheckout {
    /// The branch and the commit it is at, where both are Tervin's own to delete.
    pub fn ours(&self) -> Option<(&str, &str)> {
        let made = self.made.as_ref()?;
        let (branch, head) = (self.branch.as_deref()?, self.head.as_deref()?);
        (branch == made.branch && made.commits.iter().any(|c| c == head)).then_some((branch, head))
    }
}

fn made_file(checkout: &Path) -> PathBuf {
    let mut name = checkout.as_os_str().to_owned();
    name.push(".json");
    name.into()
}

fn made(checkout: &Path) -> Option<Made> {
    serde_json::from_slice(&fs::read(made_file(checkout)).ok()?).ok()
}

fn keep_made(checkout: &Path, made: &Made) -> CommandResult<()> {
    let text = serde_json::to_vec(made).map_err(problem)?;
    // Whole or not at all: half a record would leave Tervin's own branch as nobody's.
    let part = made_file(checkout).with_extension("part");
    fs::write(&part, text)?;
    fs::rename(part, made_file(checkout))?;
    Ok(())
}

/// Record that the queue made `to` out of `from` in a merge's checkout, where `from` was its own.
/// One made of what a person settled holds their work, and stays theirs.
pub(crate) fn made_from(checkout: &Path, from: &str, to: &str) {
    let Some(mut made) = made(checkout) else {
        return;
    };
    if made.commits.iter().any(|c| c == from) && made.commits.iter().all(|c| c != to) {
        made.commits.push(to.to_string());
        if let Err(e) = keep_made(checkout, &made) {
            tracing::warn!("a commit of the merge queue's own could not be recorded, so its checkout will be kept: {}", e.message);
        }
    }
}

/// Forget that Tervin made `checkout`: it is gone, or no approval is of it any more.
pub(crate) fn forget_made(checkout: &Path) {
    let _ = fs::remove_file(made_file(checkout));
}

/// Whether an approved candidate of Orbit's waits for its merge on `task`.
pub(crate) fn waits(dir: &Path, task: &TaskId) -> bool {
    merge_paths(dir)
        .iter()
        .any(|(of, path)| of == task && made(path).is_some())
}

fn merges(dir: &Path) -> PathBuf {
    dir.join("merges")
}

/// Every checkout there is for a merge, by its Task, whether or not git still lists it.
pub fn merge_paths(dir: &Path) -> Vec<(TaskId, PathBuf)> {
    let Ok(entries) = fs::read_dir(merges(dir)) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            let name = entry.file_name();
            let (task, _) = name.to_str()?.rsplit_once('.')?;
            let path = entry.path().canonicalize().ok()?;
            // Beside each is its record, a file.
            path.is_dir().then(|| (TaskId::from_external(task), path))
        })
        .collect()
}

/// `task`'s checkout for a merge, where git lists one.
pub fn merge_checkout(
    git: &git_service::GitService,
    dir: &Path,
    root: &Path,
    task: &TaskId,
) -> CommandResult<Option<MergeCheckout>> {
    let paths: Vec<_> = merge_paths(dir)
        .into_iter()
        .filter(|(of, _)| of == task)
        .map(|(_, path)| path)
        .collect();
    if paths.is_empty() {
        return Ok(None);
    }
    let listed = git
        .worktrees(root)
        .map_err(|e| CommandError::new("git", e))?;
    Ok(listed.into_iter().find_map(|w| {
        let path = paths.iter().find(|path| Path::new(&w.path) == *path)?;
        let (_, candidate) = path.file_name()?.to_str()?.rsplit_once('.')?;
        Some(MergeCheckout {
            candidate: candidate.to_string(),
            made: made(path),
            path: path.clone(),
            branch: w.branch,
            head: w.head_sha,
        })
    }))
}

/// Cut `cut.branch` at the candidate in a checkout of its own. Git refuses a name or a directory
/// that is taken, and only what it made is recorded as made here.
pub fn add_merge_checkout(
    git: &git_service::GitService,
    dir: &Path,
    root: &Path,
    task: &TaskId,
    cut: &Cut,
) -> CommandResult<()> {
    let dir = merges(dir);
    fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{task}.{}", cut.candidate));
    let refused = |e: String| {
        CommandError::new(
            "verdict_checkout",
            format!(
                "Orbit's candidate could not be checked out to wait for its merge: {e}. \
                 Nothing was approved."
            ),
        )
    };
    git.add_worktree_from(root, &path, &cut.branch, &cut.candidate)
        .map_err(|e| refused(e.to_string()))?;
    let path = path.canonicalize()?;
    let made = Made {
        branch: cut.branch.clone(),
        commits: vec![cut.candidate.clone()],
    };
    keep_made(&path, &made).map_err(|e| {
        refused(format!(
            "{} is made and Tervin could not record that it made it ({}). Remove it with git \
             worktree remove",
            path.display(),
            e.message
        ))
    })
}

fn safe_branch(branch: &str) -> bool {
    !branch.starts_with('-')
        && !branch.ends_with('.')
        && branch != "@"
        && branch != "HEAD"
        && !branch.contains("..")
        && !branch.contains("@{")
        && !branch
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || "~^:?*[\\".contains(c))
        && branch
            .split('/')
            .all(|part| !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock"))
}

// Not `Host::edit`: that tells the window the runs changed, and Review reads the report again
// when they do.
fn keep_report(host: &Host, id: &str, asked: &RunId, text: String) -> CommandResult<()> {
    let _lock = WRITER.lock();
    let mut record = Record::read(&host.dir, id)?;
    // A Resume since Orbit was asked replaces the candidate this describes.
    if record.state.is_some() && record.child.row == *asked {
        record.report = Some(text);
        record.save(&host.dir)?;
    }
    Ok(())
}

/// Whose work a Task last put in Review is.
enum Work {
    Orbits(Box<Record>),
    /// Not the last Orbit run's: the Task was taken up again after it, or no run is on record.
    Other,
    /// Orbit put it in Review and the record of the run cannot be read.
    Unreadable,
}

/// Read from the board's moves, since a checkout an earlier attempt left behind says nothing
/// about this one and a person can be the one to put Orbit's work in Review.
fn work_under_review(
    board: &tervin_work::Store,
    dir: &Path,
    root: &Path,
    task: &Task,
) -> CommandResult<Work> {
    let mut moves = board.transitions(&task.id)?;
    let reviewed = moves
        .iter()
        .rposition(|m| m.to_status == TaskStatus::InReview);
    moves.truncate(reviewed.map_or(0, |at| at + 1));
    let Some(last) = moves.last() else {
        return Ok(Work::Other);
    };
    let orbits =
        |actor: &MoveActor| matches!(actor, MoveActor::External { tool } if tool == "orbit");
    let Some(record) = records(dir)?
        .into_iter()
        .find(|r| same_root(&r.root, root) && r.task_id == task.id)
    else {
        return Ok(if orbits(&last.actor) {
            Work::Unreadable
        } else {
            Work::Other
        });
    };
    // The card is moved before the child starts, so a move after that is somebody else's.
    let began = record.child.started_at;
    let taken_up = moves.iter().any(|m| {
        m.at > began
            && !orbits(&m.actor)
            && matches!(
                m.to_status,
                TaskStatus::InProgress | TaskStatus::Blocked | TaskStatus::InReview
            )
            && !matches!(
                m.from_status,
                Some(TaskStatus::InProgress | TaskStatus::Blocked)
            )
    });
    Ok(if last.at > began && !taken_up {
        Work::Orbits(Box::new(record))
    } else {
        Work::Other
    })
}

/// Orbit's last report on a Task it worked, as the packet the next launch's prompt carries
/// after a Send back (spec 028 T043). `None` where the work was not Orbit's or no report of it
/// was read.
pub fn packet(
    board: &tervin_work::Store,
    dir: &Path,
    root: &Path,
    task: &Task,
) -> CommandResult<Option<String>> {
    let Work::Orbits(record) = work_under_review(board, dir, root, task)? else {
        return Ok(None);
    };
    let Some(report) = record.report else {
        return Ok(None);
    };
    // The report cannot hold a verify a person ran after it, which can be why it came back.
    let verified: Vec<String> = record
        .verify
        .into_iter()
        .flat_map(|v| std::iter::once(v.sentence).chain(v.reasons))
        .collect();
    let mut bundle =
        agent_runtime::ContextBundle::from_orbit(&report, &verified).map_err(problem)?;
    bundle.fit();
    Ok(Some(bundle.to_prompt()))
}

fn ran(dir: &Path, root: &Path, task: &Task) -> CommandResult<bool> {
    Ok(records(dir)?
        .iter()
        .any(|r| same_root(&r.root, root) && r.task_id == task.id))
}

/// Whether a squash of this candidate into the current branch is `base..candidate` and no more.
/// A squash takes everything since the merge base.
pub fn meets_at_base(
    git: &git_service::GitService,
    root: &Path,
    base: &str,
    candidate: &str,
) -> bool {
    git.merge_base(root, "HEAD", candidate)
        .is_ok_and(|at| at == base)
}

/// What Approve and merge does with Orbit's candidate: cut a branch at it, on the person's
/// press, and squash that. `None` where the work under review is not Orbit's. Nothing is
/// written here.
pub fn cut(
    git: &git_service::GitService,
    board: &tervin_work::Store,
    dir: &Path,
    root: &Path,
    task: &Task,
) -> CommandResult<Option<Cut>> {
    let refuse = |why: String| Err(CommandError::new("orbit_candidate_unmerged", why));
    let record =
        match work_under_review(board, dir, root, task)? {
            Work::Orbits(record) => record,
            Work::Unreadable => return refuse(
                "Orbit put this work in Review and Tervin cannot read its record of the run, so \
                 there is nothing it can merge."
                    .into(),
            ),
            // A Done with nothing merged would be a false record of the run's candidate.
            Work::Other if task.worktree.is_none() && ran(dir, root, task)? => return refuse(
                "The work in Review is not the last Orbit run's, and Tervin has no checkout of \
                 it to merge. Reject or Send back here."
                    .into(),
            ),
            Work::Other => return Ok(None),
        };
    let Some(report) = record.report else {
        return refuse(
            "Tervin has not read Orbit's report of this run, so it cannot name the candidate to \
             merge. Choose the Task in Review again to read it."
                .into(),
        );
    };
    let revision = parse_report(&report).map_err(problem)?.revision;
    let id = |name: Option<String>| name.filter(|n| git_service::is_object_id(n));
    let (Some(base), Some(candidate)) = (id(revision.base), id(revision.candidate)) else {
        return refuse("Orbit's report names no candidate commit to merge.".into());
    };
    if git.resolve_commit(root, &candidate).ok().as_ref() != Some(&candidate) {
        return refuse(format!(
            "Orbit's candidate {candidate} is not in this repository."
        ));
    }
    if let Some(branch) = &revision.branch {
        let pull = board.pull_request(&task.id)?.map(|pr| pr.state);
        if revision.pull_request.is_some()
            || matches!(
                pull,
                Some(PullRequestState::Open | PullRequestState::Merged)
            )
        {
            return refuse(format!(
                "Orbit's branch {branch} has a pull request, which is where it is merged. Then \
                 Reject or Send back here."
            ));
        }
        // A delivery commits the reviewed files again, so its commit is another one. The files
        // are what Review shows.
        let at = format!("refs/heads/{branch}");
        if !safe_branch(branch) || git.resolve_commit(root, &at).is_err() {
            return refuse(format!(
                "Orbit's report names branch {branch:?} for this run, and this repository has no \
                 such branch."
            ));
        }
        if !git.same_tree(root, &at, &candidate) {
            return refuse(format!(
                "Orbit's branch {branch} does not hold the files of its candidate {candidate}, \
                 which are what Review shows. Merge that branch yourself, then Reject or Send \
                 back here."
            ));
        }
    }
    let Some(into) = git.status(root).ok().and_then(|s| s.branch) else {
        return refuse("The project's checkout is not on a branch to merge into.".into());
    };
    if !meets_at_base(git, root, &base, &candidate) {
        return refuse(format!(
            "Orbit started from {base}, which is not where its candidate meets the current \
             branch, so a merge here would not be the changes Review shows. Switch to the branch \
             the run started from."
        ));
    }
    let at = |name: &str| git.resolve_commit(root, &format!("refs/heads/{name}")).ok();
    let waiting = merge_checkout(git, dir, root, &task.id)?
        .filter(|waiting| waiting.candidate == candidate)
        .and_then(|waiting| waiting.made);
    let mut branch = format!("task/{}", task.key);
    let second = format!("{branch}-{}", record.run_id);
    if let Some(waiting) = waiting {
        branch = waiting.branch;
    } else if at(&branch).is_some() {
        branch = second;
        // Whoever made it, and an Approve that was cut short can have: what this deletes
        // after the merge is only ever a branch it made.
        if at(&branch).is_some() {
            return refuse(format!(
                "Branch {branch} already exists. Rename or delete it first."
            ));
        }
    }
    if !safe_branch(&branch) {
        return refuse(format!("{branch} is not a branch name Git takes."));
    }
    Ok(Some(Cut {
        candidate,
        base,
        branch,
        into,
        delivered: revision.branch,
    }))
}

pub async fn report(host: &Host, task: &TaskId) -> CommandResult<ReportView> {
    let record = host.newest(task).await?;
    let (id, asked) = (record.run_id, record.child.row);
    let answer = host.ask(&host.args(&["report", &id], &[])).await?;
    let mut view = ReportView::default();
    if answer.code == Some(3) {
        view.problem = Some(format!("Orbit's report for {id} was not found."));
        return Ok(view);
    }
    if let Some(why) = usage_sentence(answer.code, &record.version) {
        view.problem = Some(why);
        return Ok(view);
    }
    let text = answer.success(&record.version)?;
    let report = parse_report(&text).map_err(problem)?;
    if report.run_id != id {
        return Err(problem("Orbit's report names a different run."));
    }
    view.run_id = id.clone();
    // Orbit lists every review, oldest first, invalidated ones included.
    let review = report
        .reviews
        .iter()
        .rev()
        .find(|r| report.revision.tree.as_deref() == Some(r.tree_hash.as_str()))
        .map_or_else(
            || "no review of this tree stands".into(),
            |r| format!("review {} by {}", r.verdict, r.provider),
        );
    view.sub = format!(
        "Orbit run {id}: {}, {}, {review} (as reported)",
        report.outcome,
        report.evidence_sentence()
    );
    view.note =
        "Orbit's workers ran outside Tervin's hooks; Tervin held none of their actions.".into();
    if report
        .revision
        .base
        .as_deref()
        .is_some_and(git_service::is_object_id)
        && report
            .revision
            .candidate
            .as_deref()
            .is_some_and(git_service::is_object_id)
    {
        view.range = report.range();
    }
    let task = task.clone();
    host.off_thread(move |host| {
        keep_report(host, &id, &asked, text)?;
        let criteria = host.board.criteria(&task)?;
        for item in report.criteria {
            if let Some(c) = criteria.iter().find(|c| c.text == item.statement) {
                view.matched.push(Matched {
                    criterion_id: c.id.clone(),
                    text: c.text.clone(),
                    status: item.status,
                    artifacts: item.artifacts.len(),
                });
            } else {
                view.own += 1;
            }
        }
        if let Some(branch) = report.revision.branch {
            if safe_branch(&branch) {
                // Only the branch: a whole row written back would undo an edit
                // another window saved meanwhile.
                let row = task_row(&host.board, &project_key(&host.root), &task)?;
                if row.branch.as_ref() != Some(&branch) {
                    host.board
                        .set_task_branch(&task, &branch, tervin_core::now())?;
                    (host.changed)();
                }
            } else {
                view.problem = Some(
                    "Orbit reported an unsafe branch name. The Task's branch is unchanged.".into(),
                );
            }
        }
        let row = task_row(&host.board, &project_key(&host.root), &task)?;
        let git = git_service::GitService::new();
        match cut(&git, &host.board, &host.dir, &host.root, &row) {
            Ok(found) => view.cut = found,
            Err(e) => view.cut_problem = Some(e.message),
        }
        Ok(view)
    })
    .await
}

impl VerifyVerdict {
    fn word(self) -> &'static str {
        match self {
            Self::Pass => "PASS",
            Self::Fail => "FAIL",
            Self::Incomplete => "INCOMPLETE",
            Self::NoVerdict => "NO VERDICT",
        }
    }
}

pub async fn verify(host: &Host, task: &TaskId) -> CommandResult<VerifyView> {
    host.binary()?;
    let record = host.newest(task).await?;
    let id = record.run_id;
    let args = host.args(&["verify", &id], &[]);
    let line = format!("orbit {}", args.join(" "));
    host.off_thread(move |h| (h.permit)(&line)).await?;
    let answer = host.ask(&args).await?;
    let verdict = verify_verdict(answer.code);
    let mut reasons = Vec::new();
    let mut tree_hash = None;
    let sentence = if let Some(why) = usage_sentence(answer.code, &record.version) {
        why
    } else {
        match parse_verify(&answer.stdout) {
            Ok(reply) if reply.run_id == id => {
                tree_hash = Some(reply.tree_hash);
                reasons = reply.fail_reasons;
                reasons.extend(reply.incomplete_reasons);
            }
            Ok(_) => return Err(problem("Orbit verify named a different run.")),
            Err(why) if verdict == VerifyVerdict::Pass => return Err(problem(why)),
            Err(why) => {
                reasons.push(why);
                if !answer.stderr.is_empty() {
                    reasons.push(answer.stderr);
                }
            }
        }
        format!(
            "Orbit verify: {} on {}, as reported by orbit",
            verdict.word(),
            tree_hash.as_deref().unwrap_or("an unknown tree")
        )
    };
    let view = VerifyView {
        verdict,
        sentence,
        tree_hash,
        reasons,
    };
    host.off_thread(move |h| {
        h.edit(&id, |r| {
            // A CLI conflict or a crash is no verdict. It must not lift a FAIL that
            // Approve would otherwise have to override.
            let kept = r
                .verify
                .as_ref()
                .is_some_and(|v| v.verdict != VerifyVerdict::Pass);
            if view.verdict != VerifyVerdict::NoVerdict || !kept {
                r.verify = Some(view.clone());
            }
            Ok(())
        })?;
        Ok(view)
    })
    .await
}

// A record keeps the project root as it was opened; a Task keeps its canonical form.
fn same_root(record: &Path, root: &Path) -> bool {
    record == root || project_key(record) == project_key(root)
}

/// A person's reason to go on over a failing `orbit verify`, and the tree of the verify they
/// were shown when they wrote it.
#[derive(Debug, Clone, Deserialize)]
pub struct Override {
    pub reason: String,
    pub tree_hash: Option<String>,
}

const REASON: &str = ". Override reason: ";

/// The note of the Task's newest verdict, where that is an Approve.
pub fn approve_note(board: &tervin_work::Store, task: &TaskId) -> CommandResult<Option<String>> {
    Ok(board
        .verdicts(task)?
        .pop()
        .filter(|v| v.verdict == Verdict::Approve)
        .and_then(|v| v.note))
}

/// Refuse to go on over a failing verify of another tree than the candidate's: Resume can
/// replace the candidate and leaves the last verify, and a reason about that one is not a
/// reason about this.
pub fn verified_this(
    git: &git_service::GitService,
    dir: &Path,
    root: &Path,
    task: &TaskId,
    cut: &Cut,
) -> CommandResult<()> {
    let failed = records(dir)?
        .into_iter()
        .find(|r| same_root(&r.root, root) && r.task_id == *task)
        .and_then(|r| r.verify)
        .filter(|v| matches!(v.verdict, VerifyVerdict::Fail | VerifyVerdict::Incomplete))
        .and_then(|v| v.tree_hash);
    match (failed, git.resolve_tree(root, &cut.candidate)) {
        (Some(tree), Ok(candidate)) if tree != candidate => Err(CommandError::new(
            "orbit_verify_refuses",
            format!(
                "Orbit's last verify was of tree {tree}, and its candidate is now tree \
                 {candidate}. Verify with Orbit again."
            ),
        )),
        _ => Ok(()),
    }
}

/// What Orbit's last verify asks of an Approve or a merge: `None` where it asks nothing, the
/// line to record where a reason answers it, and otherwise a refusal. A reason answers the
/// tree it was written over and no other. `at_approve` is the note of the Approve a merge
/// follows, whose reason stands while the tree is the same.
pub fn approval(
    dir: &Path,
    root: &Path,
    task: &TaskId,
    over: Option<&Override>,
    at_approve: Option<&str>,
) -> CommandResult<Option<String>> {
    // The newest run is the candidate Approve is about; an older run's verdict was
    // about a candidate this one replaced.
    let Some(record) = records(dir)?
        .into_iter()
        .find(|r| same_root(&r.root, root) && r.task_id == *task)
    else {
        return Ok(None);
    };
    let Some(verify) = &record.verify else {
        return Ok(None);
    };
    if !matches!(
        verify.verdict,
        VerifyVerdict::Fail | VerifyVerdict::Incomplete
    ) {
        return Ok(None);
    }
    let given = over.filter(|o| !o.reason.trim().is_empty());
    if let Some(over) = given.filter(|o| o.tree_hash == verify.tree_hash) {
        // One line, which is how it is found again among a note's.
        let reason: Vec<&str> = over.reason.split_whitespace().collect();
        return Ok(Some(format!(
            "{}{REASON}{}",
            verify.sentence,
            reason.join(" ")
        )));
    }
    if verify
        .tree_hash
        .as_deref()
        .is_some_and(|tree| record.answered(at_approve, tree))
    {
        return Ok(None);
    }
    Err(CommandError::new(
        "orbit_verify_refuses",
        format!(
            "{}.\n{}\n{}",
            verify.sentence,
            verify.reasons.join("\n"),
            if given.is_some() {
                "The reason given was for another Orbit verify. Refresh Review, read this one \
                 and give a reason for it."
            } else {
                "Going on needs a reason to override this Orbit verdict."
            }
        ),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fixture without its header line, which names the `orbit` that wrote it.
    fn fixture(text: &str) -> &str {
        let (head, body) = text.split_once('\n').unwrap();
        assert!(head.starts_with("# orbit "), "{head}");
        body
    }

    #[test]
    fn the_first_started_line_names_the_run_id_and_mode() {
        let line = fixture(include_str!("../tests/fixtures/orbit/run-started.ndjson"));
        assert_eq!(
            parse_started(line.lines().next().unwrap()),
            Some(Started {
                run_id: "orb-20261217-044000-a1b2c3".into(),
                mode: "supervised".into(),
            })
        );
        // Not the started line, and an id that would leave the directory it is joined to.
        assert_eq!(
            parse_started(r#"{"type":"progress","run_id":"x","mode":"m"}"#),
            None
        );
        assert_eq!(
            parse_started(r#"{"type":"started","run_id":"../../etc","mode":"m"}"#),
            None
        );
        assert_eq!(parse_started("orbit: starting"), None);
    }

    #[test]
    fn a_detached_reply_names_the_run_id_and_whether_the_service_runs() {
        let reply = parse_detached(fixture(include_str!(
            "../tests/fixtures/orbit/run-detached.json"
        )))
        .unwrap();
        assert_eq!(reply.run_id, "orb-20261217-044000-a1b2c3");
        assert!(reply.detached);
        assert!(reply.service_running);
    }

    #[test]
    fn a_timeline_line_keeps_all_nine_fields_and_its_category_word() {
        let text = fixture(include_str!("../tests/fixtures/orbit/timeline.ndjson"));
        let TimelineLine::Entry(entry) = parse_timeline_line(text.lines().nth(2).unwrap()) else {
            panic!("an entry");
        };
        assert_eq!(entry.key, "u1");
        assert_eq!(entry.at, 1797478802000);
        assert_eq!(entry.time, "2026-12-17T04:40:02.000Z");
        assert_eq!(entry.event, "usage.recorded");
        assert_eq!(entry.category, "cost");
        assert_eq!(entry.kind, "usage");
        assert_eq!(entry.text, "w-1 claude/claude-opus-5-5 spent $0.42");
        assert_eq!(entry.event_id, None);
        assert_eq!(entry.data["cost_usd"], 0.42);
        assert!(known_category(&entry.category));
    }

    #[test]
    fn a_category_word_this_build_does_not_know_is_kept_as_written() {
        let text = fixture(include_str!("../tests/fixtures/orbit/timeline.ndjson"));
        let TimelineLine::Entry(entry) = parse_timeline_line(text.lines().nth(5).unwrap()) else {
            panic!("an entry");
        };
        assert_eq!(entry.category, "telescope");
        assert!(!known_category("telescope"));
        for word in CATEGORIES {
            assert!(known_category(word), "{word}");
        }
    }

    #[test]
    fn a_timeline_line_that_is_not_json_is_one_raw_row() {
        let text = fixture(include_str!("../tests/fixtures/orbit/timeline.ndjson"));
        let last = text.lines().last().unwrap();
        assert_eq!(
            parse_timeline_line(last),
            TimelineLine::Raw(last.to_string())
        );
        // JSON, but not an entry.
        assert_eq!(
            parse_timeline_line(r#"{"key":"k"}"#),
            TimelineLine::Raw(r#"{"key":"k"}"#.into())
        );
    }

    #[test]
    fn a_question_record_maps_one_to_one_onto_a_row() {
        let records = parse_questions(fixture(include_str!(
            "../tests/fixtures/orbit/questions.json"
        )))
        .unwrap();
        assert_eq!(records.len(), 1);
        let q = &records[0];
        assert_eq!(q.id, "q-0a1b2c3d4e5f");
        assert_eq!(q.run_id, "orb-20261217-044000-a1b2c3");
        assert_eq!(q.question, "Which cache should the reader use?");
        assert_eq!(q.options.len(), 2);
        assert_eq!(q.recommendation.as_ref().unwrap().option, "disk");
        assert!(!q.safe_default.as_ref().unwrap().exists);
        assert!(q.material);
        assert_eq!(q.affected, ["AC-1"]);
        assert_eq!(q.status, "open");
        assert_eq!(q.answered_by, None);
        assert!(parse_questions("not json").is_err());
    }

    #[test]
    fn an_inquisitor_reply_without_questions_makes_no_question_and_one_raw_row() {
        let prose = "I think the reader should cache on disk.";
        let reply = parse_grill_reply(prose);
        assert!(reply.questions.is_empty());
        assert_eq!(reply.raw, vec![(String::new(), serde_json::json!(prose))]);
        // An object whose questions are not the inquisitor's shape is the same: one raw row.
        let odd = r#"{"questions":[{"q":"?"}]}"#;
        let reply = parse_grill_reply(odd);
        assert!(reply.questions.is_empty());
        assert_eq!(reply.raw, vec![(String::new(), serde_json::json!(odd))]);

        let full = parse_grill_reply(fixture(include_str!(
            "../tests/fixtures/orbit/inquisitor-reply.json"
        )));
        assert_eq!(full.questions.len(), 2);
        assert!(full.questions[0].material);
        assert!(full.questions[1].safe_default.exists);
        let keys: Vec<&str> = full.raw.iter().map(|(k, _)| k.as_str()).collect();
        assert_eq!(keys, ["facts", "mode", "trigger"]);
    }

    #[test]
    fn a_report_with_a_null_branch_reads_base_dot_dot_candidate() {
        let report = parse_report(fixture(include_str!(
            "../tests/fixtures/orbit/report-null-branch.json"
        )))
        .unwrap();
        assert_eq!(report.revision.branch, None);
        assert_eq!(report.range().as_deref(), Some("BASE..CANDIDATE"));
        let branched =
            parse_report(fixture(include_str!("../tests/fixtures/orbit/report.json"))).unwrap();
        assert_eq!(
            branched.revision.branch.as_deref(),
            Some("orbit/cache-the-reader")
        );
        assert_eq!(branched.range(), None);
    }

    #[test]
    fn a_report_with_null_evidence_says_no_evidence_record() {
        let report = parse_report(fixture(include_str!(
            "../tests/fixtures/orbit/report-null-branch.json"
        )))
        .unwrap();
        assert_eq!(report.evidence_sentence(), "no evidence record");
        let report =
            parse_report(fixture(include_str!("../tests/fixtures/orbit/report.json"))).unwrap();
        // AC-1 and AC-2 are mandatory; AC-3 is not.
        assert_eq!(
            report.evidence_sentence(),
            "2 of 2 mandatory criteria supported"
        );
        assert!(parse_report(r#"{"schema":"orbit.final/2"}"#).is_err());
    }

    /// The words of `CriterionStatus` (`src/evidence/types.ts`), and three Orbit never wrote.
    #[test]
    fn only_supported_counts_and_a_status_tervin_does_not_know_is_named_and_not_counted() {
        let mut report =
            parse_report(fixture(include_str!("../tests/fixtures/orbit/report.json"))).unwrap();
        let mut said = |statuses: &[&str]| {
            let one = report.criteria[0].clone();
            report.criteria = statuses
                .iter()
                .map(|status| ReportCriterion {
                    status: (*status).into(),
                    ..one.clone()
                })
                .collect();
            report.evidence_sentence()
        };
        assert_eq!(
            said(&["supported", "unsupported", "unverified", "blocked"]),
            "1 of 4 mandatory criteria supported"
        );
        assert_eq!(
            said(&["supported", "PASS", "waived\n", "PASS"]),
            "1 of 4 mandatory criteria supported, with statuses Tervin does not know: \"PASS\", \"waived\\n\""
        );
    }

    #[test]
    fn exit_0_is_ok_10_13_and_20_are_interrupted_11_12_and_others_failed() {
        assert_eq!(outcome_for_exit(Some(0)), Outcome::Ok);
        for code in [10, 13, 20] {
            assert_eq!(outcome_for_exit(Some(code)), Outcome::Interrupted, "{code}");
        }
        for code in [1, 2, 3, 4, 5, 7, 11, 12, 14, 15, 99] {
            assert_eq!(outcome_for_exit(Some(code)), Outcome::Failed, "{code}");
        }
        assert_eq!(outcome_for_exit(None), Outcome::Unobserved);
    }

    #[test]
    fn exit_2_is_drawn_as_usage_with_the_version_named() {
        let said = usage_sentence(Some(2), "0.2.2").unwrap();
        assert!(said.contains("0.2.2"), "{said}");
        assert!(said.contains("usage"), "{said}");
        assert!(!said.to_lowercase().contains("failed"), "{said}");
        assert_eq!(usage_sentence(Some(1), "0.2.2"), None);
        assert_eq!(usage_sentence(None, "0.2.2"), None);
    }

    #[test]
    fn verify_exit_14_is_fail_and_15_is_incomplete() {
        assert_eq!(verify_verdict(Some(0)), VerifyVerdict::Pass);
        assert_eq!(verify_verdict(Some(14)), VerifyVerdict::Fail);
        assert_eq!(verify_verdict(Some(15)), VerifyVerdict::Incomplete);
        assert_eq!(verify_verdict(Some(3)), VerifyVerdict::NoVerdict);
        assert_eq!(verify_verdict(None), VerifyVerdict::NoVerdict);
        let reply = parse_verify(fixture(include_str!(
            "../tests/fixtures/orbit/verify-fail.json"
        )))
        .unwrap();
        assert_eq!(reply.verdict, "FAIL");
        assert_eq!(reply.fail_reasons, ["AC-1: check unit failed"]);
    }

    #[test]
    fn a_doctor_reply_lists_each_failing_check_with_its_fix() {
        let reply = parse_doctor(fixture(include_str!(
            "../tests/fixtures/orbit/doctor.no-config.json"
        )))
        .unwrap();
        assert!(!reply.ok);
        let failing: Vec<(&str, Option<&str>)> = reply
            .failing()
            .iter()
            .map(|c| (c.id.as_str(), c.fix.as_deref()))
            .collect();
        assert_eq!(failing.len(), 2, "{failing:?}");
        assert_eq!(failing[0].0, "config");
        assert!(failing[0].1.unwrap().contains("orbit init"));
        let ready =
            parse_doctor(fixture(include_str!("../tests/fixtures/orbit/doctor.json"))).unwrap();
        assert!(ready.ok);
        assert!(ready.failing().is_empty());
    }

    #[test]
    fn each_orbit_state_maps_to_exactly_one_pill_word() {
        for state in [
            "CREATED",
            "PREFLIGHT",
            "CONTRACTING",
            "PLANNING",
            "IMPLEMENTING",
            "VERIFYING",
            "REVIEWING",
            "DELIVERING",
            "AWAITING_CI",
            "INQUISITION",
            "DIAGNOSING",
            "REPAIRING",
            "RECOVERING",
        ] {
            assert_eq!(pill(state, 0), Pill::Running, "{state}");
        }
        assert_eq!(pill("BLOCKED", 1), Pill::WaitingOnYou);
        assert_eq!(pill("BLOCKED", 0), Pill::Paused);
        assert_eq!(pill("SUCCEEDED", 0), Pill::WaitingOnYou);
        assert_eq!(pill("EXHAUSTED", 0), Pill::Failed);
        assert_eq!(pill("IMPOSSIBLE", 0), Pill::Failed);
        assert_eq!(pill("CANCELLED", 0), Pill::Paused);
        assert_eq!(Pill::Running.word(), "Running");
        assert_eq!(Pill::WaitingOnYou.word(), "Waiting on you");
        assert_eq!(Pill::Paused.word(), "Paused");
        assert_eq!(Pill::Failed.word(), "Failed");
    }

    #[test]
    fn a_config_digest_is_the_sha256_of_the_bytes_read() {
        assert_eq!(
            config_digest(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            config_digest(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
}
