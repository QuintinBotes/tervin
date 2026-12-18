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

/// What Warden said of one test key's latest execution (spec 019). `word` is 019's, drawn
/// verbatim; an answer with no `execution_id` is not an observation and sets no tag.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TestAnswer {
    pub key: String,
    pub word: String,
    pub execution_id: Option<String>,
    pub at: Option<Timestamp>,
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
}

/// The rows for one Spec, one per requirement with an id, in file order.
///
/// `tasks` pairs each Task criterion with its Task's key, which `Criterion` does not carry.
pub fn rows(
    requirements: &[Requirement],
    criteria: &[SpecCriterion],
    tasks: &[(String, Criterion)],
    answers: &[TestAnswer],
) -> Vec<TraceRow> {
    let mut seen = std::collections::BTreeSet::new();
    let criteria: Vec<_> = criteria
        .iter()
        .filter_map(|c| {
            let id = c.id.as_ref()?;
            seen.insert(id).then_some((id, c))
        })
        .collect();
    let mut observed = std::collections::BTreeMap::new();
    for answer in answers {
        if let Some(id) = answer
            .execution_id
            .as_ref()
            .filter(|id| !id.trim().is_empty())
        {
            observed.entry(&answer.key).or_insert((answer, id));
        }
    }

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
        let (tag, sub) = if criterion_ids.is_empty() {
            (OPEN, format!("no criterion names {requirement_id}"))
        } else if !untasked.is_empty() {
            (OPEN, format!("no Task names {}", untasked.join(", ")))
        } else if !untested.is_empty() {
            (OPEN, format!("{} names no test", untested.join(", ")))
        } else if let Some(&(answer, id)) = test_keys.iter().find_map(|key| observed.get(key)) {
            let mut sub = format!("per warden ingest {id}");
            if let Some(at) = answer.at {
                sub.push_str(&format!(" on {}", at.as_jiff().strftime("%Y-%m-%d")));
            }
            (answer.word.as_str(), sub)
        } else if let Some(at) = latest.filter(|_| all_met) {
            let date = at.as_jiff().strftime("%Y-%m-%d");
            (
                MET,
                format!("met {date}, recorded through `task_criteria_set`"),
            )
        } else {
            (OPEN, NO_STORE.into())
        };
        rows.push(TraceRow {
            requirement_id: requirement_id.clone(),
            text: requirement.text.clone(),
            criterion_ids,
            task_keys,
            test_keys,
            tag: tag.into(),
            sub,
        });
    }
    rows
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
        let rows = rows(&[req(Some("R2"), "Two")], &[], &[], &[]);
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
            }],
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
            }],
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
        );
        assert!(rows[0].task_keys.is_empty());
        assert!(rows.iter().all(|r| !r.task_keys.contains(&"TERV-1".into())));
    }

    #[test]
    fn a_requirement_without_an_id_has_no_row() {
        let rows = rows(&[req(None, "Prose"), req(Some("R1"), "One")], &[], &[], &[]);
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
            }],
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
        let first = rows(&reqs, &crits, &tasks, &[]);
        assert_eq!(first.len(), 2);
        assert_eq!(first, rows(&reqs, &crits, &tasks, &[]));
    }
}
