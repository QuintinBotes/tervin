//! Tervin Rules: provider-neutral policy, approvals, and auditability.
//!
//! Tervin owns this layer rather than delegating it to an agent runtime, so the
//! same policy applies whichever agent — or none — is acting. Two pieces:
//!
//! - [`classify`] judges what an action would do, conservatively.
//! - [`policy`] decides what happens as a result, and records why.
//!
//! [`blast`] is beside `classify` and answers a different question about the same
//! string: not how risky the action is, but *where it is pointed* — inside the worktree
//! the agent was given, or somewhere else. A level cannot answer that, because the same
//! command scores the same wherever it is aimed.
//!
//! [`explain`] is a third module and deliberately not a third decision: it turns a
//! classification into the single plain-English sentence Guided mode may show, and
//! answers `None` wherever there is not an honest one.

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

pub mod blast;
pub mod classify;
pub mod explain;
mod git;
pub mod policy;
mod reads;
// Reads the disk, and only what spec 054's FR-030 lists.
// Private: `classify_in` is its one caller, and nothing else may reach the filesystem.
mod repository;
// Reads the disk too, to follow a destination through links (#521), and only `policy` asks it.
mod writes;

pub use blast::{blast_radius, BlastRadius, Ground, NamedPath, Reach, Widening};
pub use classify::{
    classify, classify_in, classify_subject, inspect, inspect_in, owes_a_command,
    publishes_or_commits, split_segments, Argument, ArgumentRole, ControlEffect, Execution,
    GitLocation, LineParse, ParsedCommand, Segment, Subject,
};
pub use explain::explain;
pub use policy::{
    default_rules, once_only_refusal, ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest,
    ApprovalScope, Decision, Effect, LimitReached, Pattern, PolicyRule, ResolveResult,
    RuleCategory, RuleSource, RulesEngine, Terms, WRITE_OUTSIDE,
};
pub use writes::file_leaves;
