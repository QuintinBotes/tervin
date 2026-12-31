//! Spec-kit's features, read beside Tervin's own Specs (spec 001).
//!
//! `specs/NNN-*/` belongs to spec-kit and arrives with the clone. A
//! feature has no row on the board: what is listed is what is on disk when it is asked for.
//! A person may import a feature's `tasks.md`, which files a Task for each of its lines and
//! starts none of them. Two things write under `specs/`, each on a person's press:
//! [`save_ticks`] ticks lines of that file, and [`save_answers`] adds the answers a person gave
//! here to `spec.md`'s Clarifications (spec 032 US2). Until that Save is on disk the question is
//! open, because the file is what is asked and never the decision row.
//! The grammar is `block_engine::speckit`'s; this composes the paths and holds them, each
//! directory opened below the project by descriptor with no link followed, each file opened
//! in its directory the same way and bounded by `work::read_snapshot`. The feature's name is
//! the one part a window supplies, and `feature_key` admits no separator and no dot.

use std::collections::HashSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use block_engine::speckit::{
    feature_key, normalise, parse_spec, parse_tasks, Fences, Question, SpeckitSpec, Story,
    TaskLine, TasksFile,
};
use block_engine::workspace_dir::{MAX_MEMBERS, MAX_MEMBER_BYTES};
use serde::Serialize;
use tervin_core::paths::CheckedDir;
use tervin_core::work::Requirement;
use tervin_work::{
    unticked, Decision, DecisionSource, ExecutionMode, MoveActor, SpecId, SpecStatus,
    SpeckitImport, SpeckitLine, SpeckitTask, Store as Board, TaskStatus,
};

use crate::clarify::{Asked, Question as AskedQuestion};
use crate::commands::{CommandError, Result};
use crate::work::{
    decided_at, expected_project, key_prefix, project_key, read_snapshot, spec_operation,
    DecisionView, Finding, GrillAsk, QuestionAnswer, QuestionResolved, SpecCriterion, SpecDetail,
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
pub fn list(root: &Path, asked: &Asked) -> Vec<SpecSummary> {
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
        .filter_map(|feature| Some(Feature::open(&project, feature)?.asking(asked)))
        .map(|feature| SpecSummary {
            listing_truncated: truncated,
            ..feature.summary()
        })
        .collect()
}

/// One feature in full, and what the board holds of it.
pub fn read(board: &Board, root: &Path, feature: &str, asked: &Asked) -> Result<SpecDetail> {
    let project = project_key(root);
    let feature = Feature::named(&project, feature)?.asking(asked);
    let held = feature.held(board)?;
    let (tasks_md, unread) = match feature.tasks_text() {
        Ok(text) => (Some(compare(&parse_tasks(&text), &held)), None),
        Err(_) if !feature.facts.tasks => (None, None),
        Err(problem) => (None, Some(problem.message)),
    };
    let decided = feature.decided(board)?;
    let view = |id: &String, written: &dyn Fn(&Decision) -> bool| {
        let given = decided.iter().find(|decision| decision.question_ref == *id);
        given.map(|decision| DecisionView {
            written_to_file: written(decision),
            ..DecisionView::from(decision)
        })
    };
    let mut questions: Vec<SpecQuestionView> = feature
        .questions()
        .into_iter()
        .map(|question| {
            let id = feature.question_ref(question);
            SpecQuestionView {
                asked: None,
                decision: view(&id, &|decision| is_written(question, decision)),
                id,
                text: question.text.clone(),
                // The file's answer and never the row's: one that is not saved is open.
                resolution: question.resolution.clone(),
                resolved_at: None,
                source: DecisionSource::SpeckitMarker,
            }
        })
        .collect();
    questions.extend(feature.asked.iter().map(|question| SpecQuestionView {
        id: question.question_ref.clone(),
        text: question.text.clone(),
        resolution: feature.spec.answer_to(&question.text).map(str::to_string),
        resolved_at: None,
        source: DecisionSource::Clarify,
        decision: view(&question.question_ref, &|decision| feature.holds(decision)),
        asked: question.ask.clone().map(|ask| GrillAsk {
            task_key: None,
            question: Some(ask),
        }),
    }));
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
            req_refs: ids_named(&line.text, "FR-"),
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
    let trace = tervin_work::traceability::rows(&requirement_rows, &criteria, &linked, &[], "");
    findings.extend(crate::work::traceability_findings(
        &requirement_rows,
        &criteria,
        &linked,
    ));
    let of_tasks: Vec<_> = held
        .iter()
        .map(|task| (task.task_id.clone(), task.key.clone()))
        .collect();
    Ok(SpecDetail {
        decided: crate::work::decided_rows(board, feature.settled(decided), &of_tasks)?,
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
        questions,
        constraints: String::new(),
        decisions: String::new(),
        raw: Vec::new(),
        read_problem: feature.problem.clone().or(unread).or(asked.problem.clone()),
        frontmatter_problem: None,
        findings,
        task_count: held.len(),
        tasks_md,
        text: feature.text,
        requirement_rows,
        trace,
    })
}

/// How many of a feature's questions are open, or why its `spec.md` could not be read. A feature
/// whose file is gone asks nothing.
pub(crate) fn open_questions(
    project: &str,
    feature: &str,
    asked: &Asked,
) -> std::result::Result<usize, String> {
    let Some(feature) = Feature::open(project, feature) else {
        return Ok(0);
    };
    match feature.problem {
        Some(problem) => Err(problem),
        None => Ok(feature.asking(asked).open_questions()),
    }
}

/// The answers given here that a feature's `spec.md` holds, for a launch's prompt.
pub(crate) fn saved(board: &Board, project: &str, feature: &str) -> Result<Vec<Decision>> {
    let Some(feature) = Feature::open(project, feature) else {
        return Ok(Vec::new());
    };
    let settled = feature.settled(feature.decided(board)?);
    Ok(settled
        .into_iter()
        .filter_map(|(decision, asked)| (asked == Some(true)).then_some(decision))
        .collect())
}

fn unreadable(feature: &Feature) -> CommandError {
    CommandError::new(
        "spec_unreadable",
        feature
            .problem
            .clone()
            .unwrap_or_else(|| "spec.md could not be read.".to_string()),
    )
}

/// Refuse a feature that is not here, or whose `spec.md` cannot be read.
pub(crate) fn readable(project: &str, feature: &str) -> Result<()> {
    let feature = Feature::named(project, feature)?;
    feature
        .hash()
        .map(|_| ())
        .ok_or_else(|| unreadable(&feature))
}

/// Whether a question of these words reads back as itself from a Clarifications bullet, and as
/// nothing else: one that did not could be answered and never saved.
pub(crate) fn reads_back(words: &str) -> bool {
    let read = parse_spec(&format!("## Clarifications\n\n{}\n", bullet(words, "x")));
    read.questions.is_empty() && read.clarified == [(normalise(words), "x".to_string())]
}

fn bullet(question: &str, answer: &str) -> String {
    format!("- Q: {question} \u{2192} A: {answer}")
}

/// Record a person's answer to one of a feature's markers, or to a Clarify's question. No file is touched, and the question
/// stays open until [`save_answers`] has written the answer into `spec.md`.
pub fn resolve(
    board: &Board,
    root: &Path,
    request: &QuestionAnswer,
    answer: &str,
    asked: &Asked,
) -> Result<QuestionResolved> {
    let not_here = || {
        CommandError::new(
            "no_such_question",
            "That question is no longer asked here. Check the file again.",
        )
    };
    // Two checkouts of one repository hold the same file, so its digest does not say which.
    let project = expected_project(root, request.expected_project.as_deref().unwrap_or(""))?;
    let _operation = spec_operation(board)?;
    let (name, _) = request.question_ref.split_once('#').ok_or_else(not_here)?;
    let feature = Feature::named(&project, name)?.asking(asked);
    let shown = feature.hash().ok_or_else(|| unreadable(&feature))?;
    if shown != request.shown_sha256 {
        return Err(CommandError::new(
            "spec_changed",
            "This file changed since it was read, so the question was not answered. Check the \
             file again, and answer what it asks now.",
        ));
    }
    let (question, in_the_file) = if request.source == DecisionSource::Clarify {
        let question = feature
            .asked
            .iter()
            .find(|question| question.question_ref == request.question_ref)
            .ok_or_else(not_here)?;
        let offered = |label: &String| {
            let ask = question.ask.as_ref();
            ask.is_some_and(|ask| ask.options.iter().any(|option| option.label == *label))
        };
        if request.chosen_option.as_ref().is_some_and(|o| !offered(o)) {
            return Err(CommandError::new(
                "no_such_option",
                "That question does not offer this option. Check the file again.",
            ));
        }
        let held = feature.spec.answer_to(&question.text).is_some();
        (question.text.clone(), held)
    } else {
        let question = feature
            .questions()
            .into_iter()
            .find(|question| feature.question_ref(question) == request.question_ref)
            .ok_or_else(not_here)?;
        (question.text.clone(), question.resolution.is_some())
    };
    let given = feature.decided(board)?;
    if let Some(given) = given
        .iter()
        .find(|d| d.question_ref == request.question_ref)
    {
        return Err(decided_at(given.created_at));
    }
    if in_the_file {
        return Err(CommandError::new(
            "already_decided",
            "Already answered in the file. To change it, write the question again in the spec in \
             different words.",
        ));
    }
    let decision = Decision {
        id: tervin_work::mint_id("dec"),
        project_root: feature.project.clone(),
        source: request.source,
        question_ref: request.question_ref.clone(),
        question_sha256: block_engine::run::spec_hash(&question),
        question,
        chosen_option: request.chosen_option.clone(),
        answer: answer.to_string(),
        // A feature has no board row for an approval to be taken off.
        spec_id: None,
        task_id: None,
        unblocks: Vec::new(),
        foreign_id: None,
        written_to_file_at: None,
        actor: MoveActor::Person,
        created_at: tervin_core::now(),
    };
    board.record_decision(&decision).map_err(|e| match e {
        tervin_work::WorkError::AlreadyDecided { at } => decided_at(at),
        other => CommandError::new("board_unwritable", other),
    })?;
    let (spec, reread_problem) = match read(board, root, &feature.name, asked) {
        Ok(detail) => (Some(detail), None),
        Err(e) => (None, Some(e.message)),
    };
    Ok(QuestionResolved {
        decision: Some(DecisionView::from(&decision)),
        spec,
        reread_problem,
    })
}

/// Write every answer given here that `spec.md` does not hold into its Clarifications, and say
/// how many. `shown` is the digest of the file the person was looking at.
///
/// It runs on a person's press and at no other time. Which answers are unsaved is read from the
/// file and not from the rows, so a bullet somebody took out again is written again and one
/// whose row was never marked is not written twice.
pub fn save_answers(
    board: &Board,
    root: &Path,
    expected: &str,
    feature: &str,
    shown: &str,
) -> Result<usize> {
    let project = expected_project(root, expected)?;
    // One Save at a time, from the read to the rename: two that both compared the file before
    // either replaced it would each report success and leave one's answers.
    let _operation = spec_operation(board)?;
    let feature = Feature::named(&project, feature)?;
    if feature.hash().ok_or_else(|| unreadable(&feature))? != shown {
        return Err(CommandError::new(
            "file_changed",
            "spec.md changed since it was shown, so nothing was written and the answers are \
             still unsaved. Check the file again, then save.",
        ));
    }
    let decided = feature.decided(board)?;
    let mut saved = feature.spec.questions.clone();
    let mut bullets = Vec::new();
    let mut clarified = Vec::new();
    // In the order they were given, which is the order a clarify session writes its own.
    for decision in &decided {
        let answer = one_line(&decision.answer);
        if decision.source == DecisionSource::Clarify {
            if feature.spec.answer_to(&decision.question).is_none() {
                bullets.push(bullet(&decision.question, &answer));
                clarified.push((normalise(&decision.question), answer));
            }
            continue;
        }
        let mut asked = saved
            .iter_mut()
            .filter(|question| feature.question_ref(question) == decision.question_ref)
            .peekable();
        let Some(question) = asked
            .peek()
            .filter(|question| question.resolution.is_none())
        else {
            continue;
        };
        bullets.push(bullet(&question.text, &answer));
        asked.for_each(|question| question.resolution = Some(answer.clone()));
    }
    if bullets.is_empty() {
        return Err(CommandError::new(
            "nothing_to_save",
            "spec.md already holds every answer given here.",
        ));
    }
    let now = tervin_core::now();
    let today = now.local().strftime("%Y-%m-%d").to_string();
    let text = with_clarifications(&feature.text, &today, &bullets);
    // Read back before it is written: an answer holding a marker of its own, or a file whose
    // last code fence never closes, would otherwise be reported saved and still read as open.
    let after = parse_spec(&text);
    // A Clarify's question written around an open marker's words answers that marker too, as one a
    // clarify session writes does.
    let as_meant = |(now, meant): (&Question, &Question)| {
        now == meant
            || (now.text == meant.text
                && meant.resolution.is_none()
                && clarified
                    .iter()
                    .any(|(_, answer)| Some(answer) == now.resolution.as_ref()))
    };
    if after.questions.len() != saved.len()
        || !after.questions.iter().zip(&saved).all(as_meant)
        || !clarified.iter().all(|new| after.clarified.contains(new))
    {
        return Err(CommandError::new(
            "clarification_unreadable",
            "spec.md would not read back with these answers in it, so nothing was written and \
             they are still unsaved. Write them under Clarifications in the file yourself.",
        ));
    }
    // Past what Tervin reads, the file and every question in it would be out of sight.
    if text.len() as u64 > MAX_MEMBER_BYTES {
        return Err(CommandError::new(
            "spec_too_large",
            format!(
                "With these answers spec.md would be {} bytes, more than the {MAX_MEMBER_BYTES} \
                 Tervin reads, so nothing was written and they are still unsaved.",
                text.len()
            ),
        ));
    }
    feature.replace("spec.md", &feature.text, &text)?;

    let written: Vec<String> = decided
        .iter()
        .filter(|decision| match decision.source {
            DecisionSource::Clarify => {
                after.answer_to(&decision.question) == Some(one_line(&decision.answer).as_str())
            }
            _ => saved.iter().any(|question| {
                feature.question_ref(question) == decision.question_ref
                    && is_written(question, decision)
            }),
        })
        .map(|decision| decision.id.clone())
        .collect();
    // The answers are in the file, which is what decides they are saved. A row left unmarked is
    // marked by the next Save and changes nothing drawn, so it is no reason to report a failure.
    if let Err(e) = board.mark_decisions_written(&written, now) {
        tracing::warn!("a saved answer's row was not marked as written: {e}");
    }
    Ok(bullets.len())
}

/// Whether the file's answer to a question is the one a person gave here.
fn is_written(question: &Question, decision: &Decision) -> bool {
    question.resolution.as_deref() == Some(one_line(&decision.answer).as_str())
}

/// A bullet is one line, so an answer's line ends are spaces in it. Nothing else of it changes.
fn one_line(text: &str) -> String {
    text.split(['\n', '\r'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// `text` with `bullets` under today's session of its Clarifications, in the form
/// `/speckit-clarify` writes (`specs/032-decisions/contracts/speckit-clarifications.md`), and
/// every byte it already had.
fn with_clarifications(text: &str, today: &str, bullets: &[String]) -> String {
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    // A heading inside a code fence is an example of one, as the parser reads it.
    let mut fences = Fences::default();
    let headings: Vec<(usize, &str)> = lines
        .iter()
        .enumerate()
        .filter(|(_, line)| !fences.is_code(line) && line.starts_with('#'))
        .map(|(at, line)| (at, line.trim_end()))
        .collect();
    // Where what starts at `from` ends: the next heading `ends` accepts, or the file's end.
    let end_of = |from: usize, ends: &dyn Fn(&str) -> bool| {
        headings
            .iter()
            .find(|(at, heading)| *at > from && ends(heading))
            .map_or(lines.len(), |(at, _)| *at)
    };
    // A heading below a session's own level is part of that session.
    let block = |heading: &str| !heading.starts_with("####");
    let section = |heading: &str| heading.starts_with("# ") || heading.starts_with("## ");
    let find = |wanted: &dyn Fn(&str) -> bool| {
        headings
            .iter()
            .find(|(_, heading)| wanted(heading))
            .map(|(at, _)| *at)
    };
    // The line after the last one between the two that is not blank.
    let after_text = |from: usize, to: usize| {
        (from..to)
            .rev()
            .find(|at| !lines[*at].trim().is_empty())
            .map_or(from, |at| at + 1)
    };

    let session = format!("### Session {today}");
    let (at, mut added) = match find(&|heading| heading == "## Clarifications") {
        Some(clarifications) => {
            let end = end_of(clarifications, &section);
            let within = |(at, _): &&(usize, &str)| *at > clarifications && *at < end;
            let mut inside = headings.iter().filter(within);
            if let Some((at, _)) = inside.clone().find(|(_, heading)| *heading == session) {
                let at = after_text(*at, end_of(*at, &block));
                let first = headings.iter().any(|(heading, _)| heading + 1 == at);
                (at, first.then(String::new).into_iter().collect())
            } else {
                let last = inside
                    .rfind(|(_, heading)| heading.starts_with("### Session"))
                    .map_or(clarifications, |(at, _)| *at);
                let at = after_text(last, end_of(last, &block));
                (at, vec![String::new(), session, String::new()])
            }
        }
        None => {
            let before = match find(&|heading| heading == "## Context") {
                Some(context) => end_of(context, &section),
                None => find(&|heading| heading.starts_with("## User Scenarios & Testing"))
                    .unwrap_or(lines.len()),
            };
            let title = "## Clarifications".to_string();
            (before, vec![title, String::new(), session, String::new()])
        }
    };
    let opens_section = added.first().is_some_and(|line| !line.is_empty());
    let follows = lines.get(at).is_some_and(|line| !line.trim().is_empty());
    if opens_section && at > 0 && !lines[at - 1].trim().is_empty() {
        added.insert(0, String::new());
    }
    let opens_block = !added.is_empty();
    added.extend(bullets.iter().cloned());
    if opens_block && follows {
        added.push(String::new());
    }

    // The file's own line end, so a Windows file is not left holding two kinds.
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut out: String = lines[..at].concat();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push_str(newline);
    }
    for line in added {
        out.push_str(&line);
        out.push_str(newline);
    }
    out.extend(lines[at..].iter().copied());
    out
}

/// Every `<prefix><digits>` a line's text names, in order and once each.
fn ids_named(text: &str, prefix: &str) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for (at, _) in text.match_indices(prefix) {
        // `NFR-001` names another kind of requirement, not FR-001.
        if text[..at]
            .chars()
            .next_back()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        {
            continue;
        }
        let digits: String = text[at + prefix.len()..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        // `SC-001draft` is no criterion's id either.
        if text[at + prefix.len() + digits.len()..]
            .chars()
            .next()
            .is_some_and(char::is_alphanumeric)
        {
            continue;
        }
        let id = format!("{prefix}{digits}");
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
    // A line filed without the criteria it names is never given them by a later import.
    if let Some(problem) = feature.problem {
        return Err(CommandError::new("spec_unreadable", problem));
    }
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

/// The criterion ids the `spec.md` of an imported Task's feature writes, or `None` for a Task no
/// feature's line made.
pub(crate) fn criterion_ids(
    board: &Board,
    task: &tervin_work::Task,
) -> Result<Option<HashSet<String>>> {
    let Some(name) = imported_from(board, task)? else {
        return Ok(None);
    };
    let feature = Feature::named(&task.project_root, &name)?;
    if let Some(problem) = feature.problem {
        return Err(CommandError::new("spec_unreadable", problem));
    }
    Ok(Some(
        feature
            .spec
            .criteria()
            .map(|line| line.id.clone())
            .collect(),
    ))
}

/// The feature whose line an imported Task was made of.
fn imported_from(board: &Board, task: &tervin_work::Task) -> Result<Option<String>> {
    Ok(board
        .speckit_tasks(&task.project_root)
        .map_err(|e| CommandError::new("board_unreadable", e))?
        .into_iter()
        .find(|held| held.task_id == task.id)
        .map(|held| held.feature))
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
    let feature =
        imported_from(board, task)?.and_then(|name| feature_key(&name).map(|key| key.dir));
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
    feature.replace("tasks.md", &text, &ticked)?;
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
    /// What a Clarify asked about it, where [`Self::asking`] was told.
    asked: Vec<AskedQuestion>,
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

    /// With what a Clarify asked about it, less what the file itself asks in the same words.
    fn asking(mut self, asked: &Asked) -> Self {
        let in_file: HashSet<String> = self
            .spec
            .questions
            .iter()
            .map(|question| normalise(&question.text))
            .collect();
        let new = |question: &&AskedQuestion| !in_file.contains(&normalise(&question.text));
        self.asked = asked.of(&self.name).iter().filter(new).cloned().collect();
        self
    }

    /// Whether the file holds this answer to a Clarify's question.
    fn holds(&self, decision: &Decision) -> bool {
        self.spec.answer_to(&decision.question) == Some(one_line(&decision.answer).as_str())
    }

    /// The digest of `spec.md` as it was read, or `None` where it could not be.
    fn hash(&self) -> Option<String> {
        self.problem
            .is_none()
            .then(|| block_engine::run::spec_hash(&self.text))
    }

    /// Its questions, two markers with one text being one question: the text is all that
    /// joins either to an answer.
    fn questions(&self) -> Vec<&Question> {
        let mut seen = HashSet::new();
        self.spec
            .questions
            .iter()
            .filter(|question| seen.insert(question.text.as_str()))
            .collect()
    }

    /// How many of them `spec.md` holds no answer to, whatever has been answered here.
    fn open_questions(&self) -> usize {
        let markers = self.questions();
        let open = markers.iter().filter(|q| q.resolution.is_none()).count();
        let asked = self.asked.iter();
        open + asked
            .filter(|q| self.spec.answer_to(&q.text).is_none())
            .count()
    }

    /// A question's key in the decision record. By its text, so a marker that moves to
    /// another line is the same question.
    fn question_ref(&self, question: &Question) -> String {
        let digest = block_engine::run::spec_hash(&question.text);
        format!("{}#{}", self.name, &digest[..12])
    }

    /// Every answer given here to this project's spec-kit markers, this feature's among them by
    /// [`Self::question_ref`], and to what a Clarify asked about this feature, in the order they
    /// were given.
    fn decided(&self, board: &Board) -> Result<Vec<Decision>> {
        let from = |source| {
            board
                .decisions_from(&self.project, source)
                .map_err(|e| CommandError::new("board_unreadable", e))
        };
        let mut decided = from(DecisionSource::SpeckitMarker)?;
        let own = |decision: &Decision| {
            decision.question_ref.split('#').next() == Some(self.name.as_str())
        };
        let markers = self.questions();
        for mut decision in from(DecisionSource::Clarify)?.into_iter().filter(own) {
            // The file asks it in the same words now, so it is that marker's one answer.
            let words = normalise(&decision.question);
            if let Some(same) = markers.iter().find(|q| normalise(&q.text) == words) {
                decision.source = DecisionSource::SpeckitMarker;
                decision.question_ref = self.question_ref(same);
                if decided
                    .iter()
                    .any(|d| d.question_ref == decision.question_ref)
                {
                    continue;
                }
            }
            decided.push(decision);
        }
        decided.sort_by_key(|decision| decision.created_at);
        Ok(decided)
    }

    /// Those of `decided` its `spec.md` holds, or held until the question was taken out of it, each
    /// with whether it is still asked, or `None` where the file could not be read to say. One that
    /// is asked and not written there is open.
    fn settled(&self, decided: Vec<Decision>) -> Vec<(Decision, Option<bool>)> {
        let questions = self.questions();
        let read = self.problem.is_none();
        decided
            .into_iter()
            .filter_map(|decision| {
                if decision.source == DecisionSource::Clarify {
                    // Its question is asked for as long as the file has the bullet that answers it.
                    let unread = !read && decision.written_to_file_at.is_some();
                    return (self.holds(&decision) || unread)
                        .then_some((decision, read.then_some(true)));
                }
                let of = |q: &&&Question| self.question_ref(q) == decision.question_ref;
                match questions.iter().find(of) {
                    Some(question) => {
                        is_written(question, &decision).then_some((decision, Some(true)))
                    }
                    None => {
                        let own =
                            decision.question_ref.split('#').next() == Some(self.name.as_str());
                        // Written by hand, or by a Save whose own note of it failed.
                        let held = decision.written_to_file_at.is_some()
                            || self
                                .spec
                                .clarifies(&decision.question, &one_line(&decision.answer));
                        (own && held).then_some((decision, read.then_some(false)))
                    }
                }
            })
            .collect()
    }

    /// Replace one of its files, where it still holds `was`, keeping its permissions.
    fn replace(&self, name: &str, was: &str, text: &str) -> Result<()> {
        let permissions = self
            .dir
            .open_file(OsStr::new(name))
            .and_then(|file| file.metadata())
            .map_err(|e| CommandError::new("write_failed", format!("{name}: {e}")))?
            .permissions();
        crate::commands::replace_beside(
            &self.path.with_file_name(name),
            text,
            Some(permissions),
            Some(was.as_bytes()),
            &|_, held| {
                crate::commands::is_directory_below(
                    Path::new(&self.project),
                    &["specs", &self.name],
                    held,
                )
            },
        )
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
            // One the spec does not write is no criterion: the line stays in the body as it is.
            criteria: ids_named(&task.line, "SC-")
                .into_iter()
                .filter_map(|id| {
                    let of = self.spec.criteria().find(|line| line.id == id)?;
                    let text = format!("{id}: {}", of.text);
                    Some((id, text))
                })
                .collect(),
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
            asked: Vec::new(),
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
            open_questions: self.open_questions(),
            criteria_total: self.spec.criteria().count(),
            criteria_met: 0,
            unparsed_lines: 0,
            problem: self.problem.clone(),
            listing_truncated: false,
            hash: self.hash(),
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

#[cfg(test)]
mod tests {
    use super::with_clarifications;

    const BULLET: &str = "- Q: how often? \u{2192} A: Twice";

    fn added(text: &str) -> String {
        with_clarifications(text, "2026-12-22", &[BULLET.to_string()])
    }

    #[test]
    fn clarifications_go_where_the_file_has_a_place_for_them() {
        let new = format!("## Clarifications\n\n### Session 2026-12-22\n\n{BULLET}\n");
        for (before, after) in [
            // Before the stories.
            (
                "# X\n\n",
                "## User Scenarios & Testing *(mandatory)*\n\nS\n",
            ),
            // After Context, whatever comes next, and not at a heading in a code fence.
            (
                "# X\n\n## Context\n\nC\n\n~~~md\n## Not one\n```\n## Nor this\n~~~\n\n",
                "## Design\n\n## User Scenarios & Testing\n",
            ),
        ] {
            assert_eq!(
                added(&format!("{before}{after}")),
                format!("{before}{new}\n{after}")
            );
        }
        // Neither: at the end, one blank line below what is there.
        assert_eq!(added("# X\n\ntext"), format!("# X\n\ntext\n\n{new}"));
        assert_eq!(
            added("# X\n\n## Context\n"),
            format!("# X\n\n## Context\n\n{new}")
        );
    }

    #[test]
    fn a_new_day_follows_the_last_session_and_one_day_is_one_session() {
        let old = "## Clarifications\n\n### Session 2026-11-03\n\n- Q: a \u{2192} A: b\n";
        let next = "\n## Requirements\n";
        let first = added(&format!("{old}{next}"));
        assert_eq!(
            first,
            format!("{old}\n### Session 2026-12-22\n\n{BULLET}\n{next}")
        );
        assert_eq!(
            added(&first),
            format!("{old}\n### Session 2026-12-22\n\n{BULLET}\n{BULLET}\n{next}")
        );
        // A session's own sub-heading stays in it.
        let old = "## Clarifications\n\n### Session 2026-11-03\n\n- x\n\n#### Why\n\ny\n";
        assert_eq!(
            added(old),
            format!("{old}\n### Session 2026-12-22\n\n{BULLET}\n")
        );
        // A section with nothing in it yet, and a session with nothing in it yet.
        assert_eq!(
            added("## Clarifications\n## Next\n"),
            format!("## Clarifications\n\n### Session 2026-12-22\n\n{BULLET}\n\n## Next\n")
        );
        assert_eq!(
            added("## Clarifications\n\n### Session 2026-12-22\n"),
            format!("## Clarifications\n\n### Session 2026-12-22\n\n{BULLET}\n")
        );
    }

    #[test]
    fn a_windows_file_keeps_its_line_ends() {
        let saved = added("# X\r\n\r\n## User Scenarios & Testing\r\n");
        assert_eq!(saved.matches('\n').count(), saved.matches("\r\n").count());
        assert!(saved.starts_with("# X\r\n\r\n## Clarifications\r\n\r\n### Session"));
    }
}
