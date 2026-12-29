//! Consent, supervision and observations for stack-partner (spec 026 US5–US8).

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io::{self, Read};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, LazyLock};
use std::thread;
use std::time::{Duration, Instant};

use block_engine::run::{Actor, Gate, Outcome, Run};
use git_service::{DiffMode, GitService};
use jiff::ZonedDateTime;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tervin_core::requests::{asked, Feature, To};
use tervin_core::{binaries::run_briefly_for_status, now, RunId, TaskId, Timestamp};
use tervin_work::findings::{read_findings, FindingsRead};
use tervin_work::{FindingState, KeptFinding, Task};

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::lane_findings::PARTNER_PREFIX;
use crate::work::task_row;

const MIB: u64 = 1024 * 1024;
const POLL: Duration = Duration::from_millis(25);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Review,
    Implement,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Agent {
    Codex,
    Muse,
}

impl Agent {
    pub fn name(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Muse => "muse",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Draft {
    pub mode: Mode,
    pub agent: Agent,
    pub spec: Option<String>,
    pub scopes: Vec<String>,
    pub base: Option<String>,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub timeout: Option<u32>,
}

/// Put a line to Tervin Rules in the checkout it starts in, on the press.
pub type Permit = Arc<dyn Fn(&str, &Path) -> CommandResult<Gate> + Send + Sync>;

/// The reason Tervin Rules would deny a line in the checkout it starts in, or nothing.
pub type Preview = Arc<dyn Fn(&str, &Path) -> Option<String> + Send + Sync>;

#[derive(Clone)]
pub struct Host {
    pub stack: Result<PathBuf, String>,
    pub board: Arc<tervin_work::Store>,
    pub store: Arc<block_engine::Store>,
    pub root: PathBuf,
    pub env: Vec<(OsString, OsString)>,
    /// Where `env`'s `STACK_PARTNERS` came from, in a sentence.
    pub partners_from: String,
    pub permit: Permit,
    /// The reason Tervin Rules would deny a line, asked with nothing held or recorded, so a
    /// denied launch never draws a sheet the press could only be refused from.
    pub preview: Preview,
    pub changed: Arc<dyn Fn() + Send + Sync>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CheckLine {
    pub prefix: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Sheet {
    pub slug: String,
    pub argv: Vec<String>,
    pub line: String,
    pub branch: Option<String>,
    pub sends_to: String,
    pub sends: Vec<String>,
    pub allowed_by: CheckLine,
    /// Where the `STACK_PARTNERS` that line was printed under came from.
    pub partners_from: String,
    pub confirm: bool,
    pub refusal: Option<String>,
    pub ledger: String,
    pub requested: Vec<String>,
    /// [`Host::mark`] of what this sheet was drawn from, for the press to send back.
    pub mark: String,
    /// Where the wrapper runs: a review's Task checkout when it has one, otherwise the project.
    #[serde(skip)]
    pub checkout: PathBuf,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Shown {
    pub draft: Draft,
    pub slug: String,
    pub line: String,
    pub mark: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RunView {
    pub task_id: String,
    pub mode: Mode,
    pub agent: Agent,
    pub slug: String,
    pub line: String,
    pub started_at: String,
    pub running: bool,
    pub stopped: bool,
    pub exit: Option<i32>,
    pub sentence: Option<String>,
    pub printed: Vec<String>,
    pub state_dir: Option<String>,
    pub looked: Option<String>,
    pub answer: Option<PartnerAnswer>,
    pub observed: Option<Observed>,
    pub sends_to: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Observed {
    pub branch: String,
    pub worktree: String,
    pub cut_by: String,
    pub sentence: String,
    pub paths: Vec<String>,
    pub differ: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PartnerAnswer {
    Findings(PartnerFindings),
    Result(PartnerResult),
    Invalid { schema: String, violation: String },
    Missing { last_error_line: Option<String> },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PartnerFindings {
    pub findings: Vec<PartnerFinding>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PartnerFinding {
    pub severity: Severity,
    pub file: String,
    pub line: i64,
    pub failing_case: String,
    pub evidence: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "lowercase")]
pub enum Severity {
    Critical,
    High,
    Medium,
    Low,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PartnerResult {
    pub status: ResultStatus,
    pub summary: String,
    pub files_changed: Vec<String>,
    pub checks_run: Vec<CheckRun>,
    pub open_questions: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "lowercase")]
pub enum ResultStatus {
    Done,
    Partial,
    Blocked,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CheckRun {
    pub command: String,
    pub passed: bool,
}

const MAX_FINDINGS: usize = 10;
const MAX_CASE: usize = 400;
const MAX_EVIDENCE: usize = 600;
const MAX_SUMMARY: usize = 600;
const MAX_FILES: usize = 60;
const MAX_CHECKS: usize = 10;
const MAX_QUESTIONS: usize = 5;
const MAX_QUESTION: usize = 300;

pub fn findings_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["findings"],
        "properties": {
            "findings": {
                "type": "array", "maxItems": MAX_FINDINGS,
                "items": {
                    "type": "object", "additionalProperties": false,
                    "required": ["severity", "file", "line", "failing_case", "evidence"],
                    "properties": {
                        "severity": { "type": "string", "enum": ["critical", "high", "medium", "low"] },
                        "file": { "type": "string" },
                        "line": { "type": "integer" },
                        "failing_case": { "type": "string", "maxLength": MAX_CASE },
                        "evidence": { "type": "string", "maxLength": MAX_EVIDENCE }
                    }
                }
            }
        }
    })
}

pub fn result_schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["status", "summary", "files_changed", "checks_run", "open_questions"],
        "properties": {
            "status": { "type": "string", "enum": ["done", "partial", "blocked"] },
            "summary": { "type": "string", "maxLength": MAX_SUMMARY },
            "files_changed": { "type": "array", "items": { "type": "string" }, "maxItems": MAX_FILES },
            "checks_run": {
                "type": "array", "maxItems": MAX_CHECKS,
                "items": {
                    "type": "object", "additionalProperties": false, "required": ["command", "passed"],
                    "properties": { "command": { "type": "string" }, "passed": { "type": "boolean" } }
                }
            },
            "open_questions": {
                "type": "array", "items": { "type": "string", "maxLength": MAX_QUESTION },
                "maxItems": MAX_QUESTIONS
            }
        }
    })
}

fn bound(field: &str, count: usize, max: usize) -> Result<(), String> {
    if count > max {
        return Err(format!(
            "{field} has length {count}, exceeding the limit of {max}"
        ));
    }
    Ok(())
}

// Serde also accepts positional arrays for structs and {"done":null} for a unit
// variant. Neither representation belongs to the wrapper's JSON schemas.
fn check_shape(bytes: &[u8], answer: &impl Serialize) -> Result<(), String> {
    let input: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let expected = serde_json::to_value(answer).map_err(|e| e.to_string())?;
    if input != expected {
        return Err("expected objects with named fields and string enum values".into());
    }
    Ok(())
}

fn parse_answer(bytes: &[u8], mode: Mode) -> Result<PartnerAnswer, String> {
    match mode {
        Mode::Review => {
            let answer: PartnerFindings =
                serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
            bound("findings", answer.findings.len(), MAX_FINDINGS)?;
            for finding in &answer.findings {
                bound(
                    "failing_case",
                    finding.failing_case.chars().count(),
                    MAX_CASE,
                )?;
                bound("evidence", finding.evidence.chars().count(), MAX_EVIDENCE)?;
            }
            check_shape(bytes, &answer)?;
            Ok(PartnerAnswer::Findings(answer))
        }
        Mode::Implement => {
            let answer: PartnerResult = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
            bound("summary", answer.summary.chars().count(), MAX_SUMMARY)?;
            bound("files_changed", answer.files_changed.len(), MAX_FILES)?;
            bound("checks_run", answer.checks_run.len(), MAX_CHECKS)?;
            bound("open_questions", answer.open_questions.len(), MAX_QUESTIONS)?;
            for question in &answer.open_questions {
                bound(
                    "open_questions entry",
                    question.chars().count(),
                    MAX_QUESTION,
                )?;
            }
            check_shape(bytes, &answer)?;
            Ok(PartnerAnswer::Result(answer))
        }
    }
}

/// A regular file, opened without blocking: a FIFO named `last.json` would otherwise hold the
/// read, and with it the Run's seal, until something wrote to it.
pub(crate) fn open_regular(path: &Path) -> io::Result<File> {
    use std::os::unix::fs::OpenOptionsExt;
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(path)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other(format!(
            "{} is not a regular file",
            path.file_name().and_then(OsStr::to_str).unwrap_or_default()
        )));
    }
    Ok(file)
}

fn last_error_line(dir: &Path) -> Option<String> {
    use std::io::{Seek, SeekFrom};
    let mut file = open_regular(&dir.join("stderr.log")).ok()?;
    // The last line that names an error is near the end; the whole log can be any size.
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(MIB))).ok()?;
    let mut tail = Vec::new();
    file.take(MIB).read_to_end(&mut tail).ok()?;
    tail.rsplit(|b| *b == b'\n')
        .filter_map(|line| {
            let line = String::from_utf8_lossy(line);
            let lower = line.to_ascii_lowercase();
            ["error", "quota", "denied", "refused", "failed", "unauthori"]
                .iter()
                .any(|word| lower.contains(word))
                .then(|| line.trim_end_matches('\r').chars().take(240).collect())
        })
        .next()
}

pub fn read_answer(dir: &Path, mode: Mode) -> PartnerAnswer {
    let invalid = |violation| PartnerAnswer::Invalid {
        schema: match mode {
            Mode::Review => "findings",
            Mode::Implement => "result",
        }
        .into(),
        violation,
    };
    let file = match open_regular(&dir.join("last.json")) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return PartnerAnswer::Missing {
                last_error_line: last_error_line(dir),
            };
        }
        Err(e) => return invalid(e.to_string()),
    };
    match file.metadata() {
        Ok(meta) if meta.len() > MIB => return invalid("last.json exceeds 1 MiB".into()),
        Err(e) => return invalid(e.to_string()),
        _ => {}
    }
    let mut bytes = Vec::new();
    if let Err(e) = file.take(MIB).read_to_end(&mut bytes) {
        return invalid(e.to_string());
    }
    parse_answer(&bytes, mode).unwrap_or_else(invalid)
}

pub fn invalid_row(schema: &str, violation: &str) -> String {
    format!("last.json does not match stack-partner's {schema} schema: {violation}")
}

pub fn result_rows(agent: Agent, result: &PartnerResult) -> Vec<String> {
    let status = match result.status {
        ResultStatus::Done => "done",
        ResultStatus::Partial => "partial",
        ResultStatus::Blocked => "blocked",
    };
    let checks: Vec<_> = result
        .checks_run
        .iter()
        .map(|check| {
            let verdict = if check.passed { "passed" } else { "failed" };
            format!("{}: reported {verdict}", check.command)
        })
        .collect();
    let list = |items: &[String], separator: &str| {
        if items.is_empty() {
            "none".into()
        } else {
            items.join(separator)
        }
    };
    let prefix = format!("{}, through stack-partner (self-reported): ", agent.name());
    vec![
        format!("{prefix}status: {status}"),
        format!("{prefix}summary: {}", result.summary),
        format!(
            "{prefix}files_changed: {}",
            list(&result.files_changed, ", ")
        ),
        format!("{prefix}checks_run: {}", list(&checks, "; ")),
        format!(
            "{prefix}open_questions: {}",
            list(&result.open_questions, "; ")
        ),
    ]
}

pub fn paths_differ(reported: &[String], observed: &[String]) -> Option<String> {
    let reported: BTreeSet<_> = reported.iter().map(String::as_str).collect();
    let observed: BTreeSet<_> = observed.iter().map(String::as_str).collect();
    let mut parts = Vec::new();
    for (label, paths) in [
        ("observed but not reported", observed.difference(&reported)),
        ("reported but not observed", reported.difference(&observed)),
    ] {
        let names = paths.copied().collect::<Vec<_>>();
        if !names.is_empty() {
            parts.push(format!("{label}: {}", names.join(", ")));
        }
    }
    (!parts.is_empty()).then(|| parts.join("; "))
}

pub fn exit_sentence(
    mode: Mode,
    agent: Agent,
    exit: Option<i32>,
    stdout: &str,
    last_stderr: &str,
    events_opened: bool,
    worktree: Option<&str>,
) -> String {
    let agent = agent.name();
    let mut sentence = match exit {
        Some(0) if mode == Mode::Review => {
            let count = stdout.lines().find_map(|line| {
                line.strip_prefix("findings:")?.split_whitespace().next()?.parse::<usize>().ok()
            }).unwrap_or(0);
            if count == 1 {
                format!("{agent} returned 1 candidate finding. It does not count until it is verified.")
            } else {
                format!("{agent} returned {count} candidate findings. None counts until it is verified.")
            }
        }
        Some(0) => "stack-partner exited 0.".into(),
        Some(1) => "stack-partner could not start the run".into(),
        Some(2) => "stack-partner refused the request before any partner ran".into(),
        Some(3) => format!("{agent} is not allowed here"),
        Some(4) => format!("{agent} is not installed, or no longer takes a flag stack-partner uses"),
        Some(5) => format!("The review produced no usable findings: {last_stderr}. This is not a clean review."),
        Some(6) => format!(
            "{agent} changed paths outside the scope. stack-partner committed nothing; the changes are in {}.",
            worktree.unwrap_or("the partner worktree")
        ),
        Some(7) => format!("{agent} changed nothing."),
        Some(8) => format!("{agent} was unavailable earlier in this session, so stack-partner skipped it"),
        Some(9) => "stack-partner could not read or write its run ledger".into(),
        Some(code) => format!("stack-partner ended with exit {code}, which it does not document."),
        None => "The run ended without an exit status.".into(),
    };
    if matches!(exit, Some(1..=4 | 8 | 9)) {
        sentence.push_str(&format!(": {last_stderr}. "));
        sentence.push_str(if events_opened {
            "The partner was started."
        } else {
            "Nothing was sent."
        });
    }
    if mode == Mode::Implement
        && matches!(exit, Some(0 | 6 | 7))
        && stdout.contains("timed out after")
    {
        sentence.push_str(" The partner hit its time limit; what it had changed was kept.");
    }
    sentence
}

fn variable<'a>(env: &'a [(OsString, OsString)], key: &str) -> Option<&'a OsStr> {
    env.iter()
        .rev()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_os_str())
        .filter(|v| !v.is_empty())
}

fn home(env: &[(OsString, OsString)]) -> &Path {
    Path::new(variable(env, "HOME").unwrap_or_else(|| OsStr::new("/")))
}

fn state_base(env: &[(OsString, OsString)]) -> PathBuf {
    if let Some(state) = variable(env, "STACK_PARTNER_STATE") {
        return state.into();
    }
    variable(env, "XDG_STATE_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home(env).join(".local/state"))
        .join("stack/partner")
}

pub fn state_dir(
    env: &[(OsString, OsString)],
    repo: &str,
    agent: &str,
    slug: &str,
    stdout: &str,
) -> Result<PathBuf, PathBuf> {
    let base = state_base(env);
    let name = format!("{repo}-{agent}-{slug}");
    let suffix = stdout.lines().rev().find_map(|line| {
        let id = line.strip_prefix("run: ")?.split_whitespace().next()?;
        let (_, hex) = id.rsplit_once('-')?;
        (hex.len() == 8 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then_some(hex)
    });
    // With an id, a different directory could belong to another run in the same second.
    if let Some(hex) = suffix {
        let path = base.join(format!("{name}-{hex}"));
        return if path.is_dir() { Ok(path) } else { Err(path) };
    }
    let plain = base.join(&name);
    if plain.is_dir() {
        return Ok(plain);
    }
    let prefix = format!("{name}-");
    let mut matches = fs::read_dir(base)
        .map_err(|_| plain.clone())?
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(&prefix))
        .map(|entry| entry.path())
        .filter(|path| path.is_dir());
    match (matches.next(), matches.next()) {
        (Some(path), None) => Ok(path),
        _ => Err(plain),
    }
}

fn slug_key(key: &str) -> String {
    key.to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_lowercase() || c.is_ascii_digit() {
                c
            } else {
                '-'
            }
        })
        .collect()
}

const STAMP: &str = "%Y%m%d-%H%M%S";

pub fn slug(key: &str, at: ZonedDateTime) -> String {
    format!("{}-{}", slug_key(key), at.strftime(STAMP))
}

fn valid_slug(key: &str, slug: &str) -> bool {
    slug.strip_prefix(&slug_key(key))
        .and_then(|tail| tail.strip_prefix('-'))
        .is_some_and(|stamp| {
            stamp.len() == 15
                && jiff::civil::DateTime::strptime(STAMP, stamp)
                    .is_ok_and(|at| at.strftime(STAMP).to_string() == stamp)
        })
}

fn draft_error(why: &str) -> CommandError {
    CommandError::new("partner_draft", why)
}

impl Draft {
    fn validate(&self) -> CommandResult<()> {
        if self.mode == Mode::Implement {
            if self.spec.as_deref().is_none_or(str::is_empty) {
                return Err(draft_error("An implement run needs a spec file."));
            }
            if self.scopes.is_empty() || self.scopes.iter().any(String::is_empty) {
                return Err(draft_error(
                    "An implement run needs at least one scope glob.",
                ));
            }
        }
        for value in self
            .spec
            .iter()
            .chain(&self.scopes)
            .chain(&self.base)
            .chain(&self.model)
            .chain(&self.effort)
        {
            if value.contains(['\0', '\n', '\r']) {
                return Err(draft_error(
                    "A partner argument cannot contain a NUL or a newline.",
                ));
            }
        }
        // The wrapper hands the brief to `cat`, which reads `-` as stdin.
        if self
            .spec
            .as_deref()
            .is_some_and(|spec| spec.starts_with('-'))
        {
            return Err(draft_error("A spec file's name cannot start with -."));
        }
        if let Some(model) = &self.model {
            if !model.starts_with(|c: char| c.is_ascii_alphanumeric())
                || !model
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._:/-".contains(&b))
            {
                return Err(draft_error("Choose a model id starting with a letter or digit and containing only letters, digits, . _ : / or -."));
            }
        }
        if let Some(effort) = self.effort.as_deref() {
            if !matches!(
                effort,
                "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
            ) {
                return Err(draft_error(
                    "Choose minimal, low, medium, high, xhigh or max effort.",
                ));
            }
        }
        Ok(())
    }

    fn argv(&self, stack: &Path, slug: &str) -> CommandResult<Vec<String>> {
        let program = std::path::absolute(stack.join("bin/stack-partner"))?;
        let program = program
            .to_str()
            .filter(|s| !s.contains(['\0', '\n', '\r']))
            .ok_or_else(|| draft_error("The stack-partner path cannot be shown on one line."))?;
        let mode = match self.mode {
            Mode::Review => "review",
            Mode::Implement => "implement",
        };
        let mut words = vec![
            program.into(),
            mode.into(),
            self.agent.name().into(),
            "--slug".into(),
            slug.into(),
        ];
        let mut option =
            |flag: &str, value: &str| words.extend([flag.to_string(), value.to_string()]);
        if let Some(spec) = &self.spec {
            option("--spec", spec);
        }
        match self.mode {
            Mode::Implement => {
                for glob in &self.scopes {
                    option("--scope", glob);
                }
            }
            Mode::Review => {
                if let Some(base) = &self.base {
                    option("--base", base);
                }
            }
        }
        if let Some(model) = &self.model {
            option("--model", model);
        }
        if let Some(effort) = &self.effort {
            option("--effort", effort);
        }
        if let Some(timeout) = self.timeout {
            option("--timeout", &timeout.to_string());
        }
        Ok(words)
    }
}

fn command_line(argv: &[String]) -> String {
    argv.iter()
        .map(|word| {
            if !word.is_empty()
                && word
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_./:=@%+,-".contains(&b))
            {
                word.clone()
            } else {
                format!("'{}'", word.replace('\'', "'\\''"))
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn wrapper(program: &Path, root: &Path, env: &[(OsString, OsString)]) -> Command {
    let mut command = Command::new(program);
    command
        .current_dir(root)
        .env_clear()
        .envs(env.iter().map(|(key, value)| (key, value)))
        .stdin(Stdio::null());
    // It finds its repository from where it starts, as Tervin found the one the sheet names.
    for variable in git_service::REPOSITORY_VARIABLES {
        command.env_remove(variable);
    }
    command
}

pub fn check_lines(
    stack: &Path,
    project: &Path,
    env: &[(OsString, OsString)],
    agent: Option<Agent>,
) -> Vec<CheckLine> {
    let Ok(program) = std::path::absolute(stack.join("bin/stack-partner")) else {
        return Vec::new();
    };
    let mut command = wrapper(&program, project, env);
    command.arg("check");
    if let Some(agent) = agent {
        command.arg(agent.name());
    }
    let Some((_, bytes)) = run_briefly_for_status(&mut command, Duration::from_secs(10)) else {
        return Vec::new();
    };
    String::from_utf8_lossy(&bytes)
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| {
            let prefix = match line.split_once(':') {
                Some((prefix @ ("ok" | "off" | "MISSING" | "skipped"), _)) => prefix,
                _ => "other",
            };
            CheckLine {
                prefix: prefix.into(),
                line: line.into(),
            }
        })
        .collect()
}

fn allowed_by(host: &Host, checkout: &Path, agent: Agent) -> CheckLine {
    let stack = match &host.stack {
        Ok(stack) => stack,
        Err(why) => {
            return CheckLine {
                prefix: "other".into(),
                line: why.clone(),
            }
        }
    };
    let lines = check_lines(stack, checkout, &host.env, Some(agent));
    lines
        .iter()
        .find(|line| line.prefix != "other")
        .or_else(|| lines.first())
        .cloned()
        .unwrap_or_else(|| CheckLine {
            prefix: "other".into(),
            line: "stack-partner check printed nothing".into(),
        })
}

fn requested(mode: Mode, agent: Agent) -> Vec<String> {
    let flags = match (agent, mode) {
        (Agent::Codex, Mode::Review) => "--sandbox read-only",
        (Agent::Codex, Mode::Implement) => "--sandbox workspace-write",
        (Agent::Muse, Mode::Review) => "--disable-write --disable-shell",
        (Agent::Muse, Mode::Implement) => "write and shell allowed",
    };
    vec![format!("{flags} (requested by stack-partner)")]
}

/// The wrapper's own name for the repository: its checkout's folder name.
fn repo(checkout: &Path) -> &str {
    checkout
        .file_name()
        .and_then(OsStr::to_str)
        .unwrap_or_default()
}

/// The brief as given, and where it leads when that is outside the checkout: the wrapper reads it
/// through any link.
fn brief_line(checkout: &Path, spec: &str) -> String {
    let inside = fs::canonicalize(checkout).unwrap_or_else(|_| checkout.to_path_buf());
    match fs::canonicalize(checkout.join(spec)) {
        Ok(target) if !target.starts_with(&inside) && target != checkout.join(spec) => {
            format!("{spec}, which leads to {}", target.display())
        }
        _ => spec.to_string(),
    }
}

/// What a run would send, read when the sheet is drawn and again before one starts (#937).
#[derive(Debug)]
struct Reading {
    head: Option<String>,
    /// Where a review's diff starts: `<base>...HEAD` reads from the commit the two last shared, so
    /// a base that moves on without changing that leaves the diff as it was.
    from: Option<String>,
    brief: Option<Vec<u8>>,
    /// The directory itself, since another one can be put at the same path.
    place: Option<(PathBuf, u64, u64)>,
}

impl Reading {
    fn now(draft: &Draft, checkout: &Path) -> Self {
        use std::os::unix::fs::MetadataExt;
        let git = GitService::new();
        // Found as the wrapper finds its default.
        let base = (draft.mode == Mode::Review).then(|| {
            let named = draft.base.clone();
            named
                .or_else(|| git.origin_default(checkout))
                .unwrap_or_else(|| "main".into())
        });
        let brief = draft.spec.as_ref().and_then(|spec| {
            let mut file = open_regular(&checkout.join(spec)).ok()?;
            let (mut hash, mut chunk) = (Sha256::new(), [0; 8192]);
            // In pieces: a brief can be a link to a file of any size.
            loop {
                match file.read(&mut chunk).ok()? {
                    0 => break Some(hash.finalize().to_vec()),
                    n => hash.update(&chunk[..n]),
                }
            }
        });
        let head = git.head_commit(checkout);
        let from = base
            .zip(head.as_deref())
            .and_then(|(base, head)| git.merge_base(checkout, &base, head).ok());
        Self {
            head,
            from,
            brief,
            place: fs::canonicalize(checkout).ok().and_then(|path| {
                let at = fs::metadata(&path).ok()?;
                Some((path, at.dev(), at.ino()))
            }),
        }
    }

    /// Why nothing can be confirmed: what could not be read cannot be seen to change either.
    fn unread(&self, draft: &Draft, checkout: &Path) -> Option<String> {
        let at = checkout.display();
        if self.head.is_none() || self.place.is_none() {
            return Some(format!("Git finds no commit checked out in {at}."));
        }
        if draft.mode == Mode::Review && self.from.is_none() {
            let base = draft.base.as_deref().unwrap_or("origin/HEAD or main");
            return Some(format!(
                "Git finds nothing to compare in {at}: {base}...HEAD has no start."
            ));
        }
        let spec = draft.spec.as_ref().filter(|_| self.brief.is_none())?;
        Some(format!("The brief {spec} is not a file Tervin can read."))
    }
}

impl Host {
    /// One value for what was read and for what the sheet says of where the code goes.
    fn mark(&self, draft: &Draft, slug: &str, checkout: &Path, read: &Reading) -> String {
        let to = self.sends_to(draft.agent);
        let sends = self.sends(draft, slug, checkout, read.head.as_deref());
        crate::handoff_snapshots::sha256_hex(&format!("{read:?} {to:?} {sends:?}"))
    }

    fn sends_to(&self, agent: Agent) -> String {
        match agent {
            Agent::Codex => "OpenAI, through codex".into(),
            Agent::Muse => {
                let on = variable(&self.env, "STACK_MUSE_CONTRIBUTOR") == Some(OsStr::new("on"));
                format!(
                    "Meta, through muse, Contributor mode {}",
                    if on { "on" } else { "off" }
                )
            }
        }
    }

    fn sends(&self, draft: &Draft, slug: &str, checkout: &Path, head: Option<&str>) -> Vec<String> {
        // As short as Git writes a commit in a very large repository.
        let head = head.map_or("no commit", |head| head.get(..12).unwrap_or(head));
        let mut sends: Vec<_> = draft
            .spec
            .iter()
            .map(|spec| brief_line(checkout, spec))
            .collect();
        sends.push(match draft.mode {
            Mode::Review => format!(
                "the diff {}...HEAD in {}, where HEAD is {head}",
                draft.base.as_deref().unwrap_or("origin/HEAD or main"),
                checkout.display()
            ),
            Mode::Implement => {
                let worktree = state_base(&self.env)
                    .join("worktrees")
                    .join(format!("{}-{slug}", repo(checkout)));
                format!(
                    "and whatever the partner reads under {}, cut from {head}",
                    worktree.display()
                )
            }
        });
        sends
    }

    fn ledger(&self) -> String {
        let config = variable(&self.env, "CLAUDE_CONFIG_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| home(&self.env).join(".claude"));
        format!(
            "stack-partner records this run in {}",
            config.join("stack/partner-ledger.jsonl").display()
        )
    }
}

fn sheet_changed() -> CommandError {
    CommandError::new(
        "partner_line_changed",
        "The checkout, its commits or the brief changed since this sheet was drawn. Nothing was \
         started. Open the sheet again to read what would be sent now.",
    )
}

fn line_changed() -> CommandError {
    CommandError::new(
        "partner_line_changed",
        "The command changed. Read the sheet again.",
    )
}

/// Where a run starts. A review reads `<base>...HEAD`, so it is where the Task's change is, and the
/// project never stands in for a checkout that is gone: its diff is not the Task's (#937). Neither
/// does a directory left at that path, which Git would read as part of the repository around it.
fn checkout_of(host: &Host, task: &Task, mode: Mode) -> CommandResult<PathBuf> {
    let Some(tree) = task.worktree.as_deref().filter(|_| mode == Mode::Review) else {
        return Ok(host.root.clone());
    };
    let top = GitService::new().repo_root(Path::new(tree));
    let same = |top: PathBuf| fs::canonicalize(top).ok() == fs::canonicalize(tree).ok();
    if top.is_some_and(same) {
        return Ok(PathBuf::from(tree));
    }
    Err(CommandError::new(
        "partner_checkout_gone",
        format!(
            "This Task's checkout {tree} is not there, so there is nothing of the Task's to \
             review. Nothing was started."
        ),
    ))
}

fn prepare(
    host: &Host,
    task: &TaskId,
    draft: &Draft,
    shown: Option<&Shown>,
) -> CommandResult<Sheet> {
    let task = task_row(&host.board, &host.root.display().to_string(), task)?;
    let slug = match shown {
        Some(shown) if valid_slug(&task.key, &shown.slug) => shown.slug.clone(),
        Some(_) => return Err(line_changed()),
        None => slug(&task.key, ZonedDateTime::now()),
    };
    draft.validate()?;
    let implement = draft.mode == Mode::Implement;
    let checkout = checkout_of(host, &task, draft.mode)?;
    let asking = match implement {
        true => {
            let asked = crate::clarify::asked(&host.board, &host.store, &task.project_root);
            crate::work::feature_questions_open(&host.board, &task, &asked)?
        }
        false => None,
    };
    let branch = implement.then(|| format!("partner/{}/{slug}", draft.agent.name()));
    let mut refusal = task.branch.filter(|_| implement).map(|name| format!(
        "This Task already has branch {name}. A partner run cuts its own branch from HEAD; hand off before launching, or file a new Task."
    ))
    .or(asking)
    // No partner is Claude Code, so none can be held to the slice it would implement.
    .or_else(|| {
        (implement && crate::unknot::slice_of(&task.body).is_some())
            .then(|| crate::work::SLICE_HOST.to_string())
    });
    let argv = match &host.stack {
        Ok(stack) => draft.argv(stack, &slug)?,
        Err(_) => Vec::new(),
    };
    let line = command_line(&argv);
    if shown.is_some_and(|shown| shown.line != line) {
        return Err(line_changed());
    }
    let read = Reading::now(draft, &checkout);
    let mark = host.mark(draft, &slug, &checkout, &read);
    if shown.is_some_and(|shown| shown.mark != mark) {
        return Err(sheet_changed());
    }
    if let Some(reason) = (!line.is_empty())
        .then(|| (host.preview)(&line, &checkout))
        .flatten()
    {
        return Err(CommandError::new(
            "rules",
            format!("Tervin Rules would stop it: {reason}"),
        ));
    }
    if implement && refusal.is_none() && !GitService::new().status(&host.root)?.files.is_empty() {
        refusal = Some(
            "The working tree has uncommitted changes; stack-partner refuses to start on one"
                .into(),
        );
    }
    let refusal = refusal.or_else(|| read.unread(draft, &checkout));
    let allowed_by = allowed_by(host, &checkout, draft.agent);
    Ok(Sheet {
        sends_to: host.sends_to(draft.agent),
        sends: host.sends(draft, &slug, &checkout, read.head.as_deref()),
        mark,
        ledger: host.ledger(),
        requested: requested(draft.mode, draft.agent),
        confirm: refusal.is_none() && allowed_by.prefix == "ok",
        refusal,
        allowed_by,
        partners_from: host.partners_from.clone(),
        branch,
        slug,
        argv,
        line,
        checkout,
    })
}

pub async fn sheet(host: &Host, task: &TaskId, draft: &Draft) -> CommandResult<Sheet> {
    let (host, task, draft) = (host.clone(), task.clone(), draft.clone());
    blocking(move || prepare(&host, &task, &draft, None)).await
}

#[derive(Clone)]
struct Entry {
    view: RunView,
    checkout: PathBuf,
    started_at: Timestamp,
    gate: Gate,
    pgid: Option<i32>,
    stopped_at: Option<Instant>,
    complete: bool,
}

static RUNS: LazyLock<Mutex<HashMap<String, Entry>>> = LazyLock::new(Mutex::default);
static STARTING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);
static WORKING: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());
/// Every slug launched in this session: one sheet is one run, so a second press of the same
/// sheet cannot start a run that reads the first one's state directory as its own.
static LAUNCHED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);

pub fn observed_working() -> Vec<(String, String)> {
    WORKING.lock().clone()
}

fn run_key(host: &Host, task: &TaskId) -> String {
    format!("{}\0{task}", host.root.display())
}

pub fn view(host: &Host, task: &TaskId) -> Option<RunView> {
    RUNS.lock()
        .get(&run_key(host, task))
        .map(|entry| entry.view.clone())
}

pub fn finished(host: &Host, task: &TaskId, limit: Duration) -> Option<RunView> {
    let key = run_key(host, task);
    let start = Instant::now();
    loop {
        if let Some(entry) = RUNS
            .lock()
            .get(&key)
            .filter(|e| !e.view.running && e.complete)
        {
            return Some(entry.view.clone());
        }
        let remaining = limit.checked_sub(start.elapsed())?;
        thread::sleep(POLL.min(remaining));
    }
}

// macOS timeout leads a second group containing the partner. Hold the wrapper
// stopped while signalling direct child groups so it cannot reap their leaders.
#[cfg(target_os = "macos")]
fn signal_child_groups(wrapper: i32, signal: i32) {
    let until = Instant::now() + POLL;
    loop {
        // SAFETY: waitid only writes this siginfo_t. WNOWAIT leaves reaping to wait().
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        let result = unsafe {
            libc::waitid(
                libc::P_PID,
                wrapper as libc::id_t,
                &mut info,
                libc::WSTOPPED | libc::WNOHANG | libc::WNOWAIT,
            )
        };
        if result != 0 || Instant::now() >= until {
            return;
        }
        if info.si_pid == wrapper {
            break;
        }
        thread::sleep(Duration::from_millis(1));
    }
    let mut children = [0i32; 32];
    // SAFETY: the kernel gets the byte capacity of the pid buffer. Only groups
    // led by a child of the stopped wrapper are ours to signal.
    let count = unsafe {
        libc::proc_listchildpids(
            wrapper,
            children.as_mut_ptr().cast(),
            std::mem::size_of_val(&children) as i32,
        )
    };
    for pid in children.into_iter().take(count.max(0) as usize) {
        if pid > 1 && unsafe { libc::getpgid(pid) } == pid {
            unsafe { libc::killpg(pid, signal) };
        }
    }
}

fn kill_group(pgid: i32, signal: i32) -> io::Result<()> {
    // SAFETY: RUNS stays locked from looking up this unreaped leader through the
    // signals. Reaping takes that same lock, so the id cannot be reused here.
    #[cfg(target_os = "macos")]
    let paused = unsafe { libc::kill(pgid, libc::SIGSTOP) } == 0;
    #[cfg(target_os = "macos")]
    if paused {
        signal_child_groups(pgid, signal);
    }
    let result = unsafe { libc::killpg(pgid, signal) };
    let error = (result == -1).then(io::Error::last_os_error);
    #[cfg(target_os = "macos")]
    if paused {
        unsafe { libc::kill(pgid, libc::SIGCONT) };
    }
    error.map_or(Ok(()), Err)
}

fn stop_entry(entry: &mut Entry) -> io::Result<()> {
    if let (Some(pgid), None) = (entry.pgid, entry.stopped_at) {
        kill_group(pgid, libc::SIGTERM)?;
        entry.stopped_at = Some(Instant::now());
        entry.view.stopped = true;
    }
    Ok(())
}

/// Stop the run `slug` names, and no later run of the same Task a stale window did not see.
pub fn stop(host: &Host, task: &TaskId, slug: &str) -> CommandResult<()> {
    let absent = || {
        CommandError::new(
            "partner_not_running",
            "No partner run is running for this Task.",
        )
    };
    let mut runs = RUNS.lock();
    let entry = runs
        .get_mut(&run_key(host, task))
        .filter(|entry| entry.pgid.is_some() && entry.view.slug == slug)
        .ok_or_else(absent)?;
    Ok(stop_entry(entry)?)
}

/// What the question before quitting calls each partner running now (#976).
pub fn running_names() -> Vec<String> {
    let runs = RUNS.lock();
    runs.values()
        .filter(|entry| entry.view.running)
        .map(|entry| format!("{} through stack-partner", entry.view.agent.name()))
        .collect()
}

/// On quit: stop every running partner and wait, up to `limit`, for each Run to be sealed.
pub fn stop_all(limit: Duration) {
    for entry in RUNS.lock().values_mut() {
        if let Err(e) = stop_entry(entry) {
            tracing::warn!("Could not stop stack-partner on the way out: {e}");
        }
    }
    let until = Instant::now() + limit;
    while RUNS.lock().values().any(|entry| entry.view.running) && Instant::now() < until {
        thread::sleep(POLL);
    }
}

fn wait(child: &mut Child, key: &str) -> Option<Entry> {
    loop {
        let mut runs = RUNS.lock();
        let entry = runs.get_mut(key)?;
        let exit = match child.try_wait() {
            Ok(None) => {
                if entry
                    .stopped_at
                    .is_some_and(|at| at.elapsed() >= Duration::from_secs(5))
                {
                    if let Some(pgid) = entry.pgid {
                        let _ = kill_group(pgid, libc::SIGKILL);
                    }
                    let _ = child.kill();
                }
                drop(runs);
                thread::sleep(POLL);
                continue;
            }
            Ok(Some(status)) => status.code(),
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => {
                tracing::warn!("Could not wait for stack-partner: {e}");
                None
            }
        };
        entry.pgid = None;
        if !entry.view.stopped {
            entry.view.exit = exit;
        }
        return Some(entry.clone());
    }
}

impl Entry {
    fn new(task: &TaskId, draft: &Draft, sheet: &Sheet, gate: Gate) -> Self {
        let started_at = now();
        Self {
            checkout: sheet.checkout.clone(),
            started_at,
            gate,
            pgid: None,
            stopped_at: None,
            complete: false,
            view: RunView {
                task_id: task.to_string(),
                mode: draft.mode,
                agent: draft.agent,
                slug: sheet.slug.clone(),
                line: sheet.line.clone(),
                started_at: started_at.to_rfc3339(),
                running: true,
                stopped: false,
                exit: None,
                sentence: None,
                printed: Vec::new(),
                state_dir: None,
                looked: None,
                answer: None,
                observed: None,
                sends_to: sheet.sends_to.clone(),
            },
        }
    }

    fn ledger_row(&self, host: &Host, task: &TaskId, outcome: Outcome) -> Run {
        let view = &self.view;
        let root = host.root.display().to_string();
        let cwd = self.checkout.display().to_string();
        Run {
            id: RunId::new(),
            parent_id: None,
            actor: Actor::Human,
            intent: view.line.clone(),
            cwd,
            repo_root: Some(root),
            worktree: view.observed.as_ref().map(|o| o.worktree.clone()),
            branch: view.observed.as_ref().map(|o| o.branch.clone()),
            started_at: self.started_at,
            ended_at: now(),
            exit_code: view.exit,
            outcome,
            gate: self.gate,
            thread_id: None,
            block_id: None,
            cost_json: None,
            task_id: Some(task.clone()),
            spec_hash: None,
            role_id: None,
            role_name: None,
        }
    }

    /// A finished review's findings, on the Task it was asked about, every one a candidate
    /// (spec 043 US2). Only while that Task still holds the checkout the partner read.
    fn keep_findings(&self, host: &Host, task: &TaskId) -> Result<(), String> {
        let (Some(0), Some(PartnerAnswer::Findings(answer))) = (self.view.exit, &self.view.answer)
        else {
            return Ok(());
        };
        if answer.findings.is_empty() {
            return Ok(());
        }
        let checkout = self.checkout.display().to_string();
        let holds = host
            .board
            .task(task)
            .map_err(|e| format!("The board could not keep these findings: {e}"))?
            .is_some_and(|task| task.worktree.as_deref() == Some(checkout.as_str()));
        if !holds {
            return Err(format!(
                "These findings are not kept on the Task: it does not hold {checkout}, which the \
                 partner read."
            ));
        }
        let bytes = serde_json::to_vec(answer).map_err(|e| e.to_string())?;
        let (findings, not_drawn) = match read_findings(&bytes) {
            FindingsRead::Findings {
                findings,
                not_drawn,
                ..
            } => (findings, not_drawn),
            FindingsRead::Raw { reason, .. } => {
                return Err(format!("These findings are not kept on the Task: {reason}"))
            }
        };
        let created_at = now();
        let kept: Vec<_> = findings
            .into_iter()
            .map(|finding| KeptFinding {
                id: tervin_work::mint_id("fnd"),
                task_id: task.clone(),
                run_id: self.view.slug.clone(),
                reviewer: format!("{PARTNER_PREFIX}{}", self.view.agent.name()),
                head: None,
                finding,
                // The partner read its own `<base>...HEAD`, not the diff the window draws, so
                // there is no hunk of that diff to name and no mark to compare with it.
                patch: None,
                diff_mark: String::new(),
                not_drawn,
                state: FindingState::Candidate,
                judged_by: None,
                judged_at: None,
                created_at,
            })
            .collect();
        host.board
            .save_findings(&kept)
            .map_err(|e| format!("The board could not keep these findings: {e}"))
    }

    fn finish(mut self, host: &Host, task: &TaskId, outcome: Outcome) {
        let mut errors = Vec::new();
        if let Some(observed) = &self.view.observed {
            if let Err(e) =
                host.board
                    .set_task_checkout(task, &observed.branch, &observed.worktree, now())
            {
                errors.push(format!("Could not save the Task's checkout: {e}"));
            }
        }
        if let Err(e) = host.store.append_run(&self.ledger_row(host, task, outcome)) {
            errors.push(format!("Could not seal the partner run: {e}"));
        }
        if let Err(e) = self.keep_findings(host, task) {
            errors.push(e);
        }
        if self.view.exit == Some(0)
            && matches!(
                self.view.answer,
                Some(PartnerAnswer::Findings(_) | PartnerAnswer::Result(_))
            )
        {
            let agent = self.view.agent.name();
            let mut days = WORKING.lock();
            days.retain(|(name, _)| name != agent);
            days.push((agent.into(), ZonedDateTime::now().date().to_string()));
        }
        self.complete = errors.is_empty();
        for error in errors {
            tracing::warn!("{error}");
            self.view
                .sentence
                .get_or_insert_default()
                .push_str(&format!(" {error}"));
        }
        self.view.running = false;
        RUNS.lock().insert(run_key(host, task), self);
        (host.changed)();
    }
}

struct Base {
    head: String,
    branch: String,
}

fn already_running() -> CommandError {
    CommandError::new(
        "partner_running",
        "A partner run is already running for this Task.",
    )
}

pub async fn launch(host: &Arc<Host>, task: &TaskId, shown: &Shown) -> CommandResult<()> {
    let (host, task, shown) = (host.clone(), task.clone(), shown.clone());
    blocking(move || {
        // Reserve just this Task while Rules decides, without holding the process lock.
        let key = run_key(&host, &task);
        if !STARTING.lock().insert(key.clone()) {
            return Err(already_running());
        }
        let result = start(host, task, shown, &key);
        STARTING.lock().remove(&key);
        result
    })
    .await
}

fn start(host: Arc<Host>, task: TaskId, shown: Shown, key: &str) -> CommandResult<()> {
    if RUNS.lock().get(key).is_some_and(|entry| entry.view.running) {
        return Err(already_running());
    }
    let launched = format!("{key}\0{}", shown.slug);
    if LAUNCHED.lock().contains(&launched) {
        return Err(line_changed());
    }
    let sheet = prepare(&host, &task, &shown.draft, Some(&shown))?;
    if !sheet.confirm {
        return Err(CommandError::new(
            "partner_refused",
            sheet.refusal.unwrap_or(sheet.allowed_by.line),
        ));
    }
    let (program, args) = sheet.argv.split_first().ok_or_else(line_changed)?;
    let gate = (host.permit)(&sheet.line, &sheet.checkout)?;
    let base = if sheet.branch.is_some() {
        let status = GitService::new().status(&host.root)?;
        status.head_sha.map(|head| Base {
            head,
            branch: status.branch.unwrap_or_else(|| "HEAD".into()),
        })
    } else {
        None
    };
    let mut command = wrapper(Path::new(program), &sheet.checkout, &host.env);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);

    if !LAUNCHED.lock().insert(launched) {
        return Err(line_changed());
    }
    // Allocate the supervisor before the process so a thread creation failure cannot orphan it.
    let (started, ready) = std::sync::mpsc::channel();
    thread::Builder::new()
        .name("stack-partner".into())
        .spawn(move || {
            // The rules can take as long as a person does, so this is looked at last of all.
            let again = task_row(&host.board, &host.root.display().to_string(), &task)
                .and_then(|task| checkout_of(&host, &task, shown.draft.mode))
                .map(|checkout| {
                    let read = Reading::now(&shown.draft, &checkout);
                    host.mark(&shown.draft, &sheet.slug, &checkout, &read)
                });
            if again.ok().as_ref() != Some(&sheet.mark) {
                let _ = started.send(Err(sheet_changed()));
                return;
            }
            let mut entry = Entry::new(&task, &shown.draft, &sheet, gate);
            match command.spawn() {
                Ok(child) => {
                    asked(Feature::Partner, "stack-partner", To::Unknown);
                    entry.pgid = Some(child.id() as i32);
                    RUNS.lock().insert(run_key(&host, &task), entry);
                    let _ = started.send(Ok(()));
                    supervise(&host, &task, child, base, sheet.branch);
                }
                Err(e) => {
                    let error = CommandError::new(
                        "partner_spawn",
                        format!("Could not start stack-partner: {e}"),
                    );
                    entry.view.sentence = Some(error.message.clone());
                    entry.finish(&host, &task, Outcome::Failed);
                    let _ = started.send(Err(error));
                }
            }
        })?;
    ready.recv()?
}

fn worktree_changes(
    git: &GitService,
    worktree: &Path,
    base: &Base,
    tip: Option<String>,
) -> Result<(String, Vec<String>), git_service::GitError> {
    let files = git.status(worktree)?.files;
    let mut paths: BTreeSet<_> = files
        .iter()
        .filter(|file| !file.path.ends_with('/'))
        .map(|file| file.path.clone())
        .collect();
    // Status groups untracked directories. Count the files as the wrapper's --untracked-files=all does.
    if paths.len() < files.len() {
        for path in git.changed_paths(worktree, None)? {
            if files
                .iter()
                .any(|file| file.path.ends_with('/') && path.starts_with(&file.path))
            {
                paths.insert(path);
            }
        }
    }
    let tip = tip.ok_or_else(|| {
        git_service::GitError::Refused("The partner branch has no commit.".into())
    })?;
    let sentence = if tip == base.head {
        let n = paths.len();
        let noun = if n == 1 { "path" } else { "paths" };
        format!(
            "no commit; {n} {noun} changed and uncommitted in {}",
            worktree.display()
        )
    } else {
        let n = git.commits_since(worktree, &base.head)?;
        let range = DiffMode::Range {
            base: base.head.clone(),
            candidate: tip,
        };
        paths.extend(
            git.diff(worktree, range, "")?
                .into_iter()
                .map(|file| file.path),
        );
        let noun = if n == 1 { "commit" } else { "commits" };
        format!("{n} {noun} ahead of {}", base.branch)
    };
    Ok((sentence, paths.into_iter().collect()))
}

fn observe(
    root: &Path,
    branch: String,
    base: Base,
    answer: Option<&PartnerAnswer>,
) -> Option<Observed> {
    let git = GitService::new();
    let trees = match git.worktrees(root) {
        Ok(trees) => trees,
        Err(e) => {
            tracing::warn!("Could not list partner worktrees: {e}");
            return None;
        }
    };
    let tree = trees
        .into_iter()
        .find(|tree| tree.branch.as_deref() == Some(&branch))?;
    let (sentence, paths, differ) =
        match worktree_changes(&git, Path::new(&tree.path), &base, tree.head_sha) {
            Ok((sentence, paths)) => {
                let differ = match answer {
                    Some(PartnerAnswer::Result(result)) => {
                        paths_differ(&result.files_changed, &paths)
                    }
                    _ => None,
                };
                (sentence, paths, differ)
            }
            Err(e) => (
                format!("Could not read the changes in the partner worktree: {e}"),
                Vec::new(),
                None,
            ),
        };
    Some(Observed {
        branch,
        worktree: tree.path,
        cut_by: format!(
            "branch cut by stack-partner from {:.7}, not by a Tervin launch",
            base.head
        ),
        sentence,
        paths,
        differ,
    })
}

fn capture(child: &mut Child) -> impl FnOnce() -> (String, String) {
    let (done, drained) = std::sync::mpsc::channel();
    let stdout = Arc::new(Mutex::new(Vec::new()));
    let stderr = Arc::new(Mutex::new(VecDeque::new()));
    if let Some(mut pipe) = child.stdout.take() {
        let (out, done) = (stdout.clone(), done.clone());
        thread::spawn(move || {
            let mut chunk = [0; 8192];
            while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                let mut out = out.lock();
                let keep = n.min(MIB as usize - out.len());
                out.extend_from_slice(&chunk[..keep]);
            }
            let _ = done.send(());
        });
    }
    if let Some(pipe) = child.stderr.take() {
        let err = stderr.clone();
        thread::spawn(move || {
            let keep = |line: &[u8]| {
                let mut err = err.lock();
                if err.len() == 64 {
                    err.pop_front();
                }
                err.push_back(
                    String::from_utf8_lossy(line)
                        .trim_end_matches('\r')
                        .to_owned(),
                );
            };
            // Each line is cut at 4 KiB as it arrives: a newline-free stream must not grow it.
            let (mut pipe, mut chunk, mut line) = (pipe, [0; 8192], Vec::new());
            while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                for piece in chunk[..n].split_inclusive(|b| *b == b'\n') {
                    let room = 4096usize.saturating_sub(line.len());
                    let body = piece.strip_suffix(b"\n").unwrap_or(piece);
                    line.extend_from_slice(&body[..body.len().min(room)]);
                    if piece.ends_with(b"\n") {
                        keep(&line);
                        line.clear();
                    }
                }
            }
            if !line.is_empty() {
                keep(&line);
            }
            let _ = done.send(());
        });
    }
    move || {
        // A descendant can inherit the pipes and outlive the wrapper.
        let until = Instant::now() + Duration::from_secs(2);
        for _ in 0..2 {
            let _ = drained.recv_timeout(until.saturating_duration_since(Instant::now()));
        }
        let out = String::from_utf8_lossy(&stdout.lock()).into_owned();
        let lines = stderr.lock();
        let last = lines
            .iter()
            .rev()
            .find(|line| !line.trim().is_empty())
            .map(String::as_str)
            .unwrap_or_default();
        (
            out,
            last.strip_prefix("stack-partner: ")
                .unwrap_or(last)
                .to_string(),
        )
    }
}

fn supervise(
    host: &Host,
    task: &TaskId,
    mut child: Child,
    base: Option<Base>,
    branch: Option<String>,
) {
    let captured = capture(&mut child);
    let Some(mut entry) = wait(&mut child, &run_key(host, task)) else {
        return;
    };
    let (stdout, last) = captured();
    let view = &mut entry.view;
    view.printed = stdout.lines().map(String::from).collect();
    let mut events_opened = false;
    match state_dir(
        &host.env,
        repo(&entry.checkout),
        view.agent.name(),
        &view.slug,
        &stdout,
    ) {
        Ok(dir) => {
            view.state_dir = Some(dir.display().to_string());
            events_opened = dir.join("events.jsonl").exists();
            if events_opened {
                view.answer = Some(read_answer(&dir, view.mode));
            }
        }
        Err(path) => view.looked = Some(path.display().to_string()),
    }
    if let (Some(branch), Some(base)) = (branch, base) {
        view.observed = observe(&host.root, branch, base, view.answer.as_ref());
    }
    let mut sentence = if view.stopped {
        "stopped by you; no exit status was observed".into()
    } else {
        exit_sentence(
            view.mode,
            view.agent,
            view.exit,
            &stdout,
            &last,
            events_opened,
            view.observed.as_ref().map(|o| o.worktree.as_str()),
        )
    };
    if let (Some(0), Some(observed)) = (view.exit, &view.observed) {
        sentence.push(' ');
        sentence.push_str(&observed.sentence);
    }
    view.sentence = Some(sentence);
    let outcome = match view.exit {
        Some(0) => Outcome::Ok,
        None => Outcome::Interrupted,
        Some(_) => Outcome::Failed,
    };
    entry.finish(host, task, outcome);
}
