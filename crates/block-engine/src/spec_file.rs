//! `.tervin/specs/<slug>.md`: a Spec as its file, read and never judged or run.
//!
//! A Spec's authority is the file, per spec section 8.2: frontmatter (`id`, `title`,
//! `repos`, `execution_mode`, `skill_profile`) over five sections: Requirements,
//! Acceptance criteria, Open questions, Constraints, Decisions. Written only by
//! `spec_save` on an explicit Save (phase 3, task 6). This module is the other half of
//! that round trip: it reads the file back into values a surface can draw, and nothing
//! more. It never writes the file, never asks `git` anything about it, and never starts
//! anything the file names. The same guarantee `workspace_dir.rs` and `notebook.rs`
//! make about the rest of `.tervin/`, checked the same way, by
//! `no_route_here_writes_or_runs_anything` in `workspace_dir.rs`, which now scans this
//! module's source too.
//!
//! ## Discovery is somebody else's job
//!
//! `.tervin/specs/` is not one of `workspace_dir::Member`'s five kinds: a Spec is board
//! vocabulary, not a workflow or a notebook, and enumerating the directory with its own
//! bounds and symlink confinement belongs to `spec_list` (phase 3, task 6), which already
//! knows the path it is asking this module to read. [`parse`] takes that one path and
//! reads exactly it; it does not walk a directory, and it applies no size cap of its own
//! for the same reason `notebook::parse` applies none: the caller that discovers the
//! file is where a bound on an untrusted directory belongs.
//!
//! ## What "cannot classify" means here
//!
//! A person writes this file by hand and reviews it in a diff. A heading this parser
//! does not recognise, a line under Acceptance criteria that is not a checklist item, a
//! paragraph sitting above the first heading: none of that is wrong, it is simply not
//! one of the five things this version knows how to read structurally. Every such line
//! is kept, verbatim, in [`ParsedSpec::raw`] rather than folded into the nearest section
//! or dropped: the surface draws `raw` so a reader can see the whole file even where the
//! parser could not say what part of it they were looking at. Malformed frontmatter is
//! the same rule one level up: [`ParsedSpec::frontmatter_problem`] says what went wrong
//! and [`ParsedSpec::frontmatter`] is left at its default, but the body below it is read
//! in full regardless, because a broken header is not a reason to hide the rest of
//! somebody's spec.
//!
//! ## The checklist and the question conventions
//!
//! An acceptance criterion is a markdown checklist item, `- [ ]` or `- [x]` (case folded
//! on the `x`), and it may end with a parenthetical naming the test that satisfies it:
//!
//! ```text
//! - [ ] A denied permission is actually denied (test: `a_denied_permission_is_actually_denied`)
//! ```
//!
//! `test:` or `tests:`, case-insensitive, with or without the surrounding backtick. The
//! parenthetical is read into [`SpecCriterion::test_name`] and removed from
//! [`SpecCriterion::text`], named rather than left as prose, which is the whole point of
//! writing it there instead of in the sentence.
//!
//! An open question is a list item, and a `resolution:` line directly beneath it
//! resolves it:
//!
//! ```text
//! - Should the badge glow while executing?
//!   resolution: Yes, decision 12 settled this.
//! ```
//!
//! A question with no such line has [`Question::resolution`] as `None`, which is the
//! unresolved state; there is no separate flag to fall out of sync with it. A `resolution:`
//! inside a code fence is an example, and answers nothing.

use crate::notebook::{closes, open_fence, Fence};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::LazyLock;
pub use tervin_core::work::{Requirement, SpecCriterion};
use tervin_core::{ExecutionMode, SpecId};

/// The fence a spec file's frontmatter opens and closes with, on a line of its own.
const FRONTMATTER_FENCE: &str = "---";

/// The five section headings this parser reads structurally, matched by their trimmed
/// text alone: level (`#` through `######`) and case do not matter, because a person
/// retyping a heading should not silently fall out of the section it names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
    Requirements,
    Criteria,
    Questions,
    Constraints,
    Decisions,
}

fn section_for(heading: &str) -> Option<Section> {
    match heading.trim().to_lowercase().as_str() {
        "requirements" => Some(Section::Requirements),
        "acceptance criteria" => Some(Section::Criteria),
        "open questions" => Some(Section::Questions),
        "constraints" => Some(Section::Constraints),
        "decisions" => Some(Section::Decisions),
        _ => None,
    }
}

/// The frontmatter block, per spec section 8.2. Every field is optional because a Spec
/// mid-draft can be missing any of them; nothing here refuses to read on that account.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Frontmatter {
    pub id: Option<SpecId>,
    pub title: Option<String>,
    #[serde(default)]
    pub repos: Vec<String>,
    pub execution_mode: Option<ExecutionMode>,
    pub skill_profile: Option<String>,
}

/// One open question. Resolved the moment it carries a `resolution:`; there is no
/// separate flag, so the two cannot say different things.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Question {
    pub text: String,
    pub resolution: Option<String>,
}

impl Question {
    /// Whether this question has been answered. A method rather than a stored bool, so
    /// there is exactly one fact, [`Question::resolution`], to read it from.
    pub fn is_resolved(&self) -> bool {
        self.resolution.is_some()
    }
}

/// A spec file, read.
///
/// Every field here is populated on a best-effort basis and none of them is an error:
/// see the module note on `raw` and `frontmatter_problem` for what "could not classify"
/// and "could not read" mean in this type.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ParsedSpec {
    pub frontmatter: Frontmatter,
    /// Set when the frontmatter block could not be read as the shape above: invalid
    /// YAML, or a closing `---` that never arrives. `frontmatter` is left at its default
    /// in that case rather than partially filled from whatever did parse, so a caller
    /// cannot end up showing a mix of read values and guesses. The body is still read in
    /// full either way.
    pub frontmatter_problem: Option<String>,
    /// The Requirements section, as prose: joined by newline, with the blank lines a
    /// person leaves around the heading trimmed from each end and everything between
    /// kept exactly as written.
    pub requirements: String,
    /// The same section a line at a time, each with the id an `R1:` prefix gives it (spec
    /// 023). Beside `requirements` rather than instead of it, so no reader of the prose moves.
    pub requirement_rows: Vec<Requirement>,
    pub criteria: Vec<SpecCriterion>,
    pub questions: Vec<Question>,
    pub constraints: String,
    pub decisions: String,
    /// Lines this parser could not place in any of the above: text under an
    /// unrecognised heading, the heading itself, prose before the first heading, a line
    /// under Acceptance criteria that is not a checklist item, one under Open questions
    /// that is neither a new question nor a `resolution:` for the one above it. Not an
    /// error list; the remainder, kept and shown rather than dropped, per the honesty
    /// rule this crate holds everywhere else in `.tervin/`.
    pub raw: Vec<String>,
    /// Set when the file itself could not be read at all: missing, unreadable, not
    /// UTF-8. Every other field is then the empty document rather than invented content.
    pub read_problem: Option<String>,
}

/// Read and parse the spec file at `path`.
///
/// Never fails, in the same sense [`crate::notebook::parse`] and
/// [`crate::workspace_dir::discover`] never fail: a missing file, a file with no
/// frontmatter, one that is only frontmatter, an empty file, and one whose frontmatter
/// is malformed all come back as a [`ParsedSpec`] a caller can render rather than an
/// error a caller has to handle specially.
pub fn parse(path: &Path) -> ParsedSpec {
    match std::fs::read_to_string(path) {
        Ok(text) => parse_text(&text),
        Err(e) => ParsedSpec {
            read_problem: Some(e.to_string()),
            ..ParsedSpec::default()
        },
    }
}

/// Parse a spec file a caller has already read.
///
/// The route `spec_list` and `spec_read` take, and the reason it is `pub`: those two
/// bound what they read from a directory somebody else wrote, and [`parse`] would read
/// the file a second time with no bound on it. One snapshot, hashed once and parsed
/// once, is also what an approval can be bound to: two reads of a file being edited are
/// two documents.
pub fn parse_str(text: &str) -> ParsedSpec {
    parse_text(text)
}

/// What [`parse`] does once the bytes are in memory, split out so the parsing itself,
/// which is what this module's tests are claims about, is exercised without a
/// filesystem round trip standing between a test and the behaviour it names.
fn parse_text(text: &str) -> ParsedSpec {
    // A file edited on Windows is a file, not a different format; the same
    // normalisation `notebook::parse` applies.
    let normalised = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalised.split('\n').collect();

    let (frontmatter, frontmatter_problem, body_start) = read_frontmatter(&lines);
    let mut spec = ParsedSpec {
        frontmatter,
        frontmatter_problem,
        ..ParsedSpec::default()
    };
    read_body(&lines[body_start..], &mut spec);
    spec
}

/// The frontmatter's own fields, deserialised directly: unknown keys are ignored rather
/// than refused, because a later Tervin adding a field to this block must not make an
/// older one call the file broken.
#[derive(Debug, Default, Deserialize)]
struct RawFrontmatter {
    id: Option<String>,
    title: Option<String>,
    #[serde(default)]
    repos: Vec<String>,
    execution_mode: Option<ExecutionMode>,
    skill_profile: Option<String>,
}

/// Read the frontmatter block, if there is one, and return where the body starts.
///
/// A block exists only when the very first line is the fence: a `---` further down is
/// an ordinary thematic break, not a header that wandered. Absent that, this returns the
/// default frontmatter, no problem, and a body that starts at line zero: the whole file.
fn read_frontmatter(lines: &[&str]) -> (Frontmatter, Option<String>, usize) {
    if lines.first().map(|l| l.trim()) != Some(FRONTMATTER_FENCE) {
        return (Frontmatter::default(), None, 0);
    }

    let close = lines
        .iter()
        .enumerate()
        .skip(1)
        .find(|(_, l)| l.trim() == FRONTMATTER_FENCE)
        .map(|(i, _)| i);

    let Some(close) = close else {
        // Where the block would have ended cannot be known, so nothing after the opening
        // fence is read as frontmatter. The body parser still sees every line of it; it
        // simply will not recognise any of it as a section until a heading appears.
        return (
            Frontmatter::default(),
            Some(
                "the frontmatter opens with `---` but never closes with a second `---`".to_string(),
            ),
            1,
        );
    };

    let block = lines[1..close].join("\n");
    if block.trim().is_empty() {
        return (Frontmatter::default(), None, close + 1);
    }

    match serde_norway::from_str::<RawFrontmatter>(&block) {
        Ok(raw) => (
            Frontmatter {
                id: raw.id.map(SpecId::from_external),
                title: raw.title,
                repos: raw.repos,
                execution_mode: raw.execution_mode,
                skill_profile: raw.skill_profile,
            },
            None,
            close + 1,
        ),
        // The parser's own message, with its line and column where it has them, because
        // the reader of it is the person who wrote the file, the same choice
        // `workflow::parse` makes about a YAML error.
        Err(e) => (Frontmatter::default(), Some(e.to_string()), close + 1),
    }
}

/// Read everything after the frontmatter into `spec`'s sections.
fn read_body(lines: &[&str], spec: &mut ParsedSpec) {
    let mut section: Option<Section> = None;
    let mut requirements: Vec<&str> = Vec::new();
    let mut constraints: Vec<&str> = Vec::new();
    let mut decisions: Vec<&str> = Vec::new();
    // The question a `resolution:` line directly beneath one would belong to. Cleared on
    // every heading and every non-question line, so a resolution cannot drift onto the
    // wrong question across a paragraph break.
    let mut open_question: Option<usize> = None;
    let mut fence: Option<Fence> = None;

    for line in lines {
        if let Some(text) = heading_text(line) {
            section = section_for(text);
            if section.is_none() {
                // An unrecognised heading is itself a line this parser cannot place.
                spec.raw.push((*line).to_string());
            }
            open_question = None;
            fence = None;
            continue;
        }

        match section {
            Some(Section::Requirements) => requirements.push(line),
            Some(Section::Constraints) => constraints.push(line),
            Some(Section::Decisions) => decisions.push(line),
            Some(Section::Criteria) => read_criterion_line(line, spec),
            Some(Section::Questions) => {
                // Indented under its question, a fence can be further in than at the margin.
                let trimmed = line.trim_start();
                let fenced = fence.is_some();
                match &fence {
                    Some(open) if closes(trimmed, open) => fence = None,
                    Some(_) => {}
                    None => fence = open_fence(trimmed),
                }
                // An example answers nothing (#469). A list item in one is still a question,
                // or a fence nobody closed would hide the real ones below it.
                if fenced {
                    read_question_line(line, spec, &mut None);
                } else {
                    read_question_line(line, spec, &mut open_question);
                }
            }
            None => {
                if !line.trim().is_empty() {
                    spec.raw.push((*line).to_string());
                }
            }
        }
    }

    spec.requirement_rows = requirement_rows(&requirements);
    spec.requirements = join_trimmed(requirements);
    spec.constraints = join_trimmed(constraints);
    spec.decisions = join_trimmed(decisions);
}

/// A checklist line under Acceptance criteria, or a line this parser cannot classify.
fn read_criterion_line(line: &str, spec: &mut ParsedSpec) {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return;
    }
    match parse_checklist_item(trimmed) {
        Some((met, rest)) => {
            let (rest, test_name, req_refs) = extract_parentheticals(rest);
            let (id, text) = split_id(&rest, 'C');
            spec.criteria.push(SpecCriterion {
                id,
                text: text.to_string(),
                met,
                test_name,
                req_refs,
            });
        }
        None => spec.raw.push(line.to_string()),
    }
}

/// `- [ ] text` or `- [x] text`, `*` accepted for the bullet the same as `-` because both
/// are ordinary CommonMark list markers. Returns whether the box is checked and the text
/// after it, or `None` when the line is not shaped like a checklist item at all.
fn parse_checklist_item(line: &str) -> Option<(bool, &str)> {
    let rest = line.strip_prefix('-').or_else(|| line.strip_prefix('*'))?;
    let rest = rest.strip_prefix(' ')?.trim_start();
    let rest = rest.strip_prefix('[')?;
    let mark = rest.chars().next()?;
    let rest = rest.get(mark.len_utf8()..)?.strip_prefix(']')?;
    match mark {
        ' ' => Some((false, rest.trim_start())),
        'x' | 'X' => Some((true, rest.trim_start())),
        // Anything else in the brackets is not one of the two states this format
        // defines, so the line is left for `raw` rather than guessed at.
        _ => None,
    }
}

/// A line under Open questions: a new question, a `resolution:` for the one above it, or
/// a line this parser cannot classify.
fn read_question_line(line: &str, spec: &mut ParsedSpec, open_question: &mut Option<usize>) {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return;
    }
    if let Some(rest) = trimmed
        .strip_prefix('-')
        .or_else(|| trimmed.strip_prefix('*'))
    {
        spec.questions.push(Question {
            text: rest.trim_start().to_string(),
            resolution: None,
        });
        *open_question = Some(spec.questions.len() - 1);
        return;
    }
    if let Some(rest) = strip_ci_prefix(trimmed, "resolution:") {
        // An empty answer is no answer: it falls through to `raw`, and the question stays
        // open, as the host's Resolve box already refuses a blank one (#251).
        if let (Some(idx), false) = (*open_question, rest.trim().is_empty()) {
            spec.questions[idx].resolution = Some(rest.trim().to_string());
            return;
        }
    }
    spec.raw.push(line.to_string());
}

/// Strip `prefix` from the front of `s`, ignoring ASCII case: `resolution:` is a word a
/// person types by hand and is as likely to arrive `Resolution:` as not.
fn strip_ci_prefix<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let boundary = s.is_char_boundary(prefix.len()).then_some(prefix.len())?;
    s[..boundary]
        .eq_ignore_ascii_case(prefix)
        .then(|| &s[boundary..])
}

// The literal patterns below cannot fail to compile; see `parse.rs`'s note on why the
// `unwrap` is still named rather than silenced by a shorter route.
#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static TRAILING_MARK: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"(?i)\((tests?|for):\s*((?:[^()]|\([^()]*\))*?)\s*\)\s*$").unwrap()
});

#[allow(
    clippy::unwrap_used,
    reason = "literal pattern; see parse.rs's note on this shape"
)]
static ID_PREFIX: LazyLock<regex::Regex> =
    LazyLock::new(|| regex::Regex::new(r"^([A-Za-z])(\d+):\s*").unwrap());

/// Split a criterion's trailing `(test: ...)` and `(for: ...)` parentheticals out of its
/// text, in either order: the test it names and the requirement ids it is for, upper-cased
/// so `r1` and `R1` are one id. Text with neither is returned unchanged.
fn extract_parentheticals(text: &str) -> (String, Option<String>, Vec<String>) {
    let mut rest = text.to_string();
    let mut test_name = None;
    let mut req_refs = Vec::new();
    while let Some(caps) = TRAILING_MARK.captures(&rest) {
        let (Some(whole), Some(kind), Some(value)) = (caps.get(0), caps.get(1), caps.get(2)) else {
            break;
        };
        let value = value.as_str().trim().trim_matches('`').trim();
        if kind.as_str().eq_ignore_ascii_case("for") {
            if req_refs.is_empty() {
                req_refs = value
                    .split(',')
                    .map(|id| id.trim().trim_matches('`').trim().to_ascii_uppercase())
                    .filter(|id| !id.is_empty())
                    .collect();
            }
        } else if test_name.is_none() && !value.is_empty() {
            test_name = Some(value.to_string());
        }
        let start = whole.start();
        rest.truncate(start);
        rest.truncate(rest.trim_end().len());
    }
    (rest, test_name, req_refs)
}

/// An `R1:` or `C1:` prefix, when `text` opens with one for `letter`: the id upper-cased and
/// the text after it. Any other text has no id and is returned whole.
fn split_id(text: &str, letter: char) -> (Option<String>, &str) {
    match ID_PREFIX.captures(text) {
        Some(caps)
            if caps
                .get(1)
                .is_some_and(|l| l.as_str().eq_ignore_ascii_case(&letter.to_string())) =>
        {
            let id = format!("{}{}", letter, caps.get(2).map_or("", |n| n.as_str()));
            let after = caps.get(0).map_or(0, |m| m.end());
            (Some(id), &text[after..])
        }
        _ => (None, text),
    }
}

/// The Requirements section a line at a time: a list marker is not part of the text, and
/// a blank line is no requirement.
fn requirement_rows(lines: &[&str]) -> Vec<Requirement> {
    lines
        .iter()
        .map(|line| line.trim())
        .filter(|line| !line.is_empty())
        .map(|line| {
            let line = line
                .strip_prefix("- ")
                .or_else(|| line.strip_prefix("* "))
                .unwrap_or(line)
                .trim_start();
            let (id, text) = split_id(line, 'R');
            Requirement {
                id,
                text: text.to_string(),
            }
        })
        .collect()
}

/// An ATX heading (`#` through `######`), read for its text alone.
fn heading_text(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    let hashes = trimmed.chars().take_while(|c| *c == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = trimmed.get(hashes..)?;
    // CommonMark requires a space or tab (or end of line) after the run of `#`s, so
    // `#!/bin/sh` inside a fenced example is never mistaken for a heading.
    if !rest.is_empty() && !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    Some(rest.trim())
}

/// Join a section's raw lines back into prose: the blank lines a person leaves around a
/// heading are trimmed from each end, and everything between is kept exactly as
/// written, blank lines included, the same way `notebook::parse` keeps prose verbatim.
fn join_trimmed(lines: Vec<&str>) -> String {
    let Some(start) = lines.iter().position(|l| !l.trim().is_empty()) else {
        return String::new();
    };
    let end = lines
        .iter()
        .rposition(|l| !l.trim().is_empty())
        .unwrap_or(start);
    lines[start..=end].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    /// A spec file on disk, because [`parse`] takes a path (the caller always has one,
    /// never a string), and a fixture that skipped the filesystem would not be testing
    /// what the caller actually does.
    fn write(dir: &TempDir, name: &str, body: &str) -> std::path::PathBuf {
        let path = dir.path().join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("parent directories");
        }
        fs::write(&path, body).expect("write the fixture");
        path
    }

    const FULL: &str = "---\n\
        id: spec_0192abc\n\
        title: The work model and the board\n\
        repos:\n  - tervin\n  - tervin-work\n\
        execution_mode: supervised_multi_agent\n\
        skill_profile: rust-backend\n\
        ---\n\
        \n\
        ## Requirements\n\
        \n\
        A Spec is a file with state in SQLite.\n\
        A Task is a card that can be launched.\n\
        \n\
        ## Acceptance criteria\n\
        \n\
        - [x] The parser reads every section (test: `a_file_with_every_section_parses`)\n\
        - [ ] Unclassified lines are kept, not dropped\n\
        \n\
        ## Open questions\n\
        \n\
        - Should Runs share the Ledger's own command?\n  resolution: No, section 6 keeps them apart.\n\
        - What happens to a Spec with no Tasks left?\n\
        \n\
        ## Constraints\n\
        \n\
        No em-dash on any added line.\n\
        \n\
        ## Decisions\n\
        \n\
        R3: the transition table is Tervin's, seeded from SCF's.\n";

    #[test]
    fn a_file_with_every_section_parses() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, ".tervin/specs/work-model.md", FULL);
        let parsed = parse(&path);

        assert!(parsed.read_problem.is_none(), "{:?}", parsed.read_problem);
        assert!(
            parsed.frontmatter_problem.is_none(),
            "{:?}",
            parsed.frontmatter_problem
        );
        assert_eq!(
            parsed.frontmatter.id.as_ref().map(SpecId::as_str),
            Some("spec_0192abc")
        );
        assert_eq!(
            parsed.frontmatter.title.as_deref(),
            Some("The work model and the board")
        );
        assert_eq!(parsed.frontmatter.repos, vec!["tervin", "tervin-work"]);
        assert_eq!(
            parsed.frontmatter.execution_mode,
            Some(ExecutionMode::SupervisedMultiAgent)
        );
        assert_eq!(
            parsed.frontmatter.skill_profile.as_deref(),
            Some("rust-backend")
        );

        assert_eq!(
            parsed.requirements,
            "A Spec is a file with state in SQLite.\nA Task is a card that can be launched."
        );
        assert_eq!(parsed.criteria.len(), 2);
        assert_eq!(parsed.questions.len(), 2);
        assert!(parsed.constraints.contains("No em-dash"));
        assert!(parsed.decisions.contains("R3:"));
        assert!(parsed.raw.is_empty(), "{:?}", parsed.raw);
    }

    #[test]
    fn a_criterion_naming_a_test_is_read_as_naming_it_rather_than_as_prose() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "named.md", FULL);
        let parsed = parse(&path);

        let named = &parsed.criteria[0];
        assert!(named.met, "the checked box was not read as met");
        assert_eq!(
            named.test_name.as_deref(),
            Some("a_file_with_every_section_parses")
        );
        assert_eq!(named.text, "The parser reads every section");

        let unnamed = &parsed.criteria[1];
        assert!(!unnamed.met);
        assert_eq!(unnamed.test_name, None);
        assert_eq!(unnamed.text, "Unclassified lines are kept, not dropped");
    }

    #[test]
    fn a_question_with_a_resolution_line_is_resolved_and_one_without_is_not() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "questions.md", FULL);
        let parsed = parse(&path);

        let resolved = &parsed.questions[0];
        assert!(resolved.is_resolved());
        assert_eq!(
            resolved.resolution.as_deref(),
            Some("No, section 6 keeps them apart.")
        );

        let open = &parsed.questions[1];
        assert!(!open.is_resolved());
        assert_eq!(open.resolution, None);
    }

    #[test]
    fn a_resolution_inside_a_code_fence_answers_nothing() {
        // #469: an example of the convention is not an answer to the question above it.
        for (open, close) in [("```text", "```"), ("~~~", "~~~"), ("  ````", "  ````")] {
            let source = format!(
                "## Open questions\n\n- Which store?\n{open}\n\
                 resolution: X\n{close}\n- Which port?\n{open}\nresolution: Y\n{close}\n  \
                 resolution: 4445\n"
            );
            let dir = TempDir::new().expect("a temporary directory");
            let parsed = parse(&write(&dir, "fenced.md", &source));

            assert_eq!(parsed.questions.len(), 2, "{:?}", parsed.questions);
            assert_eq!(parsed.questions[0].resolution, None, "{open}");
            // The answer after the example is the answer.
            assert_eq!(parsed.questions[1].resolution.as_deref(), Some("4445"));
            assert!(parsed.raw.iter().any(|line| line == "resolution: X"));
        }
    }

    #[test]
    fn a_fence_that_never_closes_hides_no_question_and_ends_at_the_next_heading() {
        let source = "## Open questions\n\n- One?\n```\nresolution: X\n- Two?\n\
            \n## Decisions\n\nNone.\n\n## Open questions\n\n- Three?\n  resolution: Z\n";
        let dir = TempDir::new().expect("a temporary directory");
        let parsed = parse(&write(&dir, "unclosed.md", source));
        let answers: Vec<_> = parsed
            .questions
            .iter()
            .map(|q| (q.text.as_str(), q.resolution.as_deref()))
            .collect();
        assert_eq!(
            answers,
            [("One?", None), ("Two?", None), ("Three?", Some("Z"))]
        );
    }

    #[test]
    fn an_unrecognised_heading_keeps_its_lines_under_raw_and_the_rest_still_parses() {
        let source = "## Requirements\n\
            \n\
            Read the file.\n\
            \n\
            ## Threat model\n\
            \n\
            A hostile .tervin/ is untrusted input.\n\
            \n\
            ## Constraints\n\
            \n\
            No em-dash.\n";
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "unrecognised.md", source);
        let parsed = parse(&path);

        assert_eq!(parsed.requirements, "Read the file.");
        assert_eq!(parsed.constraints, "No em-dash.");
        assert_eq!(
            parsed.raw,
            vec![
                "## Threat model".to_string(),
                "A hostile .tervin/ is untrusted input.".to_string(),
            ]
        );
    }

    #[test]
    fn a_file_with_no_frontmatter_parses_into_the_body_alone() {
        let source = "## Requirements\n\nJust the body.\n";
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "no-frontmatter.md", source);
        let parsed = parse(&path);

        assert_eq!(parsed.frontmatter, Frontmatter::default());
        assert!(parsed.frontmatter_problem.is_none());
        assert_eq!(parsed.requirements, "Just the body.");
        assert!(parsed.raw.is_empty(), "{:?}", parsed.raw);
    }

    #[test]
    fn a_file_that_is_only_frontmatter_parses_with_an_empty_body() {
        let source = "---\nid: spec_only\ntitle: Nothing but the header\n---\n";
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "frontmatter-only.md", source);
        let parsed = parse(&path);

        assert!(parsed.frontmatter_problem.is_none());
        assert_eq!(
            parsed.frontmatter.id.as_ref().map(SpecId::as_str),
            Some("spec_only")
        );
        assert_eq!(parsed.requirements, "");
        assert!(parsed.criteria.is_empty());
        assert!(parsed.questions.is_empty());
        assert!(parsed.raw.is_empty(), "{:?}", parsed.raw);
    }

    #[test]
    fn an_empty_file_parses_into_the_empty_document_rather_than_an_error() {
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "empty.md", "");
        let parsed = parse(&path);

        assert!(parsed.read_problem.is_none(), "{:?}", parsed.read_problem);
        assert_eq!(parsed, ParsedSpec::default());
    }

    #[test]
    fn a_file_whose_frontmatter_is_malformed_says_so_without_throwing_away_the_body() {
        let source = "---\n\
            id: [unterminated\n\
            ---\n\
            \n\
            ## Requirements\n\
            \n\
            This still has to be readable.\n";
        let dir = TempDir::new().expect("a temporary directory");
        let path = write(&dir, "malformed.md", source);
        let parsed = parse(&path);

        assert_eq!(
            parsed.frontmatter,
            Frontmatter::default(),
            "a value read from broken YAML would be a guess, not frontmatter"
        );
        assert!(parsed.frontmatter_problem.is_some());
        assert_eq!(parsed.requirements, "This still has to be readable.");
    }

    #[test]
    fn a_missing_file_is_reported_rather_than_panicking() {
        let dir = TempDir::new().expect("a temporary directory");
        let parsed = parse(&dir.path().join("does-not-exist.md"));
        assert!(parsed.read_problem.is_some());
        assert_eq!(parsed.requirements, "");
    }

    // Spec 023 US2: the two optional marks, `R1:` and `C1: ... (for: R1)`.

    fn criteria_of(source: &str) -> Vec<SpecCriterion> {
        parse_str(&format!("## Acceptance criteria\n\n{source}\n")).criteria
    }

    #[test]
    fn an_r_prefixed_requirement_line_has_its_id() {
        let parsed = parse_str(
            "## Requirements\n\n- R1: A Spec names its requirements.\n- r2: Lower case is read.\n",
        );
        assert_eq!(
            parsed.requirement_rows,
            vec![
                Requirement {
                    id: Some("R1".into()),
                    text: "A Spec names its requirements.".into()
                },
                Requirement {
                    id: Some("R2".into()),
                    text: "Lower case is read.".into()
                },
            ]
        );
    }

    #[test]
    fn an_unprefixed_requirement_line_has_no_id_and_the_prose_join_is_unchanged() {
        let source = "## Requirements\n\nA Spec is a file.\n- R1: It has ids.\n";
        let parsed = parse_str(source);
        assert_eq!(parsed.requirements, "A Spec is a file.\n- R1: It has ids.");
        assert_eq!(
            parsed.requirement_rows,
            vec![
                Requirement {
                    id: None,
                    text: "A Spec is a file.".into()
                },
                Requirement {
                    id: Some("R1".into()),
                    text: "It has ids.".into()
                },
            ]
        );
    }

    #[test]
    fn a_c_prefixed_criterion_carries_its_id_and_req_refs() {
        let criteria =
            criteria_of("- [ ] C2: The panel draws a row (for: R1, R3) (test: x.test.ts::row)");
        assert_eq!(
            criteria,
            vec![SpecCriterion {
                id: Some("C2".into()),
                text: "The panel draws a row".into(),
                met: false,
                test_name: Some("x.test.ts::row".into()),
                req_refs: vec!["R1".into(), "R3".into()],
            }]
        );
    }

    #[test]
    fn for_is_read_case_insensitive_with_or_without_backticks_and_stripped_from_the_text() {
        for line in [
            "- [x] C1: text (for: r1)",
            "- [x] C1: text (FOR: `R1`)",
            "- [x] C1: text (For:R1)",
        ] {
            let criteria = criteria_of(line);
            assert_eq!(criteria.len(), 1, "{line}");
            assert_eq!(criteria[0].req_refs, vec!["R1".to_string()], "{line}");
            assert_eq!(criteria[0].text, "text", "{line}");
            assert!(criteria[0].met, "{line}");
        }
    }

    #[test]
    fn for_and_test_parentheticals_are_read_in_either_order() {
        for line in [
            "- [ ] C1: text (for: R1) (test: `a_name`)",
            "- [ ] C1: text (test: `a_name`) (for: R1)",
        ] {
            let criteria = criteria_of(line);
            assert_eq!(criteria[0].text, "text", "{line}");
            assert_eq!(criteria[0].test_name.as_deref(), Some("a_name"), "{line}");
            assert_eq!(criteria[0].req_refs, vec!["R1".to_string()], "{line}");
        }
    }

    #[test]
    fn a_test_name_holding_parentheses_is_still_read_beside_for() {
        let criteria = criteria_of("- [ ] C1: Retry (for: R1) (test: suite::retry (offline))");
        assert_eq!(criteria[0].text, "Retry");
        assert_eq!(
            criteria[0].test_name.as_deref(),
            Some("suite::retry (offline)")
        );
        assert_eq!(criteria[0].req_refs, vec!["R1".to_string()]);
    }

    #[test]
    fn an_unmarked_file_parses_exactly_as_before() {
        let parsed = parse_str(FULL);
        assert_eq!(
            parsed.criteria,
            vec![
                SpecCriterion {
                    id: None,
                    text: "The parser reads every section".into(),
                    met: true,
                    test_name: Some("a_file_with_every_section_parses".into()),
                    req_refs: Vec::new(),
                },
                SpecCriterion {
                    id: None,
                    text: "Unclassified lines are kept, not dropped".into(),
                    met: false,
                    test_name: None,
                    req_refs: Vec::new(),
                },
            ]
        );
        assert_eq!(
            parsed.requirements,
            "A Spec is a file with state in SQLite.\nA Task is a card that can be launched."
        );
        assert!(parsed.requirement_rows.iter().all(|r| r.id.is_none()));
        // A line that only looks like a prefix stays text: `R3:` under Decisions is prose.
        assert!(parsed.decisions.starts_with("R3:"));
    }
}
