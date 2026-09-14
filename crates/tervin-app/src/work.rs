//! The work model's IPC: the six `spec_*` commands, the seven `task_*` commands, the
//! plan gate, and the two halves a Spec is made of.
//!
//! **A Spec is a file and a row, and the split is decision 6.** The text lives at
//! `.tervin/specs/<slug>.md`, versioned with the code it describes and arriving with
//! `git clone`; `block-engine`'s `spec_file.rs` reads it and may never write it. The
//! review state, which is not in the file, lives in `tervin-work`'s SQLite board:
//! where the Spec is in its lifecycle, what text was approved, and the resolution
//! written against each open question. Neither half is moved into the other. This
//! module is the only place the two meet, which is why it is here rather than in
//! either crate: `block-engine` does not know the board exists and `tervin-work`
//! cannot reach a file.
//!
//! **Nothing here classifies a risk or runs anything.** These are six reads and three
//! writes over a directory and a database. The one write that leaves the database is
//! [`save_spec_text`], and it is the user editing a document in front of them and
//! pressing Save, which is the same argument `plan_save` makes for not going through
//! Tervin Rules: the destructive actions the rules engine exists for are the ones an
//! *agent* takes on a user's files.
//!
//! ## Every path, and what bounds it
//!
//! The audit `commands.rs` opens with covers the commands in that file, and this
//! module is a second file with commands in it, so it carries its own. The rule is the
//! same: which of them check anything is not a question a reader should have to answer
//! by reading every function body.
//! `every_command_here_is_named_in_the_path_argument_above` fails when a command is
//! added without a line here.
//!
//! **The rule is applied to the paths beside the one in question, and the first round of
//! this module got that wrong three times.** A save checked its destination and not the
//! temporary file next to it; a listing declined to read an oversized file and the read
//! path then read it; a slug could not escape the specs directory and the specs
//! directory itself could be a link out of the project. A rule applied to one path and
//! not to the path next to it is not a rule, so the list below is by *path* rather than
//! by command.
//!
//! *No command takes a path from the webview.* Every one of the six names a `SpecId`
//! and nothing else, so there is no path parameter to traverse with:
//!
//! - [`spec_list`] takes nothing. It reads `<project>/.tervin/specs/`, composed here
//!   from `AppState::project_root` and two constants, and is the only route in this
//!   module that discovers anything.
//! - [`spec_read`], [`spec_approve`], [`spec_resolve_question`] and [`spec_validate`]
//!   take an id, look the row up in the board, and read the file its stored slug names.
//! - [`spec_save`] takes an id and the text.
//!
//! *The `task_*` commands and [`plan_gate_approve`] take no path and open no file.*
//! [`task_list`], [`task_create`], [`task_update`], [`task_move`], [`task_archive`],
//! [`task_delete`], [`task_criteria_set`] and [`plan_gate_approve`] are reads and writes
//! over the board's database and nothing else, which is why they are one line here rather
//! than eight. What bounds them instead is the project scope below: the id they take
//! names a row, and a row on another project's board is not found.
//!
//! *The slug*, on every route including the read ones, goes through [`spec_file`],
//! which checks it component by component rather than by canonicalising: a Spec saved
//! for the first time names a file that does not exist, and `confined_to_project`
//! needs one that does. The check is on the read routes as well as the write one,
//! because a row written by something other than a listing is the case it exists for.
//!
//! *The directory*, on every route, goes through [`specs_dir`], which walks `.tervin`
//! and then `.tervin/specs` and requires each to be a real directory rather than a
//! symlink. A cloned repository can make either a link to anywhere on the disk, and a
//! slug that cannot escape a directory buys nothing if the directory is the escape.
//! Missing is not a failure: a project with no `.tervin/specs` has no Specs.
//!
//! *The file itself*, on every route, goes through [`read_snapshot`], which is ruling
//! R19: `symlink_metadata` so a link is seen as a link, a regular-file check, the
//! `MAX_MEMBER_BYTES` bound read from the entry rather than from the bytes, and then
//! **one** read. Every field a caller gets is derived from that one snapshot, the
//! parsed sections and the editor's text alike, because two reads of a file somebody is
//! editing are two documents and an approval bound to one of them is bound to nothing.
//!
//! *The temporary file* a save writes through has two defences and they are separated
//! so that each can be exercised. [`temp_path`] mints a name carrying a fresh uuid, so a
//! planted link is never the path a save touches and two windows never race on one name;
//! [`replace_file`] opens it with `create_new`, which is `O_CREAT | O_EXCL` and refuses
//! an existing path, a symlink included, whatever chose that path. The second is the
//! guarantee and the first is a convenience, because a property of a *name* holds only
//! while the name stays unguessable. They were one function until fix round 2, and the
//! cost of that was measured: `create_new` could be replaced with `create` and the whole
//! crate stayed green, because the only test aimed at the hole aims at a name the uuid
//! means the save never touches. The destination is checked whether or not it exists,
//! which the first round did not: the check was an `if let Ok(meta)`, so a missing path
//! skipped it entirely, and a missing path is exactly what a first save is aimed at.
//!
//! *Bounds on a directory somebody else wrote.* `.tervin/` arrives with `git clone`, so
//! the specs directory is untrusted input in exactly the sense ARCHITECTURE.md's
//! `.tervin/` section means. [`spec_list`] reuses `workspace_dir`'s own two numbers
//! rather than inventing a second pair: at most `MAX_MEMBERS` files, and
//! `MAX_MEMBER_BYTES` per file.
//!
//! **The listing says when it was cut short.** A file left out of a list looks exactly
//! like a file that is not there, and a Spec silently missing from the surface is the
//! honesty rule broken in the quietest available way. So a file too large to read is
//! listed with the reason, and a directory holding more than the cap sets
//! [`SpecSummary::listing_truncated`] on every row it did return. The flag is the same
//! fact repeated rather than a field on a wrapper, because `spec_list` answers with a
//! list; the surface reads it off the first row and draws one sentence.
//!
//! *Consent is not asked here, and the `.tervin/` section says why.* The gate is on
//! submission: `workflow_plan` and `notebook_plan` refuse until consent is on record
//! because they turn a committed file into command lines a shell will run. Reading a
//! document is not that, and neither is saving one, which is the same line
//! `notebook_save` sits on.
//!
//! ## What identifies a Spec, which is ruling R16
//!
//! **The project root and the slug together, and never the id in the frontmatter.**
//! `paths::board_db()` is one file for the whole machine. A row found by slug alone made
//! two projects that each hold a `design.md` into one Spec: reviewing one gave the other
//! its identity and its approval, approving one promoted the other's Tasks, and saving
//! one wrote the other's row. Every lookup in this module is scoped by the project root,
//! and `tervin-work`'s `specs` table has no unscoped reader at all.
//!
//! The frontmatter id is not the key either, and that is the same ruling from the other
//! side: it is the file's claim about itself, so a file a stranger wrote would otherwise
//! name a row in your database, and a copy of a spec file keeping its frontmatter took
//! over the original's review state on the next listing. It is stored as `declared_id`
//! and reported: two files in one project claiming one id is a fact about the repository,
//! and the honest answer is to say so on both rows rather than to pick a winner.
//!
//! ## A Task is scoped the same way, and by its own column
//!
//! **Every `task_*` command is scoped by the project root, and the scope is read off the
//! Task rather than off its Spec.** `Task::project_root` is a column in `tervin-work` for
//! that reason, added in phase 3 task 7, and the alternative was considered and does not
//! work: a Task's Spec cannot carry the scope, because the two kinds of Task that have no
//! Spec are the one a person files directly (decision 25 gives it a status of its own) and
//! the one a deleted Spec leaves behind, since `tasks.spec_id` is `ON DELETE SET NULL`
//! precisely so that deleting a Spec keeps the work done under it. A board scoped through
//! the Spec draws neither, which is rows kept and unreachable. The column also makes the
//! key usable: `<PREFIX>-<n>` takes its prefix from the repository's own name, so two
//! checkouts whose directories start alike both want `TERV-1`.
//!
//! [`task_row`] is the one door. It reads the row, compares its `project_root` to the
//! open project's key, and answers "there is no Task <id> on this project's board" for a
//! row belonging to another project as well as for one that does not exist. One sentence
//! for both, because both are true and because the difference is a fact about somebody
//! else's board.
//!
//! ## What decides a new Task's status, which is R5 and decision 25
//!
//! Never the caller. [`status_for`] is the one place it is decided and it reads the Spec:
//! `ready_for_agent` under a Spec somebody approved, `backlog` under one nobody has, and
//! `ready_for_agent` for a Task with no Spec at all, which is a Task nobody is waiting on
//! a review for. A `status` field on [`TaskDraft`] would let the webview file a card
//! straight into `in_progress` under an unapproved Spec, which is the thing the gate
//! exists to stop.
//!
//! ## A file with no row is adopted, and that is a write on a read
//!
//! [`spec_list`] files a `Draft` row for a spec file the board has never seen. It is
//! worth stating plainly because a listing that writes is surprising. The alternative is
//! a summary with no `SpecStatus` at all, and then every command that names a Spec would
//! have to carry a second arm for a Spec that has no identity yet. `Draft` is not a
//! guess: it is "being written, not yet asked to be reviewed", which is the true state of
//! a file nobody in this database has reviewed.
//!
//! **Adoption creates and never overwrites.** `Store::adopt_spec` is one transaction
//! that inserts or does nothing and then reads back whichever row is there, so two
//! windows opening one project cannot both decide the row is absent, and a listing can
//! never write `Draft` over an approval. The one field a listing does keep in step with
//! the file is `declared_id`, which decides nothing and is the input to the duplicate
//! report; the status, the approval and the approved digest are what somebody decided
//! and a listing does not touch them.
//!
//! The row's id is minted here and is **not** written back into the file: section 8.2
//! says the file is written only by `spec_save` on an explicit Save, and a listing that
//! edited somebody's committed document would be exactly the write this module's other
//! half refuses.
//!
//! ## An approval names a document, which is ruling R17
//!
//! [`spec_approve`] takes the digest of the text the surface displayed. The host reads
//! one bounded snapshot, hashes it, and refuses a mismatch with a sentence saying the
//! file changed since it was read. Without that, an edit landing between the surface
//! drawing the Spec and the reader pressing Approve was approved unseen and every Task
//! under the Spec was promoted on it, which is the honesty rule in its plainest form:
//! approving a document you were not shown is the interface claiming a certainty the
//! user never gave it.
//!
//! The digest is `block_engine::run::spec_hash`, which is the function `runs.spec_hash`
//! is computed with, so a Run and an approval can be said to be about one document
//! rather than about one row. Two hash functions for one concept is the drift the
//! one-list rule exists to prevent.
//!
//! ## A save invalidates before it replaces, which is ruling R18
//!
//! The rename that replaces a spec file commits before any database write could, so a
//! database error or a process killed between the two left a replacement document on
//! disk under a row still reading `Approved` with the previous text's digest in it, and
//! the error neither restored the file nor invalidated the approval.
//!
//! So the order is: take the approval off durably, replace the file, then record the
//! metadata the new text implies. A process that dies at any point leaves a Spec that is
//! not approved beside a file that is either the old one or the new one, and no
//! combination of those is a claim about a document nobody agreed to. A retry tells the
//! interrupted state from a save that never happened by the pair `status` and
//! `spec_hash`: a save that never started leaves `Approved` with a digest, and one that
//! was interrupted leaves `Clarifying` with none.
use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use block_engine::workspace_dir::{MAX_MEMBERS, MAX_MEMBER_BYTES};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::State;
use tervin_core::{ThreadId, Timestamp};
use tervin_work::{
    Criterion, ExecutionMode, GateAnswer, GateKind, Isolation, MoveActor, RoleId, Spec, SpecId,
    SpecQuestion, SpecStatus, Store as Board, Task, TaskFilter, TaskId, TaskStatus,
};

/// The directory a Spec's file lives in, under the project's `.tervin/`.
///
/// Beside `workspace_dir::Member`'s five locations rather than one of them, for the
/// reason `spec_file.rs` opens with: a Spec is board vocabulary and not a workflow, a
/// notebook, saved commands or a layout.
const SPECS_DIR: &str = "specs";

/// The extension a spec file has, and the only one this module lists.
///
/// A directory under somebody else's control holds whatever they put there, and a
/// `.png` read as markdown would be a screenful of bytes in a surface. The parser
/// itself has no opinion on the name; the discovery is where the question belongs.
const SPEC_EXTENSION: &str = "md";

/// What a save's temporary file is called, after the slug and a fresh uuid.
///
/// Deliberately not `md`, so a temporary file that survived a crash is not listed as a
/// Spec by the next launch.
const TEMP_EXTENSION: &str = "tervin-tmp";

/// How long a slug may be.
///
/// A slug is a file name a person types, and this is far past any of them and far
/// short of a path a filesystem would refuse outright. The bound exists because "it is
/// checked character by character" is not a bound on length.
const MAX_SLUG: usize = 100;

/// One Spec, as a row in the list.
///
/// Every count here is a count of something read from the file rather than of
/// something the board decided: the open questions are the ones with no resolution,
/// the criteria are the checklist items, and `unparsed_lines` is how many lines this
/// build could not classify. `criteria_met` has a denominator and it is the only one
/// in this module, because the criteria somebody wrote are the criteria.
#[derive(Debug, Clone, Serialize)]
pub struct SpecSummary {
    /// The board's own id for this Spec, minted when the row was filed.
    ///
    /// Not the id in the file's frontmatter, which is [`SpecSummary::declared_id`] and
    /// is the file's claim about itself: ruling R16.
    pub id: SpecId,
    /// The project this Spec belongs to, as the key the board is scoped by.
    pub project_root: String,
    /// The `<slug>` of the file, which is how the Spec is found on disk.
    pub slug: String,
    /// The id the file's frontmatter claims, where it claims one. Reported, never used
    /// to find anything.
    pub declared_id: Option<SpecId>,
    pub title: String,
    pub status: SpecStatus,
    /// The file's path as text, for the provenance line. Absolute, because that is
    /// what a reader copies and pastes into an editor.
    pub path: String,
    pub repos: Vec<String>,
    pub execution_mode: ExecutionMode,
    pub skill_profile: Option<String>,
    pub open_questions: usize,
    pub criteria_total: usize,
    pub criteria_met: usize,
    /// How many lines of the file this build could not place in a section.
    pub unparsed_lines: usize,
    /// Why this file could not be read or its header could not be parsed, where
    /// either is true. `None` is "nothing went wrong", never "nothing was checked".
    pub problem: Option<String>,
    /// Whether the directory held more spec files than [`MAX_MEMBERS`].
    ///
    /// The same value on every row, deliberately: see the note in the module header.
    pub listing_truncated: bool,
    /// The digest of the snapshot this summary was built from, or `None` where there
    /// was no snapshot to hash.
    ///
    /// What [`spec_approve`] is given back: an approval names the text that was shown,
    /// and this is how the surface says which text that was. `block_engine::run::spec_hash`,
    /// which is the function `runs.spec_hash` is computed with.
    pub hash: Option<String>,
    /// The digest that was approved, where an approval is current.
    ///
    /// Beside `hash` rather than instead of it, because the interesting case is the two
    /// differing: a Spec approved and then edited on disk is still `Approved` and is no
    /// longer the document anybody approved, and only a surface holding both can say so.
    pub approved_hash: Option<String>,
    pub updated_at: Timestamp,
    pub approved_at: Option<Timestamp>,
}

/// One acceptance criterion, as the checklist item the file holds.
#[derive(Debug, Clone, Serialize)]
pub struct SpecCriterion {
    pub text: String,
    pub met: bool,
    /// The test the item named, where it named one.
    pub test_name: Option<String>,
}

/// One open question, joined to the resolution the board holds for it.
///
/// `id` is the board's row id and not an index into the file, because
/// `spec_resolve_question` names one question and an index moves when somebody adds a
/// question above it.
#[derive(Debug, Clone, Serialize)]
pub struct SpecQuestionView {
    pub id: String,
    pub text: String,
    /// From the board where somebody answered it here, else from the file's own
    /// `resolution:` line. The file wins nothing and loses nothing: it is read first
    /// when the row has no answer, so a question resolved in the document is resolved.
    pub resolution: Option<String>,
    pub resolved_at: Option<Timestamp>,
}

/// A Spec in full: the row, the file, and what the two say together.
#[derive(Debug, Clone, Serialize)]
pub struct SpecDetail {
    pub summary: SpecSummary,
    /// The file exactly as it is on disk, which is what the editor edits. Empty where
    /// the file could not be read, with `read_problem` saying why.
    pub text: String,
    pub requirements: String,
    pub criteria: Vec<SpecCriterion>,
    pub questions: Vec<SpecQuestionView>,
    pub constraints: String,
    pub decisions: String,
    /// Every line this build could not classify, verbatim and in the file's order.
    ///
    /// Section 6's clause for this surface: unparsed lines are shown raw. Dropping
    /// them would make the surface quietly incomplete about somebody's own document.
    pub raw: Vec<String>,
    pub read_problem: Option<String>,
    pub frontmatter_problem: Option<String>,
    pub findings: Vec<Finding>,
    /// How many Tasks the board holds under this Spec.
    ///
    /// A count and not the rows. A card is drawn on the Board, and a second rendering
    /// of one here would be a second list: the surface says how many there are and
    /// names where they are. Zero is the ordinary answer in this phase, because nothing
    /// in task 6 creates a Task at all, and the surface draws that as an absence with
    /// the sentence naming what fills it rather than as a control that does nothing.
    pub task_count: usize,
}

/// Something validation found, and whether it stands between this Spec and approval.
///
/// `blocks_approval` is a field rather than a severity word with a rule attached,
/// because the two questions have different answers: a Spec with no acceptance
/// criteria is worth saying out loud and does not stop anybody approving it, and an
/// unresolved question does stop them. A reader of one field cannot mistake which is
/// which.
#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    /// A short stable word the surface can group on: `frontmatter`, `section`,
    /// `question`, `file`, `identity`.
    pub kind: String,
    pub message: String,
    pub blocks_approval: bool,
}

/// What `spec_approve` did, or why it did nothing.
///
/// Not an error for the refusal, because "this Spec has an open question" is an answer
/// the surface draws rather than a failure it reports: the reader is looking at the
/// question and can resolve it without leaving the screen.
#[derive(Debug, Clone, Serialize)]
pub struct ApprovalResult {
    pub approved: bool,
    /// Why not, in the words the surface shows. `None` when it was approved.
    pub refused_because: Option<String>,
    /// How many Tasks moved out of `backlog` into `ready_for_agent`, per decision 25.
    pub promoted: usize,
    /// The Spec as it stands after the attempt, approved or not.
    pub spec: SpecDetail,
}

/// A card: the Task, and what it is judged by.
///
/// **A departure from the plan's `task_list(filter) -> Vec<Task>`, and the reason is the
/// bar.** Decision 8 draws a card's progress as criteria met over criteria written, and
/// no criteria means no bar, so a board that had only the Tasks would have to ask for
/// every card's criteria one at a time: a hundred cards is a hundred IPC calls on every
/// open of the surface that opens at launch. The criteria come with the card instead.
///
/// The rows themselves rather than a fraction, because the card shows the bar and the
/// expansion shows the criteria, and two counts and a list would be three renderings of
/// one thing. `met_at` is the timestamp the model keeps, so "how many are met" is a
/// filter on this and never a number this struct decided.
///
/// **Nothing here says which moves are legal**, and that is the point of task 7 rather
/// than an omission: the transition table is mirrored in `ui/src/lib/board.ts`, so a drag
/// decides what it may do without asking the host, and a `legal_targets` field would be a
/// third copy of the table that the mirror's own test does not read.
#[derive(Debug, Clone, Serialize)]
pub struct TaskCard {
    pub task: Task,
    /// Every criterion, in the order they were written.
    pub criteria: Vec<Criterion>,
}

/// Which cards a listing is asking for.
///
/// The project is **not** a field. It is the open project, read from `AppState`, and a
/// webview that could name one would be a webview that could read another project's
/// board: see the scope section of this module's header.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskQuery {
    /// Only cards filed under this Spec.
    #[serde(default)]
    pub spec_id: Option<String>,
    /// Only cards in one of these statuses. Empty is every status.
    #[serde(default)]
    pub statuses: Vec<TaskStatus>,
    /// Whether archived cards are included. `false` is what the board wants.
    #[serde(default)]
    pub include_archived: bool,
}

/// What a new card is filed with.
///
/// **No `status` and no `key`.** The status is decided by [`status_for`] from the Spec,
/// which is ruling R5 and decision 25; the key is minted by [`next_key`] from the project.
/// Both were fields on the first draft of this struct and both are the same mistake: a
/// caller that can choose either can put a card into `in_progress` under a Spec nobody
/// approved, or give two cards on one board the same name.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDraft {
    /// The Spec this Task is filed under, where it has one.
    #[serde(default)]
    pub spec_id: Option<String>,
    pub title: String,
    /// What the Task asks for, in full. The launch prompt is composed from it.
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub role_id: Option<String>,
    /// How many agents a launch under this Task runs with. The Spec's own mode where the
    /// draft names none and the Spec is known, and `single_agent` otherwise.
    #[serde(default)]
    pub execution_mode: Option<ExecutionMode>,
    #[serde(default)]
    pub isolation: Option<Isolation>,
}

/// What an edit may change about a card.
///
/// Every field is `None` for "leave it alone". Four things a Task carries are deliberately
/// absent and each for its own reason: `status` belongs to [`task_move`], which is what
/// writes a transition row; `project_root` is half of what identifies the row;
/// `branch`, `worktree`, `port` and `thread_id` are written by a launch and are a record
/// of what happened rather than a setting; and `spec_id` is absent because moving a Task
/// between Specs can move it between projects, and the two roots would then disagree.
///
/// **A Role can be set here and not cleared**, which is a real limitation rather than an
/// oversight. `Some(None)` and absent are the same value to `serde` without a
/// `deserialize_with` of their own, and nothing in this phase draws a control that
/// removes a Role, so the second spelling would be a field with no caller.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskPatch {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub role_id: Option<String>,
    #[serde(default)]
    pub execution_mode: Option<ExecutionMode>,
    #[serde(default)]
    pub isolation: Option<Isolation>,
}

/// One acceptance criterion as the caller states it.
///
/// `id` is carried so a re-parse of the Spec's checklist keeps what has already been met:
/// [`Store::set_criteria`](tervin_work::Store::set_criteria) replaces the list wholesale,
/// and a criterion whose id comes back keeps the moment it was met rather than being met
/// again now.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CriterionDraft {
    #[serde(default)]
    pub id: Option<String>,
    pub text: String,
    /// The test that proves it, where the checklist item named one.
    #[serde(default)]
    pub test_name: Option<String>,
    /// Whether it is met. The *moment* is the board's and is never taken from the caller:
    /// a criterion already met keeps the timestamp it was met at.
    #[serde(default)]
    pub met: bool,
}

/// One Task a plan proposed.
///
/// Two fields and no more. A role and a set of criteria are named in section 7's
/// description of the plan gate and are carried by no event in this tree, so a field for
/// either would be one nothing fills: [`task_update`] assigns a Role and
/// [`task_criteria_set`] writes criteria, and both are reachable the moment the card
/// exists.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProposedTask {
    pub title: String,
    #[serde(default)]
    pub body: String,
}

/// What approving a plan filed.
#[derive(Debug, Clone, Serialize)]
pub struct PlanGateResult {
    /// The cards that were filed, in the order they were proposed.
    pub created: Vec<TaskCard>,
    /// The status every one of them was created in.
    ///
    /// A field rather than something read off the first card, because it is the answer
    /// the surface says out loud and it is an answer about the Spec: `ready_for_agent`
    /// under one somebody approved, `backlog` under one nobody has.
    pub status: TaskStatus,
}

// ===================================================================== commands

/// Every Spec in the open project, newest file first.
#[tauri::command]
pub async fn spec_list(state: State<'_, Arc<AppState>>) -> Result<Vec<SpecSummary>> {
    let board = state.work.clone();
    let root = state.project_root();
    blocking(move || list_specs(&board, &root)).await
}

/// One Spec in full: its row, its file, and everything validation has to say.
#[tauri::command]
pub async fn spec_read(state: State<'_, Arc<AppState>>, spec_id: String) -> Result<SpecDetail> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || read_spec(&board, &root, &id)).await
}

/// Write a Spec's file back, and send it for review again.
#[tauri::command]
pub async fn spec_save(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    text: String,
) -> Result<SpecDetail> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || save_spec_text(&board, &root, &id, &text)).await
}

/// Approve a Spec, naming the text that was reviewed, and promote every Task under it.
#[tauri::command]
pub async fn spec_approve(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    reviewed: String,
) -> Result<ApprovalResult> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || approve_spec(&board, &root, &id, reviewed)).await
}

/// Answer one of a Spec's open questions.
#[tauri::command]
pub async fn spec_resolve_question(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
    question_id: String,
    resolution: String,
) -> Result<SpecDetail> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || resolve_spec_question(&board, &root, &id, &question_id, &resolution)).await
}

/// What is missing from a Spec, and which of it stops an approval.
#[tauri::command]
pub async fn spec_validate(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
) -> Result<Vec<Finding>> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || validate_spec(&board, &root, &id)).await
}

/// Every card on this project's board, oldest first.
#[tauri::command]
pub async fn task_list(
    state: State<'_, Arc<AppState>>,
    filter: Option<TaskQuery>,
) -> Result<Vec<TaskCard>> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let filter = filter.unwrap_or_default();
    blocking(move || list_tasks(&board, &project, &filter)).await
}

/// File a new card on this project's board.
#[tauri::command]
pub async fn task_create(state: State<'_, Arc<AppState>>, draft: TaskDraft) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    blocking(move || create_task(&board, &project, &draft)).await
}

/// Edit a card, without moving it.
#[tauri::command]
pub async fn task_update(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    patch: TaskPatch,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || update_task(&board, &project, &id, &patch)).await
}

/// Move a card, or refuse the move.
///
/// **No actor parameter, which is a departure from the plan's `task_move(id, status,
/// actor)`.** Every mover that reaches this command is a person: a drag on the board, or
/// the palette doing the same thing. The actors that are not a person are written from
/// inside the host, by `spec_approve` and by the verdict, and a webview that could name
/// one could record its own drag as somebody else's approval.
#[tauri::command]
pub async fn task_move(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    status: TaskStatus,
    note: Option<String>,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || move_task(&board, &project, &id, status, note.as_deref())).await
}

/// Take a card off the board, keeping everything it recorded.
#[tauri::command]
pub async fn task_archive(state: State<'_, Arc<AppState>>, task_id: String) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || archive_task(&board, &project, &id)).await
}

/// Remove a card and everything that hangs off it.
#[tauri::command]
pub async fn task_delete(state: State<'_, Arc<AppState>>, task_id: String) -> Result<()> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    // Read before crossing `blocking`, because the map is this window's and the closure
    // is not. A snapshot rather than a lock held across the write, which is the honest
    // shape anyway: what it answers is "was a Thread running when you asked", and a
    // Thread that starts in the millisecond after is a race no lock here would settle.
    let live: HashSet<ThreadId> = state.threads.read().keys().cloned().collect();
    blocking(move || delete_task(&board, &project, &id, &live)).await
}

/// Replace a card's acceptance criteria with the list given.
#[tauri::command]
pub async fn task_criteria_set(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    criteria: Vec<CriterionDraft>,
) -> Result<TaskCard> {
    let board = state.work.clone();
    let project = project_key(&state.project_root());
    let id = TaskId::from_external(task_id);
    blocking(move || set_task_criteria(&board, &project, &id, &criteria)).await
}

/// Approve a proposed plan, filing every Task in it.
#[tauri::command]
pub async fn plan_gate_approve(
    state: State<'_, Arc<AppState>>,
    spec_id: Option<String>,
    tasks: Vec<ProposedTask>,
) -> Result<PlanGateResult> {
    let board = state.work.clone();
    let root = state.project_root();
    let project = project_key(&root);
    let id = spec_id.map(SpecId::from_external);
    blocking(move || approve_plan_gate(&board, &project, id.as_ref(), &tasks)).await
}

// ======================================================================= bodies
//
// Each command's body is `pub` and reachable without a webview, for the reason
// `plan_file_text` and `save_scrollback` are: a `#[tauri::command]` takes a `State`, a
// `State` exists only inside a webview call, and a rule only a command could reach is
// a rule no test can drive. Every refusal in this module is in one of these.

/// Where a project's spec files are, whether or not the directory exists.
///
/// The path alone. [`specs_dir`] is what checks it.
fn specs_path(root: &Path) -> PathBuf {
    root.join(block_engine::workspace_dir::DIR_NAME)
        .join(SPECS_DIR)
}

/// The specs directory, with every link on the way to it refused.
///
/// A cloned repository can make `.tervin` or `.tervin/specs` a symlink to anywhere on
/// the disk, and a slug that cannot escape a directory buys nothing when the directory
/// is the escape. Each level is checked with `symlink_metadata`, so a link is seen as a
/// link rather than as whatever it points at, and `create_dir` rather than
/// `create_dir_all` so no level is created without being checked first.
///
/// `Ok(None)` for a directory that is simply not there, which is the ordinary case:
/// most repositories have no `.tervin/specs`, and a project with none has no Specs
/// rather than a failure. `create` is what a save passes, because a save is allowed to
/// make the directory it is about to write into and a listing is not.
fn specs_dir(root: &Path, create: bool) -> Result<Option<PathBuf>> {
    let mut at = root.join(block_engine::workspace_dir::DIR_NAME);
    for level in [None, Some(SPECS_DIR)] {
        if let Some(level) = level {
            at = at.join(level);
        }
        match std::fs::symlink_metadata(&at) {
            // A symlink's own metadata is never a directory, so this arm is the check.
            Ok(meta) if meta.is_dir() => {}
            Ok(_) => {
                return Err(CommandError::new(
                    "not_a_directory",
                    format!(
                        "{} is not a directory. Tervin will not follow a link out of the \
                         project to find a Spec, because a cloned repository chooses where \
                         that link points.",
                        at.display()
                    ),
                ))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                if !create {
                    return Ok(None);
                }
                std::fs::create_dir(&at).map_err(|e| {
                    CommandError::new("write_failed", format!("{}: {e}", at.display()))
                })?;
            }
            Err(e) => {
                return Err(CommandError::new(
                    "no_such_path",
                    format!("{}: {e}", at.display()),
                ))
            }
        }
    }
    Ok(Some(at))
}

/// One spec file, read once, under every bound this module has.
///
/// **Ruling R19: every read path is bounded, or none of them is.** The listing declined
/// to read an oversized file and named it instead, which is right, and the read path
/// then parsed the same file in full on selection with no check at all. So the check
/// lives here and every route goes through it: a link is not followed, a path that is
/// not a regular file is reported, a file past `MAX_MEMBER_BYTES` is named and not read,
/// and what comes back is exactly one snapshot.
///
/// One snapshot and not two, which is the other half. The editor's text and the parsed
/// sections are derived from the same bytes, so a file being edited cannot be shown as
/// one document and parsed as another, and an approval can be bound to the thing that
/// was displayed.
struct Snapshot {
    /// The bytes, where there were bytes this module was willing to read.
    text: Option<String>,
    /// Why there were not, in a sentence. `None` is "nothing went wrong".
    problem: Option<String>,
}

impl Snapshot {
    /// The digest of the text, or `None` where there is none to hash.
    fn hash(&self) -> Option<String> {
        self.text.as_deref().map(block_engine::run::spec_hash)
    }

    /// The file parsed, or the empty document where it could not be read.
    fn parsed(&self) -> block_engine::ParsedSpec {
        match &self.text {
            Some(text) => block_engine::spec_file::parse_str(text),
            None => block_engine::ParsedSpec {
                read_problem: self.problem.clone(),
                ..block_engine::ParsedSpec::default()
            },
        }
    }
}

fn read_snapshot(path: &Path) -> Snapshot {
    let refused = |problem: String| Snapshot {
        text: None,
        problem: Some(problem),
    };
    let meta = match std::fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(e) => return refused(e.to_string()),
    };
    if !meta.is_file() {
        return refused(format!(
            "{} is not a regular file, so Tervin did not read it. A link here points \
             wherever the repository that carried it chose.",
            path.display()
        ));
    }
    if meta.len() > MAX_MEMBER_BYTES {
        return refused(format!(
            "This file is {} bytes, which is too large to read: the bound on anything \
             under .tervin/ is {MAX_MEMBER_BYTES} bytes per file.",
            meta.len()
        ));
    }
    match std::fs::read_to_string(path) {
        Ok(text) => Snapshot {
            text: Some(text),
            problem: None,
        },
        Err(e) => refused(e.to_string()),
    }
}

/// The key a Spec's rows are scoped by, which is ruling R16.
///
/// Canonical where the directory is there to canonicalise, so two spellings of one
/// project are one key; the path as given otherwise, because a project whose directory
/// has gone still needs its Specs to be findable rather than to silently become a
/// second set. The path a summary *shows* is built from the root as the user named it,
/// which is what they would paste into an editor.
fn project_key(root: &Path) -> String {
    std::fs::canonicalize(root)
        .unwrap_or_else(|_| root.to_path_buf())
        .display()
        .to_string()
}

/// Where a Spec's file is, for a slug that is allowed to name one.
///
/// Checked component by component rather than by canonicalising, for
/// `notebook_file`'s reason: a Spec saved for the first time names a file that does
/// not exist yet, and `confined_to_project` canonicalises and therefore needs one that
/// does. `..` is not a case to catch under this rule, because it starts with a dot.
fn spec_file(root: &Path, slug: &str) -> Result<PathBuf> {
    let refuse = |detail: &str| {
        Err(CommandError::new(
            "bad_spec_slug",
            format!(
                "{slug:?} is not the name of a spec file. {detail} A Spec lives at \
                 .tervin/specs/<slug>.md: letters, digits, dots, dashes and underscores."
            ),
        ))
    };

    if slug.is_empty() || slug.starts_with('.') {
        return refuse("It is empty or begins with a dot.");
    }
    if slug.len() > MAX_SLUG {
        return refuse("It is longer than a file name this reads.");
    }
    if !slug
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
    {
        return refuse("It has a character a file name may not have.");
    }

    Ok(specs_path(root).join(format!("{slug}.{SPEC_EXTENSION}")))
}

/// Every Spec in the project, each file joined to the board's row for it.
///
/// The listing is the authority on which Specs exist: a row whose file has gone is not
/// returned, because the file is the Spec and the row is the review state for one. The
/// row is not deleted either, for the same reason a Thread's worktree outlives its
/// Thread: a branch somebody has not checked out yet is not a Spec that never was.
pub fn list_specs(board: &Board, root: &Path) -> Result<Vec<SpecSummary>> {
    let Some(dir) = specs_dir(root, false)? else {
        return Ok(Vec::new());
    };
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(e) => {
            return Err(CommandError::new(
                "no_such_path",
                format!("{}: {e}", dir.display()),
            ))
        }
    };
    let project = project_key(root);

    let mut found: Vec<(String, PathBuf)> = Vec::new();
    let mut truncated = false;
    for entry in entries.flatten() {
        if found.len() >= MAX_MEMBERS {
            truncated = true;
            break;
        }
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some(SPEC_EXTENSION) {
            continue;
        }
        let Some(slug) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        // The same check the write route uses. A file whose name this module could not
        // hand back to `spec_file` is one no command could then act on, and listing it
        // would be offering a row every control on it refuses.
        if spec_file(root, slug).is_err() {
            continue;
        }
        // Whether it is a regular file is `read_snapshot`'s question now, not a second
        // answer here: a link is skipped by the listing and reported by the read, and
        // one rule with one wording is what stops those two disagreeing.
        found.push((slug.to_string(), path));
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));

    let now = chrono::Utc::now();
    let mut out = Vec::with_capacity(found.len());
    for (slug, path) in found {
        let snapshot = read_snapshot(&path);
        // A link is not listed at all, which is the one place the listing is narrower
        // than the read: a Spec drawn from outside the project would be this project
        // claiming somebody else's document, where selecting one is a reader asking
        // about a row that is already there.
        if snapshot
            .problem
            .as_deref()
            .is_some_and(|p| p.contains("not a regular file"))
        {
            continue;
        }
        let parsed = snapshot.parsed();
        let spec = board
            .adopt_spec(&adopt(&project, &slug, &parsed, now))
            .map_err(|e| CommandError::new("board_unwritable", e))?;
        // The one field a listing keeps in step with the file, because it decides
        // nothing and is the input to the duplicate report. The status, the approval and
        // the approved digest are what somebody decided, and a listing does not touch
        // them: writing `Draft` over an approval is what made a copy of a spec file take
        // over the original's review state.
        let declared = parsed.frontmatter.id.clone();
        if declared != spec.declared_id {
            board
                .set_declared_id(&spec.id, declared.as_ref().map(SpecId::as_str))
                .map_err(|e| CommandError::new("board_unwritable", e))?;
        }
        let questions = questions_for(board, &spec, &parsed, now)?;
        out.push(summarise(
            &spec, &parsed, &snapshot, &path, &questions, truncated,
        ));
    }
    Ok(out)
}

/// The row a file with no review state is adopted under.
///
/// The id is minted here and is never the one in the frontmatter, which is ruling R16:
/// that id is the file's claim about itself, so a file a stranger wrote would otherwise
/// name a row in this database, and a copy of a spec file keeping its frontmatter took
/// over the original's review state on the next listing.
fn adopt(project: &str, slug: &str, parsed: &block_engine::ParsedSpec, now: Timestamp) -> Spec {
    Spec {
        id: SpecId::new(),
        project_root: project.to_string(),
        slug: slug.to_string(),
        declared_id: parsed.frontmatter.id.clone(),
        // The slug where the file names no title, because a row drawn with no name at
        // all is a Spec the reader cannot tell from the one beside it.
        title: parsed
            .frontmatter
            .title
            .clone()
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| slug.to_string()),
        status: SpecStatus::Draft,
        repos: parsed.frontmatter.repos.clone(),
        execution_mode: parsed
            .frontmatter
            .execution_mode
            .unwrap_or(ExecutionMode::SingleAgent),
        skill_profile: parsed.frontmatter.skill_profile.clone(),
        spec_hash: None,
        created_at: now,
        updated_at: now,
        approved_at: None,
    }
}

/// A Spec's questions: the file's, with the board's answers written over them.
///
/// The file decides which questions exist, because the file is the Spec. The board
/// decides which are answered, because an answer is review state. A question in the
/// board whose text is no longer in the file is dropped from the view and left in the
/// database, which is the same rule the listing follows about a Spec whose file is
/// gone.
fn questions_for(
    board: &Board,
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    now: Timestamp,
) -> Result<Vec<SpecQuestionView>> {
    let stored = board
        .questions(&spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let mut out = Vec::with_capacity(parsed.questions.len());
    for question in &parsed.questions {
        let row = match stored.iter().find(|row| row.text == question.text) {
            Some(row) => row.clone(),
            None => {
                // A question the board has never seen gets a row now, so
                // `spec_resolve_question` has an id to name. Minted here for the same
                // reason the Spec's row is: the alternative is a question the surface
                // can draw and no command can act on.
                let row = SpecQuestion {
                    id: tervin_work::mint_id("specq"),
                    spec_id: spec.id.clone(),
                    text: question.text.clone(),
                    resolution: question.resolution.clone(),
                    created_at: now,
                    resolved_at: question.resolution.as_ref().map(|_| now),
                };
                board
                    .save_question(&row)
                    .map_err(|e| CommandError::new("board_unwritable", e))?;
                row
            }
        };
        out.push(SpecQuestionView {
            // The board's answer first, then the file's own `resolution:` line. A
            // question answered in the document is answered; a question answered here
            // is not written back into somebody's committed file.
            resolution: row
                .resolution
                .clone()
                .or_else(|| question.resolution.clone()),
            resolved_at: row.resolved_at,
            id: row.id,
            text: question.text.clone(),
        });
    }
    Ok(out)
}

/// The row of the list, from the row, the snapshot and the file's own path.
fn summarise(
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    snapshot: &Snapshot,
    path: &Path,
    questions: &[SpecQuestionView],
    listing_truncated: bool,
) -> SpecSummary {
    // The file first for everything the file decides. The row's copy of the title and
    // the frontmatter is written when the Spec is adopted and when it is saved, and a
    // listing does not refresh it, so reading it here would draw a title the file
    // stopped having. What the row decides is the review state, and that is read from
    // the row exactly because the file has no opinion about it.
    let title = parsed
        .frontmatter
        .title
        .clone()
        .filter(|t| !t.trim().is_empty())
        .unwrap_or_else(|| spec.title.clone());
    SpecSummary {
        id: spec.id.clone(),
        project_root: spec.project_root.clone(),
        slug: spec.slug.clone(),
        declared_id: parsed
            .frontmatter
            .id
            .clone()
            .or_else(|| spec.declared_id.clone()),
        title,
        status: spec.status,
        path: path.display().to_string(),
        repos: if parsed.frontmatter.repos.is_empty() {
            spec.repos.clone()
        } else {
            parsed.frontmatter.repos.clone()
        },
        execution_mode: parsed
            .frontmatter
            .execution_mode
            .unwrap_or(spec.execution_mode),
        skill_profile: parsed
            .frontmatter
            .skill_profile
            .clone()
            .or_else(|| spec.skill_profile.clone()),
        open_questions: questions.iter().filter(|q| q.resolution.is_none()).count(),
        criteria_total: parsed.criteria.len(),
        criteria_met: parsed.criteria.iter().filter(|c| c.met).count(),
        unparsed_lines: parsed.raw.len(),
        problem: snapshot
            .problem
            .clone()
            .or_else(|| parsed.frontmatter_problem.clone()),
        listing_truncated,
        hash: snapshot.hash(),
        approved_hash: spec.spec_hash.clone(),
        updated_at: spec.updated_at,
        approved_at: spec.approved_at,
    }
}

/// The row for one id, or the error naming it.
fn row(board: &Board, id: &SpecId) -> Result<Spec> {
    board
        .spec(id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .ok_or_else(|| {
            CommandError::new(
                "no_such_spec",
                format!("There is no Spec {id} in this project's board."),
            )
        })
}

/// A Spec's row, its one snapshot, and that snapshot parsed.
///
/// Every route that names a Spec goes through this, so the slug check, the directory
/// check and the bound are asked once each rather than once per command, and the text
/// a caller shows is the text a caller parsed.
fn open_spec(board: &Board, root: &Path, id: &SpecId) -> Result<(Spec, Snapshot)> {
    let spec = row(board, id)?;
    // The directory is checked even on a read: a `.tervin/specs` that has become a link
    // would otherwise be followed by every route but the save.
    specs_dir(root, false)?;
    let path = spec_file(root, &spec.slug)?;
    Ok((spec, read_snapshot(&path)))
}

/// One Spec in full.
pub fn read_spec(board: &Board, root: &Path, id: &SpecId) -> Result<SpecDetail> {
    let (spec, snapshot) = open_spec(board, root, id)?;
    let path = spec_file(root, &spec.slug)?;
    let parsed = snapshot.parsed();
    let now = chrono::Utc::now();
    let questions = questions_for(board, &spec, &parsed, now)?;
    let task_count = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(spec.id.clone()),
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .len();

    let clashing = clashing_slugs(board, &spec, &parsed)?;
    let findings = findings_for(&parsed, &snapshot, &questions, &clashing);
    Ok(SpecDetail {
        summary: summarise(&spec, &parsed, &snapshot, &path, &questions, false),
        // The snapshot's own text, never a second read: what the editor shows and what
        // was parsed and hashed have to be one document.
        text: snapshot.text.clone().unwrap_or_default(),
        requirements: parsed.requirements.clone(),
        criteria: parsed
            .criteria
            .iter()
            .map(|c| SpecCriterion {
                text: c.text.clone(),
                met: c.met,
                test_name: c.test_name.clone(),
            })
            .collect(),
        questions,
        constraints: parsed.constraints.clone(),
        decisions: parsed.decisions.clone(),
        raw: parsed.raw.clone(),
        read_problem: snapshot.problem.clone(),
        frontmatter_problem: parsed.frontmatter_problem.clone(),
        findings,
        task_count,
    })
}

/// The other files in this project whose frontmatter claims this one's id.
fn clashing_slugs(
    board: &Board,
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
) -> Result<Vec<String>> {
    let Some(declared) = parsed
        .frontmatter
        .id
        .clone()
        .or_else(|| spec.declared_id.clone())
    else {
        return Ok(Vec::new());
    };
    Ok(board
        .specs_declaring(&spec.project_root, declared.as_str(), &spec.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .map(|other| other.slug)
        .collect())
}

/// Write a Spec's file back, and send it for review again.
///
/// **Ruling R18, and the order is the whole of it.** The approval comes off durably
/// before anything replaces the file, so there is no moment where a replacement
/// document sits on disk under a row still saying `Approved` with the previous text's
/// digest in it. A process that dies at any point leaves a Spec that is not approved
/// beside a file that is either the old one or the new one.
///
/// Atomic, for `plan_save`'s reason: a half-written Spec is worse than an unchanged one,
/// and this is a committed document somebody else may be reading. Unlike `plan_save` it
/// *creates*: a Spec listed from a file that has since been deleted is restored by
/// saving it, which is what the editor in front of the reader implies.
///
/// The status goes to `Clarifying` and not back to `Draft`. `SpecStatus`'s own doc
/// comment puts `spec_save` there, and the distinction is real: `Draft` is a Spec nobody
/// has asked anyone to look at, and an edited one has been asked about and now has a
/// change in it.
pub fn save_spec_text(board: &Board, root: &Path, id: &SpecId, text: &str) -> Result<SpecDetail> {
    let spec = row(board, id)?;
    let path = spec_file(root, &spec.slug)?;
    let Some(dir) = specs_dir(root, true)? else {
        return Err(CommandError::new(
            "no_such_path",
            format!("{} has no directory to write into.", path.display()),
        ));
    };

    // Checked whether or not it is there. The first form of this was `if let Ok(meta)`,
    // so a path that does not exist skipped the check entirely, which is exactly the
    // case a first save is in.
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.is_file() => {}
        Ok(_) => {
            return Err(CommandError::new(
                "not_a_file",
                format!(
                    "{} is not a regular file, so Tervin will not write through it.",
                    path.display()
                ),
            ))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            return Err(CommandError::new(
                "no_such_path",
                format!("{}: {e}", path.display()),
            ))
        }
    }

    let now = chrono::Utc::now();
    // **First, and durably.** See the ruling above: the alternative order leaves a
    // replacement document under an approval nobody gave it, and an error on this line
    // neither restores the file nor invalidates the approval because neither has
    // happened yet.
    board
        .invalidate_approval(id, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    replace_file(&temp_path(&dir, &spec.slug), &path, text)?;

    let snapshot = read_snapshot(&path);
    let parsed = snapshot.parsed();
    // The header may have been edited too, so the row follows the file rather than
    // keeping what it was adopted with. The slug does not: renaming a Spec's file is not
    // something a text edit may do from inside the document. Neither does the project
    // root, which is what identifies the row.
    board
        .save_spec(&Spec {
            title: parsed
                .frontmatter
                .title
                .clone()
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| spec.slug.clone()),
            declared_id: parsed.frontmatter.id.clone(),
            status: SpecStatus::Clarifying,
            repos: parsed.frontmatter.repos.clone(),
            execution_mode: parsed
                .frontmatter
                .execution_mode
                .unwrap_or(spec.execution_mode),
            skill_profile: parsed.frontmatter.skill_profile.clone(),
            spec_hash: None,
            updated_at: now,
            ..spec
        })
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    read_spec(board, root, id)
}

/// Where one save's temporary file goes: the slug, a fresh uuid, and the extension.
///
/// **The first of the two defences the write path carries, and it is the weaker one.**
/// An unguessable name means a planted link is never the path a save touches. What makes
/// that a convenience rather than the guarantee is that it is a property of a *name*: it
/// holds only for as long as the name stays unguessable, and a later reason to make it
/// predictable again would be a reason that sounded good at the time. The guarantee is
/// the exclusive create in [`replace_file`], which does not care how the path was
/// chosen.
///
/// Separated from the write for exactly that reason. With the path minted inside the
/// write there was no way to hand the write a path somebody had already planted, so the
/// exclusive create could be deleted and every test still passed: the planted-link test
/// aims at a name the uuid means the save never touches, and it passes whether or not
/// the second defence is there. One test each is what stops one claiming the other's
/// coverage.
///
/// `pub` for the same reason the bodies below are: a rule only a private function could
/// reach is a rule no test can drive.
pub fn temp_path(dir: &Path, slug: &str) -> PathBuf {
    dir.join(format!(
        "{slug}.{}.{TEMP_EXTENSION}",
        uuid::Uuid::new_v4().simple()
    ))
}

/// Put `text` where `path` is, by way of `temp`, without ever writing through something
/// else.
///
/// **`create_new` is the guarantee.** It is `O_CREAT | O_EXCL`: it refuses a path that
/// already exists, and a symlink is a path that exists, so whatever `temp` names, this
/// cannot be made to write through a link somebody planted. It holds for a caller that
/// hands over a predictable path, a guessed one, or the exact path an attacker chose,
/// which is what [`temp_path`]'s uuid alone could never promise.
///
/// The rename is last and replaces the destination atomically. It does not follow a
/// symlink at the destination either: `rename` replaces the link itself, and a
/// destination that is a link is refused one level up regardless.
pub fn replace_file(temp: &Path, path: &Path, text: &str) -> Result<()> {
    use std::io::Write;

    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(temp)
        .map_err(|e| CommandError::new("write_failed", format!("{}: {e}", temp.display())))?;
    let written = file
        .write_all(text.as_bytes())
        // `sync_all` before the rename, so the bytes are on the disk before the name
        // points at them: a crash between the two would otherwise leave a spec file that
        // is present and empty, which is worse than one that was never replaced.
        .and_then(|()| file.sync_all());
    drop(file);
    if let Err(e) = written {
        let _ = std::fs::remove_file(temp);
        return Err(CommandError::new(
            "write_failed",
            format!("{}: {e}", temp.display()),
        ));
    }
    std::fs::rename(temp, path).map_err(|e| {
        let _ = std::fs::remove_file(temp);
        CommandError::new("write_failed", format!("{}: {e}", path.display()))
    })
}

/// Approve a Spec, and promote every Task filed under it.
///
/// **Ruling R17: the approval names the text that was reviewed.** `reviewed` is the
/// digest of the snapshot the surface displayed, and this reads one bounded snapshot of
/// its own and refuses a mismatch. Without it an edit landing between the surface
/// drawing the Spec and the reader pressing Approve was approved unseen.
///
/// Two writes and they are deliberately in this order: the Spec's status first, then the
/// Tasks. Decision 25 makes the promotion a consequence of the approval, so a process
/// that died between them leaves a Spec that is approved and Tasks that are not yet
/// promoted, which the next approval fixes. The other order would leave Tasks promoted
/// under a Spec nobody approved.
pub fn approve_spec(
    board: &Board,
    root: &Path,
    id: &SpecId,
    reviewed: String,
) -> Result<ApprovalResult> {
    let (spec, snapshot) = open_spec(board, root, id)?;
    let parsed = snapshot.parsed();
    let now = chrono::Utc::now();
    let questions = questions_for(board, &spec, &parsed, now)?;
    let clashing = clashing_slugs(board, &spec, &parsed)?;

    let refuse = |because: String| -> Result<ApprovalResult> {
        Ok(ApprovalResult {
            approved: false,
            refused_because: Some(because),
            promoted: 0,
            spec: read_spec(board, root, id)?,
        })
    };

    let Some(hash) = snapshot.hash() else {
        return refuse(
            snapshot
                .problem
                .clone()
                .unwrap_or_else(|| "This Spec's file could not be read.".to_string()),
        );
    };
    if hash != reviewed {
        return refuse(
            "This file changed since it was read, so nothing was approved. Read it \
             again, and approve what it says now."
                .to_string(),
        );
    }

    let blocking: Vec<String> = findings_for(&parsed, &snapshot, &questions, &clashing)
        .into_iter()
        .filter(|finding| finding.blocks_approval)
        .map(|finding| finding.message)
        .collect();
    if !blocking.is_empty() {
        return refuse(blocking.join(" "));
    }

    board
        .record_approval(id, &hash, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    let actor = MoveActor::SpecApproval {
        spec_id: id.clone(),
    };
    let mut promoted = 0usize;
    let backlog = board
        .tasks(&TaskFilter {
            project_root: Some(spec.project_root.clone()),
            spec_id: Some(id.clone()),
            statuses: vec![TaskStatus::Backlog],
            include_archived: false,
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    for task in backlog {
        board
            .move_task(&task.id, TaskStatus::ReadyForAgent, &actor, None, now)
            .map_err(|e| CommandError::new("board_unwritable", e))?;
        promoted += 1;
    }

    // An open Spec gate is answered by the approval that answers it. A row left open
    // beside an approved Spec would sit in the inbox for ever asking a question somebody
    // has already answered.
    for gate in board
        .open_gates()
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .filter(|gate| {
            matches!(gate.kind, tervin_work::GateKind::Spec) && gate.spec_id.as_ref() == Some(id)
        })
    {
        board
            .answer_gate(&gate.id, GateAnswer::Approved, now)
            .map_err(|e| CommandError::new("board_unwritable", e))?;
    }

    Ok(ApprovalResult {
        approved: true,
        refused_because: None,
        promoted,
        spec: read_spec(board, root, id)?,
    })
}

/// Answer one of a Spec's open questions.
///
/// The answer is the board's and the file is not touched, which is section 8.2's rule
/// and is the one thing about this command worth stating twice: a resolution written
/// into somebody's committed markdown is an edit nobody asked for, and Save is the
/// control that edits the file.
pub fn resolve_spec_question(
    board: &Board,
    root: &Path,
    id: &SpecId,
    question_id: &str,
    resolution: &str,
) -> Result<SpecDetail> {
    let trimmed = resolution.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "empty_resolution",
            "A resolution cannot be blank. Leave the question open rather than \
             answering it with nothing.",
        ));
    }
    row(board, id)?;
    let now = chrono::Utc::now();
    board
        .resolve_question(question_id, trimmed, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    // Answering a question is a change to what the Spec says, so the approval comes off
    // exactly as an edit takes it off. `SpecStatus`'s doc comment names both.
    board
        .invalidate_approval(id, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    read_spec(board, root, id)
}

/// What is missing from a Spec, and which of it stops an approval.
pub fn validate_spec(board: &Board, root: &Path, id: &SpecId) -> Result<Vec<Finding>> {
    Ok(read_spec(board, root, id)?.findings)
}

// ========================================================================= tasks

/// How many times filing a card retries after losing a race for its key.
///
/// Two windows filing at once compute the same next number and the unique index on
/// `(project_root, key)` refuses the second. The loser recomputes and wins unless it
/// loses again, so a small number is enough; a number at all, rather than a loop without
/// one, so a fault that made every insert fail cannot spin.
const KEY_ATTEMPTS: usize = 3;

/// One Task on this project's board, or the error naming it.
///
/// **The one door, and the scope is checked here rather than in each command.** The
/// sentence is the same for a Task that does not exist and for one on another project's
/// board, because both are true of this board and the difference is a fact about somebody
/// else's.
pub fn task_row(board: &Board, project: &str, id: &TaskId) -> Result<Task> {
    let found = board
        .task(id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    match found {
        Some(task) if task.project_root == project => Ok(task),
        _ => Err(CommandError::new(
            "no_such_task",
            format!("There is no Task {id} on this project's board."),
        )),
    }
}

/// A Spec of this project, or the error naming it. `None` for a caller that named none.
fn spec_in_project(board: &Board, project: &str, spec_id: Option<&str>) -> Result<Option<Spec>> {
    let Some(spec_id) = spec_id else {
        return Ok(None);
    };
    let id = SpecId::from_external(spec_id);
    let found = board
        .spec(&id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    match found {
        Some(spec) if spec.project_root == project => Ok(Some(spec)),
        _ => Err(CommandError::new(
            "no_such_spec",
            format!("There is no Spec {id} in this project's board."),
        )),
    }
}

/// The row plus what it is judged by.
fn card(board: &Board, task: Task) -> Result<TaskCard> {
    let criteria = board
        .criteria(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok(TaskCard { task, criteria })
}

/// The status a Task filed under `spec` is created in.
///
/// **Ruling R5 and decision 25, in one place.** Section 7 says approving a plan creates
/// Tasks "in Backlog" and decision 25 says approving a Spec moves every Task under it to
/// `ready_for_agent`; read together, the gate decides that the cards exist and the Spec
/// decides where they land.
///
/// `Executing` and `Done` count as approved, and they have to: neither is reachable
/// without an approval, and a Task filed under a Spec whose other Tasks are already
/// running would otherwise arrive in `backlog` waiting for an approval that has happened.
/// `spec_save` and `spec_resolve_question` both put a Spec back to `Clarifying`, so a
/// Spec whose approval was taken off is correctly not approved here.
pub fn status_for(spec: Option<&Spec>) -> TaskStatus {
    match spec {
        Some(spec) => match spec.status {
            SpecStatus::Approved | SpecStatus::Executing | SpecStatus::Done => {
                TaskStatus::ReadyForAgent
            }
            SpecStatus::Draft | SpecStatus::Clarifying => TaskStatus::Backlog,
        },
        // No Spec is not an unapproved Spec. Nobody is waiting on a review that was never
        // asked for, so the card is ready for an agent: decision 25's own wording.
        None => TaskStatus::ReadyForAgent,
    }
}

/// The prefix this project's Task keys carry.
///
/// The accepted default: `<PREFIX>-<n>` with the prefix per project, defaulting to the
/// first four letters of the repository name in capitals. Letters and digits only,
/// because the key is read aloud and quoted into a branch name.
///
/// `TASK` where the directory's name offers none, which is a directory named `.` or one
/// made entirely of punctuation. A prefix is better than an empty one: `-1` is not a name.
pub fn key_prefix(project: &str) -> String {
    let name = Path::new(project)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default();
    let letters: String = name
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(4)
        .collect();
    if letters.is_empty() {
        "TASK".to_string()
    } else {
        letters.to_ascii_uppercase()
    }
}

/// The next key on this project's board.
///
/// The highest number already carried by a key with this prefix, plus one. Archived cards
/// are counted, because an archived card is still on somebody's screen in a filter and
/// two of them called `TERV-3` is the confusion the key exists to prevent.
///
/// **A deleted card's number is reused, and that is worth knowing rather than hiding.**
/// Nothing here is a sequence: the number is derived from the rows that are there. A key
/// quoted in a commit message before the card was deleted therefore names a different
/// card afterwards. The alternative is a counter per project that only ever rises, and
/// that is a table this phase has no other reason to add.
fn next_key(board: &Board, project: &str, prefix: &str) -> Result<String> {
    let existing = board
        .tasks(&TaskFilter {
            project_root: Some(project.to_string()),
            include_archived: true,
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let highest = existing
        .iter()
        .filter_map(|task| {
            task.key
                .strip_prefix(prefix)
                .and_then(|rest| rest.strip_prefix('-'))
                .and_then(|number| number.parse::<u32>().ok())
        })
        .max()
        .unwrap_or(0);
    Ok(format!("{prefix}-{}", highest + 1))
}

/// The title a draft names, or the refusal.
fn checked_title(title: &str) -> Result<String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(CommandError::new(
            "empty_title",
            "A Task needs a title. A card with no name is one nobody can find again.",
        ));
    }
    Ok(trimmed.to_string())
}

/// File one card, with its key minted here and its status decided by [`status_for`].
///
/// Takes the Spec already resolved rather than reading it per card, so a plan filing
/// twenty Tasks asks the question once and every one of them lands in the same status.
fn file_task(
    board: &Board,
    project: &str,
    spec: Option<&Spec>,
    draft: &TaskDraft,
    now: Timestamp,
) -> Result<Task> {
    let title = checked_title(&draft.title)?;
    let prefix = key_prefix(project);
    let mut last = None;
    for _ in 0..KEY_ATTEMPTS {
        let task = Task {
            id: TaskId::new(),
            project_root: project.to_string(),
            spec_id: spec.map(|spec| spec.id.clone()),
            key: next_key(board, project, &prefix)?,
            title: title.clone(),
            body: draft.body.trim().to_string(),
            status: status_for(spec),
            role_id: draft.role_id.clone().map(RoleId::from_external),
            // The Spec's own mode where the draft names none, because a Task launched
            // under a Spec is launched the way that Spec says.
            execution_mode: draft
                .execution_mode
                .or_else(|| spec.map(|spec| spec.execution_mode))
                .unwrap_or(ExecutionMode::SingleAgent),
            // The worktree tier is the default the morning brief names, and it is the
            // only tier task 12 cuts. `Container` and `Gvisor` are refused at the launch,
            // per R10, and not here.
            isolation: draft.isolation.unwrap_or(Isolation::Worktree),
            branch: None,
            worktree: None,
            port: None,
            thread_id: None,
            created_at: now,
            updated_at: now,
            archived_at: None,
        };
        match board.create_task(&task, &MoveActor::Person) {
            Ok(()) => return Ok(task),
            // A second window filed its own card between the count and the insert, so the
            // key this one computed is taken. Recomputing is the whole of the fix; every
            // other failure is reported as it is rather than retried.
            Err(tervin_work::WorkError::Sqlite(e))
                if e.to_string().contains("UNIQUE constraint failed") =>
            {
                last = Some(e.to_string());
            }
            Err(e) => return Err(CommandError::new("board_unwritable", e)),
        }
    }
    Err(CommandError::new(
        "key_taken",
        format!(
            "Tervin could not find a free key for this Task after {KEY_ATTEMPTS} attempts, \
             which means another window filed one each time. Nothing was written. {}",
            last.unwrap_or_default()
        ),
    ))
}

/// Every card on this project's board, oldest first.
pub fn list_tasks(board: &Board, project: &str, query: &TaskQuery) -> Result<Vec<TaskCard>> {
    // Asked even though the project filter below would answer "none" on its own: "this
    // Spec has no Tasks" and "that Spec is not in this project" are different sentences,
    // and the second is the one a caller passing a stale id needs.
    let spec = spec_in_project(board, project, query.spec_id.as_deref())?;
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(project.to_string()),
            spec_id: spec.map(|spec| spec.id),
            statuses: query.statuses.clone(),
            include_archived: query.include_archived,
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    // One criteria query per card. In-process SQLite over an indexed column, which is the
    // cost this shape was chosen to pay: the round trip worth avoiding is the IPC one,
    // and a board that asked the *host* per card would make one call per card on every
    // open of the surface the window opens on.
    let mut out = Vec::with_capacity(tasks.len());
    for task in tasks {
        out.push(card(board, task)?);
    }
    Ok(out)
}

/// File a new card on this project's board.
pub fn create_task(board: &Board, project: &str, draft: &TaskDraft) -> Result<TaskCard> {
    let spec = spec_in_project(board, project, draft.spec_id.as_deref())?;
    let task = file_task(board, project, spec.as_ref(), draft, chrono::Utc::now())?;
    card(board, task)
}

/// Edit a card, without moving it.
///
/// Every absent field is left as it is, which is what makes this safe to call from a form
/// that only knows about the field it changed.
pub fn update_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    patch: &TaskPatch,
) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let title = match &patch.title {
        Some(title) => checked_title(title)?,
        None => task.title.clone(),
    };
    let next = Task {
        title,
        body: patch
            .body
            .as_ref()
            .map_or_else(|| task.body.clone(), |body| body.trim().to_string()),
        role_id: patch
            .role_id
            .clone()
            .map(RoleId::from_external)
            .or_else(|| task.role_id.clone()),
        execution_mode: patch.execution_mode.unwrap_or(task.execution_mode),
        isolation: patch.isolation.unwrap_or(task.isolation),
        updated_at: chrono::Utc::now(),
        ..task
    };
    board
        .update_task(&next)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(board, next)
}

/// Move a card, or refuse the move.
///
/// The refusal carries its own code, because the interface has a use for the difference:
/// `illegal_move` is a drop the board should not have offered, and the mirror in
/// `ui/src/lib/board.ts` is what stops it being offered. This is the second line of that
/// defence rather than the first, which is why it is an error and not a sentence beside a
/// control: nobody should be able to reach it through the board.
pub fn move_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    to: TaskStatus,
    note: Option<&str>,
) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let moved = board
        // `MoveActor::Person` and not a parameter: see the command above.
        .move_task(&task.id, to, &MoveActor::Person, note, chrono::Utc::now())
        .map_err(|e| match e {
            tervin_work::WorkError::IllegalTransition { .. } => {
                CommandError::new("illegal_move", e)
            }
            other => CommandError::new("board_unwritable", other),
        })?;
    card(board, moved)
}

/// Take a card off the board, keeping everything it recorded.
pub fn archive_task(board: &Board, project: &str, id: &TaskId) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let now = chrono::Utc::now();
    board
        .archive_task(&task.id, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(
        board,
        Task {
            archived_at: Some(now),
            updated_at: now,
            ..task
        },
    )
}

/// Remove a card and everything that hangs off it.
///
/// **Refused while an agent is working on it**, which is the accepted default's own
/// sentence. `live` is the set of Threads this window is running, so what the refusal
/// rests on is an observation rather than a guess; a Thread under a daemon that this
/// window never started is not in it, and the honest reading of a permitted delete is
/// "no Thread this window is running has this Task", not "no agent anywhere is".
///
/// Nothing outside the database is removed either way. A worktree the Task launched is on
/// disk and is the launch flow's to clean up, and the Ledger rows it caused are sealed.
pub fn delete_task(
    board: &Board,
    project: &str,
    id: &TaskId,
    live: &HashSet<ThreadId>,
) -> Result<()> {
    let task = task_row(board, project, id)?;
    if let Some(thread) = task.thread_id.as_ref().filter(|id| live.contains(id)) {
        return Err(CommandError::new(
            "thread_running",
            format!(
                "Stop the agent first. Thread {thread} is working on {}, and deleting the \
                 Task would leave it running with nothing to report back to.",
                task.key
            ),
        ));
    }
    board
        .delete_task(&task.id)
        .map_err(|e| CommandError::new("board_unwritable", e))
}

/// Replace a card's acceptance criteria with the list given.
///
/// **The moment a criterion was met is the board's and never the caller's.** `met` is a
/// boolean on the way in; a criterion that was already met keeps the timestamp it was met
/// at, and one that has just been met takes now. Letting a caller send the moment would
/// let a re-parse of a Spec file rewrite when something happened.
pub fn set_task_criteria(
    board: &Board,
    project: &str,
    id: &TaskId,
    drafts: &[CriterionDraft],
) -> Result<TaskCard> {
    let task = task_row(board, project, id)?;
    let existing = board
        .criteria(&task.id)
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let now = chrono::Utc::now();

    let mut rows = Vec::with_capacity(drafts.len());
    for draft in drafts {
        let text = draft.text.trim();
        if text.is_empty() {
            return Err(CommandError::new(
                "empty_criterion",
                "A criterion cannot be blank. Delete it rather than leaving a line that \
                 counts towards the bar and says nothing.",
            ));
        }
        let row_id = draft
            .id
            .clone()
            .unwrap_or_else(|| tervin_work::mint_id("crit"));
        let met_at = draft.met.then(|| {
            existing
                .iter()
                .find(|row| row.id == row_id)
                .and_then(|row| row.met_at)
                .unwrap_or(now)
        });
        rows.push(Criterion {
            id: row_id,
            task_id: task.id.clone(),
            text: text.to_string(),
            test_name: draft.test_name.clone(),
            met_at,
        });
    }

    board
        .set_criteria(&task.id, &rows)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    card(board, task)
}

/// Approve a proposed plan, filing every Task in it.
///
/// **The gate decides that the cards exist and the Spec decides where they land**, which
/// is ruling R5 read together with decision 25. [`status_for`] is the whole of that
/// decision and the caller has no say in it.
///
/// Every title is checked before anything is written, so a plan with a blank line in it
/// is refused whole rather than filing the cards above it and stopping. The cards
/// themselves are filed one at a time and not in one transaction, which is the store's
/// shape rather than a choice here: a failure partway leaves the cards already filed, and
/// they are cards somebody proposed rather than rows nobody asked for.
pub fn approve_plan_gate(
    board: &Board,
    project: &str,
    spec_id: Option<&SpecId>,
    tasks: &[ProposedTask],
) -> Result<PlanGateResult> {
    if tasks.is_empty() {
        return Err(CommandError::new(
            "empty_plan",
            "There is nothing in this plan to file. Approving an empty list would create \
             no Tasks and say it had.",
        ));
    }
    let spec = spec_in_project(board, project, spec_id.map(SpecId::as_str))?;
    let status = status_for(spec.as_ref());
    let now = chrono::Utc::now();

    let drafts = tasks
        .iter()
        .map(|proposed| {
            checked_title(&proposed.title).map(|title| TaskDraft {
                spec_id: None,
                title,
                body: proposed.body.clone(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            })
        })
        .collect::<Result<Vec<_>>>()?;

    let mut created = Vec::with_capacity(drafts.len());
    for draft in &drafts {
        let task = file_task(board, project, spec.as_ref(), draft, now)?;
        created.push(card(board, task)?);
    }

    // An open Plan gate is answered by the approval that answers it, exactly as
    // `approve_spec` closes an open Spec gate. A row left open beside a plan somebody has
    // already approved would sit in the inbox asking a question that has been answered.
    if let Some(spec) = &spec {
        for gate in board
            .open_gates()
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .into_iter()
            .filter(|gate| {
                matches!(gate.kind, GateKind::Plan) && gate.spec_id.as_ref() == Some(&spec.id)
            })
        {
            board
                .answer_gate(&gate.id, GateAnswer::Approved, now)
                .map_err(|e| CommandError::new("board_unwritable", e))?;
        }
    }

    Ok(PlanGateResult { created, status })
}

/// The findings for a Spec, from the file and the joined questions.
///
/// Nothing here is inferred from the board's own state except the clash, which the
/// board is the only thing that can see: a Spec that is already approved reports the
/// same list as one that is not, because the list is about the document.
fn findings_for(
    parsed: &block_engine::ParsedSpec,
    snapshot: &Snapshot,
    questions: &[SpecQuestionView],
    clashing: &[String],
) -> Vec<Finding> {
    let mut out = Vec::new();

    if let Some(problem) = &snapshot.problem {
        out.push(Finding {
            kind: "file".to_string(),
            message: format!("This Spec's file could not be read: {problem}"),
            blocks_approval: true,
        });
        // Nothing below this line is knowable without the bytes, and reporting the
        // absence of every section of a file nobody read would be a list of guesses.
        return out;
    }

    if let Some(problem) = &parsed.frontmatter_problem {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: format!("The frontmatter did not parse: {problem}"),
            blocks_approval: true,
        });
    }

    if parsed.frontmatter.id.is_none() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no id, so nothing in the file says which \
                      Spec it is; Tervin finds it by its path and its file name."
                .to_string(),
            blocks_approval: false,
        });
    }
    if !clashing.is_empty() {
        // Reported and not resolved, which is ruling R16's other half: two files
        // claiming one id is a fact about the repository, and picking a winner would
        // hand one Spec's review state to a copy nobody has read.
        out.push(Finding {
            kind: "identity".to_string(),
            message: format!(
                "Another file in this project claims the same frontmatter id: {}. \
                 Tervin keeps them apart by their file names and has changed neither.",
                clashing.join(", ")
            ),
            blocks_approval: false,
        });
    }

    if parsed.frontmatter.title.is_none() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no title, so the board shows the file name."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.frontmatter.repos.is_empty() {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no repos, so a launch under this Spec has \
                      nowhere named to run."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.requirements.trim().is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: "There is no Requirements section, so this Spec says what to \
                      build nowhere."
                .to_string(),
            blocks_approval: false,
        });
    }
    if parsed.criteria.is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: "There are no acceptance criteria, so no card under this Spec can \
                      draw a progress bar: the criteria somebody writes are the only \
                      denominator there is."
                .to_string(),
            blocks_approval: false,
        });
    }
    if !parsed.raw.is_empty() {
        out.push(Finding {
            kind: "section".to_string(),
            message: format!(
                "{} line(s) of this file are under a heading Tervin does not read \
                 structurally. They are shown below exactly as written.",
                parsed.raw.len()
            ),
            blocks_approval: false,
        });
    }

    for question in questions.iter().filter(|q| q.resolution.is_none()) {
        out.push(Finding {
            kind: "question".to_string(),
            message: format!("One open question has no resolution: {}", question.text),
            blocks_approval: true,
        });
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// This module's own source, for the audit check below.
    fn source_of_this_module() -> (PathBuf, String) {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/work.rs");
        let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path:?}: {e}"));
        (path, text)
    }

    #[test]
    fn every_command_here_is_named_in_the_path_argument_above() {
        // The audit in `commands.rs` reads `commands.rs`. This is a second file with
        // commands in it, so the same rule needs a second reader or the argument stops
        // covering the half that moved.
        let (path, source) = source_of_this_module();
        let header: String = source
            .lines()
            .take_while(|line| line.starts_with("//!") || line.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        assert!(
            header.contains("Every path, and what bounds it"),
            "the module header scan is broken in {}",
            path.display()
        );

        // The signature is found at the start of a line, which is `commands.rs`'s own
        // fix one level along: this file's scanner writes the same words inside a string
        // literal, and a search that ignored the line start found itself.
        let opening = "\npub async fn ";
        let mut commands = Vec::new();
        for (index, _) in source.match_indices("#[tauri::command]") {
            let rest = &source[index..];
            let Some(at) = rest.find(opening) else {
                continue;
            };
            let after = &rest[at + opening.len()..];
            let Some(paren) = after.find('(') else {
                continue;
            };
            commands.push(after[..paren].trim().to_string());
        }
        assert_eq!(
            commands.len(),
            14,
            "the command scan found {commands:?}, which is not the six spec commands, the \
             seven task commands and the plan gate"
        );

        let missing: Vec<&String> = commands
            .iter()
            .filter(|name| !header.contains(&format!("[`{name}`]")))
            .collect();
        assert!(
            missing.is_empty(),
            "these commands are not named in the path argument at the top of {}: {missing:?}",
            path.display()
        );
    }

    #[test]
    fn a_slug_that_is_not_a_file_name_is_refused_before_anything_is_opened() {
        let root = Path::new("/tmp/tervin-test-project");
        for bad in ["", ".", "..", "../escape", "a/b", "spec name", "~"] {
            assert!(
                spec_file(root, bad).is_err(),
                "{bad:?} was accepted as a spec slug"
            );
        }
        let good = spec_file(root, "work-model").expect("an ordinary slug");
        assert!(good.ends_with(".tervin/specs/work-model.md"), "{good:?}");
    }
}
