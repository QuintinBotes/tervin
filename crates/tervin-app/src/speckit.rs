//! Spec-kit's features, read beside Tervin's own Specs (spec 001).
//!
//! `specs/NNN-*/` belongs to spec-kit and arrives with the clone. A
//! feature has no row on the board: what is listed is what is on disk when it is asked for.
//! A person may import a feature's `tasks.md`, which files a Task for each of its lines and
//! starts none of them. [`save_ticks`] is the one writer, and it ticks lines of that file.
//! The grammar is `block_engine::speckit`'s; this composes the paths and holds them, each
//! directory opened below the project by descriptor with no link followed, each file opened
//! in its directory the same way and bounded by `work::read_snapshot`. The feature's name is
//! the one part a window supplies, and `feature_key` admits no separator and no dot.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use block_engine::speckit::{
    feature_key, parse_spec, parse_tasks, SpeckitSpec, Story, TaskLine, TasksFile,
};
use block_engine::workspace_dir::MAX_MEMBERS;
use serde::Serialize;
use tervin_core::paths::CheckedDir;
use tervin_core::work::Requirement;
use tervin_work::{
    unticked, ExecutionMode, SpecId, SpecStatus, SpeckitImport, SpeckitLine, SpeckitTask,
    Store as Board, TaskStatus,
};

use crate::commands::{CommandError, Result};
use crate::work::{
    expected_project, key_prefix, project_key, read_snapshot, Finding, SpecCriterion, SpecDetail,
    SpecQuestionView, SpecSummary,
};

/// What a feature's id in a listing begins with. No board id does: those are minted.
pub const ID_PREFIX: &str = "speckit:";

/// What a spec-kit feature's directory holds, for the row it is drawn as.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Facts {
    /// The `Status` the file's own header gives, as written. Spec-kit's word and not a
    /// [`SpecStatus`]: nobody approved anything in Tervin.
    pub status: Option<String>,
    pub plan: bool,
    pub tasks: bool,
    pub checklists: bool,
}

/// A feature's `tasks.md` beside the Tasks imported from it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct TasksMd {
    /// How many Tasks the file describes.
    pub lines: usize,
    /// Lines that look like a Task's and could not be read, so no Task is made of them.
    pub unreadable: usize,
    /// How many of its lines the board holds a Task for.
    pub imported: usize,
    /// Where the file and the board say different things, a sentence each.
    pub differences: Vec<String>,
    /// How many lines [`save_ticks`] would tick.
    pub to_tick: usize,
}

/// What an import did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Imported {
    pub created: usize,
    /// Lines the board already held a Task for.
    pub already: usize,
    /// How many of those are no longer the line that was imported.
    pub changed: usize,
    /// Lines ticked in the file, which became no Task.
    pub done_in_file: usize,
    /// Lines that could not be read.
    pub not_imported: usize,
    /// Whether the board already held everything, so this filed nothing.
    pub replayed: bool,
}

/// The feature an id names, where it names one.
pub fn feature_of(id: &str) -> Option<String> {
    feature_key(id.strip_prefix(ID_PREFIX)?).map(|key| key.dir)
}

/// Every feature with a `spec.md`, in directory order.
///
/// A `specs/` that is missing, is a link or cannot be opened lists nothing: a repository may
/// keep anything under that name, and none of it is a reason to hide Tervin's own Specs.
pub fn list(root: &Path) -> Vec<SpecSummary> {
    let project = project_key(root);
    let specs = Path::new(&project).join("specs");
    let Ok(names) = CheckedDir::open(Path::new(&project), &specs).and_then(|dir| dir.names())
    else {
        return Vec::new();
    };
    let mut features: Vec<String> = names
        .iter()
        .filter_map(|name| feature_key(name.to_str()?))
        .map(|key| key.dir)
        .collect();
    features.sort();
    let truncated = features.len() > MAX_MEMBERS;
    features.truncate(MAX_MEMBERS);
    features
        .iter()
        .filter_map(|feature| Feature::open(&project, feature))
        .map(|feature| SpecSummary {
            listing_truncated: truncated,
            ..feature.summary()
        })
        .collect()
}

/// One feature in full, and what the board holds of it.
pub fn read(board: &Board, root: &Path, feature: &str) -> Result<SpecDetail> {
    let project = project_key(root);
    let feature = Feature::named(&project, feature)?;
    let held = feature.held(board)?;
    let (tasks_md, unread) = match feature.tasks_text() {
        Ok(text) => (Some(compare(&parse_tasks(&text), &held)), None),
        Err(_) if !feature.facts.tasks => (None, None),
        Err(problem) => (None, Some(problem.message)),
    };
    let mut findings = Vec::new();
    if feature.spec.template {
        findings.push(Finding {
            kind: "template".to_string(),
            message: "Template not filled in. Its title is still the one spec-kit writes."
                .to_string(),
            blocks_approval: false,
        });
    }
    // Spec 023 T014: the same two shapes Tervin's own grammar fills, an SC line being for the
    // FRs its text names; a fresh feature names none, so every FR reads `no criterion`.
    let requirement_rows: Vec<Requirement> = feature
        .spec
        .requirements
        .iter()
        .filter(|line| line.id.starts_with("FR-"))
        .map(|line| Requirement {
            id: Some(line.id.clone()),
            text: line.text.clone(),
        })
        .collect();
    let criteria: Vec<SpecCriterion> = feature
        .spec
        .criteria()
        .map(|line| SpecCriterion {
            id: Some(line.id.clone()),
            text: format!("{}: {}", line.id, line.text),
            met: false,
            test_name: None,
            req_refs: requirement_ids(&line.text),
        })
        .collect();
    let mut linked = Vec::new();
    for task in &held {
        let criteria = board
            .criteria(&task.task_id)
            .map_err(|e| CommandError::new("board_unreadable", e))?;
        linked.extend(
            criteria
                .into_iter()
                .filter(|criterion| criterion.spec_criterion.is_some())
                .map(|criterion| (task.key.clone(), criterion)),
        );
    }
    let trace = tervin_work::traceability::rows(&requirement_rows, &criteria, &linked, &[]);
    findings.extend(crate::work::traceability_findings(
        &requirement_rows,
        &criteria,
        &linked,
    ));
    Ok(SpecDetail {
        summary: feature.summary(),
        requirements: feature
            .spec
            .requirements
            .iter()
            .filter(|line| line.id.starts_with("FR-"))
            .map(|line| format!("{}: {}", line.id, line.text))
            .collect::<Vec<_>>()
            .join("\n"),
        // None of them is met: spec-kit's file has nowhere to say so and Tervin saw nothing.
        criteria,
        questions: feature
            .spec
            .questions
            .iter()
            .enumerate()
            .map(|(i, question)| SpecQuestionView {
                id: format!("marker-{i}"),
                text: question.text.clone(),
                resolution: question.resolution.clone(),
                resolved_at: None,
                source: tervin_work::DecisionSource::SpeckitMarker,
                decision: None,
            })
            .collect(),
        constraints: String::new(),
        decisions: String::new(),
        raw: Vec::new(),
        read_problem: feature.problem.clone().or(unread),
        frontmatter_problem: None,
        findings,
        task_count: held.len(),
        tasks_md,
        text: feature.text,
        requirement_rows,
        trace,
    })
}

/// Every `FR-<digits>` a line's text names, in order and once each.
fn requirement_ids(text: &str) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for (at, _) in text.match_indices("FR-") {
        // `NFR-001` names another kind of requirement, not FR-001.
        if text[..at]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        {
            continue;
        }
        let digits: String = text[at + 3..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        let id = format!("FR-{digits}");
        if !digits.is_empty() && !ids.contains(&id) {
            ids.push(id);
        }
    }
    ids
}

/// Make a Task of every line of a feature's `tasks.md` the board does not hold yet.
///
/// The file is read once and everything filed comes from that reading, in one transaction.
/// `expected` is the project the window was drawn for, as `task_create` takes it.
pub fn import(board: &Board, root: &Path, expected: &str, feature: &str) -> Result<Imported> {
    let project = expected_project(root, expected)?;
    let feature = Feature::named(&project, feature)?;
    let file = parse_tasks(&feature.tasks_text()?);
    let lines: Vec<SpeckitLine> = file
        .tasks
        .iter()
        .map(|task| feature.line(&file, task))
        .collect();
    let imported = board
        .import_speckit(&SpeckitImport {
            project_root: &project,
            feature: &feature.name,
            key_prefix: &key_prefix(&project),
            at: tervin_core::now(),
            lines: &lines,
        })
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    Ok(Imported {
        created: imported.created.len(),
        already: imported.already,
        changed: imported.changed,
        done_in_file: imported.done_in_file,
        not_imported: file.unreadable.len(),
        replayed: imported.created.is_empty() && imported.already > 0,
    })
}

/// The two variables a Thread launched on a feature's Task carries (FR-009), or none.
///
/// The directory is named absolutely, in the checkout the agent runs in, and only where it is
/// a directory there and no link on the way: spec-kit takes an absolute value as it is, so
/// whatever it resolves its own root to (a project below the repository's root, a profile's
/// `SPECIFY_INIT_DIR`) it is this directory, and `NO_PERSIST` keeps it from being written into
/// `.specify/feature.json`, which every Thread in that checkout would then share.
pub(crate) fn launch_env(
    board: &Board,
    task: &tervin_work::Task,
    cwd: &Path,
) -> Result<Vec<(String, String)>> {
    let feature = board
        .speckit_tasks(&task.project_root)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .find(|held| held.task_id == task.id)
        .and_then(|held| feature_key(&held.feature).map(|key| key.dir));
    let Some(feature) = feature else {
        return Ok(Vec::new());
    };
    let dir = cwd.join("specs").join(&feature);
    if CheckedDir::open(cwd, &dir).is_err() {
        return Ok(Vec::new());
    }
    Ok(vec![
        (
            "SPECIFY_FEATURE_DIRECTORY".to_string(),
            dir.display().to_string(),
        ),
        ("SPECIFY_FEATURE_NO_PERSIST".to_string(), "1".to_string()),
    ])
}

/// A Task the board holds of a feature, with what its issue is composed from.
pub(crate) struct IssueSource {
    pub task: SpeckitTask,
    /// Its line as the file has it now, or `None` where the file no longer holds the line that
    /// was imported: the issue would describe other work than the card.
    pub line: Option<TaskLine>,
    pub story: Option<Story>,
    /// Every T-id it waits on, by its own tail or by an earlier phase.
    pub depends_on: Vec<String>,
}

/// The feature's directory name as the directory spells it, and every Task the board holds of
/// it in the file's order.
pub(crate) fn issue_sources(
    board: &Board,
    root: &Path,
    feature: &str,
) -> Result<(String, Vec<IssueSource>)> {
    let project = project_key(root);
    let feature = Feature::named(&project, feature)?;
    let file = parse_tasks(&feature.tasks_text()?);
    let mut held = feature.held(board)?;
    let place = |t_id: &str| file.tasks.iter().position(|line| line.t_id == t_id);
    held.sort_by_key(|task| place(&task.t_id).unwrap_or(usize::MAX));
    let sources = held
        .into_iter()
        .map(|task| {
            let line = file
                .tasks
                .iter()
                .find(|line| line.t_id == task.t_id && unticked(&line.line) == unticked(&task.line))
                .cloned();
            IssueSource {
                story: line
                    .as_ref()
                    .and_then(|line| line.story)
                    .and_then(|n| feature.spec.story(n))
                    .cloned(),
                depends_on: file.dependencies(&task.t_id),
                line,
                task,
            }
        })
        .collect();
    Ok((feature.name, sources))
}

/// Where the file and the board differ, line by line. Nothing is merged: a person reads the
/// two and changes whichever is wrong.
fn compare(file: &TasksFile, held: &[SpeckitTask]) -> TasksMd {
    let mut differences = Vec::new();
    let mut imported = 0;
    for task in held {
        let named = format!("{} ({})", task.t_id, task.key);
        let Some(line) = file.tasks.iter().find(|line| line.t_id == task.t_id) else {
            differences.push(format!("{named} is no longer in tasks.md."));
            continue;
        };
        imported += 1;
        let done = task.status == TaskStatus::Done;
        if line.ticked != done {
            let tick = if line.ticked { "[x]" } else { "[ ]" };
            differences.push(format!(
                "{named}: tasks.md says {tick}, board says {}.",
                task.status.as_str().replace('_', " ")
            ));
        }
        if unticked(&line.line) != unticked(&task.line) {
            differences.push(format!(
                "{named}: its line changed since it was imported. It was: {}",
                task.line.trim()
            ));
        }
    }
    TasksMd {
        lines: file.tasks.len(),
        unreadable: file.unreadable.len(),
        imported,
        differences,
        to_tick: tickable(file, held).len(),
    }
}

/// Which lines a save would tick, by their place in the file: the line of a Task that is
/// done on the board, where it is still the line that was imported. One rewritten under the
/// same T-id is other work, and nothing here knows whether that is done.
fn tickable(file: &TasksFile, held: &[SpeckitTask]) -> Vec<usize> {
    file.tasks
        .iter()
        .filter(|line| {
            !line.ticked
                && held.iter().any(|task| {
                    task.t_id == line.t_id
                        && task.status == TaskStatus::Done
                        && task.line == line.line
                })
        })
        .map(|line| line.index)
        .collect()
}

/// Tick the lines of a feature's `tasks.md` whose Tasks are done on the board, and answer
/// how many. Every other byte is left as it was.
///
/// It runs on a person's press and at no other time. A file that changed while this worked
/// is refused and left alone, as any project file saved from a stale reading is.
pub fn save_ticks(board: &Board, root: &Path, expected: &str, feature: &str) -> Result<usize> {
    let project = expected_project(root, expected)?;
    let feature = Feature::named(&project, feature)?;
    let text = feature.tasks_text()?;
    let ticks = tickable(&parse_tasks(&text), &feature.held(board)?);
    if ticks.is_empty() {
        return Ok(0);
    }
    let ticked: String = text
        .split_inclusive('\n')
        .enumerate()
        .map(|(at, line)| match ticks.contains(&at) {
            true => line.replacen("- [ ]", "- [x]", 1),
            false => line.to_string(),
        })
        .collect();
    let permissions = feature
        .dir
        .open_file(OsStr::new("tasks.md"))
        .and_then(|file| file.metadata())
        .map_err(|e| CommandError::new("tasks_unreadable", e))?
        .permissions();
    crate::commands::replace_beside(
        &feature.path.with_file_name("tasks.md"),
        &ticked,
        Some(permissions),
        Some(text.as_bytes()),
        &|_, held| {
            crate::commands::is_directory_below(
                Path::new(&project),
                &["specs", &feature.name],
                held,
            )
        },
    )?;
    Ok(ticks.len())
}

/// One feature's directory and its `spec.md`, read once.
struct Feature {
    project: String,
    name: String,
    path: PathBuf,
    text: String,
    problem: Option<String>,
    spec: SpeckitSpec,
    facts: Facts,
    dir: CheckedDir,
    read_at: tervin_core::Timestamp,
}

impl Feature {
    fn named(project: &str, name: &str) -> Result<Self> {
        // The name as the directory spells it: on a volume that ignores case another spelling
        // opens the same feature, and would file every one of its Tasks a second time.
        let listed = CheckedDir::open(Path::new(project), &Path::new(project).join("specs"))
            .and_then(|dir| dir.names())
            .is_ok_and(|names| names.iter().any(|listed| listed == name));
        let feature = listed.then(|| Self::open(project, name)).flatten();
        feature.ok_or_else(|| {
            CommandError::new(
                "no_such_spec",
                format!("There is no specs/{name}/spec.md in this project."),
            )
        })
    }

    /// The Tasks the board holds of it.
    fn held(&self, board: &Board) -> Result<Vec<SpeckitTask>> {
        Ok(board
            .speckit_tasks(&self.project)
            .map_err(|e| CommandError::new("board_unreadable", e))?
            .into_iter()
            .filter(|task| task.feature == self.name)
            .collect())
    }

    /// What its `tasks.md` says.
    fn tasks_text(&self) -> Result<String> {
        if !self.facts.tasks {
            return Err(CommandError::new(
                "no_tasks",
                format!("specs/{} has no tasks.md.", self.name),
            ));
        }
        let read = read_snapshot(Some(&self.dir), &self.path.with_file_name("tasks.md"));
        read.text.ok_or_else(|| {
            let problem = read.problem.unwrap_or_default();
            CommandError::new("tasks_unreadable", format!("tasks.md: {problem}"))
        })
    }

    /// The Task one line becomes.
    ///
    /// The title carries the whole line, because a launch sends an agent the title and not
    /// the body.
    fn line(&self, file: &TasksFile, task: &TaskLine) -> SpeckitLine {
        let story = task
            .story
            .map_or(String::new(), |story| format!(" [US{story}]"));
        let number = self.name.split('-').next().unwrap_or_default();
        let opening = format!("[{number}] {}{story}", task.t_id);
        let mut body = vec![opening.clone(), task.line.trim().to_string()];
        if let Some(phase) = &task.phase {
            body.push(phase.clone());
        }
        if let Some(story) = task.story.and_then(|story| self.spec.story(story)) {
            body.push(format!("User Story {}: {}", story.number, story.title));
            if let Some(test) = &story.independent_test {
                body.push(format!("Independent Test: {test}"));
            }
        }
        SpeckitLine {
            t_id: task.t_id.clone(),
            title: format!("{opening} {}", task.description),
            body: body.join("\n\n"),
            line: task.line.clone(),
            ticked: task.ticked,
            depends_on: file.dependencies(&task.t_id),
        }
    }

    /// `None` where there is no such directory or it has no regular `spec.md`. A `spec.md`
    /// that is there and cannot be read is a row that says why.
    fn open(project: &str, name: &str) -> Option<Self> {
        let name = feature_key(name)?.dir;
        let base = Path::new(project);
        let at = base.join("specs").join(&name);
        let dir = CheckedDir::open(base, &at).ok()?;
        if !holds(&dir, "spec.md") {
            return None;
        }
        let path = at.join("spec.md");
        let read = read_snapshot(Some(&dir), &path);
        let text = read.text.unwrap_or_default();
        let spec = parse_spec(&text);
        Some(Self {
            facts: Facts {
                status: spec
                    .fields
                    .iter()
                    .find(|(field, _)| field == "Status")
                    .map(|(_, said)| said.clone()),
                plan: holds(&dir, "plan.md"),
                tasks: holds(&dir, "tasks.md"),
                checklists: CheckedDir::open(base, &at.join("checklists")).is_ok(),
            },
            project: project.to_string(),
            name,
            path,
            text,
            problem: read.problem,
            spec,
            dir,
            read_at: tervin_core::now(),
        })
    }

    fn summary(&self) -> SpecSummary {
        SpecSummary {
            id: SpecId::from_external(format!("{ID_PREFIX}{}", self.name)),
            project_root: self.project.clone(),
            slug: self.name.clone(),
            declared_id: None,
            title: self.spec.title.clone().unwrap_or_else(|| self.name.clone()),
            status: SpecStatus::Draft,
            path: self.path.display().to_string(),
            repos: Vec::new(),
            execution_mode: ExecutionMode::SingleAgent,
            skill_profile: None,
            open_questions: self
                .spec
                .questions
                .iter()
                .filter(|question| question.resolution.is_none())
                .count(),
            criteria_total: self.spec.criteria().count(),
            criteria_met: 0,
            unparsed_lines: 0,
            problem: self.problem.clone(),
            listing_truncated: false,
            hash: None,
            approved_hash: None,
            updated_at: self.read_at,
            approved_at: None,
            speckit: Some(self.facts.clone()),
        }
    }
}

/// Whether the directory holds a regular file of this name. A link is not one.
fn holds(dir: &CheckedDir, name: &str) -> bool {
    dir.open_file(OsStr::new(name))
        .and_then(|file| file.metadata())
        .is_ok_and(|meta| meta.is_file())
}
