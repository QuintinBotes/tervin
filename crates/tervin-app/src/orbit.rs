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

    /// "K of M mandatory criteria PASS", or "no evidence record" when there is none.
    pub fn evidence_sentence(&self) -> String {
        if self.evidence.is_none() {
            return "no evidence record".into();
        }
        let mandatory = self.criteria.iter().filter(|c| c.mandatory);
        let (pass, all) = mandatory.fold((0, 0), |(pass, all), c| {
            (pass + usize::from(c.status == "PASS"), all + 1)
        });
        format!("{pass} of {all} mandatory criteria PASS")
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
    let whole = || GrillReply {
        questions: Vec::new(),
        raw: vec![(String::new(), serde_json::Value::String(text.to_string()))],
    };
    let Ok(serde_json::Value::Object(mut object)) = serde_json::from_str(text.trim()) else {
        return whole();
    };
    let Some(questions) = object
        .remove("questions")
        .and_then(|q| serde_json::from_value::<Vec<InquisitorQuestion>>(q).ok())
    else {
        return whole();
    };
    GrillReply {
        questions,
        // `serde_json::Map` is ordered by key, so the rows are too.
        raw: object.into_iter().collect(),
    }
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
        assert_eq!(entry.event, "usage");
        assert_eq!(entry.category, "cost");
        assert_eq!(entry.kind, "usage");
        assert_eq!(entry.text, "implementer spent 0.42 USD");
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
        // AC-1 and AC-2 are mandatory and PASS; AC-3 is not mandatory.
        assert_eq!(report.evidence_sentence(), "2 of 2 mandatory criteria PASS");
        assert!(parse_report(r#"{"schema":"orbit.final/2"}"#).is_err());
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
