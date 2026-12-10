//! Spec-kit's features, read beside Tervin's own Specs (spec 001).
//!
//! `specs/NNN-*/` belongs to spec-kit and arrives with the clone. Nothing here writes it, and
//! a feature has no row on the board: what is listed is what is on disk when it is asked for.
//! The grammar is `block_engine::speckit`'s; this composes the paths and holds them, each
//! directory opened below the project by descriptor with no link followed, each file opened
//! in its directory the same way and bounded by `work::read_snapshot`. The feature's name is
//! the one part a window supplies, and `feature_key` admits no separator and no dot.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use block_engine::speckit::{feature_key, parse_spec, SpeckitSpec};
use block_engine::workspace_dir::MAX_MEMBERS;
use serde::Serialize;
use tervin_core::paths::CheckedDir;
use tervin_work::{ExecutionMode, SpecId, SpecStatus};

use crate::commands::{CommandError, Result};
use crate::work::{
    project_key, read_snapshot, Finding, SpecCriterion, SpecDetail, SpecQuestionView, SpecSummary,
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

/// One feature in full.
pub fn read(root: &Path, feature: &str) -> Result<SpecDetail> {
    let feature = Feature::open(&project_key(root), feature).ok_or_else(|| {
        CommandError::new(
            "no_such_spec",
            format!("There is no specs/{feature}/spec.md in this project."),
        )
    })?;
    let mut findings = Vec::new();
    if feature.spec.template {
        findings.push(Finding {
            kind: "template".to_string(),
            message: "Template not filled in. Its title is still the one spec-kit writes."
                .to_string(),
            blocks_approval: false,
        });
    }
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
        criteria: feature
            .spec
            .criteria()
            .map(|line| SpecCriterion {
                text: format!("{}: {}", line.id, line.text),
                met: false,
                test_name: None,
            })
            .collect(),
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
            })
            .collect(),
        constraints: String::new(),
        decisions: String::new(),
        raw: Vec::new(),
        read_problem: feature.problem.clone(),
        frontmatter_problem: None,
        findings,
        task_count: 0,
        text: feature.text,
    })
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
    read_at: tervin_core::Timestamp,
}

impl Feature {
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
