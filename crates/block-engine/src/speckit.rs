//! `specs/NNN-*/`: a spec-kit feature as its files, read and never judged or run.
//!
//! spec-kit 1.3.0, as installed in this repository's `.specify/`, writes one directory per
//! feature under `specs/`: `spec.md`, and later `plan.md`, `tasks.md` and `checklists/*.md`.
//! This module is the reader for the two Tervin draws structurally, `spec.md` and
//! `tasks.md`, from text it is handed. It opens no file, writes nothing and starts nothing:
//! `no_route_here_writes_or_runs_anything` in `workspace_dir.rs` scans this source too,
//! because `specs/` arrives with `git clone` exactly as `.tervin/` does. Discovering the
//! directories, with their bounds and their link checks, is `tervin-app`'s, which already
//! does the same for `.tervin/specs/`.
//!
//! **Every line it cannot classify is kept in `raw`**, `spec_file.rs`'s rule: a line
//! dropped is a line the reader cannot see, and a line guessed into a Task is work nobody
//! wrote. A line that looks like a task line (`- [ ]` or `- [x]`) and does not match the
//! grammar is counted on its own, because that is the count a person acts on ("1 line not
//! imported").
//!
//! **A feature is keyed by its directory, never by its number.** Two directories may share
//! a number (`001-a`, `001-b`), and both are features.

use regex::Regex;
use serde::Serialize;
use std::sync::LazyLock;

/// A feature directory's name: a number of at least three digits, a dash, and a slug.
///
/// The same pattern guards every path `tervin-app` composes from a name, and the
/// environment value `task_launch` composes from one, so a name with a slash, a leading
/// dot or a space is not a feature at all rather than a feature with a strange path.
// Every pattern below is a literal, and each is reached by a test in this module, so a
// mistyped one fails there rather than on whichever thread first reads a feature.
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static FEATURE_DIR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{3,})-[A-Za-z0-9._-]+$").unwrap());

/// spec-kit 1.3.0's task line (`.claude/skills/speckit-tasks/SKILL.md`).
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static TASK_LINE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^\s*- \[( |x|X)\] (T\d{3,})( \[P\])?( \[US(\d+)\])? (.+)$").unwrap()
});

/// Anything that starts like a task line, matched or not: the count of lines not imported
/// is taken over these, and prose elsewhere in the file is not "a line that failed".
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static TASK_LIKE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\s*- \[( |x|X)\]").unwrap());

/// The dependency tail `.specify/templates/tasks-template.md` writes.
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static DEPENDS_TAIL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s*\(depends on (T\d{3,}(?:, T\d{3,})*)\)$").unwrap());

/// `/speckit-converge`'s tail, with its four gap words and no others.
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static CONVERGENCE_TAIL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r" per (.+) \((missing|partial|contradicts|unrequested)\)$").unwrap()
});

#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static STORY_HEADING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^###\s+User Story (\d+)\s*-\s*(.+?)(?:\s*\(Priority:\s*(P\d+)\))?\s*(?:🎯.*)?$")
        .unwrap()
});

#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static REQUIREMENT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*-\s+\*\*((?:FR|SC)-\d{3,})\*\*:?\s*(.*)$").unwrap());

#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static CLARIFICATION: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*-\s+Q:\s*(.+?)\s*(?:→|->)\s*A:\s*(.+)$").unwrap());

#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static HEADER_FIELD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\*\*([^*]+)\*\*:\s*(.*)").unwrap());

/// The opening of a clarification marker. A marker written inside an inline code span
/// (preceded by a backtick) is documentation about markers, not one, and is skipped.
const MARKER_OPEN: &str = "[NEEDS CLARIFICATION:";

/// The H1 spec-kit's template carries until somebody fills it in.
const TEMPLATE_H1: &str = "# Feature Specification: [FEATURE NAME]";

/// The words spec-kit puts before a feature's title in its H1.
const TITLE_PREFIX: &str = "Feature Specification:";

/// A feature directory, keyed by its whole name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FeatureKey {
    /// The directory name, which is the key.
    pub dir: String,
    /// The number it starts with, for display and for an issue title. Not unique.
    pub number: String,
}

/// The key for a directory name, or `None` for a name that is not a feature directory.
pub fn feature_key(dir: &str) -> Option<FeatureKey> {
    let number = FEATURE_DIR.captures(dir)?.get(1)?.as_str().to_string();
    Some(FeatureKey {
        dir: dir.to_string(),
        number,
    })
}

/// One user story in `spec.md`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Story {
    pub number: u32,
    pub title: String,
    pub priority: Option<String>,
    pub independent_test: Option<String>,
}

/// One `FR-###` or `SC-###` line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Requirement {
    pub id: String,
    pub text: String,
}

/// One `[NEEDS CLARIFICATION: ...]` marker, with the clarify answer that resolves it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Question {
    pub text: String,
    /// The answer of a `## Clarifications` bullet whose question is this marker's text, or
    /// contains it and no longer marker it is part of, and `None` otherwise: anything else
    /// written near it resolves nothing.
    pub resolution: Option<String>,
}

/// A `spec.md`, read.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct SpeckitSpec {
    /// The H1 without spec-kit's prefix, where there is an H1.
    pub title: Option<String>,
    /// Whether the H1 is still the template's placeholder.
    pub template: bool,
    /// The bold header lines above the first `##`, as written.
    pub fields: Vec<(String, String)>,
    pub stories: Vec<Story>,
    pub requirements: Vec<Requirement>,
    pub questions: Vec<Question>,
    /// Every `## Clarifications` bullet, its question normalised, and its answer. One outlives the
    /// marker it settled.
    pub clarified: Vec<(String, String)>,
    /// Every line not classified above, verbatim.
    pub raw: Vec<String>,
}

impl SpeckitSpec {
    /// The `SC-###` lines, which are a spec-kit Spec's criteria (spec decision 3's default).
    pub fn criteria(&self) -> impl Iterator<Item = &Requirement> {
        self.requirements.iter().filter(|r| r.id.starts_with("SC-"))
    }

    /// Whether a bullet under Clarifications answers `question` with `answer`.
    pub fn clarifies(&self, question: &str, answer: &str) -> bool {
        let question = normalise(question);
        self.clarified
            .iter()
            .any(|(asked, said)| mentions(asked, &question) && said == answer)
    }

    /// The answer of the bullet whose question is exactly `question`.
    pub fn answer_to(&self, question: &str) -> Option<&str> {
        let question = normalise(question);
        self.clarified
            .iter()
            .find(|(asked, _)| *asked == question)
            .map(|(_, said)| said.as_str())
    }

    pub fn story(&self, number: u32) -> Option<&Story> {
        self.stories.iter().find(|s| s.number == number)
    }
}

/// A `/speckit-converge` tail: where the task came from, and what kind of gap it closes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Convergence {
    pub source_ref: String,
    pub gap: String,
}

/// One task line of `tasks.md`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TaskLine {
    /// Zero-based index of the line in the file.
    pub index: usize,
    /// The line as written, which is what an import records and a save compares.
    pub line: String,
    pub ticked: bool,
    pub t_id: String,
    pub parallel: bool,
    pub story: Option<u32>,
    /// The text after the markers, with a dependency or convergence tail removed.
    pub description: String,
    /// The nearest `## Phase` heading above the line, without its `## `.
    pub phase: Option<String>,
    /// The phase's position among the file's phase headings, counted from one; zero above
    /// the first.
    pub phase_number: usize,
    /// The T-ids of the `(depends on ...)` tail, in its order.
    pub depends_on: Vec<String>,
    pub convergence: Option<Convergence>,
}

/// A `tasks.md`, read.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct TasksFile {
    pub tasks: Vec<TaskLine>,
    /// Lines that start like a task line and are not one, verbatim. No Task is made from
    /// any of them.
    pub unreadable: Vec<String>,
    /// Every other line not classified, verbatim.
    pub raw: Vec<String>,
}

impl TasksFile {
    /// What `t_id` waits on: its tail, and every task that is not `[P]` in an earlier phase
    /// (spec FR-004), in file order with no repeats. A tail naming a T-id the file does not
    /// hold keeps it, after the rest, because the line said so.
    pub fn dependencies(&self, t_id: &str) -> Vec<String> {
        let Some(task) = self.tasks.iter().find(|t| t.t_id == t_id) else {
            return Vec::new();
        };
        let mut out: Vec<String> = self
            .tasks
            .iter()
            .filter(|t| {
                t.t_id != task.t_id
                    && (task.depends_on.contains(&t.t_id)
                        || (t.phase_number < task.phase_number && !t.parallel))
            })
            .map(|t| t.t_id.clone())
            .collect();
        for named in &task.depends_on {
            if !out.contains(named) && named != &task.t_id {
                out.push(named.clone());
            }
        }
        out
    }
}

/// Which lines are fenced code, asked of each in order: a heading, a marker or a task line in
/// an example is none. The one that writes into `spec.md` asks the same question.
#[derive(Debug, Default)]
pub struct Fences(Option<(char, usize)>);

impl Fences {
    /// Whether this line is a fence or stands inside one.
    pub fn is_code(&mut self, line: &str) -> bool {
        let line = line.trim();
        let mark = line.chars().next().filter(|c| matches!(c, '`' | '~'));
        let run = mark.map_or(0, |mark| line.chars().take_while(|c| *c == mark).count());
        let rest = &line[run..];
        match self.0 {
            // Closed by its own mark, at least as long, with nothing after it.
            Some((open, length)) => {
                if mark == Some(open) && run >= length && rest.is_empty() {
                    self.0 = None;
                }
                true
            }
            // Three backticks around one line's words are a code span and open nothing.
            None if run >= 3 && !(mark == Some('`') && rest.contains('`')) => {
                self.0 = mark.map(|mark| (mark, run));
                true
            }
            None => false,
        }
    }
}

/// Read a `spec.md`.
pub fn parse_spec(text: &str) -> SpeckitSpec {
    let mut spec = SpeckitSpec::default();
    let lines: Vec<&str> = text.lines().collect();
    let mut seen_section = false;
    let mut fences = Fences::default();
    let mut in_clarifications = false;
    let mut story: Option<usize> = None;
    let mut answers: Vec<(String, String)> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let trimmed = line.trim();
        i += 1;
        if fences.is_code(line) {
            spec.raw.push(line.to_string());
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        if let Some(caps) = STORY_HEADING.captures(trimmed) {
            seen_section = true;
            spec.stories.push(Story {
                number: caps[1].parse().unwrap_or(0),
                title: caps[2].trim().to_string(),
                priority: caps.get(3).map(|m| m.as_str().to_string()),
                independent_test: None,
            });
            story = Some(spec.stories.len() - 1);
            continue;
        }
        if trimmed.starts_with('#') {
            if let Some(h1) = trimmed.strip_prefix("# ") {
                if trimmed == TEMPLATE_H1 {
                    spec.template = true;
                } else if spec.title.is_none() {
                    let title = h1.strip_prefix(TITLE_PREFIX).unwrap_or(h1).trim();
                    spec.title = Some(title.to_string());
                }
            } else {
                seen_section = true;
            }
            if trimmed.starts_with("# ") || trimmed.starts_with("## ") {
                in_clarifications = trimmed == "## Clarifications";
            }
            // A heading at the level of a story's or above ends the story.
            if trimmed.starts_with("## ") || trimmed.starts_with("### ") {
                story = None;
            }
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("**Independent Test**:") {
            if let Some(at) = story {
                // A test can run over several lines; it ends at the first blank one.
                let mut test = rest.trim().to_string();
                while i < lines.len() && !lines[i].trim().is_empty() {
                    test.push(' ');
                    test.push_str(lines[i].trim());
                    i += 1;
                }
                spec.stories[at].independent_test = Some(test);
                continue;
            }
        }
        if !seen_section && trimmed.starts_with("**") {
            let before = spec.fields.len();
            for part in trimmed.split(" | ") {
                if let Some(caps) = HEADER_FIELD.captures(part) {
                    spec.fields
                        .push((caps[1].trim().to_string(), caps[2].trim().to_string()));
                }
            }
            if spec.fields.len() > before {
                continue;
            }
        }
        if let Some(caps) = REQUIREMENT.captures(line) {
            spec.requirements.push(Requirement {
                id: caps[1].to_string(),
                text: caps[2].trim().to_string(),
            });
            continue;
        }
        // Under that heading and nowhere else, and never one with its answer left blank.
        let answer = CLARIFICATION
            .captures(line)
            .filter(|caps| in_clarifications && !caps[2].trim().is_empty());
        if let Some(caps) = answer {
            answers.push((caps[1].to_string(), caps[2].trim().to_string()));
            continue;
        }
        spec.raw.push(line.to_string());
    }
    let markers = markers(text);
    let wanted: Vec<String> = markers.iter().map(|marker| normalise(marker)).collect();
    let answers: Vec<(String, String)> = answers
        .into_iter()
        .map(|(question, answer)| (normalise(&question), answer))
        .collect();
    spec.questions = markers
        .into_iter()
        .zip(&wanted)
        .map(|(marker, own)| {
            // A clarify session writes a question of its own around the marker's words, so a
            // bullet that contains them answers it. Where it also contains a longer marker
            // these words are part of, it is that marker's answer and says nothing of this one.
            let resolution = answers
                .iter()
                .find(|(question, _)| question == own)
                .or_else(|| {
                    answers.iter().find(|(question, _)| {
                        mentions(question, own)
                            && !wanted.iter().any(|other| {
                                other != own && other.contains(own) && question.contains(other)
                            })
                    })
                })
                .map(|(_, answer)| answer.clone());
            Question {
                text: marker,
                resolution,
            }
        })
        .collect();
    spec.clarified = answers;
    spec
}

/// Whether `asked` holds these words, and not only as part of longer ones: a question about
/// storage says nothing of a marker that asks the age.
fn mentions(asked: &str, words: &str) -> bool {
    let joined = |a: Option<char>, b: Option<char>| {
        let part = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
        part(a) && part(b)
    };
    asked.match_indices(words).any(|(at, _)| {
        let (before, after) = (&asked[..at], &asked[at + words.len()..]);
        !joined(before.chars().next_back(), words.chars().next())
            && !joined(words.chars().next_back(), after.chars().next())
    })
}

/// Lowercase with every run of whitespace one space, for comparing a question with the
/// one a Clarifications bullet holds.
pub fn normalise(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Every marker's text, in order, outside fenced code and not opened inside a code span.
///
/// The closing bracket is the one that balances the opening one, so a marker naming
/// `[P]` inside it is not cut short, and it may run over line ends. One with no closing
/// bracket runs to the end of the file and is still one question: a marker somebody did
/// not finish is not an answered one.
fn markers(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut fences = Fences::default();
    let mut searchable = String::with_capacity(text.len());
    for line in text.split_inclusive('\n') {
        if fences.is_code(line) {
            searchable.push('\n');
        } else {
            searchable.push_str(line);
        }
    }
    let mut from = 0;
    while let Some(found) = searchable[from..].find(MARKER_OPEN) {
        let start = from + found;
        let body = start + MARKER_OPEN.len();
        from = body;
        if searchable[..start].ends_with('`') {
            continue;
        }
        let mut depth = 1usize;
        let mut end = searchable.len();
        for (offset, ch) in searchable[body..].char_indices() {
            match ch {
                '[' => depth += 1,
                ']' => {
                    depth -= 1;
                    if depth == 0 {
                        end = body + offset;
                        break;
                    }
                }
                _ => {}
            }
        }
        out.push(
            searchable[body..end]
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" "),
        );
        from = end.max(body);
    }
    out
}

/// Read a `tasks.md`.
pub fn parse_tasks(text: &str) -> TasksFile {
    let mut file = TasksFile::default();
    let mut phase: Option<String> = None;
    let mut phase_number = 0;
    let mut fences = Fences::default();
    for (index, line) in text.lines().enumerate() {
        let trimmed = line.trim();
        // An example of a task line is not a task.
        if fences.is_code(line) {
            file.raw.push(line.to_string());
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        if let Some(heading) = trimmed.strip_prefix("## ") {
            if heading.starts_with("Phase") {
                phase_number += 1;
                phase = Some(heading.trim().to_string());
            }
            continue;
        }
        if trimmed.starts_with('#') {
            continue;
        }
        let Some(caps) = TASK_LINE.captures(line) else {
            if TASK_LIKE.is_match(line) {
                file.unreadable.push(line.to_string());
            } else {
                file.raw.push(line.to_string());
            }
            continue;
        };
        let t_id = caps[2].to_string();
        if file.tasks.iter().any(|t| t.t_id == t_id) {
            file.unreadable.push(line.to_string());
            continue;
        }
        let mut description = caps[6].trim_end().to_string();
        let mut depends_on = Vec::new();
        if let Some(tail) = DEPENDS_TAIL.captures(&description) {
            depends_on = tail[1].split(", ").map(str::to_string).collect();
            let cut = tail.get(0).map_or(description.len(), |m| m.start());
            description.truncate(cut);
        }
        let mut convergence = None;
        if let Some(tail) = CONVERGENCE_TAIL.captures(&description) {
            convergence = Some(Convergence {
                source_ref: tail[1].to_string(),
                gap: tail[2].to_string(),
            });
            let cut = tail.get(0).map_or(description.len(), |m| m.start());
            description.truncate(cut);
        }
        file.tasks.push(TaskLine {
            index,
            line: line.to_string(),
            ticked: &caps[1] != " ",
            t_id,
            parallel: caps.get(3).is_some(),
            story: caps.get(5).and_then(|m| m.as_str().parse().ok()),
            description,
            phase: phase.clone(),
            phase_number,
            depends_on,
            convergence,
        });
    }
    file
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNFILLED: &str = include_str!("../tests/fixtures/speckit/001-unfilled/spec.md");
    const SPEC: &str = include_str!("../tests/fixtures/speckit/002-questions/spec.md");
    const TASKS: &str = include_str!("../tests/fixtures/speckit/002-questions/tasks.md");

    fn task<'a>(file: &'a TasksFile, t_id: &str) -> &'a TaskLine {
        file.tasks
            .iter()
            .find(|t| t.t_id == t_id)
            .unwrap_or_else(|| panic!("{t_id} was read"))
    }

    #[test]
    fn the_bold_header_lines_are_read_as_fields() {
        let spec = parse_spec(SPEC);
        assert_eq!(spec.title.as_deref(), Some("Export reports as CSV"));
        assert!(!spec.template);
        let field = |name: &str| {
            spec.fields
                .iter()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.as_str())
        };
        assert_eq!(field("Feature Branch"), Some("`002-questions`"));
        assert_eq!(field("Created"), Some("2026-11-19"));
        assert_eq!(field("Status"), Some("Draft"));
        assert_eq!(
            field("Input"),
            Some("User description: \"add CSV export to reports\"")
        );
    }

    #[test]
    fn stories_carry_their_title_priority_and_independent_test() {
        let spec = parse_spec(SPEC);
        assert_eq!(
            spec.stories,
            vec![
                Story {
                    number: 1,
                    title: "Export one report".into(),
                    priority: Some("P1".into()),
                    independent_test: Some(
                        "export a report with three rows and read three rows back from the file."
                            .into()
                    ),
                },
                Story {
                    number: 2,
                    title: "Export every report".into(),
                    priority: Some("P2".into()),
                    independent_test: Some("export two reports and find two files.".into()),
                },
            ]
        );
    }

    #[test]
    fn fr_and_sc_lines_are_requirements_with_ids() {
        let spec = parse_spec(SPEC);
        let ids: Vec<&str> = spec.requirements.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(
            ids,
            ["FR-001", "FR-002", "FR-003", "FR-004", "SC-001", "SC-002"]
        );
        assert_eq!(
            spec.requirements[1].text,
            "The export MUST quote a field holding a comma."
        );
        assert_eq!(spec.criteria().count(), 2);
    }

    #[test]
    fn every_needs_clarification_marker_is_one_open_question() {
        let spec = parse_spec(UNFILLED);
        let texts: Vec<&str> = spec.questions.iter().map(|q| q.text.as_str()).collect();
        assert_eq!(
            texts,
            [
                "auth method not specified - email/password, SSO, OAuth?",
                "retention period not specified"
            ]
        );
        assert!(spec.questions.iter().all(|q| q.resolution.is_none()));
        // A marker written inside a code span is documentation about markers, and one that
        // runs over a line end is still one marker.
        let doc = parse_spec(
            "# Feature Specification: x\n\nA `[NEEDS CLARIFICATION: ...]` marker is a question.\n\
             - **FR-001**: Do [NEEDS CLARIFICATION: which one,\n  this or that?] now.\n",
        );
        let texts: Vec<&str> = doc.questions.iter().map(|q| q.text.as_str()).collect();
        assert_eq!(texts, ["which one, this or that?"]);
    }

    #[test]
    fn a_marker_with_a_clarify_answer_is_resolved_and_one_without_stays_open() {
        let spec = parse_spec(SPEC);
        assert_eq!(
            spec.questions,
            vec![
                Question {
                    text: "file naming scheme not specified".into(),
                    resolution: Some("The report's title and the date.".into()),
                },
                Question {
                    text: "retention period not specified".into(),
                    resolution: None,
                },
            ]
        );
    }

    #[test]
    fn a_bullet_that_is_one_markers_own_text_answers_no_other_marker() {
        // "contains" is for the question a clarify session words itself. Read for every
        // bullet, it answered "which colour" with what somebody said about the border.
        let spec = parse_spec(
            "# Feature Specification: x\n\n## Clarifications\n\n### Session 2026-12-22\n\n\
             - Q: Which colour is the border? \u{2192} A: Grey\n\n## Requirements\n\n\
             - **FR-001**: One [NEEDS CLARIFICATION: which colour].\n\
             - **FR-002**: Two [NEEDS CLARIFICATION: which colour is the border?].\n",
        );
        let answers: Vec<_> = spec
            .questions
            .iter()
            .map(|q| q.resolution.as_deref())
            .collect();
        assert_eq!(answers, [None, Some("Grey")]);
        // Nor does one that says more than the marker it is about.
        let spec = parse_spec(
            "## Clarifications\n\n- Q: Which colour is the border? (mobile) \u{2192} A: Grey\n\n\
             ## Requirements\n\n[NEEDS CLARIFICATION: which colour]\n\
             [NEEDS CLARIFICATION: which colour is the border?]\n",
        );
        assert_eq!(spec.questions[0].resolution, None);
        assert_eq!(spec.questions[1].resolution.as_deref(), Some("Grey"));
    }

    #[test]
    fn a_bullet_elsewhere_in_a_code_fence_or_with_no_answer_resolves_nothing() {
        let marker = "## Requirements\n\n[NEEDS CLARIFICATION: which method?]\n";
        let bullet = "- Q: which method? \u{2192} A: Passwords\n";
        for text in [
            format!("{marker}\n## Rejected\n\n{bullet}"),
            format!("~~~md\n## Clarifications\n```\n{bullet}~~~\n{marker}"),
            format!("## Clarifications\n\n- Q: which method? \u{2192} A:   \n\n{marker}"),
        ] {
            let spec = parse_spec(&text);
            assert_eq!(spec.questions.len(), 1, "{text}");
            assert_eq!(spec.questions[0].resolution, None, "{text}");
        }
        let spec = parse_spec(&format!("## Clarifications\n\n{bullet}\n{marker}"));
        assert_eq!(spec.questions[0].resolution.as_deref(), Some("Passwords"));
    }

    #[test]
    fn a_spec_equal_to_the_template_reads_template_not_filled_in() {
        let spec = parse_spec(UNFILLED);
        assert!(spec.template);
        assert_eq!(spec.title, None);
        assert!(!parse_spec(SPEC).template);
    }

    #[test]
    fn every_line_it_cannot_classify_is_kept_in_raw() {
        let spec = parse_spec(SPEC);
        assert!(spec
            .raw
            .contains(&"A person exports the report they are looking at.".to_string()));
        assert!(spec
            .raw
            .contains(&"A closing paragraph the parser has no section for.".to_string()));
        // Every non-blank line is either classified or raw, and none is both dropped and
        // unaccounted for: headings, fields, stories, tests, requirements and clarify
        // bullets are the classified ones.
        let classified = SPEC
            .lines()
            .filter(|l| !l.trim().is_empty() && !spec.raw.contains(&l.to_string()))
            .count();
        assert_eq!(
            classified, 20,
            "headings, fields, stories, requirements, Q/A"
        );
    }

    #[test]
    fn two_directories_sharing_a_number_are_two_features_keyed_by_directory() {
        let a = feature_key("001-a").expect("a feature");
        let b = feature_key("001-b").expect("a feature");
        assert_eq!(a.number, "001");
        assert_eq!(b.number, "001");
        assert_ne!(a, b);
        assert_eq!(a.dir, "001-a");
        for not_one in [
            "01-short",
            ".001-hidden",
            "001-a/b",
            "001-",
            "001 a",
            "abc-001",
            "",
        ] {
            assert_eq!(feature_key(not_one), None, "{not_one:?}");
        }
        assert!(feature_key("1000-ten-hundred").is_some());
    }

    #[test]
    fn a_task_line_yields_t_id_marker_story_and_text() {
        let file = parse_tasks(TASKS);
        let t005 = task(&file, "T005");
        assert!(t005.parallel);
        assert_eq!(t005.story, Some(1));
        assert!(!t005.ticked);
        assert_eq!(
            t005.description,
            "Failing test for one report in tests/export.rs"
        );
        assert_eq!(
            t005.line,
            "- [ ] T005 [P] [US1] Failing test for one report in tests/export.rs"
        );
        let t001 = task(&file, "T001");
        assert!(!t001.parallel);
        assert_eq!(t001.story, None);
        assert_eq!(
            t001.description,
            "Create the export module in src/export.rs"
        );
        assert_eq!(file.tasks.len(), 9);
    }

    #[test]
    fn the_phase_is_the_nearest_preceding_phase_heading() {
        let file = parse_tasks(TASKS);
        assert_eq!(
            task(&file, "T001").phase.as_deref(),
            Some("Phase 1: Setup (Shared Infrastructure)")
        );
        assert_eq!(task(&file, "T004").phase_number, 2);
        assert_eq!(
            task(&file, "T007").phase.as_deref(),
            Some("Phase 4: User Story 2 - Export every report (Priority: P2)")
        );
        assert_eq!(task(&file, "T1000").phase_number, 5);
    }

    #[test]
    fn a_depends_on_tail_is_parsed_and_removed_from_the_text() {
        let file = parse_tasks(TASKS);
        let t006 = task(&file, "T006");
        assert_eq!(t006.depends_on, ["T003", "T005"]);
        assert_eq!(t006.description, "Write rows in src/export.rs");
        // The line itself keeps the tail: it is what was written.
        assert!(t006.line.ends_with("(depends on T003, T005)"));
    }

    #[test]
    fn a_convergence_tail_is_parsed_not_raw() {
        let file = parse_tasks(TASKS);
        let t008 = task(&file, "T008");
        assert_eq!(
            t008.convergence,
            Some(Convergence {
                source_ref: "FR-004".into(),
                gap: "missing".into()
            })
        );
        assert_eq!(t008.description, "Remove exports past retention");
        assert!(!file.raw.iter().any(|l| l.contains("T008")));
    }

    #[test]
    fn a_t1000_line_is_read() {
        let file = parse_tasks(TASKS);
        let t1000 = task(&file, "T1000");
        assert!(t1000.parallel);
        assert_eq!(
            t1000.convergence.as_ref().map(|c| c.gap.as_str()),
            Some("partial")
        );
    }

    #[test]
    fn an_unreadable_line_is_raw_and_counted_and_no_task_is_guessed() {
        let file = parse_tasks(TASKS);
        assert_eq!(
            file.unreadable,
            ["- [ ] T06 [US1] A line whose id is too short to be a task id"]
        );
        assert!(!file.tasks.iter().any(|t| t.t_id == "T06"));
        // A T-id written twice is one task: the second line is not a second import.
        let twice = parse_tasks("- [ ] T001 One\n- [ ] T001 Again\n");
        assert_eq!(twice.tasks.len(), 1);
        assert_eq!(twice.unreadable, ["- [ ] T001 Again"]);
        // A suffixed id (`T012a`) is not spec-kit's grammar, and is counted, not guessed.
        let fenced = parse_tasks("```text\n- [ ] T001 An example\n```\n- [ ] T002 Real\n");
        let ids: Vec<_> = fenced.tasks.iter().map(|t| t.t_id.as_str()).collect();
        assert_eq!(ids, ["T002"]);
        let suffixed = parse_tasks("- [x] T012a [US1] Split from T012\n");
        assert!(suffixed.tasks.is_empty());
        assert_eq!(suffixed.unreadable.len(), 1);
    }

    #[test]
    fn a_ticked_line_reads_ticked_for_x_and_capital_x() {
        let file = parse_tasks(TASKS);
        assert!(task(&file, "T002").ticked);
        assert!(task(&file, "T003").ticked);
        assert!(!task(&file, "T004").ticked);
    }

    #[test]
    fn an_earlier_phase_that_is_not_parallel_is_a_dependency_and_a_parallel_one_is_not() {
        let file = parse_tasks(TASKS);
        // T007 is in phase 4: its tail names T006, and every task in phases 1 to 3 that is
        // not [P] waits ahead of it too. T002, T004 and T005 are [P] and do not.
        assert_eq!(file.dependencies("T007"), ["T001", "T003", "T006"]);
        // In phase 1 nothing is earlier.
        assert!(file.dependencies("T001").is_empty());
        // The tail and the phase rule together, once each.
        assert_eq!(file.dependencies("T006"), ["T001", "T003", "T005"]);
        assert!(file.dependencies("T9999").is_empty());
    }

    /// Every byte under `dir`, in path order, hashed, for "changed no byte".
    fn digest_of_tree(dir: &std::path::Path) -> String {
        use sha2::{Digest, Sha256};
        fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
            let mut entries: Vec<_> = std::fs::read_dir(dir)
                .expect("a readable directory")
                .flatten()
                .map(|e| e.path())
                .collect();
            entries.sort();
            for path in entries {
                if path.is_dir() {
                    walk(&path, out);
                } else {
                    out.push(path);
                }
            }
        }
        let mut files = Vec::new();
        walk(dir, &mut files);
        let mut hasher = Sha256::new();
        for file in files {
            hasher.update(file.to_string_lossy().as_bytes());
            hasher.update(std::fs::read(&file).expect("a readable file"));
        }
        hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    #[test]
    fn this_repositorys_specs_parse_with_one_feature_per_directory_and_change_no_byte() {
        let specs = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../specs");
        let before = digest_of_tree(&specs);

        let mut features = Vec::new();
        let mut questions = 0;
        for entry in std::fs::read_dir(&specs)
            .expect("this tree has specs/")
            .flatten()
        {
            let name = entry.file_name().to_string_lossy().to_string();
            if !entry.path().join("spec.md").is_file() {
                continue;
            }
            let key = feature_key(&name).unwrap_or_else(|| panic!("{name} is a feature"));
            let spec = parse_spec(
                &std::fs::read_to_string(entry.path().join("spec.md")).expect("spec.md"),
            );
            assert!(
                spec.template || spec.title.is_some(),
                "{name}: neither titled nor the template"
            );
            assert!(spec.questions.iter().all(|q| !q.text.is_empty()), "{name}");
            questions += spec.questions.len();
            if let Ok(text) = std::fs::read_to_string(entry.path().join("tasks.md")) {
                let file = parse_tasks(&text);
                // No task-like line is lost: each is a task or is counted as not imported.
                let task_like = text.lines().filter(|l| TASK_LIKE.is_match(l)).count();
                assert_eq!(
                    file.tasks.len() + file.unreadable.len(),
                    task_like,
                    "{name}/tasks.md"
                );
            }
            features.push(key);
        }
        // One feature per directory: the keys are the directory names, and all distinct.
        let mut dirs: Vec<&str> = features.iter().map(|f| f.dir.as_str()).collect();
        dirs.sort_unstable();
        dirs.dedup();
        assert_eq!(dirs.len(), features.len());
        assert!(features.len() >= 48, "{} features", features.len());
        assert!(questions > 0, "this tree's specs hold open markers");

        assert_eq!(
            digest_of_tree(&specs),
            before,
            "reading specs/ changed a byte"
        );
    }
}
