//! A Spec's traceability rows: requirement, criterion, Task, test (spec 023 US1).
//!
//! One pure function, so the panel and the findings read one answer and equal inputs give
//! equal rows. It knows nothing of which reader filled its inputs: `.tervin/specs`' own
//! grammar and spec-kit's `FR-`/`SC-` lines arrive as the same two `tervin_core` types.
//!
//! **SCF's `satisfied` is not ported.** SCF counts a planned test path as the third hop; here
//! the tag is `Met` only when a person recorded every linked Task criterion as met, and a
//! Warden word only when Warden answered with an execution id. Anything else is `Open`.

use serde::Serialize;
use tervin_core::work::{Requirement, SpecCriterion};
use tervin_core::Timestamp;

use crate::model::Criterion;

/// The tag for a row any position of which is empty, or whose test nobody observed.
pub const OPEN: &str = "Open";
/// The tag for a row every linked Task criterion of which a person recorded as met.
pub const MET: &str = "Met";
/// The sub of an `Open` row with every position filled and no Warden store to ask.
pub const NO_STORE: &str = "no Warden store; `node scripts/warden.mjs` builds one";

/// Warden's words for a test (spec 019 FR-004), the least good first: a requirement proved by
/// several tests is only as good as its worst.
pub const FAILED: &str = "Failed";
pub const QUARANTINED: &str = "Quarantined";
pub const NOT_TESTED: &str = "Not tested";
pub const UNLINKED: &str = "Unlinked";
pub const OBSERVED_PASSING: &str = "Observed passing";
const WORST_FIRST: [&str; 5] = [FAILED, QUARANTINED, NOT_TESTED, UNLINKED, OBSERVED_PASSING];

/// What Warden said of one test key's latest execution (spec 019). `word` is 019's, drawn
/// verbatim. One that says something ran is an observation only with an `execution_id`, and sets
/// no tag without it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TestAnswer {
    pub key: String,
    pub word: String,
    pub execution_id: Option<String>,
    pub at: Option<Timestamp>,
    /// What the word alone leaves out, the test it is about included.
    pub said: Option<String>,
}

impl TestAnswer {
    fn execution(&self) -> Option<&str> {
        self.execution_id
            .as_deref()
            .filter(|id| !id.trim().is_empty())
    }

    fn stands(&self) -> bool {
        self.execution().is_some() || [NOT_TESTED, UNLINKED].contains(&self.word.as_str())
    }

    fn sub(&self) -> String {
        let day = |at: Timestamp| at.as_jiff().strftime(" on %Y-%m-%d").to_string();
        let per = self.execution().map(|id| {
            let on = self.at.map(day).unwrap_or_default();
            format!("per warden ingest {id}{on}")
        });
        let parts: Vec<String> = per.into_iter().chain(self.said.clone()).collect();
        parts.join(": ")
    }
}

/// One requirement with an id, and each hop a link exists for. An empty list is a hop with
/// no link, which the panel draws as `no criterion`, `no Task` or `not written`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TraceRow {
    pub requirement_id: String,
    pub text: String,
    pub criterion_ids: Vec<String>,
    pub task_keys: Vec<String>,
    pub test_keys: Vec<String>,
    pub tag: String,
    /// Who recorded or observed the tag's state, and when; or which hop is missing.
    pub sub: String,
    /// The execution behind a Warden word.
    pub execution_id: Option<String>,
}

/// The rows for one Spec, one per requirement with an id, in file order.
///
/// `tasks` pairs each Task criterion with its Task's key, which `Criterion` does not carry.
/// `unasked` is why there is no answer of Warden's, on a row that only waits for one.
pub fn rows(
    requirements: &[Requirement],
    criteria: &[SpecCriterion],
    tasks: &[(String, Criterion)],
    answers: &[TestAnswer],
    unasked: &str,
) -> Vec<TraceRow> {
    let mut seen = std::collections::BTreeSet::new();
    let criteria: Vec<_> = criteria
        .iter()
        .filter_map(|c| {
            let id = c.id.as_ref()?;
            seen.insert(id).then_some((id, c))
        })
        .collect();
    let mut rows = Vec::new();
    for requirement in requirements {
        let Some(requirement_id) = &requirement.id else {
            continue;
        };
        let mut criterion_ids = Vec::new();
        let mut test_keys = Vec::new();
        // Each criterion's own chain has to be whole: a test on one and a Task on another
        // prove nothing together.
        let mut untested = Vec::new();
        for &(id, criterion) in &criteria {
            if !criterion.req_refs.contains(requirement_id) {
                continue;
            }
            criterion_ids.push(id.clone());
            match &criterion.test_name {
                Some(key) if !test_keys.contains(key) => test_keys.push(key.clone()),
                Some(_) => {}
                None => untested.push(id.clone()),
            }
        }

        let mut task_keys = Vec::new();
        let mut all_met = true;
        let mut latest = None;
        for (key, criterion) in tasks {
            let Some(id) = &criterion.spec_criterion else {
                continue;
            };
            if !criterion_ids.contains(id) {
                continue;
            }
            if !task_keys.contains(key) {
                task_keys.push(key.clone());
            }
            all_met &= criterion.met_at.is_some();
            latest = latest.max(criterion.met_at);
        }

        let untasked: Vec<String> = criterion_ids
            .iter()
            .filter(|id| {
                !tasks
                    .iter()
                    .any(|(_, c)| c.spec_criterion.as_ref() == Some(*id))
            })
            .cloned()
            .collect();
        let mut execution_id = None;
        let (tag, sub) = if criterion_ids.is_empty() {
            (OPEN, format!("no criterion names {requirement_id}"))
        } else if !untasked.is_empty() {
            (OPEN, format!("no Task names {}", untasked.join(", ")))
        } else if !untested.is_empty() {
            (OPEN, format!("{} names no test", untested.join(", ")))
        } else if let Some(answer) = worst(&test_keys, answers) {
            execution_id = answer.execution().map(str::to_string);
            let mut sub = answer.sub();
            if let Some(at) = latest.filter(|_| all_met) {
                sub.push_str(&format!(
                    "; recorded met {}",
                    at.as_jiff().strftime("%Y-%m-%d")
                ));
            }
            (answer.word.as_str(), sub)
        } else if let Some(at) = latest.filter(|_| all_met) {
            let date = at.as_jiff().strftime("%Y-%m-%d");
            (
                MET,
                format!("met {date}, recorded through `task_criteria_set`"),
            )
        } else {
            (OPEN, unasked.into())
        };
        rows.push(TraceRow {
            requirement_id: requirement_id.clone(),
            text: requirement.text.clone(),
            criterion_ids,
            task_keys,
            test_keys,
            tag: tag.into(),
            sub,
            execution_id,
        });
    }
    rows
}

/// The least good of the answers for `keys`, or `None` where they do not settle the row: passing
/// is claimed only when every one of its tests was seen to pass.
fn worst<'a>(keys: &[String], answers: &'a [TestAnswer]) -> Option<&'a TestAnswer> {
    let found: Vec<_> = keys
        .iter()
        .filter_map(|key| answers.iter().find(|a| a.key == *key && a.stands()))
        .collect();
    let worst = found
        .iter()
        .min_by_key(|a| WORST_FIRST.iter().position(|word| *word == a.word))?;
    (worst.word != OBSERVED_PASSING || found.len() == keys.len()).then_some(*worst)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::TaskId;

    fn req(id: Option<&str>, text: &str) -> Requirement {
        Requirement {
            id: id.map(str::to_string),
            text: text.into(),
        }
    }

    fn crit(id: &str, refs: &[&str], test: Option<&str>) -> SpecCriterion {
        SpecCriterion {
            id: Some(id.into()),
            text: format!("{id} text"),
            met: false,
            test_name: test.map(str::to_string),
            req_refs: refs.iter().map(|r| r.to_string()).collect(),
        }
    }

    fn day(d: i8) -> Timestamp {
        jiff::tz::Offset::UTC
            .to_timestamp(jiff::civil::date(2026, 12, d).at(9, 0, 0, 0))
            .expect("a date")
            .into()
    }

    fn task(key: &str, spec_criterion: &str, met: Option<Timestamp>) -> (String, Criterion) {
        (
            key.into(),
            Criterion {
                id: format!("crit_{key}"),
                task_id: TaskId::from_external(format!("task_{key}")),
                text: "proves it".into(),
                test_name: None,
                met_at: met,
                spec_criterion: Some(spec_criterion.into()),
            },
        )
    }

    const KEY: &str = "ui/src/x.test.ts::name";

    #[test]
    fn a_requirement_with_no_criterion_reads_no_criterion_no_task_not_written_and_open() {
        let rows = rows(&[req(Some("R2"), "Two")], &[], &[], &[], NO_STORE);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].requirement_id, "R2");
        assert_eq!(rows[0].text, "Two");
        assert!(rows[0].criterion_ids.is_empty());
        assert!(rows[0].task_keys.is_empty());
        assert!(rows[0].test_keys.is_empty());
        assert_eq!(rows[0].tag, OPEN);
        assert_eq!(rows[0].sub, "no criterion names R2");
    }

    #[test]
    fn a_criterion_no_task_names_reads_no_task() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[],
            &[],
            NO_STORE,
        );
        assert_eq!(rows[0].criterion_ids, ["C1"]);
        assert!(rows[0].task_keys.is_empty());
        assert_eq!(rows[0].test_keys, [KEY]);
        assert_eq!(rows[0].tag, OPEN);
        assert_eq!(rows[0].sub, "no Task names C1");
    }

    #[test]
    fn an_unmet_task_criterion_with_no_store_is_open_with_the_no_store_sub() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", None)],
            &[],
            NO_STORE,
        );
        assert_eq!(rows[0].task_keys, ["TERV-1"]);
        assert_eq!(rows[0].tag, OPEN);
        assert_eq!(rows[0].sub, NO_STORE);
    }

    #[test]
    fn a_met_task_criterion_is_met_and_its_sub_names_task_criteria_set_and_the_date() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", Some(day(16)))],
            &[],
            NO_STORE,
        );
        assert_eq!(rows[0].tag, MET);
        assert_eq!(
            rows[0].sub,
            "met 2026-12-16, recorded through `task_criteria_set`"
        );
    }

    #[test]
    fn two_tasks_naming_one_criterion_list_both_keys_and_are_met_only_when_both_are() {
        let inputs = |second: Option<Timestamp>| {
            rows(
                &[req(Some("R1"), "One")],
                &[crit("C1", &["R1"], Some(KEY))],
                &[
                    task("TERV-1", "C1", Some(day(15))),
                    task("TERV-2", "C1", second),
                ],
                &[],
                NO_STORE,
            )
        };
        let half = inputs(None);
        assert_eq!(half[0].task_keys, ["TERV-1", "TERV-2"]);
        assert_eq!(half[0].tag, OPEN);
        let both = inputs(Some(day(16)));
        assert_eq!(both[0].tag, MET);
        // The later of the two is when the row became met.
        assert!(both[0].sub.contains("2026-12-16"), "{}", both[0].sub);
    }

    #[test]
    fn a_test_answer_is_the_tag_and_its_sub_names_the_execution_and_date() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", None)],
            &[TestAnswer {
                key: KEY.into(),
                word: "Failed".into(),
                execution_id: Some("EXEC-7".into()),
                at: Some(day(14)),
                said: None,
            }],
            NO_STORE,
        );
        assert_eq!(rows[0].tag, "Failed");
        assert_eq!(rows[0].sub, "per warden ingest EXEC-7 on 2026-12-14");
    }

    #[test]
    fn observed_passing_is_never_the_tag_without_an_execution_id() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", None)],
            &[TestAnswer {
                key: KEY.into(),
                word: "Observed passing".into(),
                execution_id: None,
                at: Some(day(14)),
                said: None,
            }],
            NO_STORE,
        );
        assert_ne!(rows[0].tag, "Observed passing");
        assert_eq!(rows[0].tag, OPEN);
    }

    #[test]
    fn a_task_criterion_naming_a_criterion_the_file_no_longer_writes_is_on_no_row() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C2", Some(day(16)))],
            &[],
            NO_STORE,
        );
        assert!(rows[0].task_keys.is_empty());
        assert!(rows.iter().all(|r| !r.task_keys.contains(&"TERV-1".into())));
    }

    #[test]
    fn a_requirement_without_an_id_has_no_row() {
        let rows = rows(
            &[req(None, "Prose"), req(Some("R1"), "One")],
            &[],
            &[],
            &[],
            NO_STORE,
        );
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].requirement_id, "R1");
    }

    #[test]
    fn a_test_on_one_criterion_and_a_met_task_on_another_are_open() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY)), crit("C2", &["R1"], None)],
            &[task("TERV-1", "C2", Some(day(16)))],
            &[],
            NO_STORE,
        );
        assert_eq!(rows[0].tag, OPEN);
        assert_eq!(rows[0].sub, "no Task names C1");
    }

    #[test]
    fn an_empty_execution_id_is_no_observation() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", None)],
            &[TestAnswer {
                key: KEY.into(),
                word: "Observed passing".into(),
                execution_id: Some(" ".into()),
                at: None,
                said: None,
            }],
            NO_STORE,
        );
        assert_eq!(rows[0].tag, OPEN);
    }

    #[test]
    fn equal_inputs_give_equal_rows() {
        let reqs = [req(Some("R1"), "One"), req(Some("R2"), "Two")];
        let crits = [
            crit("C1", &["R1", "R2"], Some(KEY)),
            crit("C2", &["R2"], None),
        ];
        let tasks = [task("TERV-1", "C1", Some(day(16)))];
        let first = rows(&reqs, &crits, &tasks, &[], NO_STORE);
        assert_eq!(first.len(), 2);
        assert_eq!(first, rows(&reqs, &crits, &tasks, &[], NO_STORE));
    }

    #[test]
    fn a_row_with_several_tests_is_only_as_good_as_the_worst_and_never_passes_on_some_of_them() {
        let other = "ui/src/y.test.ts::other";
        let answer = |key: &str, word: &str| TestAnswer {
            key: key.into(),
            word: word.into(),
            execution_id: Some(format!("EXEC-{word}")),
            at: Some(day(14)),
            said: None,
        };
        let row = |answers: &[TestAnswer]| {
            rows(
                &[req(Some("R1"), "One")],
                &[
                    crit("C1", &["R1"], Some(KEY)),
                    crit("C2", &["R1"], Some(other)),
                ],
                &[task("TERV-1", "C1", None), task("TERV-1", "C2", None)],
                answers,
                NO_STORE,
            )
            .remove(0)
        };
        let failed = row(&[answer(KEY, OBSERVED_PASSING), answer(other, FAILED)]);
        assert_eq!(failed.tag, FAILED);
        assert_eq!(failed.execution_id.as_deref(), Some("EXEC-Failed"));
        assert_eq!(row(&[answer(KEY, OBSERVED_PASSING)]).tag, OPEN);
        let both = row(&[
            answer(KEY, OBSERVED_PASSING),
            answer(other, OBSERVED_PASSING),
        ]);
        assert_eq!(both.tag, OBSERVED_PASSING);
    }

    #[test]
    fn what_a_person_recorded_is_a_line_under_wardens_word_and_not_the_tag() {
        let rows = rows(
            &[req(Some("R1"), "One")],
            &[crit("C1", &["R1"], Some(KEY))],
            &[task("TERV-1", "C1", Some(day(16)))],
            &[TestAnswer {
                key: KEY.into(),
                word: NOT_TESTED.into(),
                execution_id: None,
                at: None,
                said: Some("no execution holds it".into()),
            }],
            NO_STORE,
        );
        assert_eq!(rows[0].tag, NOT_TESTED);
        assert_eq!(
            rows[0].sub,
            "no execution holds it; recorded met 2026-12-16"
        );
    }
}
