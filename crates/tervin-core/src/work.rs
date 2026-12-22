//! The work model's shared vocabulary: what a Spec, a Task, and a Role are
//! identified by, and the closed enums that describe how a Task is meant to
//! run and how a gate on it is answered.
//!
//! This module is the whole surface later phase-3 work compiles against, so a
//! name here is a promise other tasks build on: `tervin-work` (phase 3, task 5)
//! stores rows shaped by these ids and this `SpecStatus`; `tervin-app`'s launch
//! flow (task 12) reads `Isolation`; the Review surface (task 13) reads
//! `Verdict`. Nothing that models the board's own transition table lives here.
//! `TaskStatus`, SCF's eight verbatim per spec section 8.4, belongs to
//! `tervin-work`, because it has a legal-move table and a persistence layer
//! neither of which `tervin-core` may depend on anything to provide.

use serde::{Deserialize, Serialize};
use std::fmt;

// The same shape `ids.rs` defines for `BlockId`, `ThreadId`, and the rest, copied
// rather than imported: `ids.rs`'s `define_id!` is private to that module, and this
// task's own scope (see the phase-3 plan, task 2) does not touch it. A newtype per
// id keeps a `SpecId` from ever being passed where a `TaskId` is expected, which a
// bare `String` would allow silently.
macro_rules! define_id {
    ($(#[$meta:meta])* $name:ident, $prefix:literal) => {
        $(#[$meta])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
        #[serde(transparent)]
        pub struct $name(pub String);

        impl $name {
            /// Mint a fresh identifier. The human-readable prefix makes logs and
            /// audit records legible without a lookup.
            pub fn new() -> Self {
                Self(format!("{}_{}", $prefix, uuid::Uuid::new_v4().simple()))
            }

            /// Adopt an identifier read back out of storage without reformatting it.
            pub fn from_external(value: impl Into<String>) -> Self {
                Self(value.into())
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl Default for $name {
            fn default() -> Self {
                Self::new()
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }

        impl From<String> for $name {
            fn from(value: String) -> Self {
                Self(value)
            }
        }

        impl From<&str> for $name {
            fn from(value: &str) -> Self {
                Self(value.to_string())
            }
        }
    };
}

define_id!(
    /// A Spec: `.tervin/specs/<slug>.md` plus the review state SQLite holds for
    /// it. The id is minted when the file is created and lives in its
    /// frontmatter, so it is stable across a rename of the slug.
    SpecId,
    "spec"
);
define_id!(
    /// A card on the board: work that is tracked, approved, launched into a
    /// worktree, and answered with a [`Verdict`].
    ///
    /// Plain `TaskId` because this is the noun section 3 of the v3 spec retired
    /// the terminal surface for. `tervin-core::ids::BackgroundTaskId` (prefix
    /// `tsk`) is the other thing that used to hold this name: a progress row the
    /// window draws for an index walk or a retention prune and forgets when the
    /// window closes. Neither is a rename of the other. A `TaskId` is durable,
    /// has a status with legal transitions, and can be launched; a
    /// `BackgroundTaskId` is none of those.
    TaskId,
    "task"
);
define_id!(
    /// A Role: the name, colour, default execution mode, and instructions a
    /// Task is launched with. Modelled in `tervin-work::model` (phase 3, task
    /// 5); this crate only owns the id, the same way it owns `ProjectId`
    /// without owning a project's file tree.
    RoleId,
    "role"
);

/// Where a Spec is in its own lifecycle: a file under review, not yet a board.
///
/// **Five, and they are Tervin's own.** SCF is checked out on this machine at
/// `~/Projects/forge`, and its `SpecStatus` carries eight: draft, clarifying,
/// changes_requested, rejected, approved, implementing, validated, closed. Spec
/// section 8.1 asks for `TaskStatus` "with SCF's eight" and says nothing of
/// the kind about `SpecStatus`. The two nouns are not held to the same rule,
/// and copying SCF's enum here because it sits one directory below would be
/// the trap this comment exists to name.
///
/// The three states Tervin does not carry are folded rather than dropped.
/// `changes_requested` and `rejected` are review decisions SCF routes a Spec
/// through on its way back to `clarifying`; here that trip is the same edit in
/// place, because nothing downstream needs to know a Spec was once refused
/// rather than never finished, so `spec_approve` is the only door out of
/// `Clarifying` and there is no state for having failed at it. `implementing`
/// becomes `Executing`, because a Spec does not implement anything itself, a
/// Task does. `validated` and `closed` collapse into one `Done`, because
/// nothing in this product draws a line between a Spec's criteria having
/// passed and the Spec being closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpecStatus {
    /// Being written. Not yet asked to be reviewed.
    Draft,
    /// Open questions exist, or the Spec has been read and edited since being
    /// asked to be reviewed. `question_resolve` and `spec_save` both leave
    /// a Spec here; only `spec_approve` moves it on.
    Clarifying,
    /// Approved. Per decision 25, every Task already filed under this Spec
    /// moves to `ready_for_agent` the moment this status is written.
    Approved,
    /// At least one Task under this Spec has a live Thread.
    Executing,
    /// Every Task under this Spec has reached a terminal `TaskStatus`.
    Done,
}

/// How many agents a Task launched under a Spec runs with.
///
/// Two arms, matching the vocabulary the spec's own Plan gate paragraph
/// already uses ("supervised multi-agent mode") rather than inventing a third
/// name for the same idea: this is the spec file's own `execution_mode` field,
/// read back rather than translated.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExecutionMode {
    /// One Thread does the work start to finish.
    SingleAgent,
    /// A Planner Thread's `plan.proposed` events become proposed Tasks with
    /// roles and criteria; nothing under the Spec launches until the plan gate
    /// approves the list.
    SupervisedMultiAgent,
}

/// What a launched Task's worktree runs inside.
///
/// This module only names the arms, so a launch preview can describe a tier
/// this machine cannot offer instead of omitting it. Whether `Container` or
/// `Gvisor` is offered is not decided here: `agent_runtime::isolation` asks
/// docker what it has, and a tier is `Supported` only after that module
/// observed a container holding its hardening on this machine. Until then the
/// tier is `Partial` with the probe's own sentence. The launch path in
/// `tervin-app` does not read that module yet and still refuses both arms.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Isolation {
    /// A `git worktree` cut from the Task's base branch, run directly on the
    /// host. The default, because it is what a launch that names no tier has
    /// always been.
    #[default]
    Worktree,
    /// A Docker container around the worktree.
    Container,
    /// A Docker container under the `runsc` (gVisor) runtime.
    Gvisor,
}

/// What kind of human decision a `gate_requests` row is waiting on.
///
/// Three nouns, not three severities: a `Spec` gate is `spec_approve`, a `Plan`
/// gate is the supervised-multi-agent plan list becoming Backlog Tasks, and a
/// `Pr` gate is the Review & approval column's verdict bar (decisions 27 and
/// 28). Distinct from `Verdict`, which is the answer a `Pr` gate gets; a
/// `Spec` or `Plan` gate is answered by approving or not, and never by a
/// `Verdict`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateKind {
    Spec,
    Plan,
    Pr,
}

/// The answer to a `Pr` gate: what happens to a Task dropped into Review &
/// approval.
///
/// Three arms, per decisions 27 and 28, each with a different post-condition
/// that the verdict flow (phase 3, task 13) is where it belongs, not here:
/// `Approve` squashes and deletes the worktree and branch after the merge
/// lands; `SendBack` reopens the Task, `in_progress` with the note as the next
/// prompt if the Thread is still alive and `ready_for_agent` with the note
/// attached if it is not; `Reject` cancels the Task and keeps the worktree
/// until it is archived. Every arm writes a verdict record; ruling AF keeps human
/// decisions out of the sealed command ledger.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Approve,
    SendBack,
    Reject,
}

/// A kind of action a worker's tool set may hold (spec 012, US3).
///
/// Here rather than in `tervin-work`, because the board decides which kinds a Thread
/// holds and each adapter in `agent-runtime` keeps the table of its own tool names for a
/// kind, and the two may only meet in the crate that depends on nothing. Kinds and not
/// tool names: a host renames a tool and the kind is still the question being asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ToolKind {
    Read,
    Edit,
    Shell,
    Web,
    Mcp,
    Subagent,
}

impl ToolKind {
    /// Every kind, in the order a tool line names them.
    pub const ALL: [ToolKind; 6] = [
        ToolKind::Read,
        ToolKind::Edit,
        ToolKind::Shell,
        ToolKind::Web,
        ToolKind::Mcp,
        ToolKind::Subagent,
    ];

    /// The word a person reads and the board stores: the serde name.
    pub fn word(self) -> &'static str {
        match self {
            ToolKind::Read => "read",
            ToolKind::Edit => "edit",
            ToolKind::Shell => "shell",
            ToolKind::Web => "web",
            ToolKind::Mcp => "mcp",
            ToolKind::Subagent => "subagent",
        }
    }
}

/// Which of the design's five glyphs a Role is drawn with.
///
/// **A separate fact from the Role's colour, and closed where the colour is open.** The
/// tile's shape is the design's vocabulary — `ROLE_ICONS` in `ui/src/design/tervin/roles.tsx`
/// is a five-way table — while the colour is the user's, which is why one is an enum and the
/// other a free string. Deriving the shape from the name would be guessing, and the interface
/// refuses `Custom` as a stand-in for "we could not say".
///
/// Here rather than in `tervin-work` since spec 005: a Thread's record names the glyph it was
/// launched under, and `tervin_core::thread` cannot see the board crate. A sixth shape is a
/// product decision that lands in the design first and costs a migration of `roles.glyph`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RoleGlyph {
    Planner,
    Coder,
    Tester,
    Reviewer,
    /// The design's own escape hatch, and a choice somebody made rather than a default.
    Custom,
}

/// What a Thread launched under a Role may do, beyond what the rules decide (spec 005, T027).
///
/// **Applied after the rules and only ever stricter**: a deny rule still denies, and no level
/// allows anything the rules would have held. Declared loosest first, which is its order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionLevel {
    /// What the rules say, and nothing more.
    #[default]
    AsRules,
    /// A person answers for everything that is not a read.
    Ask,
    /// Reads only: every change is denied.
    Plan,
}

/// The Role a Thread was launched under, as it was at that moment (spec 005, FR-001).
///
/// A snapshot and never a link: written once by the launch and not updated, so a Role renamed,
/// re-drawn or deleted afterwards leaves the Thread saying what it ran as. The Role row is what
/// runs next; this is the record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThreadRole {
    pub id: RoleId,
    pub name: String,
    /// `None` for a Role written before glyphs were kept, which draws its name and no tile.
    pub glyph: Option<RoleGlyph>,
    pub colour: String,
    /// The level the launch fixed. A Thread stored before levels ran as the rules say.
    #[serde(default)]
    pub permission: PermissionLevel,
    /// The tool kinds the launch fixed, which a resume holds it to again (spec 012). `None`
    /// for a Thread stored before Tervin kept them, whose session is not continued (#718).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tools: Option<std::collections::BTreeSet<ToolKind>>,
}

/// One acceptance criterion as a Spec's file writes it (spec 023).
///
/// Here rather than in `block-engine`, because `tervin-work` builds the traceability rows from
/// it and depends on this crate alone. `id` and `req_refs` are read from the optional `C1:`
/// prefix and `(for: R1)` parenthetical; an unmarked line leaves them empty.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpecCriterion {
    pub id: Option<String>,
    pub text: String,
    pub met: bool,
    /// The test the item named, where it named one.
    pub test_name: Option<String>,
    /// The requirement ids its `(for: ...)` names, upper-cased.
    #[serde(default)]
    pub req_refs: Vec<String>,
}

/// One requirement line of a Spec, with the id an `R1:` prefix gave it (spec 023).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Requirement {
    pub id: Option<String>,
    pub text: String,
}

/// Whether Tervin can hear a run it does not hold (spec 045, reused by 047's pods).
///
/// Never a process state: a dropped connection says nothing about the process on the far
/// side, which its own supervisor owns. `since` is this machine's clock at the last byte
/// received, because the host's clock may differ and is not what the person is reading.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Reach {
    Connected,
    OutOfReach { since: crate::Timestamp },
}

impl Reach {
    /// The card's line for a run out of reach, in `pane://supervisor-lost`'s terms; `None`
    /// while connected, when the supervisor's own report is what the card says.
    pub fn sentence(&self, alias: &str) -> Option<String> {
        match self {
            Self::Connected => None,
            Self::OutOfReach { since } => Some(format!(
                "last seen running on {alias} at {} (this machine's clock); Tervin is not connected",
                since.as_jiff().strftime("%Y-%m-%d %H:%M UTC")
            )),
        }
    }
}

/// Which Thread holds a Task and the checkout it works in: what a handoff takes from it, and gives
/// back when the next agent never started (spec 012 US4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Holder {
    pub thread: crate::ThreadId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub worktree: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_reach_sentence_contains_a_process_state() {
        let since = crate::Timestamp::parse_rfc3339("2026-12-18T09:30:00.250Z").unwrap();
        let text = Reach::OutOfReach { since }.sentence("build-box").unwrap();
        // The text chrono wrote (#386).
        assert!(
            text.contains("at 2026-12-18 09:30 UTC (this machine's clock)"),
            "{text}"
        );
        assert!(text.contains("build-box"), "{text}");
        assert!(text.contains("Tervin is not connected"), "{text}");
        // The one phrase the spec gives is "last seen running"; anything else naming a
        // process state is a claim nobody observed.
        let rest = text.replacen("last seen running", "", 1).to_lowercase();
        for word in [
            "exited",
            "exit status",
            "finished",
            "running",
            "ended",
            "live",
        ] {
            assert!(!rest.contains(word), "{word:?} in {text:?}");
        }
        assert_eq!(Reach::Connected.sentence("build-box"), None);
    }

    #[test]
    fn a_spec_id_round_trips_through_its_string_form_and_carries_its_prefix() {
        let id = SpecId::new();
        assert!(
            id.as_str().starts_with("spec_"),
            "a fresh SpecId should read spec_<uuid>, got {}",
            id.as_str()
        );
        let restored = SpecId::from(id.as_str().to_string());
        assert_eq!(restored, id);
        assert_eq!(restored.to_string(), id.as_str());
    }

    #[test]
    fn a_task_id_round_trips_through_its_string_form_and_carries_its_prefix() {
        let id = TaskId::new();
        assert!(
            id.as_str().starts_with("task_"),
            "a fresh TaskId should read task_<uuid>, got {}",
            id.as_str()
        );
        let restored = TaskId::from(id.as_str().to_string());
        assert_eq!(restored, id);
        assert_eq!(restored.to_string(), id.as_str());
    }

    #[test]
    fn a_role_id_round_trips_through_its_string_form_and_carries_its_prefix() {
        let id = RoleId::new();
        assert!(
            id.as_str().starts_with("role_"),
            "a fresh RoleId should read role_<uuid>, got {}",
            id.as_str()
        );
        let restored = RoleId::from(id.as_str().to_string());
        assert_eq!(restored, id);
        assert_eq!(restored.to_string(), id.as_str());
    }

    #[test]
    fn a_role_glyph_keeps_its_wire_names_after_the_move() {
        // The words `tervin-work` wrote into `roles.glyph` and onto the wire before the
        // enum moved here (spec 005, T001); a renamed arm would orphan every stored Role.
        let words = [
            (RoleGlyph::Planner, "planner"),
            (RoleGlyph::Coder, "coder"),
            (RoleGlyph::Tester, "tester"),
            (RoleGlyph::Reviewer, "reviewer"),
            (RoleGlyph::Custom, "custom"),
        ];
        for (glyph, word) in words {
            assert_eq!(serde_json::to_value(glyph).unwrap(), word);
            assert_eq!(
                serde_json::from_value::<RoleGlyph>(serde_json::json!(word)).unwrap(),
                glyph
            );
        }
    }

    #[test]
    fn a_thread_role_without_a_glyph_round_trips_as_null() {
        let role = ThreadRole {
            id: RoleId::from("role_x".to_string()),
            name: "Tester".into(),
            glyph: None,
            colour: "#4ADE80".into(),
            permission: PermissionLevel::Plan,
            tools: None,
        };
        let wire = serde_json::to_value(&role).unwrap();
        assert_eq!(
            wire,
            serde_json::json!({
                "id": "role_x", "name": "Tester", "glyph": null, "colour": "#4ADE80",
                "permission": "plan",
            })
        );
        assert_eq!(serde_json::from_value::<ThreadRole>(wire).unwrap(), role);
    }

    #[test]
    fn a_thread_role_stored_before_levels_ran_as_the_rules_say() {
        let stored =
            serde_json::json!({"id":"role_x","name":"Tester","glyph":null,"colour":"#4ADE80"});
        let role = serde_json::from_value::<ThreadRole>(stored).unwrap();
        assert_eq!(role.permission, PermissionLevel::AsRules);
    }

    #[test]
    fn a_task_id_and_a_background_task_id_never_share_a_prefix() {
        // The whole argument of the TaskId doc comment, checked rather than just
        // asserted in prose: a board Task and a background-work row must never be
        // mistakable for one another in a log line.
        let task = TaskId::new();
        let background = crate::ids::BackgroundTaskId::new();
        assert_ne!(
            task.as_str().split('_').next(),
            background.as_str().split('_').next()
        );
    }

    #[test]
    fn an_id_serialises_as_a_bare_string_and_not_an_object() {
        // `#[serde(transparent)]` is what makes this true; a wrapper that lost it
        // would still compile and would still send `{"0": "spec_..."}` to the UI.
        let id = SpecId::from("spec_deadbeef");
        assert_eq!(
            serde_json::to_value(&id).expect("SpecId should serialise"),
            serde_json::json!("spec_deadbeef")
        );
    }

    #[test]
    fn spec_status_has_exactly_five_arms_and_not_forges_eight() {
        // The exhaustive match is what actually enforces the count: a sixth arm
        // added to the enum without a matching arm here fails to compile rather
        // than failing silently, which a length assertion on a hand-written list
        // cannot do.
        fn wire_name(status: SpecStatus) -> &'static str {
            match status {
                SpecStatus::Draft => "draft",
                SpecStatus::Clarifying => "clarifying",
                SpecStatus::Approved => "approved",
                SpecStatus::Executing => "executing",
                SpecStatus::Done => "done",
            }
        }

        let all = [
            SpecStatus::Draft,
            SpecStatus::Clarifying,
            SpecStatus::Approved,
            SpecStatus::Executing,
            SpecStatus::Done,
        ];
        assert_eq!(all.len(), 5);
        for status in all {
            assert_eq!(
                serde_json::to_value(status).expect("SpecStatus should serialise"),
                serde_json::json!(wire_name(status))
            );
        }
    }

    #[test]
    fn spec_status_names_none_of_forges_review_decision_states() {
        // SCF's eight include changes_requested and rejected between clarifying
        // and approved; neither is a wire value SpecStatus can produce, because
        // Tervin folds that trip back into an edit rather than a status of its own.
        for forbidden in [
            "changes_requested",
            "rejected",
            "implementing",
            "validated",
            "closed",
        ] {
            for status in [
                SpecStatus::Draft,
                SpecStatus::Clarifying,
                SpecStatus::Approved,
                SpecStatus::Executing,
                SpecStatus::Done,
            ] {
                let wire = serde_json::to_value(status).expect("SpecStatus should serialise");
                assert_ne!(wire, serde_json::json!(forbidden));
            }
        }
    }

    #[test]
    fn execution_mode_matches_the_spec_files_own_field_values() {
        assert_eq!(
            serde_json::to_value(ExecutionMode::SingleAgent).expect("should serialise"),
            serde_json::json!("single_agent")
        );
        assert_eq!(
            serde_json::to_value(ExecutionMode::SupervisedMultiAgent).expect("should serialise"),
            serde_json::json!("supervised_multi_agent")
        );
    }

    #[test]
    fn isolation_serialises_as_the_three_words_the_board_stores() {
        for (isolation, wire) in [
            (Isolation::Worktree, "worktree"),
            (Isolation::Container, "container"),
            (Isolation::Gvisor, "gvisor"),
        ] {
            assert_eq!(
                serde_json::to_value(isolation).expect("Isolation should serialise"),
                serde_json::json!(wire)
            );
        }
    }

    #[test]
    fn gate_kind_and_verdict_are_answered_by_different_words() {
        // A Spec or Plan gate is approved or not; only a Pr gate is answered with
        // a Verdict. The two enums sharing an arm name here would be the confusion
        // the GateKind doc comment argues against.
        fn wire(value: impl Serialize) -> String {
            serde_json::to_value(value)
                .expect("should serialise")
                .as_str()
                .expect("should serialise as a string")
                .to_owned()
        }

        let gate_words: Vec<String> = [GateKind::Spec, GateKind::Plan, GateKind::Pr]
            .into_iter()
            .map(wire)
            .collect();
        let verdict_words: Vec<String> = [Verdict::Approve, Verdict::SendBack, Verdict::Reject]
            .into_iter()
            .map(wire)
            .collect();
        for word in &verdict_words {
            assert!(!gate_words.contains(word));
        }
    }
}
