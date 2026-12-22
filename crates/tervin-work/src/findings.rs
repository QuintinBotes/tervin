//! The one findings shape, `tervin.findings/v1` (spec 043 US2), and the three shapes that read
//! into it.
//!
//! A reviewer is a program the person names; what it prints is its claim, and this module only
//! reads it. Three shapes existed before this one and disagreed (stack-partner's
//! `findings.schema.json`, review-voice's `ReviewReport`, and spec 026's lane rows), so the
//! reader takes each without losing a field: stack-partner's `file` is `path` and its
//! `failing_case` doubles as `text`, review-voice's `findingId` is `id` and its `runId` is the
//! reviewer's run, and a lane row is already a subset. Anything else is not guessed at: it is
//! one raw row with the reason, and no finding is drawn from it.
//!
//! **Tervin's fields are never read from a reviewer.** `state`, `verified_by` and `at` are
//! Tervin's record of what a person or a check did, so a reviewer that sends them is not
//! believed: [`ReviewFinding`] has no field for any of them, and every finding read here is a
//! candidate until something outside the reviewer verifies it.
//!
//! **Severity is the reviewer's word and is kept verbatim.** stack-partner's four and
//! review-voice's three are different scales, and mapping one onto the other would be Tervin's
//! claim about a judgement it did not make.
//!
//! Pure: no file, no process, no store. The caller reads the output, to its own bound.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The literal a reviewer names to say it speaks this shape.
pub const SCHEMA: &str = "tervin.findings/v1";

/// The most findings one run draws: ten times stack-partner's own cap of 10, and past what a
/// person reads under a diff. The rest are counted, never dropped silently (FR-004).
pub const MAX_FINDINGS: usize = 100;

/// `text` and `evidence` are cut here: stack-partner's own `evidence` limit (FR-004).
pub const MAX_TEXT_CHARS: usize = 600;

/// `failing_case` is cut here: stack-partner's own limit (FR-004).
pub const MAX_FAILING_CASE_CHARS: usize = 400;

/// Which side of the diff a finding's line number counts on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    New,
    Old,
}

/// One finding, as the reviewer stated it, with the cuts Tervin made named.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReviewFinding {
    pub id: Option<String>,
    pub path: String,
    pub line: u64,
    pub end_line: Option<u64>,
    /// `new` when the reviewer did not say: a reviewer reads the change, and the change is
    /// the new side.
    pub side: Side,
    pub severity: Option<String>,
    pub text: String,
    pub failing_case: Option<String>,
    pub evidence: Option<String>,
    /// The fields cut to their cap, by name, so a cut text is never drawn as the whole of it.
    pub cut: Vec<String>,
}

/// The reviewer as it names itself. The row is filed under the configured name, not this.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ReviewerSelf {
    pub name: Option<String>,
    pub version: Option<String>,
    pub run_id: Option<String>,
}

/// What a reviewer's output read as.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FindingsRead {
    Findings {
        reviewer: ReviewerSelf,
        /// The commit the reviewer says it read, when it says.
        head: Option<String>,
        findings: Vec<ReviewFinding>,
        /// Findings past [`MAX_FINDINGS`], counted.
        not_drawn: usize,
    },
    /// Not the shape. The output is kept, decoded lossily, beside the reason.
    Raw { reason: String, text: String },
}

/// Read one reviewer's standard output.
pub fn read_findings(bytes: &[u8]) -> FindingsRead {
    let raw = |reason: String| FindingsRead::Raw {
        reason,
        text: String::from_utf8_lossy(bytes).into_owned(),
    };
    let value: Value = match serde_json::from_slice(bytes) {
        Ok(value) => value,
        Err(e) => return raw(format!("The output is not one JSON value: {e}.")),
    };
    let Value::Object(top) = value else {
        return raw("The output is JSON but not an object.".to_string());
    };
    match top.get("schema") {
        None => {}
        Some(Value::String(schema)) if schema == SCHEMA => {}
        Some(other) => return raw(format!("It names the schema {other}, not \"{SCHEMA}\".")),
    }
    let Some(Value::Array(items)) = top.get("findings") else {
        return raw("It has no `findings` array.".to_string());
    };
    let reviewer = match reviewer_self(&top) {
        Ok(reviewer) => reviewer,
        Err(reason) => return raw(reason),
    };
    let head = match optional_string(&top, "head") {
        Ok(head) => head,
        Err(reason) => return raw(reason),
    };
    let mut findings = Vec::with_capacity(items.len().min(MAX_FINDINGS));
    // Every item is read, not only the drawn ones: output with a malformed finding anywhere
    // is not the shape, and drawing the first hundred of it would draw from partial output.
    for (i, item) in items.iter().enumerate() {
        match finding(item) {
            Ok(found) => {
                if findings.len() < MAX_FINDINGS {
                    findings.push(found);
                }
            }
            Err(reason) => return raw(format!("Finding {}: {reason}", i + 1)),
        }
    }
    FindingsRead::Findings {
        reviewer,
        head,
        not_drawn: items.len().saturating_sub(MAX_FINDINGS),
        findings,
    }
}

fn reviewer_self(top: &Map<String, Value>) -> Result<ReviewerSelf, String> {
    let mut reviewer = match top.get("reviewer") {
        None => ReviewerSelf::default(),
        Some(Value::Object(fields)) => ReviewerSelf {
            name: optional_string(fields, "name")?,
            version: optional_string(fields, "version")?,
            run_id: optional_string(fields, "run_id")?,
        },
        Some(_) => return Err("`reviewer` is not an object.".to_string()),
    };
    // review-voice's `ReviewReport` names its run at the top level.
    if reviewer.run_id.is_none() {
        reviewer.run_id = optional_string(top, "runId")?;
    }
    Ok(reviewer)
}

fn finding(item: &Value) -> Result<ReviewFinding, String> {
    let Value::Object(fields) = item else {
        return Err("not an object.".to_string());
    };
    let path = optional_string(fields, "path")?
        .or(optional_string(fields, "file")?)
        .filter(|path| !path.is_empty())
        .ok_or("no `path` (or `file`).")?;
    let line = optional_number(fields, "line")?.ok_or("no `line`.")?;
    let side = match optional_string(fields, "side")?.as_deref() {
        None | Some("new") => Side::New,
        Some("old") => Side::Old,
        Some(other) => return Err(format!("`side` is {other:?}, not \"new\" or \"old\".")),
    };
    let failing_case = optional_string(fields, "failing_case")?;
    let text = optional_string(fields, "text")?
        .or_else(|| failing_case.clone())
        .ok_or("no `text` (or `failing_case`).")?;
    let mut cut = Vec::new();
    let mut capped = |name: &'static str, value: Option<String>, max: usize| {
        value.map(|value| {
            if value.chars().count() > max {
                cut.push(name.to_string());
                value.chars().take(max).collect()
            } else {
                value
            }
        })
    };
    let text = capped("text", Some(text), MAX_TEXT_CHARS).unwrap_or_default();
    let evidence = capped(
        "evidence",
        optional_string(fields, "evidence")?,
        MAX_TEXT_CHARS,
    );
    let failing_case = capped("failing_case", failing_case, MAX_FAILING_CASE_CHARS);
    Ok(ReviewFinding {
        id: optional_string(fields, "id")?.or(optional_string(fields, "findingId")?),
        path,
        line,
        end_line: optional_number(fields, "end_line")?,
        side,
        severity: optional_string(fields, "severity")?,
        text,
        failing_case,
        evidence,
        cut,
    })
}

/// A field that is absent or null is `None`; one of another type is not the shape.
fn optional_string(fields: &Map<String, Value>, key: &str) -> Result<Option<String>, String> {
    match fields.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(format!("`{key}` is not a string.")),
    }
}

fn optional_number(fields: &Map<String, Value>, key: &str) -> Result<Option<u64>, String> {
    match fields.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_u64()
            .map(Some)
            .ok_or_else(|| format!("`{key}` is not a whole number.")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(json: &str) -> FindingsRead {
        read_findings(json.as_bytes())
    }

    fn findings(json: &str) -> (ReviewerSelf, Option<String>, Vec<ReviewFinding>, usize) {
        match read(json) {
            FindingsRead::Findings {
                reviewer,
                head,
                findings,
                not_drawn,
            } => (reviewer, head, findings, not_drawn),
            raw => panic!("read as raw: {raw:?}"),
        }
    }

    #[test]
    fn each_of_the_three_existing_shapes_reads_into_the_one_shape_without_losing_a_field() {
        // stack-partner, `findings.schema.json`: every field required, `file` for the path.
        let (_, _, partner, _) = findings(
            r#"{"findings":[{"severity":"high","file":"src/a.rs","line":12,
                "failing_case":"an empty list returns 1","evidence":"line 12 reads xs[0]"}]}"#,
        );
        assert_eq!(
            partner,
            vec![ReviewFinding {
                id: None,
                path: "src/a.rs".into(),
                line: 12,
                end_line: None,
                side: Side::New,
                severity: Some("high".into()),
                text: "an empty list returns 1".into(),
                failing_case: Some("an empty list returns 1".into()),
                evidence: Some("line 12 reads xs[0]".into()),
                cut: vec![],
            }]
        );

        // review-voice's `ReviewReport`: `findingId`, its own tier word, and the run at the top.
        let (reviewer, head, voice, _) = findings(
            r#"{"exitCode":0,"runId":"rv-7","head":"abc123","runDir":"/x","scope":"diff",
                "findings":[{"findingId":"f-1","severity":"blocking","path":"src/b.rs",
                "line":3,"text":"the guard is inverted"}],"held":[],"verdict":"comment"}"#,
        );
        assert_eq!(reviewer.run_id.as_deref(), Some("rv-7"));
        assert_eq!(head.as_deref(), Some("abc123"));
        assert_eq!(voice[0].id.as_deref(), Some("f-1"));
        assert_eq!(voice[0].severity.as_deref(), Some("blocking"));
        assert_eq!((voice[0].path.as_str(), voice[0].line), ("src/b.rs", 3));
        assert_eq!(voice[0].text, "the guard is inverted");

        // Spec 026's lane rows, a subset.
        let (_, _, lane, _) = findings(
            r#"{"findings":[{"path":"c.ts","line":9,"text":"t","failing_case":"pnpm test c"}]}"#,
        );
        assert_eq!(
            (lane[0].text.as_str(), lane[0].failing_case.as_deref()),
            ("t", Some("pnpm test c"))
        );

        // The one shape itself, every field.
        let (reviewer, head, own, _) = findings(
            r#"{"schema":"tervin.findings/v1","reviewer":{"name":"bugbot","version":"2.1","run_id":"r9"},
                "head":"def456","findings":[{"id":"x","path":"d.rs","line":4,"end_line":6,
                "side":"old","severity":"minor","text":"t","failing_case":"f","evidence":"e"}]}"#,
        );
        assert_eq!(
            reviewer,
            ReviewerSelf {
                name: Some("bugbot".into()),
                version: Some("2.1".into()),
                run_id: Some("r9".into())
            }
        );
        assert_eq!(head.as_deref(), Some("def456"));
        assert_eq!(
            own[0],
            ReviewFinding {
                id: Some("x".into()),
                path: "d.rs".into(),
                line: 4,
                end_line: Some(6),
                side: Side::Old,
                severity: Some("minor".into()),
                text: "t".into(),
                failing_case: Some("f".into()),
                evidence: Some("e".into()),
                cut: vec![],
            }
        );
    }

    #[test]
    fn output_that_is_not_the_shape_is_one_raw_row() {
        for (output, why) in [
            ("I found two problems.", "not one JSON value"),
            ("[1,2]", "not an object"),
            (r#"{"schema":"other/v2","findings":[]}"#, "names the schema"),
            (r#"{"results":[]}"#, "no `findings` array"),
            (r#"{"findings":[{"path":"a","text":"t"}]}"#, "no `line`"),
            (
                r#"{"findings":[{"path":"a","line":-1,"text":"t"}]}"#,
                "whole number",
            ),
            (r#"{"findings":[{"path":"a","line":1}]}"#, "no `text`"),
            (
                r#"{"findings":[{"path":"a","line":1,"text":"t","side":"left"}]}"#,
                "`side`",
            ),
            (
                r#"{"findings":[{"path":"a","line":1,"text":"t","severity":3}]}"#,
                "`severity`",
            ),
        ] {
            match read(output) {
                FindingsRead::Raw { reason, text } => {
                    assert!(reason.contains(why), "{output}: {reason}");
                    assert_eq!(text, output, "the output is kept as it came");
                }
                read => panic!("{output} read as findings: {read:?}"),
            }
        }
    }

    #[test]
    fn a_malformed_finding_past_the_drawn_hundred_still_makes_the_output_raw() {
        let mut items: Vec<String> = (1..=120)
            .map(|i| format!(r#"{{"path":"a","line":{i},"text":"t"}}"#))
            .collect();
        items[110] = r#"{"path":"a","text":"no line"}"#.into();
        let output = format!(r#"{{"findings":[{}]}}"#, items.join(","));
        assert!(matches!(read(&output), FindingsRead::Raw { .. }));
    }

    #[test]
    fn severity_is_kept_verbatim_and_never_mapped() {
        for word in ["critical", "important", "Sev-2", "nit"] {
            let (_, _, found, _) = findings(&format!(
                r#"{{"findings":[{{"path":"a","line":1,"text":"t","severity":"{word}"}}]}}"#
            ));
            assert_eq!(found[0].severity.as_deref(), Some(word));
        }
    }

    #[test]
    fn state_or_verified_by_sent_by_a_reviewer_is_ignored() {
        let (_, _, found, _) = findings(
            r#"{"findings":[{"path":"a","line":1,"text":"t","state":"verified",
                "verified_by":"person","at":"2026-01-01T00:00:00Z"}]}"#,
        );
        let drawn = serde_json::to_value(&found[0]).unwrap();
        for key in ["state", "verified_by", "at"] {
            assert!(drawn.get(key).is_none(), "{key} came through: {drawn}");
        }
    }

    #[test]
    fn text_and_evidence_over_600_and_failing_case_over_400_are_cut_and_marked() {
        let long = |n: usize| "é".repeat(n);
        let (_, _, found, _) = findings(&format!(
            r#"{{"findings":[{{"path":"a","line":1,"text":"{}","evidence":"{}","failing_case":"{}"}}]}}"#,
            long(601),
            long(600),
            long(401)
        ));
        let f = &found[0];
        assert_eq!(f.text.chars().count(), 600);
        assert_eq!(f.evidence.as_ref().unwrap().chars().count(), 600);
        assert_eq!(f.failing_case.as_ref().unwrap().chars().count(), 400);
        assert_eq!(
            f.cut,
            vec!["text", "failing_case"],
            "evidence at 600 is not cut"
        );
    }

    #[test]
    fn more_than_100_findings_keeps_100_and_counts_the_rest() {
        let items: Vec<String> = (1..=150)
            .map(|i| format!(r#"{{"path":"a","line":{i},"text":"t"}}"#))
            .collect();
        let (_, _, found, not_drawn) =
            findings(&format!(r#"{{"findings":[{}]}}"#, items.join(",")));
        assert_eq!(found.len(), 100);
        assert_eq!(found.last().unwrap().line, 100, "the first are drawn");
        assert_eq!(not_drawn, 50);
    }

    #[test]
    fn side_defaults_to_new() {
        let (_, _, found, _) = findings(r#"{"findings":[{"path":"a","line":1,"text":"t"}]}"#);
        assert_eq!(found[0].side, Side::New);
        let (_, _, found, _) =
            findings(r#"{"findings":[{"path":"a","line":1,"text":"t","side":null}]}"#);
        assert_eq!(found[0].side, Side::New);
    }
}
