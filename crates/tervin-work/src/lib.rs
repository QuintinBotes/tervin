//! The work model: what a Spec and a Task are, where a Task may go next, and the rows
//! that hold both.
//!
//! Six modules and one rule about which is which.
//!
//! - [`status`] is where a Task can be and where it may go: `TaskStatus`, the transition
//!   table, and the three columns the board draws. It decides moves and stores nothing.
//! - [`model`] is the rows: a Spec, a Task, what a Task is judged by, who moved it, and
//!   what is waiting on a person. It holds no SQL.
//! - [`store`] is the SQLite file, its migration and every query.
//! - [`coordinator`] is which pattern a launch runs under and which handoff rule it
//!   follows, as pure functions of facts the caller read. It reads nothing itself.
//! - [`board_rules`] is what a board rule may say and the sentence it carries when its
//!   guard trips. The cascade that acts on rules is in [`store`], inside the transaction
//!   of the change that fired it.
//! - [`routines`] is what a routine's schedule may say and which moments it is due or was
//!   missed. The claim that makes a date fire once is in [`store`]; nothing here launches.
//! - [`findings`] is the one shape an outside reviewer's findings are read into (spec 043),
//!   as a pure reader. Nothing stores a finding yet.
//!
//! **What is here and what is `tervin-core`'s.** The ids, `SpecStatus`, `ExecutionMode`,
//! `Isolation`, `GateKind`, `ToolKind` and `Verdict` live in `tervin_core::work`, because a name
//! other crates compile against belongs in the crate that depends on nothing.
//! `TaskStatus` does not, and the reason is the transition table: a status with a table
//! of legal moves and a persistence layer beneath it is not vocabulary, and
//! `tervin-core` may not depend on anything to provide either. The two are re-exported
//! together below so a caller writes one `use`.
//!
//! **Nothing here reaches the ledger, git, or a runtime.** A verdict writes a row in
//! `verdicts`; ruling AF keeps human decisions outside the sealed command outcomes.
//! Keeping this crate unable to reach the ledger is what stops the board from ever
//! being the thing that breaks a seal.

// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

pub mod board_rules;
pub mod coordinator;
pub mod findings;
pub mod model;
pub mod routines;
pub mod status;
pub mod store;
pub mod traceability;

pub use board_rules::{BoardRule, BoardRuleDraft, RULE_MOVES_PER_CHANGE};
pub use model::{
    mint_id, note_text, Arena, ArenaLane, ArenaOpinion, Criterion, CycleTimes, DeadlineKind,
    Decision, DecisionSource, Delivery, FindingState, GateAnswer, GateRequest, GateResult,
    GateWaits, Integration, IntegrationTest, KeptFinding, LaneOutcome, LineComment, MemoryNote,
    MergeSet, MergeState, MoveActor, NoteAuthor, NoteDecision, NoteState, ProjectGate,
    PullRequestState, QueuedMerge, Role, RouteRating, RouteRecord, RouteSource, ShownLane, Spec,
    SpecQuestion, Task, TaskGate, TaskIssue, TaskPullRequest, TaskTransition, VerdictCounts,
    VerdictEntry, VerdictList, VerdictRecord, MAX_NOTE_BYTES, MOST_PROPOSED, VERDICT_LIST_CAP,
};
pub use routines::{
    Day, FireOutcome, FireTaskOutcome, Routine, RoutineDraft, RoutineFire, RoutineFireTask,
    Schedule, Window,
};
pub use status::{
    can_transition, column_for, legal_targets, status_for, Column, ColumnId, TaskStatus, COLUMNS,
    REFUSED_DROPS, TASK_STATUS_TRANSITIONS,
};
pub use store::merge_queue::{Approval, UNKNOWN_RUNTIME};
pub use store::{
    unticked, Filed, Filing, NewCard, NewCriterion, RemoteRun, RoleUsage, SpeckitImport,
    SpeckitImported, SpeckitLine, SpeckitTask, Store, TaskEdit, TaskFilter, TokenUse, WorkError,
};

// Re-exported rather than re-declared: a caller of this crate needs the whole
// vocabulary, and a second `SpecStatus` defined here would be the drift the one-list
// rule exists to prevent.
pub use tervin_core::{
    ExecutionMode, GateKind, Isolation, PermissionLevel, RoleGlyph, RoleId, SpecId, SpecStatus,
    TaskId, ToolKind, Verdict,
};
