//! A question an agent asked while it works, answered by a person and recorded once (spec 032 US5).
//!
//! The question is the running session's: only it can say whether an answer still reaches the
//! agent, so [`read`] asks it and nothing here reads one back from the event store. The answer goes
//! to the adapter first, and a `decisions` row is written only for what the adapter says its
//! runtime took. A decision is on the Thread's Task and never on its Spec: it is about the work under
//! way and changes nothing the Spec says, as an Orbit run's is.

use std::collections::HashMap;
use std::sync::Arc;

use agent_runtime::AgentSession;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::State;
use tervin_core::ThreadId;
use tervin_work::{Decision, DecisionSource, MoveActor};

use crate::commands::{blocking, relative_within, session_for, CommandError, Result};
use crate::state::AppState;
use crate::work::{project_key, DecisionView, QuestionAnswer, QuestionResolved};

/// A question its runtime can still be answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgentQuestion {
    /// What `question_resolve` is given back, so an answer is to the words that were shown.
    pub text_sha256: String,
}

/// Answers on their way to an agent and to the board.
#[derive(Default)]
pub struct Answers {
    /// One press at a time per Thread: the second then meets the first one's row, where both sent
    /// at once could have the runtime take one and the record hold the other.
    turns: Mutex<HashMap<ThreadId, Arc<tokio::sync::Mutex<()>>>>,
    /// Read by each answer until its rows are written, and taken whole by a quit.
    leaving: tokio::sync::RwLock<()>,
}

/// Let every answer under way be written, for `within` at most, and take no more. An agent that has
/// an answer the board has not is a record lost, and nothing else at a quit waits for these.
pub async fn quit(state: &AppState, within: std::time::Duration) -> bool {
    let all = tokio::time::timeout(within, state.agent_answers.leaving.write()).await;
    // Never given back: the process is ending.
    all.map(std::mem::forget).is_ok()
}

/// `<thread id>#<question id>`, parted, with the session that asked.
fn asked<'a>(
    state: &AppState,
    question_ref: &'a str,
) -> Result<(ThreadId, &'a str, Arc<dyn AgentSession>)> {
    let (thread, question) = question_ref
        .split_once('#')
        .ok_or_else(|| CommandError::new("no_such_question", "That names no agent's question."))?;
    let session = session_for(state, thread).map_err(|_| gone())?;
    Ok((
        ThreadId::from_external(thread.to_string()),
        question,
        session,
    ))
}

/// Whether the question can be answered now, or a refusal that says why not. Reads only.
pub fn read(state: &AppState, question_ref: &str) -> Result<AgentQuestion> {
    let (thread, question, session) = asked(state, question_ref)?;
    let (project, _) = place(state, &thread)?;
    // A board that cannot be read does not close the question: the press meets it and says so.
    if let Ok(Some(first)) = (state.work).decision(&project, DecisionSource::Agent, question_ref) {
        return Err(answered_at(first.created_at));
    }
    let text = session
        .open_question(question)
        .map_err(|e| CommandError::new("question_not_open", e))?;
    Ok(AgentQuestion {
        text_sha256: block_engine::run::spec_hash(&text),
    })
}

/// [`read`], for the card that draws the question.
#[tauri::command]
pub async fn agent_question(
    state: State<'_, Arc<AppState>>,
    question_ref: String,
) -> Result<AgentQuestion> {
    let state = state.inner().clone();
    blocking(move || read(&state, &question_ref)).await
}

/// Pass a person's answer to the agent that asked, and record what its runtime took.
pub async fn answer(state: &Arc<AppState>, request: &QuestionAnswer) -> Result<QuestionResolved> {
    if request.labels.is_empty() {
        return Err(CommandError::new(
            "empty_resolution",
            "Nothing was picked, so nothing was sent.",
        ));
    }
    let (thread, question, session) = asked(state, &request.question_ref)?;
    // Counted as an answer is, so a quit waits for the row of what it sent (#911).
    let closing = || CommandError::new("answer_question", "Tervin is closing.");
    let _answering = state.holds.answering(&thread).ok_or_else(closing)?;
    let _leaving = (state.agent_answers.leaving.try_read()).map_err(|_| closing())?;
    let turns = &state.agent_answers.turns;
    let turn = turns.lock().entry(thread.clone()).or_default().clone();
    let _turn = turn.lock().await;

    let (host, on) = (state.clone(), thread.clone());
    let (project, task) = blocking(move || place(&host, &on)).await?;
    let (board, key) = (state.work.clone(), project.clone());
    let question_ref = request.question_ref.clone();
    let first = blocking(move || {
        board
            .decision(&key, DecisionSource::Agent, &question_ref)
            .map_err(|e| CommandError::new("board_unreadable", e))
    })
    .await?;
    if let Some(first) = first {
        return Err(answered_at(first.created_at));
    }

    let text = session
        .open_question(question)
        .map_err(|e| CommandError::new("question_not_open", e))?;
    if block_engine::run::spec_hash(&text) != request.shown_sha256 {
        return Err(CommandError::new(
            "question_changed",
            "This question changed after it was shown, so nothing was sent. Read it again.",
        ));
    }
    let taken = session
        .answer_question(question, request.labels.clone())
        .await
        .map_err(|e| CommandError::new("answer_question", e))?;

    let now = tervin_core::now();
    let rows: Vec<Decision> = taken
        .into_iter()
        .map(|one| Decision {
            id: tervin_work::mint_id("dec"),
            project_root: project.clone(),
            source: DecisionSource::Agent,
            question_ref: format!("{thread}#{}", one.question_id),
            question_sha256: block_engine::run::spec_hash(&one.question),
            question: one.question,
            chosen_option: match one.answers.as_slice() {
                [label] => Some(label.clone()),
                _ => None,
            },
            answer: joined(&one.answers),
            spec_id: None,
            task_id: task.clone(),
            unblocks: Vec::new(),
            foreign_id: None,
            written_to_file_at: None,
            actor: MoveActor::Person,
            created_at: now,
        })
        .collect();
    let decision = rows
        .iter()
        .find(|row| row.question_ref == request.question_ref)
        .map(DecisionView::from);
    let board = state.work.clone();
    blocking(move || {
        let mut lost = Vec::new();
        for mut row in rows {
            // The agent already has it; a Task deleted meanwhile must not lose the answer.
            if let Some(task) = &row.task_id {
                if matches!(board.task(task), Ok(None)) {
                    row.task_id = None;
                }
            }
            if let Err(e) = board.record_decision(&row) {
                lost.push(format!(
                    "\"{}\", answered {}: {e}.",
                    row.question, row.answer
                ));
            }
        }
        if lost.is_empty() {
            return Ok(());
        }
        // Named whole: the card can be gone by now, and this is the only record of it.
        Err(CommandError::new(
            "board_unwritable",
            format!(
                "The agent has this answer, and Tervin could not record it. {}",
                lost.join(" ")
            ),
        ))
    })
    .await?;
    Ok(QuestionResolved {
        decision,
        spec: None,
        reread_problem: None,
    })
}

/// The labels as one line. Quoted where one holds a comma, so "A, B" and C are not A, B and C.
fn joined(labels: &[String]) -> String {
    let quoted = labels.len() > 1 && labels.iter().any(|label| label.contains(','));
    let each = labels.iter().map(|label| match quoted {
        true => format!("{label:?}"),
        false => label.clone(),
    });
    each.collect::<Vec<_>>().join(", ")
}

/// The project and the Task an answer to this Thread is kept under.
fn place(state: &AppState, thread: &ThreadId) -> Result<(String, Option<tervin_core::TaskId>)> {
    let unreadable = |e| CommandError::new("board_unreadable", e);
    let (held, placement) = {
        let threads = state.threads.read();
        let runtime = threads.get(thread).ok_or_else(gone)?;
        // A lane of an arena is on a Task whose row names another Thread.
        let held = runtime.task_hold.as_ref().map(|hold| hold.task.clone());
        (held, runtime.placement.clone())
    };
    let root = match placement.worktree() {
        // Its own checkout stands at the same folder of the repository as the project does.
        Some(own) => match relative_within(&own.cwd, &own.path) {
            Some(inner) => own.repo.join(inner),
            None => own.repo.clone(),
        },
        None => placement.cwd().to_path_buf(),
    };
    let task = match held {
        Some(id) => state.work.task(&id).map_err(unreadable)?,
        None => state.work.task_on_thread(thread).map_err(unreadable)?,
    };
    Ok(match task {
        Some(task) => (task.project_root, Some(task.id)),
        None => (project_key(&root), None),
    })
}

fn gone() -> CommandError {
    CommandError::new(
        "no_thread",
        "The agent that asked this is no longer running here, so it cannot be answered.",
    )
}

/// A second answer to a question that has one on record.
fn answered_at(at: tervin_core::Timestamp) -> CommandError {
    CommandError::new(
        "already_decided",
        format!(
            "Answered at {}, and the agent has that answer. No other one is sent.",
            at.local().strftime("%H:%M")
        ),
    )
}
