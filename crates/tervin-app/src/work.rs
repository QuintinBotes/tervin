//! The work model's IPC: the six `spec_*` commands, and the two halves a Spec is
//! made of.
//!
//! **A Spec is a file and a row, and the split is decision 6.** The text lives at
//! `.tervin/specs/<slug>.md`, versioned with the code it describes and arriving with
//! `git clone`; `block-engine`'s `spec_file.rs` reads it and may never write it. The
//! review state, which is not in the file, lives in `tervin-work`'s SQLite board:
//! where the Spec is in its lifecycle, when somebody approved it, and the resolution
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
//! *Takes no path from the webview at all.* Every one of the six names a `SpecId` and
//! nothing else, so there is no path parameter to traverse with:
//!
//! - [`spec_list`] takes nothing. It reads the directory
//!   `<project>/.tervin/specs/`, which is composed here from `AppState::project_root`
//!   and a constant, and is the only route in this module that discovers anything.
//! - [`spec_read`], [`spec_approve`], [`spec_resolve_question`] and [`spec_validate`]
//!   take an id, look the row up in the board, and read the file its stored slug
//!   names. A slug that is not a file name is refused by [`spec_file`] before
//!   anything is opened, and refused identically on the read routes and on the write
//!   one, because a row written by something other than a listing is the case the
//!   check exists for.
//! - [`spec_save`] takes an id and the text. The path is the same one, through the
//!   same check, and the write is atomic: a temporary file beside it and a rename, so
//!   a half-written Spec never replaces a whole one.
//!
//! *Bounds on a directory somebody else wrote.* `.tervin/` arrives with `git clone`,
//! so the specs directory is untrusted input in exactly the sense ARCHITECTURE.md's
//! `.tervin/` section means. [`spec_list`] reuses `workspace_dir`'s own two numbers
//! rather than inventing a second pair: at most `MAX_MEMBERS` files, and
//! `MAX_MEMBER_BYTES` per file checked from the directory entry so an enormous file is
//! *named* without being read. A symlink is not followed, because a cloned repository
//! can link to `/`, and a link is skipped rather than reported: what is on the other
//! end of it is not this project's Spec.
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
//! ## A file with no row is adopted, and that is a write on a read
//!
//! [`spec_list`] writes a `Draft` row for a spec file the board has never seen. It is
//! worth stating plainly because a listing that writes is surprising. The alternative
//! is a summary with no `SpecStatus` at all, and then every command that names a Spec
//! would have to carry a second arm for a Spec that has no identity yet. `Draft` is
//! not a guess: it is "being written, not yet asked to be reviewed", which is the true
//! state of a file nobody in this database has reviewed.
//!
//! The id comes from the file's frontmatter where the file names one, because that is
//! what survives a rename of the slug. Where it does not, one is minted and stored,
//! and it is **not** written back into the file: section 8.2 says the file is written
//! only by `spec_save` on an explicit Save, and a listing that edited somebody's
//! committed document would be exactly the write this module's other half refuses.
//! The lookup is by slug, which is the file, and a frontmatter id that disagrees with
//! the stored one is reported as a finding rather than reconciled: the two are a fact
//! about the repository that somebody has to look at, and picking one silently would
//! either move the review state to a new Spec or ignore what the file says.

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;
use block_engine::workspace_dir::{MAX_MEMBERS, MAX_MEMBER_BYTES};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::State;
use tervin_core::Timestamp;
use tervin_work::{
    ExecutionMode, GateAnswer, MoveActor, Spec, SpecId, SpecQuestion, SpecStatus, Store as Board,
    TaskFilter, TaskStatus,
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
    pub id: SpecId,
    /// The `<slug>` of the file, which is how the Spec is found on disk.
    pub slug: String,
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

/// Approve a Spec, and promote every Task filed under it.
#[tauri::command]
pub async fn spec_approve(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
) -> Result<ApprovalResult> {
    let board = state.work.clone();
    let root = state.project_root();
    let id = SpecId::from_external(spec_id);
    blocking(move || approve_spec(&board, &root, &id)).await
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

// ======================================================================= bodies
//
// Each command's body is `pub` and reachable without a webview, for the reason
// `plan_file_text` and `save_scrollback` are: a `#[tauri::command]` takes a `State`, a
// `State` exists only inside a webview call, and a rule only a command could reach is
// a rule no test can drive. Every refusal in this module is in one of these.

/// The specs directory of a project, whether or not it exists.
fn specs_dir(root: &Path) -> PathBuf {
    root.join(block_engine::workspace_dir::DIR_NAME)
        .join(SPECS_DIR)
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

    Ok(specs_dir(root).join(format!("{slug}.{SPEC_EXTENSION}")))
}

/// Every Spec in the project, each file joined to the board's row for it.
///
/// The listing is the authority on which Specs exist: a row whose file has gone is not
/// returned, because the file is the Spec and the row is the review state for one. The
/// row is not deleted either, for the same reason a Thread's worktree outlives its
/// Thread: a branch somebody has not checked out yet is not a Spec that never was.
pub fn list_specs(board: &Board, root: &Path) -> Result<Vec<SpecSummary>> {
    let dir = specs_dir(root);
    let entries = match std::fs::read_dir(&dir) {
        Ok(entries) => entries,
        // A project with no `.tervin/specs/` has no Specs, which is the ordinary case
        // and not a failure: most repositories do not have one.
        Err(_) => return Ok(Vec::new()),
    };

    let rows = board
        .specs()
        .map_err(|e| CommandError::new("board_unreadable", e))?;
    let by_slug: BTreeMap<String, Spec> = rows
        .into_iter()
        .map(|spec| (spec.slug.clone(), spec))
        .collect();

    let mut found: Vec<(String, PathBuf, Option<u64>)> = Vec::new();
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
        // `symlink_metadata`, so a link is seen as a link rather than as whatever it
        // points at. A cloned repository can point one anywhere on the disk.
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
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
        let oversized = (meta.len() > MAX_MEMBER_BYTES).then_some(meta.len());
        found.push((slug.to_string(), path, oversized));
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));

    let now = chrono::Utc::now();
    let mut out = Vec::with_capacity(found.len());
    for (slug, path, oversized) in found {
        let parsed = match oversized {
            Some(_) => block_engine::ParsedSpec::default(),
            None => block_engine::spec_file::parse(&path),
        };
        let spec = match by_slug.get(&slug) {
            Some(existing) => existing.clone(),
            None => {
                let adopted = adopt(&slug, &parsed, now);
                board
                    .save_spec(&adopted)
                    .map_err(|e| CommandError::new("board_unwritable", e))?;
                adopted
            }
        };
        let questions = questions_for(board, &spec, &parsed, now)?;
        out.push(summarise(
            &spec, &parsed, &path, &questions, oversized, truncated,
        ));
    }
    Ok(out)
}

/// The row a file with no review state is adopted under.
fn adopt(slug: &str, parsed: &block_engine::ParsedSpec, now: Timestamp) -> Spec {
    Spec {
        // `unwrap_or_default` rather than a named constructor, because `SpecId`'s
        // `Default` is `new`: a fresh prefixed uuid, not an empty string.
        id: parsed.frontmatter.id.clone().unwrap_or_default(),
        slug: slug.to_string(),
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
                // reason the Spec's row is minted in the listing: the alternative is a
                // question the surface can draw and no command can act on.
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

/// The row of the list, from the two halves and the file's own path.
fn summarise(
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    path: &Path,
    questions: &[SpecQuestionView],
    oversized: Option<u64>,
    listing_truncated: bool,
) -> SpecSummary {
    let problem = match oversized {
        Some(bytes) => Some(format!(
            "This file is {bytes} bytes, which is too large to read: the bound on \
             anything under .tervin/ is {MAX_MEMBER_BYTES} bytes per file."
        )),
        None => parsed
            .read_problem
            .clone()
            .or_else(|| parsed.frontmatter_problem.clone()),
    };
    SpecSummary {
        id: spec.id.clone(),
        slug: spec.slug.clone(),
        title: spec.title.clone(),
        status: spec.status,
        path: path.display().to_string(),
        repos: spec.repos.clone(),
        execution_mode: spec.execution_mode,
        skill_profile: spec.skill_profile.clone(),
        open_questions: questions.iter().filter(|q| q.resolution.is_none()).count(),
        criteria_total: parsed.criteria.len(),
        criteria_met: parsed.criteria.iter().filter(|c| c.met).count(),
        unparsed_lines: parsed.raw.len(),
        problem,
        listing_truncated,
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

/// One Spec in full.
pub fn read_spec(board: &Board, root: &Path, id: &SpecId) -> Result<SpecDetail> {
    let spec = row(board, id)?;
    let path = spec_file(root, &spec.slug)?;
    let parsed = block_engine::spec_file::parse(&path);
    let text = std::fs::read_to_string(&path).unwrap_or_default();
    let now = chrono::Utc::now();
    let questions = questions_for(board, &spec, &parsed, now)?;
    let task_count = board
        .tasks(&TaskFilter {
            spec_id: Some(spec.id.clone()),
            ..TaskFilter::default()
        })
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .len();

    let findings = findings_for(&spec, &parsed, &questions);
    Ok(SpecDetail {
        summary: summarise(&spec, &parsed, &path, &questions, None, false),
        text,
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
        read_problem: parsed.read_problem.clone(),
        frontmatter_problem: parsed.frontmatter_problem.clone(),
        findings,
        task_count,
    })
}

/// Write a Spec's file back, and send it for review again.
///
/// Atomic, for `plan_save`'s reason: a half-written Spec is worse than an unchanged
/// one, and this is a committed document somebody else may be reading. Unlike
/// `plan_save` it *creates*: a Spec listed from a file that has since been deleted is
/// restored by saving it, which is what the editor in front of the reader implies.
///
/// The status goes to `Clarifying` and not back to `Draft`. `SpecStatus`'s own doc
/// comment puts `spec_save` there, and the distinction is real: `Draft` is a Spec
/// nobody has asked anyone to look at, and an edited one has been asked about and now
/// has a change in it.
pub fn save_spec_text(board: &Board, root: &Path, id: &SpecId, text: &str) -> Result<SpecDetail> {
    let spec = row(board, id)?;
    let path = spec_file(root, &spec.slug)?;
    let Some(parent) = path.parent() else {
        return Err(CommandError::new(
            "no_such_path",
            format!("{} has no directory to write into.", path.display()),
        ));
    };
    std::fs::create_dir_all(parent)
        .map_err(|e| CommandError::new("write_failed", format!("{}: {e}", parent.display())))?;
    // A path that has become a directory, or a symlink to one, is refused rather than
    // followed: the same check the listing makes, applied where it would do damage.
    if let Ok(meta) = std::fs::symlink_metadata(&path) {
        if !meta.is_file() {
            return Err(CommandError::new(
                "not_a_file",
                format!("{} is not a regular file.", path.display()),
            ));
        }
    }

    // Beside it, so the rename cannot cross a filesystem and fall back to a copy.
    let temp = path.with_extension("tervin-tmp");
    std::fs::write(&temp, text.as_bytes())
        .map_err(|e| CommandError::new("write_failed", format!("{}: {e}", temp.display())))?;
    std::fs::rename(&temp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        CommandError::new("write_failed", format!("{}: {e}", path.display()))
    })?;

    let now = chrono::Utc::now();
    let parsed = block_engine::spec_file::parse(&path);
    // The header may have been edited too, so the row follows the file rather than
    // keeping what it was adopted with. The slug does not: renaming a Spec's file is
    // not something a text edit may do from inside the document.
    board
        .save_spec(&Spec {
            title: parsed
                .frontmatter
                .title
                .clone()
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| spec.slug.clone()),
            status: SpecStatus::Clarifying,
            repos: parsed.frontmatter.repos.clone(),
            execution_mode: parsed
                .frontmatter
                .execution_mode
                .unwrap_or(spec.execution_mode),
            skill_profile: parsed.frontmatter.skill_profile.clone(),
            updated_at: now,
            ..spec
        })
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    read_spec(board, root, id)
}

/// Approve a Spec, and promote every Task filed under it.
///
/// Two writes and they are deliberately in this order: the Spec's status first, then
/// the Tasks. Decision 25 makes the promotion a consequence of the approval, so a
/// process that died between them leaves a Spec that is approved and Tasks that are
/// not yet promoted, which the next approval fixes. The other order would leave Tasks
/// promoted under a Spec nobody approved.
pub fn approve_spec(board: &Board, root: &Path, id: &SpecId) -> Result<ApprovalResult> {
    let detail = read_spec(board, root, id)?;
    let blocking: Vec<&Finding> = detail
        .findings
        .iter()
        .filter(|finding| finding.blocks_approval)
        .collect();
    if !blocking.is_empty() {
        let refused = blocking
            .iter()
            .map(|finding| finding.message.as_str())
            .collect::<Vec<_>>()
            .join(" ");
        return Ok(ApprovalResult {
            approved: false,
            refused_because: Some(refused),
            promoted: 0,
            spec: detail,
        });
    }

    let now = chrono::Utc::now();
    board
        .set_spec_status(id, SpecStatus::Approved, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;

    let actor = MoveActor::SpecApproval {
        spec_id: id.clone(),
    };
    let mut promoted = 0usize;
    let backlog = board
        .tasks(&TaskFilter {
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
    // beside an approved Spec would sit in the inbox for ever asking a question
    // somebody has already answered.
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
    let spec = row(board, id)?;
    let now = chrono::Utc::now();
    board
        .resolve_question(question_id, trimmed, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    // Answering a question is a change to what the Spec says, so it goes back for
    // review exactly as an edit does. `SpecStatus`'s doc comment names both.
    board
        .set_spec_status(id, SpecStatus::Clarifying, now)
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    let _ = spec;
    read_spec(board, root, id)
}

/// What is missing from a Spec, and which of it stops an approval.
pub fn validate_spec(board: &Board, root: &Path, id: &SpecId) -> Result<Vec<Finding>> {
    Ok(read_spec(board, root, id)?.findings)
}

/// The findings for a Spec, from the file and the joined questions.
///
/// Nothing here is inferred from the board's own state: a Spec that is already
/// approved still reports the same list, because the list is about the document.
fn findings_for(
    spec: &Spec,
    parsed: &block_engine::ParsedSpec,
    questions: &[SpecQuestionView],
) -> Vec<Finding> {
    let mut out = Vec::new();

    if let Some(problem) = &parsed.read_problem {
        out.push(Finding {
            kind: "file".to_string(),
            message: format!("This Spec's file could not be read: {problem}"),
            // It blocks nothing, and that is deliberate: a Spec whose file is missing
            // is a Spec nobody can approve anyway, and a second sentence saying so
            // would be the refusal repeated.
            blocks_approval: true,
        });
        return out;
    }

    if let Some(problem) = &parsed.frontmatter_problem {
        out.push(Finding {
            kind: "frontmatter".to_string(),
            message: format!("The frontmatter did not parse: {problem}"),
            blocks_approval: true,
        });
    }

    match &parsed.frontmatter.id {
        None => out.push(Finding {
            kind: "frontmatter".to_string(),
            message: "The frontmatter names no id, so this Spec is held together by \
                      its file name alone and a rename would lose its review state."
                .to_string(),
            blocks_approval: false,
        }),
        Some(found) if *found != spec.id => out.push(Finding {
            kind: "identity".to_string(),
            message: format!(
                "The frontmatter names {found} and the board holds this file as {}. \
                 Tervin has changed neither.",
                spec.id
            ),
            blocks_approval: false,
        }),
        Some(_) => {}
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
            6,
            "the command scan found {commands:?}, which is not the six spec commands"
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
