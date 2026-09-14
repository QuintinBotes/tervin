//! Where a Task can be, where it may go next, and which column draws it.
//!
//! Three things live here and they are deliberately not one thing. [`TaskStatus`] is
//! the vocabulary. [`TASK_STATUS_TRANSITIONS`] is which moves are legal, which is a
//! question about the work. [`COLUMNS`] is what the board draws, which is a question
//! about the interface, and the two answer differently: six of the eight statuses are
//! drawn in a column, every column draws more statuses than it accepts a drop into, and
//! `done` and `cancelled` are drawn nowhere because decision 7 says a Done card leaves
//! the board on merge.
//!
//! `ui/src/lib/board.ts` mirrors all three (phase 3, task 7), and
//! `board.transitions.test.ts` reads this file and that one and fails on any edge
//! present in one and not the other. So the table below is the original and the
//! TypeScript is the copy, which is why the reasoning is written here.

use serde::{Deserialize, Serialize};
use tervin_core::SpecStatus;

/// Where a Task is.
///
/// **Forge's eight, verbatim**, per spec section 8.1. Forge is checked out on this
/// machine at `~/Projects/forge` and this enum is `forge_contracts.enums.TaskStatus`
/// read there rather than recalled, down to the wire words: a status crosses IPC, is
/// stored as text, and is matched in TypeScript, so `ready_for_agent` spelled any other
/// way is three bugs.
///
/// Distinct from `SpecStatus`, which is five and is Tervin's own; `tervin-core`'s
/// `work.rs` argues why the two nouns are not held to the same rule.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    /// Filed, and not yet promised to anybody. Where decision 25 puts every Task under
    /// a Spec nobody has approved.
    Backlog,
    /// Held. Reached only by hand, and the board labels it "Held" rather than "Ready"
    /// for that reason: nothing promotes a Task into this status, so a card sitting in
    /// it is one a person put there on purpose.
    Ready,
    /// Ready for an agent to pick up. Where `spec_approve` promotes every Task under
    /// the Spec it approved, and where a Task with no Spec starts.
    ReadyForAgent,
    /// A Thread is working on it.
    InProgress,
    /// Waiting on a verdict. A drop into Review and approval creates the gate request;
    /// the verdict bar answers it.
    InReview,
    /// Stopped on something outside the Task.
    Blocked,
    /// Finished. Terminal, and reopened rather than advanced.
    Done,
    /// Abandoned. Terminal. `Reject` puts a Task here and keeps its worktree until the
    /// Task is archived, per decision 28.
    Cancelled,
}

impl TaskStatus {
    /// Every arm, in the order Forge writes them.
    ///
    /// The tests below and the totality check read this rather than each writing a list
    /// of their own, which is the same reason `SURFACES` is exported from one module in
    /// the UI: two lists cannot disagree if there is one.
    pub const ALL: [TaskStatus; 8] = [
        TaskStatus::Backlog,
        TaskStatus::Ready,
        TaskStatus::ReadyForAgent,
        TaskStatus::InProgress,
        TaskStatus::InReview,
        TaskStatus::Blocked,
        TaskStatus::Done,
        TaskStatus::Cancelled,
    ];

    /// The word this status is stored and sent as.
    pub const fn as_str(self) -> &'static str {
        match self {
            TaskStatus::Backlog => "backlog",
            TaskStatus::Ready => "ready",
            TaskStatus::ReadyForAgent => "ready_for_agent",
            TaskStatus::InProgress => "in_progress",
            TaskStatus::InReview => "in_review",
            TaskStatus::Blocked => "blocked",
            TaskStatus::Done => "done",
            TaskStatus::Cancelled => "cancelled",
        }
    }

    /// Read a status back out of a stored row.
    ///
    /// `None` for a word this build does not know, which the store turns into an error
    /// naming the row rather than into a default. Guessing at `Backlog` would move
    /// somebody's card; reporting the row that cannot be read says the true thing.
    pub fn from_wire(word: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|status| status.as_str() == word)
    }

    /// Whether a Task in this status is finished or abandoned.
    ///
    /// Forge's `TERMINAL_STATUSES`, and the same consequence: a terminal status is left
    /// only by reopening, which is why `done` has exactly one outgoing edge and
    /// `cancelled` has exactly one.
    pub const fn is_terminal(self) -> bool {
        matches!(self, TaskStatus::Done | TaskStatus::Cancelled)
    }
}

/// Which statuses a Task may move to from each status.
///
/// **Seeded from Forge's `TASK_STATUS_TRANSITIONS`, not copied from it**, which is
/// ruling R3 of the phase 3 plan. Spec section 8.4 asks for Forge's table verbatim, and
/// verbatim refuses two moves the specification's own flows require, so the table below
/// is Forge's plus exactly two edges, each written with the flow that demands it beside
/// it and marked so a reader can tell which is which.
///
/// Exactly three. A fourth edge somebody wants later is a decision somebody should have
/// to make on purpose, in a commit that says which flow could not be expressed without
/// it. The third arrived that way and its history is worth keeping: this paragraph said
/// "exactly two" until a review crossed every drawn status with every column's drop
/// status and found that the gesture Backlog's `drop_status` was *chosen for* was the one
/// the table forbade. The crossing is now
/// `the_drops_a_board_refuses_are_pinned_with_the_reason_for_each`, which is what made a
/// missing edge visible; before it, nothing bound the columns to this table at all.
///
/// Total over [`TaskStatus::ALL`], which
/// `every_status_has_a_row_so_a_move_is_never_undefined` holds: a status with no row
/// would make `legal_targets` answer "nothing is legal" for a card the board is drawing
/// right now, which reads as a bug in the drag rather than as a missing row here.
pub const TASK_STATUS_TRANSITIONS: &[(TaskStatus, &[TaskStatus])] = &[
    (
        TaskStatus::Backlog,
        &[
            TaskStatus::Ready,
            TaskStatus::ReadyForAgent,
            TaskStatus::Blocked,
            TaskStatus::Cancelled,
            // R3, added to Forge's row. Decision 25 files every Task under an
            // unapproved Spec in `backlog`, and the board lets a card be dragged
            // straight into In progress, which opens the launch modal. Without this
            // edge that drag is refused for every Task whose Spec nobody has approved,
            // which is most of them on a new board.
            TaskStatus::InProgress,
        ],
    ),
    (
        TaskStatus::Ready,
        &[
            TaskStatus::ReadyForAgent,
            TaskStatus::InProgress,
            TaskStatus::Backlog,
            TaskStatus::Blocked,
            TaskStatus::Cancelled,
        ],
    ),
    (
        TaskStatus::ReadyForAgent,
        &[
            TaskStatus::InProgress,
            TaskStatus::Ready,
            TaskStatus::Blocked,
            TaskStatus::Cancelled,
        ],
    ),
    (
        TaskStatus::InProgress,
        &[
            TaskStatus::InReview,
            TaskStatus::Blocked,
            TaskStatus::Ready,
            TaskStatus::Done,
            TaskStatus::Cancelled,
            // R3, added to Forge's row. The board's leftward drag out of In progress,
            // which is the gesture Backlog's `drop_status` is chosen for: a card dragged
            // back to Backlog is one somebody is handing to an agent again, so the drop
            // lands in `ready_for_agent` and the table has to allow the move it names.
            // Forge sends a card leaving `IN_PROGRESS` to `READY` instead, and that is
            // the alternative this edge was chosen over: `ready` is drawn as "Held" and
            // is reachable only by hand on purpose, so a drop that parked the card where
            // no agent collects it would be a control that looks like it worked.
            TaskStatus::ReadyForAgent,
        ],
    ),
    (
        TaskStatus::InReview,
        &[
            TaskStatus::Done,
            TaskStatus::InProgress,
            TaskStatus::Blocked,
            TaskStatus::Cancelled,
            // R3, added to Forge's row. Decision 28's Send back reopens a Task as
            // `in_progress` with the note as the next prompt when the Thread is still
            // alive, and as `ready_for_agent` with the note attached when it is not.
            // Forge's row carries the first of those and not the second, so the
            // fallback, which is the case where nobody is listening, was the one the
            // table refused.
            TaskStatus::ReadyForAgent,
        ],
    ),
    (
        TaskStatus::Blocked,
        &[
            TaskStatus::Ready,
            TaskStatus::ReadyForAgent,
            TaskStatus::InProgress,
            TaskStatus::Backlog,
            TaskStatus::Cancelled,
        ],
    ),
    // Terminal statuses may only be reopened, which is Forge's own comment on these two
    // rows and is the reason they are one edge each rather than a row like the others.
    (TaskStatus::Done, &[TaskStatus::InProgress]),
    (TaskStatus::Cancelled, &[TaskStatus::Backlog]),
];

/// The statuses a Task in `src` may move to.
///
/// Reads [`TASK_STATUS_TRANSITIONS`] rather than matching on `src` a second time. A
/// match would be a copy of the table that compiles, and the whole point of the table is
/// that the UI's mirror has one thing to agree with.
///
/// An empty slice for a status with no row, which cannot happen while
/// `every_status_has_a_row_so_a_move_is_never_undefined` passes and is still the honest
/// answer if it ever did: no move is known to be legal, so none is offered.
pub fn legal_targets(src: TaskStatus) -> &'static [TaskStatus] {
    TASK_STATUS_TRANSITIONS
        .iter()
        .find(|(status, _)| *status == src)
        .map_or(&[], |(_, targets)| *targets)
}

/// Whether moving a Task from `src` to `dst` is legal.
///
/// Same status is a legal no-op, which is Forge's rule and is what keeps a card dropped
/// back into the column it came from from being an error the user has to read.
pub fn can_transition(src: TaskStatus, dst: TaskStatus) -> bool {
    src == dst || legal_targets(src).contains(&dst)
}

/// Which of the board's three columns a card is drawn in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ColumnId {
    Backlog,
    InProgress,
    Review,
}

/// One column of the board.
///
/// `statuses` is what the column draws and `drop_status` is the single status a card
/// dropped on it is moved to, and those are different lists on purpose. See [`COLUMNS`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Column {
    pub id: ColumnId,
    /// What the column header says. The board's own copy, not a status word: "Review
    /// and approval" is a column, `in_review` is a status.
    pub title: &'static str,
    /// Every status drawn in this column, in the order spec section 8.4 lists them.
    pub statuses: &'static [TaskStatus],
    /// The one status a card dropped on this column is moved to.
    pub drop_status: TaskStatus,
}

/// The three columns, with the single drop status each one accepts.
///
/// **One drop status per column, which is ruling R4 of the phase 3 plan.** Section 7
/// says the drop targets are `legalTargets(src)` intersected with the column's statuses,
/// and section 8.4 puts three statuses in Backlog and two in In progress; that
/// intersection has two or three members in half the directions the board allows and the
/// specification never says which one a drop picks. A card landing in a status nobody
/// chose is worse than a drag that is refused, so each column names one.
///
/// The other statuses in a column are drawn and never dropped into, and that is what
/// makes decision 25's "`ready` is reached only by hand and shows as Held" true: `ready`
/// is in Backlog's `statuses` and is not its `drop_status`, so nothing but an explicit
/// move can put a Task there.
///
/// `done` and `cancelled` are in no column. Decision 7 takes a Done card off the board
/// on merge, and a cancelled Task is drawn as a pill on the card it still belongs to
/// rather than in a fourth column.
///
/// **A drop status is a claim on [`TASK_STATUS_TRANSITIONS`] and is checked against it.**
/// Choosing one here says the move is legal for every status the source column draws, and
/// nothing in the types says so: `the_drops_a_board_refuses_are_pinned_with_the_reason_for_each`
/// is what holds the two together, and it pins the drops that stay refused as well as the
/// ones that must work. Reading a `drop_status` without that test is reading half a rule.
pub const COLUMNS: &[Column] = &[
    Column {
        id: ColumnId::Backlog,
        title: "Backlog",
        statuses: &[
            TaskStatus::Backlog,
            TaskStatus::Ready,
            TaskStatus::ReadyForAgent,
        ],
        // Not `backlog`: a card dragged out of In progress and back here is one somebody
        // is handing to an agent again, and decision 25 already reserves `backlog` for
        // "the Spec above this is not approved", which a drag cannot be a statement
        // about. That sentence is why `in_progress` to `ready_for_agent` is R3's third
        // edge: this choice is what asks the table for that move.
        drop_status: TaskStatus::ReadyForAgent,
    },
    Column {
        id: ColumnId::InProgress,
        title: "In progress",
        statuses: &[TaskStatus::InProgress, TaskStatus::Blocked],
        // Not `blocked`: a person dropping a card here is starting work, and a drop into
        // In progress opens the launch modal. Nothing about the gesture says what would
        // be blocking it.
        drop_status: TaskStatus::InProgress,
    },
    Column {
        id: ColumnId::Review,
        title: "Review and approval",
        statuses: &[TaskStatus::InReview],
        // The one column where the intersection was never ambiguous, written the same
        // way as the other two so that a fourth column cannot be added without deciding.
        drop_status: TaskStatus::InReview,
    },
];

/// The status a Task filed under `spec` is created in.
///
/// **Ruling R5 and decision 25, in one place, and it lives here rather than in the
/// command layer because the transaction that files a card has to ask it.** Section 7
/// says approving a plan creates Tasks "in Backlog" and decision 25 says approving a Spec
/// moves every Task under it to `ready_for_agent`; read together, the gate decides that
/// the cards exist and the Spec decides where they land.
///
/// The argument is `Option<SpecStatus>` rather than a Spec, because the answer depends on
/// nothing else about the Spec and because [`crate::Store::file`] reads that one column
/// *inside* the write transaction: a status read before the transaction opened is a status
/// `spec_approve` or `spec_save` can change underneath it, and the direction that matters
/// is the revocation, which would promote work on the strength of an approval that had
/// been withdrawn.
///
/// `Executing` and `Done` count as approved, and they have to: neither is reachable
/// without an approval, and a Task filed under a Spec whose other Tasks are already
/// running would otherwise arrive in `backlog` waiting for an approval that has happened.
/// `spec_save` and `spec_resolve_question` both put a Spec back to `Clarifying`, so a Spec
/// whose approval was taken off is correctly not approved here.
pub const fn status_for(spec: Option<SpecStatus>) -> TaskStatus {
    match spec {
        Some(SpecStatus::Approved | SpecStatus::Executing | SpecStatus::Done) => {
            TaskStatus::ReadyForAgent
        }
        Some(SpecStatus::Draft | SpecStatus::Clarifying) => TaskStatus::Backlog,
        // No Spec is not an unapproved Spec. Nobody is waiting on a review that was never
        // asked for, so the card is ready for an agent: decision 25's own wording.
        None => TaskStatus::ReadyForAgent,
    }
}

/// Every drop the board can offer and refuse, with the reason it is refused.
///
/// **The complete set, pinned in both directions.** A drop that becomes legal and a drop
/// that stops being legal are the same defect from opposite sides: the first is a gesture
/// the interface refuses for no stated reason, the second is a card landing somewhere
/// nobody argued for. `the_drops_a_board_refuses_are_pinned_with_the_reason_for_each` is
/// what holds this list to [`COLUMNS`] and [`TASK_STATUS_TRANSITIONS`], which nothing else
/// binds together, and finding this list one entry short is what found R3's third edge.
///
/// Each entry is a status the board draws, the column whose `drop_status` it cannot reach,
/// and why that is right.
///
/// **Out here rather than in this module's test block, which is where it was written.**
/// Two readers need it and neither is a test: R9 requires the board to *draw* a refused
/// drop as refused, which means shipping code needs the reason, and
/// `ui/src/lib/board.transitions.test.ts` reads this file as text and would otherwise be
/// reading a private fixture that any tidy-up of the test module could move. A list of
/// statements about what the product does belongs beside the other two.
pub const REFUSED_DROPS: &[(TaskStatus, ColumnId, &str)] = &[
    (
        TaskStatus::Backlog,
        ColumnId::Review,
        "work nobody has started has nothing to review",
    ),
    (
        TaskStatus::Ready,
        ColumnId::Review,
        "a held card has not been worked on, so there is no result to judge",
    ),
    (
        TaskStatus::ReadyForAgent,
        ColumnId::Review,
        "queued for an agent is not the same as done by one",
    ),
    (
        TaskStatus::Blocked,
        ColumnId::Review,
        "a blocked card is unblocked before it is reviewed, not reviewed while stuck",
    ),
];

/// The column drawing `status`, or `None` for a status no column draws.
///
/// `None` is an answer rather than a gap: `done` and `cancelled` are deliberately drawn
/// in no column, and a caller that needs to know where a finished card goes is asking a
/// question the board answers by removing it.
pub fn column_for(status: TaskStatus) -> Option<&'static Column> {
    COLUMNS
        .iter()
        .find(|column| column.statuses.contains(&status))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Forge's `TASK_STATUS_TRANSITIONS`, transcribed from
    /// `~/Projects/forge/packages/board-core/forge_board/workflow.py`.
    ///
    /// Written out here rather than derived from the table under test, which is the
    /// whole point: the claim is that Tervin's table is a superset of Forge's, and a
    /// fixture built out of the thing it is checking could not fail. It is transcribed
    /// from the file on disk rather than from memory, per the phase 3 plan.
    const FORGE: &[(TaskStatus, &[TaskStatus])] = &[
        (
            TaskStatus::Backlog,
            &[
                TaskStatus::Ready,
                TaskStatus::ReadyForAgent,
                TaskStatus::Blocked,
                TaskStatus::Cancelled,
            ],
        ),
        (
            TaskStatus::Ready,
            &[
                TaskStatus::ReadyForAgent,
                TaskStatus::InProgress,
                TaskStatus::Backlog,
                TaskStatus::Blocked,
                TaskStatus::Cancelled,
            ],
        ),
        (
            TaskStatus::ReadyForAgent,
            &[
                TaskStatus::InProgress,
                TaskStatus::Ready,
                TaskStatus::Blocked,
                TaskStatus::Cancelled,
            ],
        ),
        (
            TaskStatus::InProgress,
            &[
                TaskStatus::InReview,
                TaskStatus::Blocked,
                TaskStatus::Ready,
                TaskStatus::Done,
                TaskStatus::Cancelled,
            ],
        ),
        (
            TaskStatus::InReview,
            &[
                TaskStatus::Done,
                TaskStatus::InProgress,
                TaskStatus::Blocked,
                TaskStatus::Cancelled,
            ],
        ),
        (
            TaskStatus::Blocked,
            &[
                TaskStatus::Ready,
                TaskStatus::ReadyForAgent,
                TaskStatus::InProgress,
                TaskStatus::Backlog,
                TaskStatus::Cancelled,
            ],
        ),
        (TaskStatus::Done, &[TaskStatus::InProgress]),
        (TaskStatus::Cancelled, &[TaskStatus::Backlog]),
    ];

    /// The three edges R3 adds, with the flow each one exists for.
    const ADDED_BY_R3: &[(TaskStatus, TaskStatus, &str)] = &[
        (
            TaskStatus::InReview,
            TaskStatus::ReadyForAgent,
            "decision 28: Send back when the Thread is no longer alive",
        ),
        (
            TaskStatus::Backlog,
            TaskStatus::InProgress,
            "decision 25: a Task under an unapproved Spec dragged into In progress",
        ),
        (
            TaskStatus::InProgress,
            TaskStatus::ReadyForAgent,
            "the board's leftward drag out of In progress, which is the gesture \
             Backlog's drop status is chosen for",
        ),
    ];

    #[test]
    fn every_edge_forges_table_carries_is_legal_here_too() {
        for (src, targets) in FORGE {
            for dst in *targets {
                assert!(
                    can_transition(*src, *dst),
                    "Forge allows {} to {} and this table refuses it. Section 8.4 seeds \
                     this table from Forge's, so an edge dropped from it is a narrowing \
                     nobody argued for.",
                    src.as_str(),
                    dst.as_str()
                );
            }
        }
    }

    #[test]
    fn the_three_edges_ruling_r3_adds_are_legal_and_are_the_only_additions() {
        for (src, dst, flow) in ADDED_BY_R3 {
            assert!(
                can_transition(*src, *dst),
                "{} to {} is missing, and it is what {} needs",
                src.as_str(),
                dst.as_str(),
                flow
            );
        }

        // The other half of R3, and the half a test is actually needed for: an edge can
        // be added to this table in a later commit and nothing would notice, because
        // every check above is satisfied by a superset. This one fails on any edge that
        // is neither Forge's nor one of the two, so a third addition has to be argued
        // here rather than slipped in.
        let mut unexplained = Vec::new();
        for (src, targets) in TASK_STATUS_TRANSITIONS {
            for dst in *targets {
                let forges = FORGE
                    .iter()
                    .find(|(status, _)| status == src)
                    .is_some_and(|(_, targets)| targets.contains(dst));
                let added = ADDED_BY_R3
                    .iter()
                    .any(|(from, to, _)| from == src && to == dst);
                if !forges && !added {
                    unexplained.push(format!("{} to {}", src.as_str(), dst.as_str()));
                }
            }
        }
        assert!(
            unexplained.is_empty(),
            "This table carries an edge that is neither Forge's nor one of R3's three: \
             {unexplained:?}. Adding one is a decision about the product's flows, so it \
             belongs in the plan's rulings and in ADDED_BY_R3 with the flow that \
             demands it."
        );
    }

    #[test]
    fn an_edge_outside_the_table_is_refused() {
        // One per shape of mistake rather than an exhaustive sweep. Skipping review is
        // the drag the board would otherwise allow; the other three are what a table
        // that had quietly become "anything to anything" would let through.
        for (src, dst) in [
            (TaskStatus::Backlog, TaskStatus::InReview),
            (TaskStatus::Backlog, TaskStatus::Done),
            (TaskStatus::ReadyForAgent, TaskStatus::InReview),
            (TaskStatus::Done, TaskStatus::Cancelled),
            (TaskStatus::Cancelled, TaskStatus::InProgress),
        ] {
            assert!(
                !can_transition(src, dst),
                "{} to {} should be refused",
                src.as_str(),
                dst.as_str()
            );
        }
    }

    #[test]
    fn every_status_has_a_row_so_a_move_is_never_undefined() {
        for status in TaskStatus::ALL {
            assert!(
                !legal_targets(status).is_empty(),
                "{} has no row in the transition table, so every move out of it would \
                 be refused and the board would look broken rather than strict",
                status.as_str()
            );
        }
        assert_eq!(
            TASK_STATUS_TRANSITIONS.len(),
            TaskStatus::ALL.len(),
            "the table has a row per status and no others"
        );
    }

    #[test]
    fn a_status_never_lists_itself_as_a_move() {
        // Same status is a no-op handled by `can_transition`, so a self edge in the
        // table would be a second, silent way of saying the same thing, and the UI's
        // mirror would draw the column a card is already in as a drop target.
        for (src, targets) in TASK_STATUS_TRANSITIONS {
            assert!(
                !targets.contains(src),
                "{} lists itself as a legal move",
                src.as_str()
            );
        }
    }

    #[test]
    fn a_terminal_status_is_reopened_and_never_advanced() {
        for status in TaskStatus::ALL.into_iter().filter(|s| s.is_terminal()) {
            let targets = legal_targets(status);
            assert_eq!(
                targets.len(),
                1,
                "{} should have exactly one way out of it",
                status.as_str()
            );
            assert!(
                !targets[0].is_terminal(),
                "{} moves to another terminal status, which is not reopening",
                status.as_str()
            );
        }
    }

    #[test]
    fn the_drops_a_board_refuses_are_pinned_with_the_reason_for_each() {
        // Every drawn status crossed with every column's drop status, its own column
        // included: a card dropped back on the column it came from is the commonest
        // gesture there is, and leaving it out would be leaving out the one case where a
        // no-op has to stay legal.
        let mut refused = Vec::new();
        for column in COLUMNS {
            for status in column.statuses {
                for target in COLUMNS {
                    if !can_transition(*status, target.drop_status) {
                        refused.push((*status, target.id));
                    }
                }
            }
        }

        let pinned: Vec<(TaskStatus, ColumnId)> = REFUSED_DROPS
            .iter()
            .map(|(status, column, _)| (*status, *column))
            .collect();

        assert_eq!(
            refused, pinned,
            "The set of drops the board refuses has changed. Nothing else binds COLUMNS \
             to TASK_STATUS_TRANSITIONS, so the two can disagree silently: a drop the \
             table forbids is a target the interface offers and the write then rejects, \
             and a drop that quietly became legal is a card landing in a status nobody \
             chose. Add or remove the entry in REFUSED_DROPS with the reason beside it."
        );
    }

    #[test]
    fn each_column_has_exactly_one_drop_status_and_it_is_one_it_draws() {
        for column in COLUMNS {
            assert!(
                column.statuses.contains(&column.drop_status),
                "{} accepts a drop into {}, which it does not draw, so the card would \
                 vanish from the column it was dropped on",
                column.title,
                column.drop_status.as_str()
            );
        }

        // The claim R4 makes, stated as a count: three columns and three drop statuses,
        // all different. A second column dropping into the same status would make the
        // board's two halves disagree about where a card went.
        let drops: Vec<&str> = COLUMNS
            .iter()
            .map(|column| column.drop_status.as_str())
            .collect();
        assert_eq!(drops, ["ready_for_agent", "in_progress", "in_review"]);
    }

    #[test]
    fn no_status_is_drawn_in_two_columns_and_the_terminal_two_are_drawn_in_none() {
        for status in TaskStatus::ALL {
            let drawn: Vec<&str> = COLUMNS
                .iter()
                .filter(|column| column.statuses.contains(&status))
                .map(|column| column.title)
                .collect();
            if status.is_terminal() {
                assert!(
                    drawn.is_empty(),
                    "{} is drawn in {drawn:?}; decision 7 takes a finished card off the \
                     board rather than giving it a column",
                    status.as_str()
                );
                assert!(column_for(status).is_none());
            } else {
                assert_eq!(
                    drawn.len(),
                    1,
                    "{} is drawn in {drawn:?} and should be drawn in exactly one column",
                    status.as_str()
                );
            }
        }
    }

    #[test]
    fn a_status_word_round_trips_and_an_unknown_word_is_not_guessed_at() {
        for status in TaskStatus::ALL {
            assert_eq!(TaskStatus::from_wire(status.as_str()), Some(status));
            assert_eq!(
                serde_json::to_value(status).expect("a status should serialise"),
                serde_json::json!(status.as_str()),
                "the stored word and the wire word are the same word"
            );
        }
        // A status a later build writes is not this build's `Backlog`.
        assert_eq!(TaskStatus::from_wire("merged"), None);
        assert_eq!(TaskStatus::from_wire(""), None);
    }
}
