//! Tasks: background work that is neither a Block nor a Thread.
//!
//! A Block is one command in one pane. A Thread is an agent conversation with a
//! permission surface and a timeline. A task is the third thing `spec_file.md`
//! names — work Tervin started that outlives the keystroke asking for it, has a
//! beginning and an end, and is worth looking at while it runs. Indexing a project's
//! names, reading its text and pruning old history are the three Tervin performs today.
//!
//! ## Progress is a count. There is no bar
//!
//! [`TaskProgress`] has `done` and a `unit`, and deliberately **no `total`**. That
//! single absence is the reason this type exists rather than a `f32` between zero
//! and one.
//!
//! A denominator is a claim about the future: it says how much work remains. None
//! of the sources Tervin has can make that claim. A directory walk does not know
//! how many files it will find until it has found them; `DELETE FROM events WHERE
//! ts < ?` reports rows removed and nothing else. `subagent.progress` — the model
//! the spec points at, in `events.rs` — is the same shape for the same reason: it
//! reports `tool_uses`, `total_tokens` and `elapsed_ms`, and no denominator for any
//! of them.
//!
//! A determinate bar drawn over an invented denominator is a picture of a number
//! Tervin does not have, and it is read as a promise about when the work will end.
//! So the model cannot express one. A `total` field is added when a source exists
//! that reports one, and not before.

use crate::{ids::BackgroundTaskId, Timestamp};
use serde::{Deserialize, Serialize};

/// What kind of work a task is.
///
/// A closed set, and short on purpose: a variant is added together with the code
/// that produces it, never in advance. `spec_file.md` also lists builds, test runs
/// and workflows as tasks; none of those has a producer in Tervin today, and a
/// `Workflow` variant nothing can construct would put a row in the rail describing
/// something that cannot happen.
///
/// An enum rather than a string so that adding a kind is a compile error at every
/// site that has to say something about it, rather than a new value the interface
/// quietly files under "other".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskKind {
    /// Walking the project to build the file index behind `@path` completion and
    /// file search.
    ProjectIndex,
    /// Deleting agent history that has passed the retention window.
    HistoryRetention,
    /// Reading a project's files into the text search (spec 014).
    KnowledgeIndex,
}

/// Where a task got to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskState {
    Running,
    Succeeded,
    /// The work did not happen, and `Task::detail` says why in the words of
    /// whatever refused.
    Failed,
    /// Stopped on purpose rather than by an error.
    ///
    /// Nothing in Tervin cancels a task today, and this variant is here so that the
    /// first thing that can does not have to report a cancellation as a failure.
    /// "It went wrong" and "you stopped it" are different facts about a session, and
    /// a model that can only say the first would make the interface say it too.
    Cancelled,
}

impl TaskState {
    /// True once the task has stopped for good, whichever way it ended.
    pub fn is_terminal(&self) -> bool {
        matches!(self, Self::Succeeded | Self::Failed | Self::Cancelled)
    }
}

/// How much a task has done, as its source counts it.
///
/// Deliberately not a fraction — see this module's header. `done` is a count that
/// only ever grows, and `unit` is what is being counted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskProgress {
    pub done: u64,
    /// What was counted: `files`, `events`. Plural and lower case, because it is
    /// rendered immediately after the number, and it is the source's own word for
    /// the thing rather than one chosen here.
    pub unit: String,
}

impl TaskProgress {
    pub fn new(done: u64, unit: impl Into<String>) -> Self {
        Self {
            done,
            unit: unit.into(),
        }
    }
}

/// One unit of background work, as the rail and the Deck show it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    pub id: BackgroundTaskId,
    pub kind: TaskKind,
    /// One line naming this work, concrete enough to tell two tasks of the same
    /// kind apart — which project was indexed, not "Indexing".
    pub title: String,
    pub state: TaskState,
    pub started_at: Timestamp,
    /// When it stopped. `None` for exactly as long as it is running.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<Timestamp>,
    /// What the outcome needs said beyond its state: why a failure failed, or the
    /// caveat on a success that was not complete.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// The count the source reported, where it reported one.
    ///
    /// Skipped on the wire when absent rather than sent as a zero, so a task whose
    /// source counts nothing renders as no number at all. A zero would be a
    /// measurement, and it would be wrong.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<TaskProgress>,
}

impl Task {
    /// A task that has just started.
    pub fn new(kind: TaskKind, title: impl Into<String>) -> Self {
        Self {
            id: BackgroundTaskId::new(),
            kind,
            title: title.into(),
            state: TaskState::Running,
            started_at: crate::now(),
            ended_at: None,
            detail: None,
            progress: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_is_a_count_that_no_bar_can_be_drawn_from() {
        // The claim of this whole module, asserted on the wire format because that is
        // where the interface reads it. A `total`, a `percent`, or an `eta` appearing
        // here is a denominator no source in Tervin reports, and the first thing anyone
        // would do with one is draw a determinate bar over it.
        let json = serde_json::to_value(TaskProgress::new(1204, "files"))
            .expect("progress should serialise");
        let fields: Vec<&str> = json
            .as_object()
            .expect("progress should be an object")
            .keys()
            .map(String::as_str)
            .collect();
        assert_eq!(fields, vec!["done", "unit"]);
    }

    #[test]
    fn knowledge_index_counts_chunks_and_carries_no_total() {
        let mut task = Task::new(TaskKind::KnowledgeIndex, "Read /proj into search");
        task.progress = Some(TaskProgress::new(42, "chunks"));
        let json = serde_json::to_value(&task).expect("task should serialise");
        assert_eq!(json["kind"], serde_json::json!("knowledge_index"));
        assert_eq!(
            json["progress"],
            serde_json::json!({"done": 42, "unit": "chunks"})
        );
    }

    #[test]
    fn a_task_with_no_progress_sends_no_number_at_all() {
        let task = Task::new(TaskKind::ProjectIndex, "Index /proj");
        let json = serde_json::to_value(&task).expect("task should serialise");
        let object = json.as_object().expect("task should be an object");

        // Absent rather than zero: a source that counted nothing has said nothing, and
        // `0 files` would be read as a measurement.
        assert!(!object.contains_key("progress"));
        // Same argument for the end: a running task has no end time, and sending null
        // invites the interface to format it.
        assert!(!object.contains_key("ended_at"));
        assert_eq!(
            object.get("state").and_then(|s| s.as_str()),
            Some("running")
        );
    }

    #[test]
    fn a_new_task_is_running_and_has_not_ended() {
        let task = Task::new(TaskKind::HistoryRetention, "Prune agent history");
        assert_eq!(task.state, TaskState::Running);
        assert!(!task.state.is_terminal());
        assert_eq!(task.ended_at, None);
        assert_eq!(task.progress, None);
    }

    #[test]
    fn a_cancelled_task_is_not_reported_as_a_failure() {
        // The two are different facts, and the wire names them differently.
        assert!(TaskState::Cancelled.is_terminal());
        assert_eq!(
            serde_json::to_value(TaskState::Cancelled).expect("state should serialise"),
            serde_json::json!("cancelled")
        );
        assert_ne!(TaskState::Cancelled, TaskState::Failed);
    }
}
