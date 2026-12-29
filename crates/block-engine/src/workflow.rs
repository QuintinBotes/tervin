//! Workflows: a named sequence of commands, written down in the repository.
//!
//! [`crate::saved`] is the single-command case — one line with `{{holes}}` in it, kept
//! in the local database because it is yours. A workflow is the multi-step case, kept
//! in a file because it is the repository's: "how you cut a release here" is a fact
//! about the project, and it belongs in the pull request that changes it.
//!
//! ## Why this reads Warp's format rather than a Tervin one
//!
//! Warp publishes a workflow format and a corpus of several hundred files in it, and
//! `mcp.json` already set the precedent in this codebase: adopting a format someone
//! else defined costs a little parsing and saves every user a hand-translation. So a
//! file that Warp would accept is a file this accepts, field for field:
//!
//! ```yaml
//! name: Change URL of remote git repository
//! command: "git remote set-url origin {{url}}"
//! tags: [git]
//! description: Sets the URL for a remote git repository to a new URL
//! arguments:
//!   - name: url
//!     description: The new URL the remote repository should point to
//!     default_value: ~
//! ```
//!
//! Tervin's own addition is `steps:` in place of `command:`, because the thing Warp's
//! format cannot say is "these are three separate commands, and the second one must
//! not run if the first fails". Each step becomes its own Block.
//!
//! ## What is deliberately not done to a command
//!
//! A Warp `command:` is frequently several lines — `delete_local_and_remote_git_branch`
//! in Warp's own corpus is `"git push -d …\ngit branch -d …"`. Those newlines are *not*
//! split into steps. A line continuation, a heredoc, or the body of a `for` loop all
//! contain newlines that mean nothing of the sort, and a splitter that got it wrong
//! would produce two commands neither of which is what was written. A multi-line
//! `command:` is one step whose command has newlines in it, which is exactly what the
//! file says.
//!
//! ## Holes are [`crate::saved`]'s holes
//!
//! Warp's `{{arg}}` and a saved command's `{{name}}` are the same syntax, so this
//! module calls [`crate::saved::parameters`] and [`crate::saved::render`] rather than
//! reimplementing them. Two implementations of hole-finding would eventually disagree
//! about `${HOME}` and `awk '{print $1}'`, and the disagreement would ship as a
//! corrupted command.
//!
//! Nothing here runs anything. See [`crate::workspace_dir`] for why that is structural.

use crate::saved::{self, MAX_TEMPLATE};
use serde::{Deserialize, Serialize};

/// Most steps a workflow may declare.
///
/// A workflow is watched while it runs and stops at the first failure, so its length is
/// bounded by what a person will sit through. Past a few dozen commands it is a script,
/// and a script is better off being one step that runs the script. The cap exists so a
/// generated file cannot turn one confirmation into an unbounded queue of Blocks.
pub const MAX_STEPS: usize = 64;

/// Longest a workflow's name or a step's name may be.
///
/// These are list rows, not prose. 200 characters is longer than any name in Warp's
/// published corpus and short enough that a name cannot be used to push the rest of a
/// listing off the screen.
pub const MAX_NAME: usize = 200;

/// Which of the two forms a file is written in.
///
/// Kept rather than collapsed once the steps are built, because a surface that showed
/// both as "1 step" would be making a claim about a Warp file that its author never
/// made. Warp's `command:` is a single command whatever it is made of — one Block, no
/// halting behaviour to describe — and `steps:` is a sequence that stops at the first
/// failure. Those are different things to offer someone, so the file says which it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Format {
    /// Warp's own format, read field for field. One `command:`, so one step.
    Warp,
    /// Tervin's addition: `steps:`, the sequence Warp's format cannot express.
    Steps,
}

/// A named sequence of commands, as read from a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Workflow {
    /// What it is called in a listing. Required: a file whose workflow has no name
    /// cannot be offered to anyone.
    pub name: String,
    /// Which of the two forms the file was written in.
    pub format: Format,
    /// One line on what it does.
    pub description: Option<String>,
    /// Warp's categories, kept because they are how its corpus is organised.
    pub tags: Vec<String>,
    /// The commands, in order. Never empty — a workflow that runs nothing is rejected
    /// at parse time rather than offered as a button that does nothing.
    pub steps: Vec<Step>,
    /// The holes to fill, in the order they first appear in the commands.
    pub parameters: Vec<WorkflowParameter>,
    /// Names declared under `arguments:` that no command mentions.
    ///
    /// Kept rather than dropped: an argument with a carefully written default that the
    /// command never interpolates is a typo the author cannot see any other way, and
    /// silently ignoring it is how they spend an afternoon on it.
    pub unused_arguments: Vec<String>,
    /// Where the workflow came from, when the file says. Warp's corpus cites its
    /// sources; shown, never fetched.
    pub source_url: Option<String>,
    pub author: Option<String>,
    pub author_url: Option<String>,
    /// Shells the author says this is valid for. Empty means "any", which is what
    /// Warp's format means by an empty list.
    pub shells: Vec<String>,
    /// Top-level keys in the file that this version does not act on.
    ///
    /// Reported instead of discarded. Warp can add a field tomorrow, and the honest
    /// response is "there is something here Tervin ignores" rather than either
    /// pretending the file was fully understood or refusing to read it at all.
    pub unrecognised: Vec<String>,
}

impl Workflow {
    /// Each argument whose choices come from a command, with that command.
    pub fn choice_commands(&self) -> impl Iterator<Item = (&str, &str)> {
        self.parameters
            .iter()
            .filter_map(|p| Some((p.name.as_str(), p.choices_command.as_deref()?)))
    }
}

/// One command in a workflow.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Step {
    /// A title for the step, when the author gave one. Optional because a two-step
    /// workflow of obvious commands does not need two titles restating them.
    pub name: Option<String>,
    /// The command, holes included. Not shell-quoted, not split, not normalised.
    pub command: String,
}

/// One hole in a workflow, with whatever the file said about it.
///
/// Separate from [`crate::saved::Parameter`] because Warp's format carries a
/// description per argument and a saved command does not. The *name and default* still
/// come from [`crate::saved::parameters`]; this type only adds the field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkflowParameter {
    pub name: String,
    /// Prefilled when present, so the common case is one keystroke.
    pub default: Option<String>,
    /// What the author says this is for, shown beside the field.
    pub description: Option<String>,
    /// Values the author offers. An offer and not a limit: the field still takes any text.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<String>,
    /// A command whose lines are the choices. Only read here; `tervin-app`'s
    /// `argument_choices.rs` runs it, after a press that shows it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choices_command: Option<String>,
}

/// Most choices an argument may offer, and most lines taken from a command. A longer list is
/// not one a person reads, and the field beside it takes the value typed.
pub const MAX_CHOICES: usize = 500;

/// Longest one choice may be, in bytes. A path fits; a line of a log does not need to.
pub const MAX_CHOICE: usize = 1024;

/// `text` as a value a list may offer, or `None` where it is not one line a person can see whole:
/// it goes into a command line as written, so a second line would be a second command. Only spaces
/// are taken off its ends: anything else there is a character nobody was shown.
pub fn choice(text: &str) -> Option<&str> {
    let text = text.trim_matches(' ');
    (!text.is_empty() && text.len() <= MAX_CHOICE && crate::extension::plain(text)).then_some(text)
}

/// Why a file is not a workflow.
///
/// Every variant says what to do about it, because these are read by whoever wrote the
/// file and "invalid workflow" tells them nothing.
#[derive(Debug, thiserror::Error)]
pub enum WorkflowError {
    #[error("not valid YAML: {0}")]
    Yaml(#[from] serde_norway::Error),
    #[error("a workflow needs a name; add `name: …` at the top")]
    NoName,
    #[error("a name longer than {MAX_NAME} characters; shorten it or move the detail into `description`")]
    NameTooLong,
    #[error("no commands; a workflow needs `command: …` or a `steps:` list")]
    NoCommands,
    #[error("both `command:` and `steps:`; use one. `command:` is Warp's single-command form and `steps:` is the sequence form")]
    BothCommandAndSteps,
    #[error("{0} steps, more than the {MAX_STEPS} a workflow may have; run a script from one step instead")]
    TooManySteps(usize),
    #[error("step {0} has an empty command")]
    EmptyStep(usize),
    #[error("the argument `{name}` {why}")]
    BadArgument { name: String, why: String },
    #[error("step {step} is {len} bytes, more than the {MAX_TEMPLATE} a command may be")]
    StepTooLong { step: usize, len: usize },
}

/// Read a workflow from YAML.
///
/// The error carries the parser's own message, line and column included, because the
/// reader of it is the person who wrote the file.
pub fn parse(yaml: &str) -> Result<Workflow, WorkflowError> {
    let raw: RawWorkflow = serde_norway::from_str(yaml)?;

    // A second pass for the top-level key names alone, so a field this version does not
    // know about can be reported rather than silently dropped. `IgnoredAny` means the
    // values are never built, so this costs a scan and no allocation per value.
    let keys: std::collections::BTreeMap<String, serde::de::IgnoredAny> =
        serde_norway::from_str(yaml).unwrap_or_default();
    let unrecognised: Vec<String> = keys
        .into_keys()
        .filter(|k| !RECOGNISED_KEYS.contains(&k.as_str()))
        .collect();

    let name = raw.name.unwrap_or_default().trim().to_string();
    if name.is_empty() {
        return Err(WorkflowError::NoName);
    }
    if name.chars().count() > MAX_NAME {
        return Err(WorkflowError::NameTooLong);
    }

    let (format, steps) = match (raw.command, raw.steps) {
        (Some(_), Some(_)) => return Err(WorkflowError::BothCommandAndSteps),
        // Warp's single-command form. One step, newlines and all — see the module note
        // on why this is not split.
        (Some(command), None) => (
            Format::Warp,
            vec![Step {
                name: None,
                command: command.trim().to_string(),
            }],
        ),
        (None, Some(list)) => (
            Format::Steps,
            list.into_iter().map(RawStep::into_step).collect(),
        ),
        (None, None) => return Err(WorkflowError::NoCommands),
    };
    // A bare CR is a Return to a shell, so a step carrying one is several lines whether
    // or not it was written as `\n`; read it as one, as `notebook::parse` does.
    let steps: Vec<Step> = steps
        .into_iter()
        .map(|step| Step {
            command: step.command.replace("\r\n", "\n").replace('\r', "\n"),
            ..step
        })
        .collect();

    if steps.is_empty() {
        return Err(WorkflowError::NoCommands);
    }
    if steps.len() > MAX_STEPS {
        return Err(WorkflowError::TooManySteps(steps.len()));
    }
    for (i, step) in steps.iter().enumerate() {
        // Numbered from one, because that is how the failure will be described.
        let ordinal = i + 1;
        if step.command.trim().is_empty() {
            return Err(WorkflowError::EmptyStep(ordinal));
        }
        if step.command.len() > MAX_TEMPLATE {
            return Err(WorkflowError::StepTooLong {
                step: ordinal,
                len: step.command.len(),
            });
        }
        if step
            .name
            .as_ref()
            .is_some_and(|n| n.chars().count() > MAX_NAME)
        {
            return Err(WorkflowError::NameTooLong);
        }
    }

    let declared = raw.arguments.unwrap_or_default();
    let commands: Vec<&str> = steps.iter().map(|s| s.command.as_str()).collect();
    let (parameters, unused_arguments) = merge_parameters(&commands, &declared)?;

    Ok(Workflow {
        name,
        format,
        description: raw.description.and_then(non_empty),
        tags: raw.tags.unwrap_or_default(),
        steps,
        parameters,
        unused_arguments,
        source_url: raw.source_url.and_then(non_empty),
        author: raw.author.and_then(non_empty),
        author_url: raw.author_url.and_then(non_empty),
        shells: raw.shells.unwrap_or_default(),
        unrecognised,
    })
}

/// One step with its holes filled, exactly as it would be submitted.
///
/// The unit a run is agreed to in: a workflow is offered by listing these, and the
/// sequence that runs afterwards submits `command` and nothing assembled from parts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FilledStep {
    /// The step's title, where the file gave one.
    pub name: Option<String>,
    /// What would be typed at a prompt. Not shell-quoted, for [`crate::saved::render`]'s
    /// reason: the line is read before it runs, and quoting would mangle a value meant
    /// to be several arguments.
    pub command: String,
    /// Holes still standing in this line, in the order they appear.
    ///
    /// Read back off the rendered line rather than worked out from the values, so this
    /// cannot disagree with what was rendered: a hole is unfilled exactly when it is
    /// still there. An unfilled hole is deliberately left visible — see
    /// [`crate::saved::render`] — and naming it here is what lets a surface say so
    /// instead of leaving someone to notice `{{version}}` in a command they are about
    /// to run.
    pub unfilled: Vec<String>,
}

/// `values` with the declared defaults under them, as [`crate::saved::render`] takes them.
pub fn with_defaults(
    parameters: &[WorkflowParameter],
    values: &[(String, String)],
) -> Vec<(String, String)> {
    // A blank field means "not filled in", not "the empty string" — the same reading
    // `saved::render` takes — so a blank must fall through to the declared default
    // rather than shadowing it.
    let mut effective: Vec<(String, String)> = values
        .iter()
        .filter(|(_, value)| !value.is_empty())
        .cloned()
        .collect();
    for p in parameters {
        let Some(default) = &p.default else { continue };
        if !effective.iter().any(|(name, _)| name == &p.name) {
            effective.push((p.name.clone(), default.clone()));
        }
    }
    effective
}

/// Fill every step of a workflow, one line per step.
///
/// Defaults declared under `arguments:` are folded into the values first, because
/// [`crate::saved::render`] only knows about the inline `{{name:default}}` form and a
/// Warp file puts its defaults somewhere else entirely.
pub fn fill(workflow: &Workflow, values: &[(String, String)]) -> Vec<FilledStep> {
    let effective = with_defaults(&workflow.parameters, values);
    workflow
        .steps
        .iter()
        .map(|s| {
            let command = saved::render(&s.command, &effective);
            let unfilled = saved::parameters(&command)
                .into_iter()
                .map(|p| p.name)
                .collect();
            FilledStep {
                name: s.name.clone(),
                command,
                unfilled,
            }
        })
        .collect()
}

/// Every step's command line, filled. [`fill`] with the reporting dropped.
pub fn render(workflow: &Workflow, values: &[(String, String)]) -> Vec<String> {
    fill(workflow, values)
        .into_iter()
        .map(|s| s.command)
        .collect()
}

/// The holes the commands actually contain, described by what `arguments:` declared.
///
/// The commands are the authority on which parameters exist: a hole is somewhere a
/// value goes, and a declaration with nowhere to go cannot be filled in. Declarations
/// supply the description and the default for the holes that do exist, and the ones
/// left over come back as the second half of the pair.
///
/// `texts` are a workflow's commands, or the one text of a saved prompt.
pub fn merge_parameters(
    texts: &[&str],
    declared: &[Argument],
) -> Result<(Vec<WorkflowParameter>, Vec<String>), WorkflowError> {
    let mut out: Vec<WorkflowParameter> = Vec::new();
    for text in texts {
        for p in saved::parameters(text) {
            match out.iter_mut().find(|existing| existing.name == p.name) {
                // The same name in two steps is one parameter filled once, for the
                // reason `saved::parameters` gives about one template.
                Some(existing) => {
                    if existing.default.is_none() {
                        existing.default = p.default;
                    }
                }
                None => out.push(WorkflowParameter {
                    name: p.name,
                    default: p.default,
                    description: None,
                    choices: Vec::new(),
                    choices_command: None,
                }),
            }
        }
    }

    let mut unused = Vec::new();
    for arg in declared {
        let Some(name) = arg.name.as_deref().map(str::trim).filter(|n| !n.is_empty()) else {
            continue;
        };
        let (choices, choices_command) = arg.offers(name)?;
        match out.iter_mut().find(|p| p.name == name) {
            Some(p) => {
                p.choices = choices;
                p.choices_command = choices_command;
                // An explicit declaration beats an inline `{{name:default}}`: the
                // author wrote the `arguments:` block on purpose and second, and one of
                // the two has to win where they disagree.
                if let Some(default) = arg.default_value.as_ref().and_then(Scalar::as_text) {
                    p.default = Some(default);
                }
                p.description = arg.description.clone().and_then(non_empty);
            }
            None => unused.push(name.to_string()),
        }
    }
    Ok((out, unused))
}

/// Top-level keys this version reads. Anything else is reported as unrecognised.
const RECOGNISED_KEYS: &[&str] = &[
    "name",
    "command",
    "steps",
    "description",
    "tags",
    "arguments",
    "source_url",
    "author",
    "author_url",
    "shells",
];

fn non_empty(s: String) -> Option<String> {
    let t = s.trim();
    (!t.is_empty()).then(|| t.to_string())
}

/// The file as written, before any of it is checked.
///
/// Every field is optional so that a missing one produces this module's own error —
/// which says what to add — rather than serde's "missing field `name`".
#[derive(Debug, Deserialize)]
struct RawWorkflow {
    name: Option<String>,
    command: Option<String>,
    steps: Option<Vec<RawStep>>,
    description: Option<String>,
    tags: Option<Vec<String>>,
    arguments: Option<Vec<Argument>>,
    source_url: Option<String>,
    author: Option<String>,
    author_url: Option<String>,
    shells: Option<Vec<String>>,
}

/// A step written either as a bare command line or as a titled mapping.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum RawStep {
    /// `- cargo test --workspace`, for the case where the command is its own title.
    Bare(String),
    Titled {
        name: Option<String>,
        command: String,
    },
}

impl RawStep {
    fn into_step(self) -> Step {
        match self {
            Self::Bare(command) => Step {
                name: None,
                command: command.trim().to_string(),
            },
            Self::Titled { name, command } => Step {
                name: name.and_then(non_empty),
                command: command.trim().to_string(),
            },
        }
    }
}

/// One entry under `arguments:`, as written. Also how a saved prompt keeps its own.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Argument {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value: Option<Scalar>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choices: Option<Vec<Scalar>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choices_command: Option<String>,
}

impl Argument {
    /// The fixed list and the command, checked: at most one of them, and nothing in either that
    /// a person reading it would not see.
    fn offers(&self, name: &str) -> Result<(Vec<String>, Option<String>), WorkflowError> {
        let bad = |why: String| WorkflowError::BadArgument {
            name: name.to_string(),
            why,
        };
        let choices = self.choices.as_deref().unwrap_or_default();
        let command = self
            .choices_command
            .as_deref()
            .map(str::trim)
            .filter(|c| !c.is_empty());
        if !choices.is_empty() && command.is_some() {
            return Err(bad(
                "has both `choices` and `choices_command`; use one".into()
            ));
        }
        if choices.len() > MAX_CHOICES {
            return Err(bad(format!(
                "offers {} choices, more than the {MAX_CHOICES} a list may have",
                choices.len()
            )));
        }
        let choices = choices
            .iter()
            .enumerate()
            .map(|(i, value)| {
                match value {
                    Scalar::Text(s) => choice(s).map(str::to_string),
                    other => other.as_text(),
                }
                .ok_or_else(|| {
                    bad(format!(
                        "has a choice that cannot be offered, number {}: it is empty, longer \
                             than {MAX_CHOICE} bytes, or has a line break, a control or a \
                             direction character in it",
                        i + 1
                    ))
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        if let Some(command) = command {
            if command.len() > MAX_TEMPLATE || !crate::extension::plain(command) {
                return Err(bad(format!(
                    "has a `choices_command` that is not one line of at most {MAX_TEMPLATE} \
                     bytes with no control or direction character in it"
                )));
            }
            // Filled in, it would be another command than the one the project was enabled with.
            if !saved::parameters(command).is_empty() {
                return Err(bad(
                    "has a `choices_command` with a `{{hole}}` in it, which nothing fills in"
                        .into(),
                ));
            }
        }
        Ok((choices, command.map(str::to_string)))
    }
}

/// Any YAML scalar, read as the text it will be substituted as.
///
/// Not a `String`, because Warp's own corpus is not that tidy:
/// `clone_all_repos_in_org.yaml` has `default_value: 1` beside `default_value: facebook`
/// and `change_url_of_remote_git_repository.yaml` has `default_value: ~`. A strict
/// `Option<String>` rejects the first outright, so a reader that claimed to accept
/// Warp's format would fail on files Warp itself publishes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Scalar {
    Text(String),
    Int(i64),
    Float(f64),
    Bool(bool),
}

impl Scalar {
    /// The scalar as a command-line value, or `None` when it carries nothing.
    ///
    /// Trimmed, matching `saved`'s treatment of an inline default — Warp's corpus has
    /// `default_value: facebook ` with a trailing space, and a trailing space in an
    /// argument is a formatting artefact rather than something anyone meant.
    fn as_text(&self) -> Option<String> {
        let text = match self {
            Self::Text(s) => s.trim().to_string(),
            Self::Int(i) => i.to_string(),
            Self::Float(f) => f.to_string(),
            Self::Bool(b) => b.to_string(),
        };
        (!text.is_empty()).then_some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// From `warpdotdev/workflows`, `specs/git/clone_all_repos_in_org.yaml`.
    ///
    /// Kept as it is published rather than tidied, because the untidy parts are the
    /// test: a comment between every field, a `|-` block scalar, an integer default
    /// beside string ones, and an argument with no default at all. Only the trailing
    /// whitespace the original carries is gone, since nothing would keep it alive in a
    /// source file — `a_trailing_space_on_a_default_is_not_part_of_the_value` covers
    /// that case where it can survive.
    const WARP_CLONE_ALL_REPOS: &str = r#"---
# The name of the workflow.
name: Clone all repos in a GitHub Organization
# The corresponding command for the workflow. Any arguments should be surrounded with two curly braces. E.g `command {{arg}}`.
command: |-
    curl -s -H "Authorization: token {{auth_token}}" "https://api.github.com/orgs/{{org}}/repos?page={{page}}&per_page=100" | jq -r ".[].clone_url" | xargs -L1 git clone
# Any tags that the workflow should be categorized with.
tags:
  - git
  - github
# A description of the workflow.
description: Uses the GitHub API to retrieve a list of repos (up to 100 per page) and clones them.
# List of arguments within the command.
arguments:
    # Name of the argument within the command. This must exactly match the name of the argument
    # within the command (without the curly braces).
  - name: auth_token
    # The description of the argument.
    description: A personal Authorization Token created on GitHub (may need to enable SAML after token is created) https://github.com/settings/tokens
  - name: org
    description: The organization name (ex. facebook)
    # The default value for the argument.
    default_value: facebook
  - name: page
    description: Page number
    default_value: 1
# The source URL for where the workflow was generated from, if any.
source_url: "https://medium.com/rigor-guild/clone-all-github-repositories-in-an-organization-36ab87b94d7c"
# The author of the workflow.
author: Carlos Buenosvinos
# The URL of original author of the Workflow. For example, if this workflow was generated from StackOverflow, the `author_url` would be the StackOverflow author's profile page.
author_url: "https://medium.com/@carlosbuenosvinos"
# The valid shells where this workflow should be active. If valid for all shells, this can be left empty.
# See FORMAT.md for the full list of accepted values.
shells: []"#;

    /// Verbatim from `warpdotdev/workflows`,
    /// `specs/git/delete_local_and_remote_git_branch.yaml`. The one whose `command:`
    /// is two shell lines in a single quoted scalar.
    const WARP_DELETE_BRANCH: &str = r#"---
name: Delete local and remote git branch
command: "git push -d {{remote_name}} {{branch_name}}\ngit branch -d {{branch_name}}"
tags:
  - git
description: "Deletes a branch both locally and remotely. The first command deletes the remote branch, whereas the second command deletes the command locally."
arguments:
  - name: remote_name
    description: The name of the remote where the branch lives
    default_value: ~
  - name: branch_name
    description: The name of the branch to delete
    default_value: ~
source_url: "https://stackoverflow.com/questions/2003505/how-do-i-delete-a-git-branch-locally-and-remotely"
author: Matthew Rankin
author_url: "https://stackoverflow.com/users/95592/matthew-rankin"
shells: []
"#;

    fn ok(yaml: &str) -> Workflow {
        match parse(yaml) {
            Ok(w) => w,
            Err(e) => panic!("expected a workflow, got: {e}"),
        }
    }

    #[test]
    fn a_workflow_published_by_warp_loads_unchanged() {
        let w = ok(WARP_CLONE_ALL_REPOS);
        assert_eq!(w.name, "Clone all repos in a GitHub Organization");
        assert_eq!(w.tags, vec!["git".to_string(), "github".to_string()]);
        assert_eq!(w.format, Format::Warp);
        assert_eq!(w.steps.len(), 1);
        assert_eq!(w.author.as_deref(), Some("Carlos Buenosvinos"));
        assert!(w.shells.is_empty());
        // The block scalar arrived as the one long pipeline it is, holes intact.
        assert!(w.steps[0]
            .command
            .starts_with("curl -s -H \"Authorization: token {{auth_token}}\""));
        assert!(w.steps[0].command.ends_with("xargs -L1 git clone"));
        // `author_url` is a key this version does not act on, but it is a key Warp
        // defines, so it must not be reported as something Tervin failed to understand.
        assert!(
            w.unrecognised.is_empty(),
            "unexpectedly unrecognised: {:?}",
            w.unrecognised
        );
    }

    #[test]
    fn an_integer_default_in_warps_corpus_is_read_as_text() {
        // `default_value: 1`. A `String` field would have rejected the whole file.
        let w = ok(WARP_CLONE_ALL_REPOS);
        let page = w
            .parameters
            .iter()
            .find(|p| p.name == "page")
            .expect("page is a hole in the command");
        assert_eq!(page.default.as_deref(), Some("1"));
        let org = w
            .parameters
            .iter()
            .find(|p| p.name == "org")
            .expect("org is a hole in the command");
        assert_eq!(org.default.as_deref(), Some("facebook"));
    }

    #[test]
    fn a_trailing_space_on_a_default_is_not_part_of_the_value() {
        // Warp's corpus really does contain `default_value: facebook ` with the space.
        // `git clone facebook ` is harmless; `ssh user@host ` in a step that pipes into
        // something is not, and either way it is not what the author typed on purpose.
        let w = ok("name: Clone\ncommand: git clone {{org}}\narguments:\n  - name: org\n    default_value: facebook \n");
        assert_eq!(w.parameters[0].default.as_deref(), Some("facebook"));
        assert_eq!(render(&w, &[]), vec!["git clone facebook".to_string()]);
    }

    #[test]
    fn a_null_default_is_a_parameter_with_nothing_prefilled() {
        // `default_value: ~` is how Warp writes "no default". It must not become the
        // string "~", which would be substituted into the command line as a home
        // directory shorthand.
        let w = ok(WARP_DELETE_BRANCH);
        for p in &w.parameters {
            assert_eq!(p.default, None, "{} should have no default", p.name);
        }
        assert_eq!(
            render(&w, &[]),
            vec![
                "git push -d {{remote_name}} {{branch_name}}\ngit branch -d {{branch_name}}"
                    .to_string()
            ],
            "an unfilled hole stays visible rather than rendering blank"
        );
    }

    #[test]
    fn an_argument_offers_its_list_and_still_has_its_default() {
        let w = ok("name: Deploy\ncommand: deploy {{env}} {{n}}\narguments:\n  - name: env\n    default_value: staging\n    choices: [staging, production]\n  - name: n\n    choices: [1, 2]\n");
        assert_eq!(w.parameters[0].choices, ["staging", "production"]);
        assert_eq!(w.parameters[0].default.as_deref(), Some("staging"));
        assert_eq!(w.parameters[1].choices, ["1", "2"]);
        // An offer and not a limit.
        let typed = [("env".to_string(), "qa".to_string())];
        assert_eq!(render(&w, &typed), ["deploy qa {{n}}"]);
    }

    #[test]
    fn a_choice_that_hides_a_second_line_or_reorders_itself_is_refused_by_the_file() {
        for choice in [
            r"a\nrm -rf build",
            r"a\rb",
            r"\u202Eab",
            r"\u2028",
            r"\u001b[2J",
            "",
        ] {
            let file = format!(
                "name: x\ncommand: echo {{{{a}}}}\narguments:\n  - name: a\n    choices: [ok, \"{choice}\"]\n"
            );
            let why = parse(&file).unwrap_err().to_string();
            assert!(
                why.contains("`a`") && why.contains("number 2"),
                "{choice}: {why}"
            );
        }
    }

    #[test]
    fn a_command_for_the_choices_is_read_and_one_nobody_could_have_agreed_to_is_refused() {
        let with = |more: &str| {
            parse(&format!(
                "name: x\ncommand: git switch {{{{b}}}}\narguments:\n  - name: b\n{more}"
            ))
        };
        let w = with("    choices_command: git branch\n").unwrap();
        assert_eq!(
            w.parameters[0].choices_command.as_deref(),
            Some("git branch")
        );
        for (more, says) in [
            ("    choices_command: ls\n    choices: [a]\n", "use one"),
            ("    choices_command: \"ls\\nrm x\"\n", "one line"),
            ("    choices_command: ls {{dir}}\n", "hole"),
        ] {
            let why = with(more).unwrap_err().to_string();
            assert!(why.contains(says), "{more}: {why}");
        }
    }

    #[test]
    fn a_multi_line_warp_command_stays_one_step() {
        // Splitting on newlines would look right for this file and destroy a heredoc,
        // a `for` loop body, or a backslash continuation in the next one.
        let w = ok(WARP_DELETE_BRANCH);
        assert_eq!(w.steps.len(), 1);
        assert!(w.steps[0].command.contains('\n'));
    }

    #[test]
    fn a_carriage_return_in_a_step_is_read_as_the_line_break_it_acts_as() {
        // A bare CR is a Return to every shell, so a step carrying one is two commands;
        // as `\n` it is counted as two and framed as one, the way notebook.rs reads it.
        let w = ok("name: Tidy\nsteps:\n  - command: \"echo ok\\rrm -rf build\"\n  - command: \"make\\r\\ntest\"\n");
        assert_eq!(w.steps[0].command, "echo ok\nrm -rf build");
        assert_eq!(w.steps[1].command, "make\ntest");
    }

    #[test]
    fn a_parameter_appearing_in_two_steps_is_filled_once() {
        let w = ok(
            "name: Rebuild\nsteps:\n  - command: cargo build --target {{target}}\n  - command: cargo test --target {{target}}\n",
        );
        assert_eq!(w.parameters.len(), 1);
        assert_eq!(
            render(
                &w,
                &[("target".to_string(), "aarch64-apple-darwin".to_string())]
            ),
            vec![
                "cargo build --target aarch64-apple-darwin".to_string(),
                "cargo test --target aarch64-apple-darwin".to_string(),
            ]
        );
    }

    #[test]
    fn steps_run_in_the_order_they_are_written() {
        let w = ok(
            "name: Ship\nsteps:\n  - name: Test\n    command: cargo test --workspace\n  - name: Build\n    command: cargo build --release\n  - cargo fmt --check\n",
        );
        assert_eq!(w.steps.len(), 3);
        assert_eq!(w.steps[0].name.as_deref(), Some("Test"));
        assert_eq!(w.steps[1].command, "cargo build --release");
        // The bare form: a command that is its own title.
        assert_eq!(w.steps[2].name, None);
        assert_eq!(w.steps[2].command, "cargo fmt --check");
    }

    #[test]
    fn a_warp_command_and_a_steps_list_are_not_reported_as_the_same_shape() {
        // Both produce steps, and a listing that showed both as "1 step" would be
        // describing a Warp file in words its author never used: `command:` is one
        // command however many lines it spans, and there is no failing step for it to
        // halt on. The distinction survives parsing so a surface can say which it has.
        assert_eq!(ok(WARP_DELETE_BRANCH).format, Format::Warp);

        let sequence = ok(
            "name: Ship\nsteps:\n  - cargo fmt --check\n  - cargo test --workspace\n  - cargo build --release\n",
        );
        assert_eq!(sequence.format, Format::Steps);
        assert_eq!(sequence.steps.len(), 3);
        // A one-step `steps:` file is still a sequence: the author wrote the form that
        // halts, and answering "that is a Warp file" would be Tervin correcting them.
        assert_eq!(
            ok("name: One\nsteps:\n  - cargo test\n").format,
            Format::Steps
        );
    }

    #[test]
    fn every_step_comes_back_as_the_line_that_would_be_typed() {
        // The list a run is agreed to. Nothing is assembled from parts afterwards: what
        // is shown here is the string that goes to the prompt.
        let w = ok(
            "name: Ship\nsteps:\n  - name: Test\n    command: cargo test --workspace\n  - name: Tag\n    command: git tag -a v{{version}} -m 'v{{version}}'\n  - git push --tags\n",
        );
        let filled = fill(&w, &[("version".to_string(), "1.2.0".to_string())]);
        assert_eq!(
            filled
                .iter()
                .map(|s| s.command.as_str())
                .collect::<Vec<_>>(),
            vec![
                "cargo test --workspace",
                "git tag -a v1.2.0 -m 'v1.2.0'",
                "git push --tags",
            ]
        );
        assert_eq!(filled[0].name.as_deref(), Some("Test"));
        assert_eq!(filled[2].name, None);
        assert!(filled.iter().all(|s| s.unfilled.is_empty()));
    }

    #[test]
    fn a_hole_nobody_filled_is_named_on_the_step_it_stands_in() {
        // `saved::render` leaves an unfilled hole visible on purpose, so that a command
        // fails loudly rather than running with an argument missing. That only helps if
        // someone is told before the sequence starts, and the step it is in is the part
        // that makes it actionable — "step 2 needs version" rather than "something is
        // missing".
        let w = ok(
            "name: Ship\nsteps:\n  - cargo test --workspace\n  - git tag -a v{{version}}\n  - deploy {{env}} {{version}}\n",
        );
        let filled = fill(&w, &[("env".to_string(), "staging".to_string())]);
        assert_eq!(filled[0].unfilled, Vec::<String>::new());
        assert_eq!(filled[1].unfilled, vec!["version".to_string()]);
        assert_eq!(filled[1].command, "git tag -a v{{version}}");
        // The filled one is gone from the report and the unfilled one is still in the
        // line, which is the pair of claims that has to stay true together.
        assert_eq!(filled[2].unfilled, vec!["version".to_string()]);
        assert_eq!(filled[2].command, "deploy staging {{version}}");
    }

    #[test]
    fn a_declared_default_beats_an_inline_one() {
        // Both forms in one file is a mistake, but a silent one either way, so the rule
        // has to be written down and tested rather than left to whichever runs last.
        let w = ok(
            "name: Deploy\ncommand: deploy {{env:staging}}\narguments:\n  - name: env\n    default_value: production\n",
        );
        assert_eq!(w.parameters[0].default.as_deref(), Some("production"));
        assert_eq!(render(&w, &[]), vec!["deploy production".to_string()]);
    }

    #[test]
    fn a_supplied_value_beats_a_declared_default() {
        let w = ok("name: Deploy\ncommand: deploy {{env}}\narguments:\n  - name: env\n    default_value: staging\n");
        assert_eq!(
            render(&w, &[("env".to_string(), "production".to_string())]),
            vec!["deploy production".to_string()]
        );
        // A blank field is "not filled in", so the declared default still applies.
        assert_eq!(
            render(&w, &[("env".to_string(), String::new())]),
            vec!["deploy staging".to_string()]
        );
    }

    #[test]
    fn an_argument_no_command_mentions_is_named_rather_than_dropped() {
        let w = ok("name: Deploy\ncommand: deploy {{env}}\narguments:\n  - name: env\n  - name: reigon\n    default_value: eu-west-1\n");
        assert_eq!(w.parameters.len(), 1);
        // The typo is the point: nothing else in the product would ever tell them.
        assert_eq!(w.unused_arguments, vec!["reigon".to_string()]);
    }

    #[test]
    fn a_key_this_version_does_not_act_on_is_named_rather_than_ignored() {
        let w = ok("name: Deploy\ncommand: deploy\nenvironment:\n  AWS_PROFILE: prod\n");
        assert_eq!(w.unrecognised, vec!["environment".to_string()]);
    }

    #[test]
    fn shell_syntax_in_a_command_is_not_read_as_a_hole() {
        // The property `saved` exists to guarantee, asserted again here because this
        // module is the one that will be tempted to grow its own parser.
        let w = ok(
            "name: Ports\ncommand: \"lsof -nP -iTCP:{{port}} | awk '{print $2}' | xargs kill\"\n",
        );
        assert_eq!(w.parameters.len(), 1);
        assert_eq!(w.parameters[0].name, "port");
        assert_eq!(
            render(&w, &[("port".to_string(), "3000".to_string())]),
            vec!["lsof -nP -iTCP:3000 | awk '{print $2}' | xargs kill".to_string()]
        );
    }

    #[test]
    fn malformed_yaml_is_rejected_with_the_parsers_own_message() {
        let err = parse("name: Broken\ncommand: [unclosed\n").expect_err("should not parse");
        let text = err.to_string();
        assert!(text.starts_with("not valid YAML:"), "{text}");
        // Line and column, because the person reading this wrote the file.
        assert!(
            text.contains("line") && text.contains("column"),
            "the message should locate the problem: {text}"
        );
    }

    #[test]
    fn a_workflow_with_no_commands_is_rejected_rather_than_offered() {
        // A row that runs nothing is a control that does nothing.
        for yaml in [
            "name: Empty\n",
            "name: Empty\nsteps: []\n",
            "name: Empty\ncommand: \"   \"\n",
        ] {
            assert!(parse(yaml).is_err(), "{yaml:?} should not parse");
        }
    }

    #[test]
    fn a_workflow_with_no_name_says_what_to_add() {
        let err = parse("command: echo hi\n").expect_err("should not parse");
        assert!(err.to_string().contains("name:"), "{err}");
    }

    #[test]
    fn declaring_both_a_command_and_steps_is_rejected() {
        let err = parse("name: Both\ncommand: echo one\nsteps:\n  - echo two\n")
            .expect_err("should not parse");
        assert!(err.to_string().contains("use one"), "{err}");
    }

    #[test]
    fn more_steps_than_the_cap_are_rejected_with_the_count() {
        let mut yaml = String::from("name: Long\nsteps:\n");
        for i in 0..(MAX_STEPS + 1) {
            yaml.push_str(&format!("  - echo {i}\n"));
        }
        let err = parse(&yaml).expect_err("should not parse");
        assert!(
            err.to_string().contains(&(MAX_STEPS + 1).to_string()),
            "{err}"
        );
    }

    #[test]
    fn a_step_longer_than_a_saved_command_is_rejected() {
        let yaml = format!(
            "name: Huge\ncommand: \"echo {}\"\n",
            "x".repeat(MAX_TEMPLATE)
        );
        let err = parse(&yaml).expect_err("should not parse");
        assert!(err.to_string().contains("step 1"), "{err}");
    }

    #[test]
    fn rendering_never_shell_quotes_a_value() {
        // Same reasoning as `saved::render`: the line is shown before it runs, and
        // quoting would mangle a value meant to be several arguments.
        let w = ok("name: List\ncommand: ls {{flags}}\n");
        assert_eq!(
            render(&w, &[("flags".to_string(), "-la --color".to_string())]),
            vec!["ls -la --color".to_string()]
        );
    }

    #[test]
    fn a_yaml_bomb_is_rejected_rather_than_expanded() {
        // A workflow file arrives with `git clone`, so YAML's aliases are reachable by
        // someone the user has never met. Nine anchors nine-deep is 387 million leaves
        // out of under 512 bytes — the classic shape, and one a byte cap cannot stop
        // because the file is tiny. What stops it is the parser's own alias budget,
        // which is a property of the dependency rather than of this code, which is why
        // it is measured here instead of trusted.
        let mut yaml = String::from("name: Boom\na: &a [x,x,x,x,x,x,x,x,x]\n");
        let mut previous = "a".to_string();
        for anchor in ["b", "c", "d", "e", "f", "g", "h", "i"] {
            let refs = std::iter::repeat_n(format!("*{previous}"), 9)
                .collect::<Vec<_>>()
                .join(",");
            yaml.push_str(&format!("{anchor}: &{anchor} [{refs}]\n"));
            previous = anchor.to_string();
        }
        yaml.push_str("steps: *i\n");
        assert!(
            yaml.len() < 512,
            "the bomb is meant to be tiny: {}",
            yaml.len()
        );

        let started = std::time::Instant::now();
        let err = parse(&yaml).expect_err("a bomb is not a workflow");
        assert!(
            started.elapsed() < std::time::Duration::from_secs(1),
            "took {:?}, which means something expanded",
            started.elapsed()
        );
        assert!(err.to_string().contains("repetition limit"), "{err}");
    }

    #[test]
    fn a_deeply_nested_document_is_rejected_rather_than_overflowing_the_stack() {
        // `panic = "abort"` in release means a stack overflow costs the window, not the
        // feature, so this is checked rather than assumed. The step form is untagged,
        // which is the shape that buffers a value before deciding what it is, and so the
        // one that would recurse if anything did.
        let mut yaml = String::from("name: Deep\nsteps:\n  - ");
        // 60,000 levels: past anything the byte cap in `workspace_dir` would admit, so
        // if the parser survives this it survives every file that reaches it.
        let depth = 60_000;
        yaml.push_str(&"[".repeat(depth));
        yaml.push('1');
        yaml.push_str(&"]".repeat(depth));

        let err = parse(&yaml).expect_err("should not parse");
        assert!(err.to_string().contains("recursion limit"), "{err}");
    }
}
