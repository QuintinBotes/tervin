//! The rows: a Spec, a Task, what a Task is judged by, who moved it, and what is
//! waiting on a person.
//!
//! Field names come from spec sections 8.1 and 8.3 rather than from convenience, because
//! the same names are the SQLite columns in [`crate::store`] and the TypeScript in
//! `ui/src/lib/board.ts`, and a field renamed on the way through is a rename nothing
//! catches.
//!
//! What is **not** here is as deliberate as what is. The `knowledge_chunks`,
//! `knowledge_vectors` and `identity` tables of section 8.3 are not modelled in this crate:
//! a table with no reader is a claim about a feature that does not exist, and the honesty
//! rule does not stop at the interface. `identity` stays absent because team sign-in is not
//! built (owner, 2026-12-10).

use crate::status::TaskStatus;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use tervin_core::{
    ExecutionMode, GateKind, Isolation, PermissionLevel, RoleId, SpecId, SpecStatus, TaskId,
    ThreadId, Timestamp, ToolKind, Verdict,
};
// In `tervin-core` since spec 005, so a Thread's record can name it; kept reachable here.
pub use tervin_core::RoleGlyph;

/// A fresh identifier for a row this crate owns outright.
///
/// A plain `String` rather than a newtype per table, and the line is drawn where
/// `tervin-core` already drew it. A newtype exists to stop two ids being passed for one
/// another, and the three that can be are newtypes there: a caller holds a `SpecId`, a
/// `TaskId` and a `RoleId` at the same moment and could hand over the wrong one. A
/// criterion, a transition, a verdict and a gate request are each reached *through* the
/// Task or Spec they belong to, so nothing ever has two of them in hand to confuse.
///
/// The prefix is for the same reason `tervin-core`'s ids carry one: a log line or a
/// database row says what kind of thing it names without a lookup.
pub fn mint_id(prefix: &str) -> String {
    format!("{prefix}_{}", uuid::Uuid::new_v4().simple())
}

/// Most bytes one note may hold.
///
/// A note reaches every agent launched on the project, and a person reads the whole of it
/// before that. Two thousand bytes is a long paragraph, which is the most anybody reads
/// with care in a list of twenty.
pub const MAX_NOTE_BYTES: usize = 2_000;

/// Most proposals one project holds undecided.
///
/// The writer is an agent, which costs nothing to run in a loop, and the reader is a
/// person. Twenty is one sitting; past it a list stops being read and starts being
/// approved.
pub const MOST_PROPOSED: usize = 20;

/// Where a note stands. Only an approved one is ever rendered for an agent to read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteState {
    Proposed,
    Approved,
    Refused,
}

/// Who wrote a note: a person in the window, or a program over `tervin mcp`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NoteAuthor {
    Human,
    External,
}

/// What a person answers about a note. Nothing but the window says either.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoteDecision {
    Approve,
    /// Also how an approved note is taken back.
    Refuse {
        reason: String,
    },
}

/// A note about a project, for the agents launched on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemoryNote {
    pub id: String,
    pub project_root: String,
    pub state: NoteState,
    pub author_kind: NoteAuthor,
    /// What an external author called itself. A claim, never an identity.
    pub author_name: String,
    pub text: String,
    pub created_at: Timestamp,
    pub decided_at: Option<Timestamp>,
    pub decided_by: Option<String>,
    pub reason: Option<String>,
}

/// A note's text as it is stored, or the sentence refusing it.
///
/// A person approves what the window draws and an agent reads what the file holds, so a
/// character that makes those two differ is refused rather than cleaned: one that draws
/// as nothing, reorders what is drawn around it, or ends a line only some readers see.
pub fn note_text(raw: &str) -> Result<String, String> {
    let text = raw.replace("\r\n", "\n").replace('\r', "\n");
    let text = text.trim();
    if text.is_empty() {
        return Err("A note needs some text.".into());
    }
    if text.len() > MAX_NOTE_BYTES {
        return Err(format!(
            "A note holds at most {MAX_NOTE_BYTES} bytes and this one is {}.",
            text.len()
        ));
    }
    if let Some(hidden) = text.chars().find(|c| is_hidden(*c)) {
        return Err(format!(
            "A note may not hold U+{:04X}, a character that cannot be seen.",
            u32::from(hidden)
        ));
    }
    Ok(text.to_string())
}

/// Unicode's default-ignorable and bidirectional characters, and every control but a tab
/// and a newline. U+FE0F and U+200D are kept: ordinary emoji are spelled with them.
fn is_hidden(c: char) -> bool {
    if c.is_control() {
        return !matches!(c, '\n' | '\t');
    }
    matches!(u32::from(c),
        0xAD | 0x34F | 0x61C | 0x115F | 0x1160 | 0x17B4 | 0x17B5 | 0x180B..=0x180F
        | 0x200B | 0x200C | 0x200E | 0x200F | 0x2028..=0x202E | 0x2060..=0x206F
        | 0x3164 | 0xFE00..=0xFE0E | 0xFEFF | 0xFFA0 | 0xFFF0..=0xFFFB
        | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A | 0xE0000..=0xE0FFF)
}

/// A Spec: the review state SQLite holds for `.tervin/specs/<slug>.md`.
///
/// The text is not here and never will be. Decision 6 puts it in the repository, where
/// it is versioned with the code it describes and arrives with `git clone`;
/// `block-engine`'s `spec_file.rs` reads it, under the guard that says nothing on that
/// path may write. What this row holds is the part of a Spec that is not the file:
/// where it is in its lifecycle, and when somebody approved it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Spec {
    /// A surrogate key, minted by whoever files the row.
    ///
    /// **Not the id in the file's frontmatter**, which is ruling R16 and the finding
    /// under it: that id is the file's claim about itself, so a file a stranger wrote
    /// would otherwise name a row in this database, and a copy of a spec file keeping its
    /// frontmatter took over the original's review state on the next listing. What
    /// identifies the Spec is [`Spec::project_root`] and [`Spec::slug`] together.
    pub id: SpecId,
    /// The project this Spec's file belongs to, as its root directory in text.
    ///
    /// **This database is one file for the whole machine.** Without this column two
    /// projects that each hold a `design.md` are one Spec: reviewing one gives the other
    /// its identity and its approval, approving one promotes the other's Tasks, and
    /// saving one writes the other's row.
    ///
    /// `String` rather than `PathBuf` for the reason [`Task::worktree`] gives: the field
    /// crosses IPC as JSON, which a path that is not UTF-8 could not survive.
    ///
    /// A Spec cannot be shared between projects, and it already could not: its text is a
    /// file in one repository. `repos` is about where its Tasks are *launched*, which is
    /// a different question.
    pub project_root: String,
    /// The `<slug>` of the file, which is how the Spec is found on disk.
    ///
    /// Kept beside the id rather than derived from the title, because a title is edited
    /// and a file is renamed.
    pub slug: String,
    /// The id the file's frontmatter claims, where it claims one.
    ///
    /// Stored and never used as a key. What it is for is the question "does another file
    /// in this project claim this id", which is reported rather than resolved: two files
    /// claiming one id is a fact about the repository, and picking a winner would hand
    /// one Spec's review state to the other.
    pub declared_id: Option<SpecId>,
    pub title: String,
    pub status: SpecStatus,
    /// The repositories the Spec's Tasks are launched against, in the file's own order.
    pub repos: Vec<String>,
    pub execution_mode: ExecutionMode,
    /// The skill profile named in the frontmatter, if it names one.
    pub skill_profile: Option<String>,
    /// A digest of the file as it was read, or `None` where nothing has hashed it.
    ///
    /// The same value the ledger's `runs.spec_hash` carries, so a Run can be tied to the
    /// text of the Spec that caused it rather than to the Spec's id alone. `None` rather
    /// than an empty string: the ledger refuses `Some("")` for exactly this field, and
    /// absence and emptiness are different facts on both sides of that boundary.
    pub spec_hash: Option<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    /// When `spec_approve` last moved this Spec to `Approved`.
    pub approved_at: Option<Timestamp>,
}

/// One of a Spec's Open questions, and its resolution if it has one.
///
/// A row rather than a field on [`Spec`] because a question is answered one at a time
/// and `question_resolve` names one, and because the parser reads the file's
/// questions in order and this is where that order is kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SpecQuestion {
    pub id: String,
    pub spec_id: SpecId,
    pub text: String,
    /// The `resolution:` line under the question, where one has been written.
    pub resolution: Option<String>,
    pub created_at: Timestamp,
    pub resolved_at: Option<Timestamp>,
    /// Who asked it: the Spec's file, or a Grill (`orbit`).
    pub source: DecisionSource,
    /// A Grill's question as its agent wrote it, as JSON: options, recommendation, `changes`.
    pub detail: Option<String>,
    /// The Task that was grilled.
    pub task_id: Option<TaskId>,
}

/// A card on the board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Task {
    pub id: TaskId,
    /// The project this card belongs to, as its root directory in text.
    ///
    /// **Ruling R16, applied to the second board noun.** The ruling gave [`Spec`] this
    /// column because `paths::board_db()` is one file for the whole machine, and every
    /// word of that argument is true of a Task. [`Task::spec_id`] cannot carry the scope
    /// in its place for two reasons that are not opinions: a Task created directly has
    /// no Spec at all, and the `tasks` table's own foreign key is `ON DELETE SET NULL`,
    /// so deleting a Spec turns every Task under it into one. A board scoped through the
    /// Spec would draw neither, which is worse than deleting them: the comment on that
    /// foreign key says the work is kept, and work nothing can list is not kept.
    ///
    /// It is also what makes [`Task::key`] usable. The accepted default is
    /// `<PREFIX>-<n>` with the prefix per project, defaulting to the first four letters
    /// of the repository name, so two checkouts whose directories start alike both mint
    /// `TERV-1`; the unique key is `(project_root, key)` for that reason.
    ///
    /// `String` rather than `PathBuf` for [`Task::worktree`]'s reason: the field crosses
    /// IPC as JSON, which a path that is not UTF-8 could not survive.
    pub project_root: String,
    /// The Spec this Task was filed under, or `None` for a Task somebody created
    /// directly. Decision 25 turns on this field: a Task with no Spec starts in
    /// `ready_for_agent`, and a Task with an unapproved one starts in `backlog`.
    ///
    /// A Spec in another project is never a legal parent, and the command layer refuses
    /// one: the two roots would then disagree about which board the card is on.
    pub spec_id: Option<SpecId>,
    /// The short human key on the card, such as `T-14`. Not the id, which is a uuid
    /// nobody reads aloud.
    pub key: String,
    pub title: String,
    /// What the Task asks for, in full. The launch prompt is composed from it.
    pub body: String,
    pub status: TaskStatus,
    pub role_id: Option<RoleId>,
    pub execution_mode: ExecutionMode,
    pub isolation: Isolation,
    /// The branch a launch cut, or `None` before one has. Not the base branch, which is
    /// the project's and is read at launch time.
    pub branch: Option<String>,
    /// The worktree's path as text.
    ///
    /// `String` rather than `PathBuf` because the field crosses IPC as JSON, which a
    /// path that is not UTF-8 could not survive in either direction. `task_launch`
    /// creates the directory itself, under `tervin_core::paths`, so the case does not
    /// arise from a path Tervin did not choose.
    pub worktree: Option<String>,
    /// The port number allocated to this Task's launch. `None` until one is allocated;
    /// archive keeps it and deletion releases it. This is a recorded number, not an
    /// observation that a server is listening or that another process does not hold it.
    pub port: Option<u16>,
    /// The Thread doing the work, where one is running.
    pub thread_id: Option<ThreadId>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
    /// When the Task was archived. An archived Task keeps its rows and leaves the board;
    /// decision 28 keeps a rejected Task's worktree until this is set.
    pub archived_at: Option<Timestamp>,
}

/// One acceptance criterion of a Task, and whether it has been met.
///
/// Decision 8 draws the card's progress bar as criteria met over criteria written, and
/// **no criteria means no bar**: the count here is the denominator, and it is the only
/// denominator in this crate. That is why `met_at` is a timestamp rather than a boolean.
/// A criterion met is an observation with a moment, and a bar drawn from anything else
/// would be a progress bar whose denominator is not the criteria somebody wrote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Criterion {
    pub id: String,
    pub task_id: TaskId,
    pub text: String,
    /// The test that proves it, where the checklist item named one.
    pub test_name: Option<String>,
    pub met_at: Option<Timestamp>,
    /// The id of the Spec criterion this one proves (`C2`, or `SC-003` for a spec-kit
    /// Spec), where somebody linked it (spec 023). A criterion without one is on no
    /// traceability row.
    #[serde(default)]
    pub spec_criterion: Option<String>,
}

/// One of a project's checks: a line a person wrote, run on a Task's branch when its Thread
/// ends (spec 001). Its place in the list is its place in the project's order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectGate {
    pub name: String,
    pub command: String,
}

/// What came of one check. `Unverified` is every ending that is not an exit code: it was
/// refused, stopped, or never started.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateResult {
    Pass,
    Fail,
    Unverified,
}

/// One check of a Task's last run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TaskGate {
    pub position: i64,
    /// The check as it was when it ran; the project's list may have changed since.
    pub name: String,
    pub command: String,
    pub result: GateResult,
    /// What Tervin observed, in words: "exit 1".
    pub said: String,
    /// The end of what it printed.
    pub output: String,
    pub at: Timestamp,
}

/// Who moved a Task.
///
/// **A field rather than an assumption**, because decision 25 makes `spec_approve` a
/// writer of transition rows: approving a Spec promotes every Task under it, and a row
/// that recorded those as a person's own drags would put an action in the user's name
/// that the user did not take.
///
/// Stored as the two columns `actor_kind` and `actor_name`, which is the shape
/// `block-engine`'s ledger already uses for `Actor`. Reading them back is
/// [`MoveActor::from_columns`], and an unrecognised kind becomes [`MoveActor::Unknown`]
/// rather than a person: do not drop what you cannot classify, and do not guess at it
/// either.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum MoveActor {
    /// A person: a drag on the board, or the command that does the same thing.
    Person,
    /// `spec_approve`, promoting every Task under the Spec it names (decision 25).
    SpecApproval { spec_id: SpecId },
    /// The verdict bar answering a Pr gate (decisions 27 and 28).
    Verdict { verdict: Verdict },
    /// A named agent runtime. The name is the runtime's id, never a vendor's brand.
    Agent { runtime_id: String },
    /// A board rule moving a card after the change that fired it (spec 012, US6). Never
    /// a person, so a rule's move never reads as a drag somebody made. Also a routine's
    /// launch (spec 030), under the routine's id.
    Automation { rule_id: String },
    /// A tool outside Tervin that moved the card by its own report, such as `orbit` (spec 018).
    /// Never a person and never an agent Tervin ran, so its moves never read as either.
    External { tool: String },
    /// A kind this build has never heard of, kept as it was found.
    ///
    /// A row written by a later build names an actor this one cannot classify. Reading
    /// it as a person would be the quiet wrong answer, and dropping the row would make
    /// the Task's history quietly incomplete.
    ///
    /// The fields are `stored_kind` and `stored_name` rather than `kind` and `name`
    /// because the enum is tagged on `kind`, and a variant field of that name would be
    /// the tag. The prefix also says the true thing: these are the two columns exactly as
    /// they were found, and this build has not interpreted either.
    Unknown {
        stored_kind: String,
        stored_name: String,
    },
}

impl MoveActor {
    /// The stable word this actor is filed under. Never shown on its own.
    pub fn kind(&self) -> &str {
        match self {
            Self::Person => "person",
            Self::SpecApproval { .. } => "spec_approval",
            Self::Verdict { .. } => "verdict",
            Self::Agent { .. } => "agent",
            Self::Automation { .. } => "automation",
            Self::External { .. } => "external",
            Self::Unknown { stored_kind, .. } => stored_kind,
        }
    }

    /// The name within that kind, which for a person is their own absence of one.
    ///
    /// Empty for [`MoveActor::Person`] for the reason the ledger gives: the board is
    /// read on the machine it was written on, a person is the default actor, and a login
    /// name in every row would be personal data in a file with no need of it.
    pub fn name(&self) -> &str {
        match self {
            Self::Person => "",
            Self::SpecApproval { spec_id } => spec_id.as_str(),
            Self::Verdict { verdict } => match verdict {
                Verdict::Approve => "approve",
                Verdict::SendBack => "send_back",
                Verdict::Reject => "reject",
            },
            Self::Agent { runtime_id } => runtime_id,
            Self::Automation { rule_id } => rule_id,
            Self::External { tool } => tool,
            Self::Unknown { stored_name, .. } => stored_name,
        }
    }

    /// Rebuild an actor from the two columns it is stored as.
    pub fn from_columns(kind: &str, name: &str) -> Self {
        match kind {
            "person" => Self::Person,
            "spec_approval" => Self::SpecApproval {
                spec_id: SpecId::from_external(name),
            },
            "verdict" => match name {
                "approve" => Self::Verdict {
                    verdict: Verdict::Approve,
                },
                "send_back" => Self::Verdict {
                    verdict: Verdict::SendBack,
                },
                "reject" => Self::Verdict {
                    verdict: Verdict::Reject,
                },
                // A verdict word this build does not know is not one of the three it
                // does, and picking the nearest would rewrite what happened.
                other => Self::Unknown {
                    stored_kind: kind.to_string(),
                    stored_name: other.to_string(),
                },
            },
            "agent" => Self::Agent {
                runtime_id: name.to_string(),
            },
            "automation" => Self::Automation {
                rule_id: name.to_string(),
            },
            "external" => Self::External {
                tool: name.to_string(),
            },
            other => Self::Unknown {
                stored_kind: other.to_string(),
                stored_name: name.to_string(),
            },
        }
    }
}

/// One move of one Task, recorded when it happened.
///
/// Append-only by convention here rather than by trigger, which is the difference
/// between this table and the ledger: nothing is sealed, so this is a history and not
/// evidence. The ledger seals command outcomes; ruling AF keeps a person's verdict
/// in this database without claiming the decision itself was a command that ran.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskTransition {
    pub id: String,
    pub task_id: TaskId,
    /// Where the Task was, or `None` for the row a Task's creation writes.
    pub from_status: Option<TaskStatus>,
    pub to_status: TaskStatus,
    pub actor: MoveActor,
    /// Why, where the mover said. A Send back's note lands here and in the verdict.
    pub note: Option<String>,
    pub at: Timestamp,
}

/// A Role: what a Task is launched as.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Role {
    pub id: RoleId,
    /// The project whose Roles this one is among.
    ///
    /// Ruling R16 reaching the third board noun: `paths::board_db()` is one file for the
    /// whole machine, so without it a `TESTER` defined for one repository is offered at
    /// every launch in every other, and two projects cannot each have a `Reviewer`.
    ///
    /// **Empty means "written before Roles were per project"**, which is a record rather
    /// than a guess and is why [`crate::store::Store::roles`] still lists such a row in
    /// every project: that is exactly the reach it had. Saving it under a real root is
    /// what binds it to one.
    pub project_root: String,
    pub name: String,
    /// The accent the board draws this Role's cards with, as a CSS colour.
    ///
    /// A string rather than a token name, because a Role is created by the user and the
    /// chrome tokens are the design system's. Colour is never the only statement of a
    /// state, so nothing depends on this value being readable: the card names the Role
    /// in words beside it.
    pub colour: String,
    /// Which tile the design draws for this Role, where somebody has said.
    ///
    /// **`None` is an answer and not a gap**, in the shape Guided's sentence uses: a Role
    /// written before the column has no glyph, and no glyph is what it has. It is not
    /// `Custom`, which is a shape a person chose; a reader that cannot draw a tile says so
    /// rather than drawing the one that means "we could not say".
    pub glyph: Option<RoleGlyph>,
    pub default_mode: ExecutionMode,
    /// What the Role is told at launch, verbatim, as part of the composed prompt.
    pub instructions: String,
    /// When this Role hands off, and to whom.
    ///
    /// Read by [`crate::coordinator::pattern`] for the launch preview's sentence, and by
    /// nothing that acts: no handoff is proposed or launched from them (spec 012, D21),
    /// and the Roles screen says so rather than implying a handoff will happen.
    pub handoff_rules: Vec<String>,
    /// What this Role's Thread may spawn beneath it, in the words somebody typed.
    ///
    /// Kept verbatim and read by nothing (spec 012, board schema A.1): [`Self::tools`]'
    /// `subagent` is the one fact about subagents, so two stored answers cannot disagree.
    pub subagent_policy: String,
    /// The kinds of action this Role's Thread may take (spec 012, US3). Every Role holds
    /// `read`, and a Role written before the column holds all six.
    ///
    /// **Held where the agent asks Tervin** (spec 012 T019, `replan-us3.md`): the arbiter
    /// refuses a call outside this set before Tervin Rules are read; what an agent does
    /// without asking is not checked, and the launch preview's tool line says how.
    pub tools: BTreeSet<ToolKind>,
    /// How much stricter than the rules a Thread launched with this Role is held.
    pub permission: PermissionLevel,
    /// Skill names in the order chosen, for the launch to read. A folder can move after
    /// a save, so the Role keeps only names and saving never checks them against disk.
    pub skills: Vec<String>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// Who asked a question a person answered here (spec 032). One list, mirrored by
/// `DECISION_SOURCES` in `ui/src/lib/api.ts` and bound by
/// `the_question_sources_the_row_draws_are_the_ones_the_record_stores`.
///
/// Only the producers this build answers: Utopia and Stint are not wanted (owner,
/// 2026-12-18), so a word for either would be a source nothing writes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DecisionSource {
    /// An Open question of a `.tervin/specs/<slug>.md` file.
    TervinSpec,
    /// A spec-kit `[NEEDS CLARIFICATION: ...]` marker in `specs/<feature>/spec.md`.
    SpeckitMarker,
    /// A question the agent of a Clarify asked about a spec-kit feature.
    Clarify,
    /// A pending question of an Orbit run, answered through `orbit decide`.
    Orbit,
    /// A question a running agent's own runtime asked (`question.asked`), answered through its
    /// adapter.
    Agent,
}

impl DecisionSource {
    pub const ALL: [Self; 5] = [
        Self::TervinSpec,
        Self::SpeckitMarker,
        Self::Clarify,
        Self::Orbit,
        Self::Agent,
    ];

    /// The stored word, which is the serde word.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::TervinSpec => "tervin-spec",
            Self::SpeckitMarker => "speckit-marker",
            Self::Clarify => "clarify",
            Self::Orbit => "orbit",
            Self::Agent => "agent",
        }
    }

    /// The source a stored word names, or `None` for a word this build does not know.
    pub fn from_word(word: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|source| source.as_str() == word)
    }
}

/// A person's answer to one question, whatever asked it (spec 032).
///
/// Outside the Ledger's seal, as [`VerdictRecord`] is (ruling AF). One row per question,
/// unique on `(project_root, source, question_ref)`: changing an answer is asking the
/// question again in other words (owner decision 4), never a second row for the same one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decision {
    pub id: String,
    pub project_root: String,
    pub source: DecisionSource,
    /// The question's key within its source: a `spec_questions` id, `<feature dir>#<digest>`
    /// for a spec-kit marker, `<feature dir>#clarify:<digest>` for a Clarify's question,
    /// `<run>#<question>` for Orbit, `<thread>#<question>` for an agent.
    pub question_ref: String,
    /// The text as it was shown when the person answered it.
    pub question: String,
    pub question_sha256: String,
    /// The option label picked, where the question offered options.
    pub chosen_option: Option<String>,
    pub answer: String,
    pub spec_id: Option<SpecId>,
    pub task_id: Option<TaskId>,
    /// What the answer unblocks, as the producer named it (Orbit's `unblocks`).
    pub unblocks: Vec<String>,
    /// The producer's own id for the decision, where it records one (Orbit's `decision_id`).
    pub foreign_id: Option<String>,
    /// When Save wrote a spec-kit answer into `spec.md`'s Clarifications.
    pub written_to_file_at: Option<Timestamp>,
    pub actor: MoveActor,
    pub created_at: Timestamp,
}

/// A verdict that was given, as opposed to `tervin_core::Verdict`, which is the answer
/// it gave.
///
/// Two names for two things. The enum is one of three words; this is the row recording
/// that somebody said one of them about one Task at one moment, with the note they
/// wrote. Ruling AF keeps the decision here: it is durable history, separate from the
/// sealed ledger's record of command outcomes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerdictRecord {
    pub id: String,
    pub task_id: TaskId,
    pub verdict: Verdict,
    /// The note the verdict bar carried. A Send back's note becomes the next prompt when
    /// the Thread is alive and is attached to the Task when it is not.
    pub note: Option<String>,
    /// The commit an Approve on an open pull request was given on. `None` on every other
    /// verdict, and on one from before the column: neither is an approval of any commit.
    pub head: Option<String>,
    /// The branch that pull request merged into when it was approved. `None` beside a `head` is an
    /// approval from before the column, which does not say.
    pub base: Option<String>,
    pub actor: MoveActor,
    pub created_at: Timestamp,
}

/// A comment a person wrote on one line of a Task's diff (spec 043 US1), kept on the Task until
/// it is sent, and deleted once it is: the prompt it went in is the record of that.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LineComment {
    pub id: String,
    pub task_id: TaskId,
    pub path: String,
    pub side: crate::findings::Side,
    pub line: u32,
    /// The hunk it was written on, as unified diff text from its `@@` header: what Send
    /// attaches, and what the window compares with the diff now to say it has moved.
    pub patch: String,
    pub text: String,
    pub created_at: Timestamp,
}

/// What Tervin holds of a reviewer's finding. Never read from the reviewer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FindingState {
    Candidate,
    Verified,
    Dropped,
}

/// One finding of an outside reviewer's run, kept on the Task whose change set it read
/// (spec 043 US2). The Spec's own `Finding` is another thing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeptFinding {
    pub id: String,
    pub task_id: TaskId,
    pub run_id: String,
    /// The name `reviewers.toml` gives it, not the one it gives itself.
    pub reviewer: String,
    /// The commit the reviewer says it read, when it says.
    pub head: Option<String>,
    pub finding: crate::findings::ReviewFinding,
    /// The hunk it is on in the diff that was sent, from its `@@` header: what the window
    /// compares with the diff now. `None` where its line was in no hunk, or the hunk was too long.
    pub patch: Option<String>,
    /// The window's mark of the whole diff that was sent, for it to say on a later visit that the
    /// diff has changed since. Means nothing but equal or not.
    pub diff_mark: String,
    /// How many findings of its run were past the bound, so a later visit still says so.
    pub not_drawn: usize,
    pub state: FindingState,
    /// `person`, or `block <id>, exit <code>` where a Block was seen to fail on it. `None` on a candidate.
    pub judged_by: Option<String>,
    pub judged_at: Option<Timestamp>,
    pub created_at: Timestamp,
}

/// Two to four agents given one Task and one prompt, each in a worktree of its own (spec 031).
///
/// The Task's own launch columns stay empty until a person picks a lane, and then name that
/// lane's work: from there it is an ordinary Task under review.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Arena {
    pub id: String,
    pub task_id: TaskId,
    /// The one commit every lane's worktree was cut from.
    pub base_sha: String,
    pub reserved_at: Timestamp,
    /// The picked lane's letter. Only a person's press writes it, and only once.
    pub picked: Option<String>,
    pub picked_at: Option<Timestamp>,
    /// When a verdict was recorded, or when the last lane failed to start.
    pub closed_at: Option<Timestamp>,
    /// The verdict that closed it. `None` on a closed arena is one no lane started in.
    pub verdict: Option<tervin_core::Verdict>,
    /// In launch order, which is letter order.
    pub lanes: Vec<ArenaLane>,
}

impl Arena {
    /// The lanes whose work the Task does not carry: all of them before a pick.
    pub fn unpicked(&self) -> impl Iterator<Item = &ArenaLane> {
        self.lanes
            .iter()
            .filter(|lane| Some(&lane.letter) != self.picked.as_ref())
    }
}

/// One agent of an [`Arena`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArenaLane {
    pub letter: String,
    pub thread_id: ThreadId,
    pub profile_id: String,
    /// The profile's name as it was at launch.
    pub profile_name: String,
    pub runtime_id: String,
    pub model: Option<String>,
    pub effort: Option<String>,
    pub branch: String,
    pub worktree: String,
    pub port: Option<u16>,
    /// Lowercase hex over the bytes sent, equal on every lane of one arena.
    pub prompt_sha256: String,
    pub outcome: LaneOutcome,
    pub claimed_at: Timestamp,
    pub ended_at: Option<Timestamp>,
    /// Why it did not start, or why its checkout was kept, in the words that said so.
    pub note: Option<String>,
}

/// What an agent asked to compare an arena's lanes answered (spec 031 US4): an opinion, drawn
/// with its author and what it was shown. No verdict and no pick reads one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArenaOpinion {
    pub thread_id: ThreadId,
    /// The profile's name as it was at launch.
    pub profile_name: String,
    pub runtime_id: String,
    /// `None` is the runtime's own default.
    pub model: Option<String>,
    pub shown: Vec<ShownLane>,
    /// Lowercase hex over the bytes sent.
    pub prompt_sha256: String,
    /// Its last message as it wrote it.
    pub answer: Option<String>,
    /// Why there is none.
    pub problem: Option<String>,
    pub at: Timestamp,
}

/// A lane as a judge was shown it: its committed change up to this commit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShownLane {
    pub letter: String,
    pub tip: String,
}

/// What the host has seen of a lane's process. Whether a running agent is still working is the
/// window's observation and is never stored here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaneOutcome {
    /// Reserved, and no start has been recorded.
    Claimed,
    /// Its agent started.
    Running,
    /// Its agent did not start.
    Failed,
    /// Its agent was seen to stop, by a Stop or a verdict in the window that held it.
    Stopped,
}

/// An approved Task waiting for its merge (spec 013 US2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueuedMerge {
    pub position: i64,
    pub task_id: TaskId,
    pub state: MergeState,
    /// The approval's note, which becomes the verdict's when it lands.
    pub note: Option<String>,
    pub runtime: String,
    /// The branch it was approved into.
    pub target: String,
    /// The commit approved, or that commit as a step last rebased it.
    pub tip: String,
    /// Where `tip` leaves the target: the merge base Review showed, or the commit a step has since
    /// put the branch on. `None` is an approval from a build that did not keep it.
    pub base: Option<String>,
    /// The target's commit the branch was put on, or was being put on when it stopped.
    pub onto: Option<String>,
    /// The one commit a step made of the branch to land.
    pub landing: Option<String>,
    /// Set where a rebase onto `onto` was left to a person, to how many commits it replayed.
    pub settling: Option<i64>,
    pub reason: Option<String>,
    pub approved_at: Timestamp,
    pub started_at: Option<Timestamp>,
    pub stopped_at: Option<Timestamp>,
    /// The set a person put it in, which lands whole or not at all.
    pub set: Option<String>,
    /// Whether another Task of that set has no approval here.
    pub waits: bool,
}

/// Tasks a person chose to merge together, by id and the key each had. One that was deleted since
/// is still named, so the set waits rather than lands without it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergeSet {
    pub id: String,
    pub tasks: Vec<(TaskId, String)>,
}

/// Where a queued merge is. There is no word for merged: that row is gone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MergeState {
    Queued,
    Merging,
    Stopped,
}

/// The pull request GitHub last reported for a Task's branch (spec 043 US3). It decides what
/// Approve does, so it is kept here rather than asked for at the press.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskPullRequest {
    pub number: u32,
    pub url: String,
    pub state: PullRequestState,
}

/// The GitHub issue a spec-kit Task was filed as (spec 001 US3), and its state when GitHub was
/// last read. A card draws it and nothing moves the card for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskIssue {
    pub number: u32,
    pub url: String,
    pub closed: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PullRequestState {
    Open,
    Closed,
    Merged,
}

/// What is waiting on a person, and what happens while it waits.
///
/// **Unequal deadlines are never averaged**, which is why [`DeadlineKind`] is a column
/// on every row rather than a property of the inbox. A row implying that a call a hook holds
/// for seconds can wait as long as one an agent is blocked on would be the honesty rule
/// broken, and the only way to say that per row is to store it per row.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeadlineKind {
    /// Nothing is blocked while this waits.
    ///
    /// A Spec gate and a Plan gate are decisions with no process on the other end of
    /// them: no agent is stopped, and an unanswered one costs nothing but time.
    NothingWaiting,
    /// An agent is blocked until this is answered, for as long as that takes.
    ///
    /// An ACP agent waits indefinitely on a permission request. The cost of leaving this
    /// one is a Thread that does nothing until somebody comes back to it.
    AgentWaits,
    /// The wait has a timeout, and what the timeout does depends on the runtime.
    ///
    /// A Claude Code hook is held for a little under its timeout, about a minute from
    /// 2.1.295 and a few seconds before, and then Tervin denies it. On an older release a
    /// denial that arrives after the timeout is too late and the action proceeds, which is
    /// the case this variant was named for; the stored word `fails_open` is kept so stored
    /// rows still read. The figures are Claude Code's own and stay prose, not a number in a
    /// column that would read as measured.
    FailsOpen,
}

/// How a gate request was answered.
///
/// Five words rather than `Verdict` plus two, because a gate's answer is one column and
/// a Spec gate is not answered by a verdict. `tervin-core`'s `GateKind` doc comment
/// makes the same distinction from the other side: a `Spec` or `Plan` gate is answered
/// by approving or not, and only a `Pr` gate gets a [`Verdict`].
///
/// [`GateAnswer::from_verdict`] is the bridge, and it is an exhaustive match so that a
/// fourth verdict would fail to compile here rather than becoming an answer this enum
/// cannot express.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GateAnswer {
    /// A Spec or Plan gate: approved.
    Approved,
    /// A Spec or Plan gate: not approved. Not a rejection of the work, which is what
    /// `Reject` is; this is a list or a Spec that was not signed off.
    Declined,
    /// A Pr gate, answered Approve and merge.
    Approve,
    /// A Pr gate, answered Send back.
    SendBack,
    /// A Pr gate, answered Reject.
    Reject,
}

impl GateAnswer {
    /// The answer a [`Verdict`] gives a Pr gate.
    pub const fn from_verdict(verdict: Verdict) -> Self {
        match verdict {
            Verdict::Approve => Self::Approve,
            Verdict::SendBack => Self::SendBack,
            Verdict::Reject => Self::Reject,
        }
    }

    /// The verdict this answer carries, or `None` where it is not one.
    pub const fn verdict(self) -> Option<Verdict> {
        match self {
            Self::Approved | Self::Declined => None,
            Self::Approve => Some(Verdict::Approve),
            Self::SendBack => Some(Verdict::SendBack),
            Self::Reject => Some(Verdict::Reject),
        }
    }

    /// The word this answer is stored as.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Approved => "approved",
            Self::Declined => "declined",
            Self::Approve => "approve",
            Self::SendBack => "send_back",
            Self::Reject => "reject",
        }
    }

    /// Read an answer back out of a stored row, or `None` for a word this build does not
    /// know.
    pub fn from_wire(word: &str) -> Option<Self> {
        [
            Self::Approved,
            Self::Declined,
            Self::Approve,
            Self::SendBack,
            Self::Reject,
        ]
        .into_iter()
        .find(|answer| answer.as_str() == word)
    }
}

/// A decision waiting on a person, or one that has been answered.
///
/// Persisted, and not the rules engine's approvals, which is ruling R12: those live in
/// an in-memory map that is lost on restart and their `ApprovalOutcome` has no arm for
/// Send back, which is not Deny. The verbs here are modelled on that engine without
/// sharing its storage, so a gate request survives the window closing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GateRequest {
    pub id: String,
    pub kind: GateKind,
    /// The Task this gate is about, for a `Pr` gate and for a `Plan` gate that has
    /// already produced one.
    pub task_id: Option<TaskId>,
    /// The Spec this gate is about, for a `Spec` or `Plan` gate.
    pub spec_id: Option<SpecId>,
    /// The Thread blocked on the answer, where one is.
    pub thread_id: Option<ThreadId>,
    /// What the row says it is asking for, in the words the asker used.
    pub summary: String,
    pub deadline_kind: DeadlineKind,
    pub requested_at: Timestamp,
    /// `None` while the request is open.
    pub answered_at: Option<Timestamp>,
    /// `None` while the request is open.
    pub answer: Option<GateAnswer>,
}

impl GateRequest {
    /// Whether this request is still waiting on somebody.
    ///
    /// Read from `answered_at` rather than from `answer`, so a row whose answer word
    /// this build cannot read is still correctly counted as closed rather than drawn in
    /// the inbox forever.
    pub const fn is_open(&self) -> bool {
        self.answered_at.is_none()
    }
}

/// The verdicts on one project's board decided in a window, by outcome (spec 011).
///
/// Counts of stored decisions and not of Tasks: a Task sent back and then approved is one
/// `send_back` and one `approve`. Every row the read selects lands in exactly one field, or in
/// none when its time is outside the window, so the exclusions are counted rather than lost.
/// Built from counts alone; nothing in it is text read from a row.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct VerdictCounts {
    pub approve: u32,
    pub send_back: u32,
    pub reject: u32,
    /// This project's rows whose time or verdict word could not be read, whatever their time.
    pub unreadable: u32,
    /// Rows on a Task that records no project, at any time: they cannot be placed in one.
    pub unscoped: u32,
}

/// How long one project's board gates waited for an answer, over the gates requested in a
/// window (spec 011).
///
/// `requests` is `answered + open + negative`, and the median is over `answered` alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct GateWaits {
    pub requests: u32,
    pub answered: u32,
    /// No answer, or one at or after the end of the window: still open then.
    pub open: u32,
    /// Answered before it was requested, which no wait can be; in no median.
    pub negative: u32,
    /// Whole milliseconds, truncated per gate; the mean of the middle two rounded half up for
    /// an even count; `None` with nothing answered.
    pub median_ms: Option<u64>,
    /// This project's rows whose requested or answered time could not be read.
    pub unreadable: u32,
    /// Gates whose Task, or Spec where there is no Task, records no project, at any time.
    pub unscoped: u32,
}

/// How long one project's Tasks took, over the Tasks first done in a window (spec 011 T006).
///
/// A Task's time is one span from its first move into `in_progress` to its first move into
/// `done`: a Send back does not restart it, and a Task reopened after it was done keeps its
/// first finish. The median is over `done` alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct CycleTimes {
    /// Tasks first done in the window after being started.
    pub done: u32,
    /// Whole milliseconds; the mean of the middle two rounded half up for an even count;
    /// `None` with none done.
    pub median_ms: Option<u64>,
    /// Tasks first done in the window with no move into `in_progress` before it: no span.
    pub unstarted: u32,
    /// This project's Tasks with a move whose time could not be read, whatever their time.
    pub unreadable: u32,
    /// Tasks that record no project and have ever moved into `in_progress` or `done`, at any
    /// time: they cannot be placed in one. A Task that never moved into either has no span to
    /// leave out, so it is not counted here.
    pub unscoped: u32,
}

/// One verdict as History lists it (spec 011 T005): the decision, and the Task it was on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct VerdictEntry {
    pub id: String,
    pub task_id: TaskId,
    pub task_key: String,
    pub task_title: String,
    pub verdict: Verdict,
    pub note: Option<String>,
    pub actor: MoveActor,
    pub created_at: Timestamp,
}

/// One project's verdicts, newest first, at most [`VERDICT_LIST_CAP`] of them (spec 011 T005).
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
pub struct VerdictList {
    pub verdicts: Vec<VerdictEntry>,
    /// How many readable verdicts this project has, so a capped list says it is the newest.
    pub total: u32,
    /// This project's rows with a field that could not be read: in no list.
    pub unreadable: u32,
    /// Rows on a Task that records no project: they cannot be placed in one.
    pub unscoped: u32,
}

/// How many verdicts History lists at most: the newest. A person reads a list this long by
/// searching it, and the count beside it says how many more there are.
pub const VERDICT_LIST_CAP: usize = 500;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_actor_round_trips_through_the_two_columns_it_is_stored_as() {
        for actor in [
            MoveActor::Person,
            MoveActor::SpecApproval {
                spec_id: SpecId::from_external("spec_abc"),
            },
            MoveActor::Verdict {
                verdict: Verdict::SendBack,
            },
            MoveActor::Agent {
                runtime_id: "claude-code".to_string(),
            },
            MoveActor::Automation {
                rule_id: "rule_abc".to_string(),
            },
        ] {
            let restored = MoveActor::from_columns(actor.kind(), actor.name());
            assert_eq!(restored, actor);
        }
    }

    #[test]
    fn an_external_actor_round_trips_through_its_two_columns() {
        let actor = MoveActor::External {
            tool: "orbit".to_string(),
        };
        assert_eq!((actor.kind(), actor.name()), ("external", "orbit"));
        assert_eq!(MoveActor::from_columns("external", "orbit"), actor);
    }

    #[test]
    fn an_older_reader_of_actor_kind_external_gets_unknown_with_both_columns_kept() {
        // A build from before `External` knew these five kinds and read any other through its
        // `Unknown` arm, keeping both columns; so the kind written must be none of them.
        let actor = MoveActor::External {
            tool: "orbit".to_string(),
        };
        let older = ["person", "spec_approval", "verdict", "agent", "automation"];
        assert!(!older.contains(&actor.kind()));
        let unknown = MoveActor::Unknown {
            stored_kind: actor.kind().to_string(),
            stored_name: actor.name().to_string(),
        };
        assert_eq!((unknown.kind(), unknown.name()), ("external", "orbit"));
    }

    #[test]
    fn an_actor_kind_this_build_does_not_know_is_kept_rather_than_read_as_a_person() {
        // The failure this prevents is specific: a row written by a later build would
        // otherwise say a person moved a card that a person never touched.
        let actor = MoveActor::from_columns("coordinator", "fleet");
        assert_eq!(
            actor,
            MoveActor::Unknown {
                stored_kind: "coordinator".to_string(),
                stored_name: "fleet".to_string()
            }
        );
        assert_ne!(actor, MoveActor::Person);
        // And it survives another trip, so nothing is lost by passing through this build.
        assert_eq!(MoveActor::from_columns(actor.kind(), actor.name()), actor);
    }

    #[test]
    fn a_verdict_word_outside_the_three_is_not_read_as_the_nearest_one() {
        let actor = MoveActor::from_columns("verdict", "approve_with_changes");
        assert!(
            !matches!(actor, MoveActor::Verdict { .. }),
            "a word outside the three should not be read as one of them"
        );
        assert_eq!(
            actor,
            MoveActor::Unknown {
                stored_kind: "verdict".to_string(),
                stored_name: "approve_with_changes".to_string()
            }
        );
    }

    #[test]
    fn every_verdict_has_a_gate_answer_and_only_those_three_carry_one() {
        for verdict in [Verdict::Approve, Verdict::SendBack, Verdict::Reject] {
            assert_eq!(GateAnswer::from_verdict(verdict).verdict(), Some(verdict));
        }
        assert_eq!(GateAnswer::Approved.verdict(), None);
        assert_eq!(GateAnswer::Declined.verdict(), None);
    }

    #[test]
    fn a_gate_answer_round_trips_and_an_unknown_word_is_not_guessed_at() {
        for answer in [
            GateAnswer::Approved,
            GateAnswer::Declined,
            GateAnswer::Approve,
            GateAnswer::SendBack,
            GateAnswer::Reject,
        ] {
            assert_eq!(GateAnswer::from_wire(answer.as_str()), Some(answer));
        }
        assert_eq!(GateAnswer::from_wire("allow"), None);
    }

    #[test]
    fn the_three_deadline_kinds_are_distinct_words_on_the_wire() {
        let words: Vec<String> = [
            DeadlineKind::NothingWaiting,
            DeadlineKind::AgentWaits,
            DeadlineKind::FailsOpen,
        ]
        .into_iter()
        .map(|kind| {
            serde_json::to_value(kind)
                .expect("a deadline kind should serialise")
                .as_str()
                .expect("as a string")
                .to_string()
        })
        .collect();
        assert_eq!(words, ["nothing_waiting", "agent_waits", "fails_open"]);
    }

    #[test]
    fn a_minted_id_carries_its_prefix_and_is_not_the_next_one() {
        let first = mint_id("crit");
        assert!(first.starts_with("crit_"), "got {first}");
        assert_ne!(first, mint_id("crit"));
    }
}

/// A connector's saved row (spec 015): the variable its secret is read from, and the last
/// test's observation. Nothing here can hold a secret: `variable` is refused unless it is a
/// variable's name and `host` unless it is a host with an optional port, and the words are the connector's own sentence about an answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Integration {
    /// The connector's id in `tervin_connect::registry()`.
    pub kind: String,
    pub variable: String,
    /// The host the person named, for a tracker each account reaches at its own.
    pub host: Option<String>,
    pub last_test: Option<IntegrationTest>,
}

/// What the last press of Test connection observed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IntegrationTest {
    pub at: Timestamp,
    pub words: String,
    /// Whether the far end answered as the connector expects; only then is it `Connected`.
    pub ok: bool,
}

/// One notification sent to a channel other than the desktop, and what came of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Delivery {
    /// Assigned by the store; ignored on a write.
    pub id: i64,
    /// The matrix row: `approval`, `run_failed`, `gate_refused`, `thread_end`, `long_command`.
    pub event: String,
    pub channel: String,
    pub destination_host: String,
    pub posted_at: Timestamp,
    /// The connector's sentence about the answer, never the URL.
    pub outcome: String,
    pub ok: bool,
    pub thread_id: Option<String>,
    /// The Task's key (`TRV-12`), as the post named it: what a person recognises.
    pub task_id: Option<String>,
}

/// Where a route was decided (spec 002): the launch window, or `tervin route run`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RouteSource {
    Window,
    Shell,
}

/// What a person said about a route afterwards. Evidence for them to read; no rule reads it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RouteRating {
    Good,
    WrongAgent,
    Failed,
}

/// One launch a route decided (spec 002 US4). No column holds the Task's title, its body,
/// the prompt or a word taken from them: which rule, which runtime, where and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RouteRecord {
    pub id: String,
    pub project_root: String,
    pub source: RouteSource,
    /// A window launch's Thread; `None` from a shell.
    pub thread_id: Option<String>,
    /// `None` from a shell, and once the Task is deleted.
    pub task_id: Option<TaskId>,
    pub runtime_id: String,
    pub profile_id: String,
    /// `default`, `explicit`, `rule:<id>` or `repository rule:<id>`.
    pub rule: String,
    pub overridden_rule: Option<String>,
    pub cwd: String,
    /// Changed files when the route started; `None` where nothing read them.
    pub dirty_at_start: Option<i64>,
    pub started_at: Timestamp,
    /// Only `tervin route run`, which waits on its own child, records an end: a Thread's
    /// ending is not a process exit.
    pub ended_at: Option<Timestamp>,
    pub exit_code: Option<i32>,
    pub signal: Option<i32>,
    pub rating: Option<RouteRating>,
    pub rated_at: Option<Timestamp>,
}
