//! Board rules (spec 012, US6): when a Task moves into one status, move it to another.
//!
//! **The pure parts only.** A rule's two words and whether the pair is one a rule may
//! hold, the order the rules waiting on one status act in, and the sentence a rule that
//! tripped its guard carries. The cascade that acts on them is in `store.rs`, inside the
//! transaction of the change that fired it, because a move made outside that
//! transaction could interleave with another window's change and a count held anywhere
//! else could not bound it.
//!
//! **A rule has one effect, a move, and only into a status nothing else decides.** It
//! never enters In progress, which a launch enters, or In review, whose entry opens a
//! verdict gate, and it never ends a Task, which a verdict or a person does. So nothing a
//! rule reaches can launch, answer or request a gate, record a verdict or merge, and this
//! crate depends on no crate that could start an agent if it tried.

use crate::status::{can_transition, TaskStatus};
use serde::{Deserialize, Serialize};
use tervin_core::Timestamp;

/// How many moves one rule may make after one change before it turns itself off.
///
/// D:1449's number. The loop the guard exists for is rules firing rules, which happens
/// inside one change's cascade, so the bound is per rule per change: two rules that move
/// a card back and forth make ten moves each and the first to try an eleventh is turned
/// off. Rules acting once each on many people's changes are not a loop, and the count
/// starts again with the next change (plan.md, part A2, item 5).
pub const RULE_MOVES_PER_CHANGE: u32 = 10;

/// One stored rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardRule {
    pub id: String,
    /// The project whose Tasks this rule moves. The host's, never the webview's.
    pub project_root: String,
    /// The status a Task moves into that makes this rule act.
    pub when_status: TaskStatus,
    /// Where the rule moves it.
    pub move_to: TaskStatus,
    pub enabled: bool,
    /// When the rule last turned itself off, until a person turns it on again from a
    /// row that showed the trip.
    pub tripped_at: Option<Timestamp>,
    /// What the rule's row says about it. Written by the host, empty until a trip.
    pub sub: String,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// What a person may say about a rule. Everything else on the row is the host's.
///
/// The IPC draft as the window sends it (IPC B5). A field it does not name is refused
/// rather than ignored, so a window cannot believe it set a trip, a project or a time.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BoardRuleDraft {
    /// The rule being edited, or `None` for a new one.
    pub id: Option<String>,
    pub when_status: TaskStatus,
    pub move_to: TaskStatus,
    pub enabled: bool,
    /// The trip the editor showed, which is what turning a tripped rule on again needs.
    pub seen_tripped_at: Option<Timestamp>,
}

/// Whether a rule may hold this pair, or the sentence that says why it may not.
pub fn check_pair(when: TaskStatus, to: TaskStatus) -> Result<(), String> {
    match when {
        TaskStatus::InProgress => return Err(
            "A rule cannot wait on In progress: a launch enters it, and a launch fires no rule."
                .into(),
        ),
        TaskStatus::InReview => {
            return Err(
                "A rule cannot wait on In review: what happens there is a verdict's.".into(),
            )
        }
        _ => {}
    }
    match to {
        TaskStatus::InProgress => {
            return Err("A rule cannot launch; In progress is entered by a launch.".into())
        }
        TaskStatus::InReview => {
            return Err(
                "A rule cannot move a Task into In review: entering it opens a verdict gate."
                    .into(),
            )
        }
        TaskStatus::Done | TaskStatus::Cancelled => {
            return Err(
                "A rule cannot end a Task: Done and Cancelled are a verdict's or a person's."
                    .into(),
            )
        }
        _ => {}
    }
    if when == to {
        return Err("A rule whose two statuses are the same would move nothing.".into());
    }
    if !can_transition(when, to) {
        return Err(format!(
            "The board does not allow a move from {} to {}.",
            when.as_str(),
            to.as_str()
        ));
    }
    Ok(())
}

/// The rules waiting on one status, in the order they act: oldest first, then by id, so
/// two rules saved in one instant still act in one order on every run.
pub fn in_acting_order(rules: &mut [BoardRule]) {
    rules.sort_by(|a, b| (a.created_at, &a.id).cmp(&(b.created_at, &b.id)));
}

/// What a rule that tripped its guard says on its row.
///
/// The minute is local, as everything on this machine-wide file is read on the machine
/// that wrote it.
pub fn trip_sentence(task_key: &str, at: Timestamp) -> String {
    format!(
        "Turned itself off at {}: it moved {task_key} {RULE_MOVES_PER_CHANGE} times after one change, and its {}th move was not made.",
        at.with_timezone(&chrono::Local).format("%H:%M"),
        RULE_MOVES_PER_CHANGE + 1
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every pair a rule may hold, and no other: the statuses nothing else decides, on a
    /// move the board's own table allows.
    #[test]
    fn only_a_move_between_two_statuses_nothing_else_decides_may_be_a_rule() {
        let allowed: Vec<(TaskStatus, TaskStatus)> = TaskStatus::ALL
            .into_iter()
            .flat_map(|when| TaskStatus::ALL.into_iter().map(move |to| (when, to)))
            .filter(|(when, to)| check_pair(*when, *to).is_ok())
            .collect();
        use TaskStatus::*;
        assert_eq!(
            allowed,
            vec![
                (Backlog, Ready),
                (Backlog, ReadyForAgent),
                (Backlog, Blocked),
                (Ready, Backlog),
                (Ready, ReadyForAgent),
                (Ready, Blocked),
                (ReadyForAgent, Ready),
                (ReadyForAgent, Blocked),
                (Blocked, Backlog),
                (Blocked, Ready),
                (Blocked, ReadyForAgent),
                (Cancelled, Backlog),
            ]
        );
    }

    #[test]
    fn rules_saved_in_one_instant_act_in_id_order() {
        let at = tervin_core::now();
        let rule = |id: &str, created_at| BoardRule {
            id: id.into(),
            project_root: "/proj".into(),
            when_status: TaskStatus::Ready,
            move_to: TaskStatus::Blocked,
            enabled: true,
            tripped_at: None,
            sub: String::new(),
            created_at,
            updated_at: created_at,
        };
        let mut rules = vec![
            rule("b", at),
            rule("c", at - chrono::Duration::seconds(1)),
            rule("a", at),
        ];
        in_acting_order(&mut rules);
        let ids: Vec<&str> = rules.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["c", "a", "b"]);
    }
}
