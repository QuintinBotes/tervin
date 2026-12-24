//! A Grill's answer, read into rows a person can answer (spec 018 US1, T009; issue #849).
//!
//! The last message of a finished Grill Thread is an agent's words and nothing more. It can add a
//! question a person answers, or be drawn; it decides nothing, meets no criterion and writes no
//! file. A question's id is made of the Task and the question's own words, so the same message
//! read twice, or asked again by a second Grill, is one row, and one a person has answered stays
//! answered.
//!
//! What a Grill assumed, and what Tervin could not read as a question, is stored nowhere (T036):
//! both are read again from the Thread's stored message, and are gone when that Thread is
//! forgotten.

use std::collections::HashSet;
use std::sync::Arc;

use serde::Serialize;
use tauri::State;
use tervin_core::{TaskId, ThreadId};
use tervin_work::{DecisionSource, SpecId, SpecQuestion, Store as Board, Task, TaskFilter};

use crate::commands::{blocking, CommandError, Result};
use crate::orbit::{parse_grill_reply, InquisitorQuestion};
use crate::state::AppState;
use crate::work::project_key;

/// What a Grill question's id begins with. An Orbit run's own questions share its source, and no
/// run id holds a colon (`orbit::is_run_id`).
pub const ID_PREFIX: &str = "grill:";

/// The most of one message that is read. Ten questions with six options each are a tenth of it.
pub(crate) const MAX_MESSAGE: usize = 64 * 1024;

/// `questions.maxItems` of the vendored schema. The rest are drawn raw, never dropped unsaid.
const MAX_QUESTIONS: usize = 10;

/// The most keys drawn as rows of their own; the schema has ten or so. The rest share one row.
const MAX_RAW: usize = 20;

/// A part of the message that is not a question Tervin can file, as the agent wrote it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RawRow {
    /// The key it stood under, empty where the whole message is the row.
    pub key: String,
    pub text: String,
    /// Why it is here, where the key does not say.
    pub note: Option<String>,
}

/// One question the Grill answered for itself with a safe default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Assumed {
    pub id: String,
    pub question: String,
    pub option: String,
    pub reason: String,
}

/// One message, sorted.
#[derive(Debug, Default)]
struct Reply {
    open: Vec<(String, InquisitorQuestion)>,
    assumed: Vec<(Assumed, InquisitorQuestion)>,
    raw: Vec<RawRow>,
}

/// What a Task's newest Grill left beside the questions it raised, or a feature's newest Clarify.
#[derive(Debug, Clone, Serialize)]
pub struct GrillView {
    /// `None` for a Clarify, which has no Task.
    pub task_id: Option<TaskId>,
    /// What it is drawn under: the Task's key, or `Clarify`.
    pub task_key: String,
    pub assumed: Vec<Assumed>,
    pub raw: Vec<RawRow>,
    /// Why there is neither, where nothing could be read.
    pub problem: Option<String>,
    /// How many open questions this read filed, which an earlier one had not.
    pub filed: usize,
}

/// The one Markdown fence a model puts round a JSON answer it was asked to send bare.
pub(crate) fn unfenced(text: &str) -> &str {
    let text = text.trim();
    text.strip_prefix("```")
        .and_then(|rest| rest.strip_suffix("```"))
        .and_then(|rest| rest.split_once('\n'))
        .map_or(text, |(_, body)| body)
}

/// The safe default of a question the Grill may answer for itself: not material, with an option
/// and a reason both written, and the option one it offers, so that what it stands for can be
/// drawn. A question short of any of these is a person's.
fn assumed(question: &InquisitorQuestion) -> Option<(String, String)> {
    let default = &question.safe_default;
    let option = default.option.as_deref().unwrap_or_default().trim();
    let reason = default.reason.trim();
    let offered = question.options.iter().find(|o| o.label.trim() == option)?;
    let meant = match offered.description.trim() {
        "" => option.to_string(),
        words => format!("{option} ({words})"),
    };
    (!question.material && default.exists && !option.is_empty() && !reason.is_empty())
        .then(|| (meant, reason.to_string()))
}

/// The one row a message past [`MAX_MESSAGE`] is, cut and saying so.
pub(crate) fn too_long(text: &str) -> Option<RawRow> {
    if text.len() <= MAX_MESSAGE {
        return None;
    }
    let mut end = MAX_MESSAGE;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    Some(RawRow {
        key: String::new(),
        text: text[..end].to_string(),
        note: Some(format!(
            "This answer is longer than the {} KiB Tervin reads, so no question was taken \
             from it. Its Thread holds all of it.",
            MAX_MESSAGE / 1024
        )),
    })
}

/// What of `asked`'s answer is not its questions, a row a key. `text` is the whole answer.
pub(crate) fn raw_rows(
    mut raw: Vec<(String, serde_json::Value)>,
    text: &str,
    asked: &str,
) -> Vec<RawRow> {
    if raw.len() > MAX_RAW {
        let rest: serde_json::Map<_, _> = raw.split_off(MAX_RAW).into_iter().collect();
        raw.push(("the rest".to_string(), rest.into()));
    }
    raw.into_iter()
        .map(|(key, value)| {
            let text = match value {
                // Prose is drawn as it was written, fence included.
                serde_json::Value::String(_) if key.is_empty() => text.to_string(),
                serde_json::Value::String(said) => said,
                other => serde_json::to_string_pretty(&other).unwrap_or_default(),
            };
            let note = key.is_empty().then(|| {
                format!(
                    "This answer is not the JSON {asked} was asked for, so no question was taken \
                     from it."
                )
            });
            RawRow { key, text, note }
        })
        .collect()
}

fn sorted(task: &TaskId, text: &str) -> Reply {
    let mut out = Reply::default();
    if let Some(row) = too_long(text) {
        out.raw.push(row);
        return out;
    }
    let reply = parse_grill_reply(unfenced(text));
    let mut seen = HashSet::new();
    let mut left = Vec::new();
    for question in reply.questions {
        let words = question.question.trim();
        let id = format!(
            "{ID_PREFIX}{task}:{}",
            crate::handoff_snapshots::sha256_hex(words)
        );
        if words.is_empty() || seen.len() == MAX_QUESTIONS || !seen.insert(id.clone()) {
            left.push(question);
            continue;
        }
        match assumed(&question) {
            Some((option, reason)) => out.assumed.push((
                Assumed {
                    id,
                    question: words.to_string(),
                    option,
                    reason,
                },
                question,
            )),
            None => out.open.push((id, question)),
        }
    }
    if !left.is_empty() {
        out.raw.push(RawRow {
            key: "questions".to_string(),
            text: serde_json::to_string_pretty(&left).unwrap_or_default(),
            note: Some(format!(
                "Not filed: blank, asked twice, or past the {MAX_QUESTIONS} questions a Grill may \
                 ask."
            )),
        });
    }
    out.raw.extend(raw_rows(reply.raw, text, "the Grill"));
    out
}

fn unreadable(e: impl std::fmt::Display) -> CommandError {
    CommandError::new("board_unreadable", e)
}

/// The row one question is filed as, under the Spec its Task is under now.
fn row(task: &Task, spec: &SpecId, id: String, question: &InquisitorQuestion) -> SpecQuestion {
    SpecQuestion {
        id,
        spec_id: spec.clone(),
        text: question.question.trim().to_string(),
        resolution: None,
        created_at: tervin_core::now(),
        resolved_at: None,
        source: DecisionSource::Orbit,
        detail: serde_json::to_string(question).ok(),
        task_id: Some(task.id.clone()),
    }
}

/// What one Grill Thread asked, assumed and left. `None` while its agent has finished no answer: a
/// stopped or failed turn is none.
fn read(store: &block_engine::Store, task: &TaskId, thread: &ThreadId) -> Result<Option<Reply>> {
    let stopped = agent_runtime::codex::normalize::INTERRUPTED;
    // One more than is read, so that a longer one is told from one that just fits.
    let text = store.finished_reply(thread, stopped, MAX_MESSAGE + 1)?;
    Ok(text.map(|text| sorted(task, &text)))
}

/// [`read`], with what is a person's to answer filed, and how many of those are new.
fn read_thread(
    board: &Board,
    store: &block_engine::Store,
    task: &Task,
    thread: &ThreadId,
) -> Result<Option<(Reply, usize)>> {
    let Some(reply) = read(store, &task.id, thread)? else {
        return Ok(None);
    };
    let filed = match &task.spec_id {
        Some(spec) if !reply.open.is_empty() => {
            let rows: Vec<_> = reply
                .open
                .iter()
                .map(|(id, question)| row(task, spec, id.clone(), question))
                .collect();
            board
                .ask_questions(&rows)
                .map_err(|e| CommandError::new("board_unwritable", e))?
        }
        _ => 0,
    };
    Ok(Some((reply, filed)))
}

/// Whether `thread` was started to grill `task`.
pub fn is_grill(store: &block_engine::Store, task: &TaskId, thread: &ThreadId) -> Result<bool> {
    Ok(store.grills_of(task)?.contains(thread))
}

/// An agent's turn ended on `thread`: where that was a Grill of `task`, file what it asked.
/// Answers how many questions are new.
pub fn finished(
    board: &Board,
    store: &block_engine::Store,
    task: &TaskId,
    thread: &ThreadId,
) -> Result<usize> {
    if !is_grill(store, task, thread)? {
        return Ok(0);
    }
    let Some(task) = board.task(task).map_err(unreadable)? else {
        return Ok(0);
    };
    Ok(read_thread(board, store, &task, thread)?.map_or(0, |(_, filed)| filed))
}

/// A Task's newest Grill, or `None` where it was never grilled.
fn view(board: &Board, store: &block_engine::Store, task: &Task) -> Result<Option<GrillView>> {
    let Some(thread) = store.grills_of(&task.id)?.pop() else {
        return Ok(None);
    };
    let read = read_thread(board, store, task, &thread)?;
    let mut problem = None;
    let (reply, filed) = match read {
        Some(read) => read,
        None => {
            problem = Some(if store.thread_exists(&thread)? {
                "Its Grill has not finished an answer, so nothing was read from it."
            } else {
                "Its Grill's Thread was forgotten, so what it assumed cannot be read again. The \
                 questions it raised are kept."
            });
            Default::default()
        }
    };
    let mut assumed = Vec::new();
    for (item, _) in reply.assumed {
        // One already filed is a question now, open or answered.
        if board.question(&item.id).map_err(unreadable)?.is_none() {
            assumed.push(item);
        }
    }
    Ok(Some(GrillView {
        task_id: Some(task.id.clone()),
        task_key: task.key.clone(),
        assumed,
        raw: reply.raw,
        problem: problem.map(str::to_string),
        filed,
    }))
}

/// File what the newest Grill of each Task asked, where Tervin quit between its last word and the
/// row. A failure is logged and stops no start: opening the Spec reads it again.
pub fn recover(board: &Board, store: &block_engine::Store) {
    let one = |task: &TaskId| match store.grills_of(task)?.pop() {
        Some(thread) => finished(board, store, task, &thread),
        None => Ok(0),
    };
    let grilled = store.grilled_tasks().unwrap_or_else(|e| {
        tracing::warn!("could not look for Grills to read: {e}");
        Vec::new()
    });
    for task in grilled {
        if let Err(e) = one(&task) {
            tracing::warn!("could not read a Grill's questions: {}", e.message);
        }
    }
}

/// Every Grill of a Spec's Tasks, the newest one of each Task.
pub fn of_spec(
    board: &Board,
    store: &block_engine::Store,
    project: &str,
    spec: &SpecId,
) -> Result<Vec<GrillView>> {
    let tasks = board
        .tasks(&TaskFilter {
            project_root: Some(project.to_string()),
            spec_id: Some(spec.clone()),
            ..TaskFilter::default()
        })
        .map_err(unreadable)?;
    let mut out = Vec::new();
    for task in tasks {
        out.extend(view(board, store, &task)?);
    }
    Ok(out)
}

/// A person will not have one safe default: file it as an open question. The item is read from the
/// Thread's own message, so a window can name one and cannot write one.
pub fn overturn(
    board: &Board,
    store: &block_engine::Store,
    project: &str,
    task: &TaskId,
    id: &str,
) -> Result<()> {
    let task = crate::work::task_row(board, project, task)?;
    let gone = || {
        CommandError::new(
            "no_such_assumption",
            "This Task's newest Grill does not assume that any more. Read the Spec again.",
        )
    };
    let thread = store.grills_of(&task.id)?.pop().ok_or_else(gone)?;
    let spec = task.spec_id.clone().ok_or_else(gone)?;
    let reply = read(store, &task.id, &thread)?.ok_or_else(gone)?;
    let (item, question) = reply
        .assumed
        .into_iter()
        .find(|(item, _)| item.id == id)
        .ok_or_else(gone)?;
    let filed = board
        .ask_questions(&[row(&task, &spec, item.id, &question)])
        .map_err(|e| CommandError::new("board_unwritable", e))?;
    if filed == 0 {
        return Err(CommandError::new(
            "already_a_question",
            "That is a question already, open or answered. Read the Spec again.",
        ));
    }
    Ok(())
}

/// What the Grills of a Spec's Tasks assumed, and what of their answers is not a question. For a
/// spec-kit feature, the same of its newest Clarify, which assumes nothing.
#[tauri::command]
pub async fn spec_grills(
    state: State<'_, Arc<AppState>>,
    spec_id: String,
) -> Result<Vec<GrillView>> {
    let (board, store) = (state.work.clone(), state.store.clone());
    let project = project_key(&state.project_root());
    blocking(move || match crate::speckit::feature_of(&spec_id) {
        Some(feature) => crate::clarify::view(&store, &project, &feature),
        None => of_spec(&board, &store, &project, &SpecId::from_external(spec_id)),
    })
    .await
}

/// Overturn one assumed item. The window reads the Spec again after it.
#[tauri::command]
pub async fn grill_overturn(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    question_id: String,
) -> Result<()> {
    let (board, store) = (state.work.clone(), state.store.clone());
    let project = project_key(&state.project_root());
    let task = TaskId::from_external(task_id);
    blocking(move || overturn(&board, &store, &project, &task, &question_id)).await
}
