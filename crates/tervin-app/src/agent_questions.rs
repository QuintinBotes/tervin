//! A question an agent asked while it works, answered by a person and recorded once (spec 032 US5).
//!
//! The question is the running session's: only it can say whether an answer still reaches the
//! agent, so [`read`] asks it and nothing here reads one back from the event store. The answer goes
//! to the adapter first, and a `decisions` row is written only for what the adapter says its
//! runtime took. A decision is on the Thread's Task and never on its Spec: it is about the work under
//! way and changes nothing the Spec says, as an Orbit run's is.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

use agent_runtime::AgentSession;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::State;
use tervin_core::ThreadId;
use tervin_work::{Decision, DecisionSource, MoveActor, WorkError};

use crate::commands::{blocking, session_for, CommandError, Result};
use crate::state::AppState;
use crate::work::{project_key, DecisionView, QuestionAnswer, QuestionResolved};

/// A question its runtime can still be answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AgentQuestion {
    /// What `question_resolve` is given back, so an answer is to the words that were shown.
    pub text_sha256: String,
}

/// `<thread id>#<question id>`, parted, with the session that asked.
fn asked<'a>(
    state: &AppState,
    question_ref: &'a str,
) -> Result<(ThreadId, &'a str, Arc<dyn AgentSession>)> {
    let (thread, question) = question_ref
        .split_once('#')
        .ok_or_else(|| CommandError::new("no_such_question", "That names no agent's question."))?;
    let session = session_for(state, thread).map_err(|e| {
        CommandError::new(
            &e.code,
            "The agent that asked this is no longer running here, so it cannot be answered.",
        )
    })?;
    Ok((
        ThreadId::from_external(thread.to_string()),
        question,
        session,
    ))
}

/// Whether the question can be answered now, or a refusal that says why not. Reads only.
pub fn read(state: &AppState, question_ref: &str) -> Result<AgentQuestion> {
    let (_, question, session) = asked(state, question_ref)?;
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
    read(&state, &question_ref)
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
    let _answering = (state.holds.answering(&thread))
        .ok_or_else(|| CommandError::new("answer_question", "Tervin is closing."))?;
    // One press at a time per Thread: the second then meets the first one's row, where both sent
    // at once could have the runtime take one and the record hold the other.
    type Turns = HashMap<ThreadId, Arc<tokio::sync::Mutex<()>>>;
    static TURNS: LazyLock<Mutex<Turns>> = LazyLock::new(Default::default);
    let turn = TURNS.lock().entry(thread.clone()).or_default().clone();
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
            answer: one.answers.join(", "),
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
        let mut failed = None;
        for mut row in rows {
            // The agent already has it; a Task deleted meanwhile must not lose the answer.
            if let Some(task) = &row.task_id {
                if matches!(board.task(task), Ok(None)) {
                    row.task_id = None;
                }
            }
            if let Err(e) = board.record_decision(&row) {
                failed.get_or_insert(e);
            }
        }
        match failed {
            None => Ok(()),
            Some(WorkError::AlreadyDecided { at }) => Err(answered_at(at)),
            Some(e) => Err(CommandError::new(
                "board_unwritable",
                format!("The agent took this answer; Tervin could not record it: {e}"),
            )),
        }
    })
    .await?;
    Ok(QuestionResolved {
        decision,
        spec: None,
        reread_problem: None,
    })
}

/// The project and the Task an answer to this Thread is kept under.
fn place(state: &AppState, thread: &ThreadId) -> Result<(String, Option<tervin_core::TaskId>)> {
    let unreadable = |e| CommandError::new("board_unreadable", e);
    let (held, root) = match state.threads.read().get(thread) {
        Some(runtime) => (
            // A lane of an arena is on a Task whose row names another Thread.
            runtime.task_hold.as_ref().map(|hold| hold.task.clone()),
            match runtime.placement.worktree() {
                Some(worktree) => worktree.repo.clone(),
                None => runtime.placement.cwd().to_path_buf(),
            },
        ),
        None => (None, state.project_root()),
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

/// A second answer to a question that has one on record.
fn answered_at(at: tervin_core::Timestamp) -> CommandError {
    CommandError::new(
        "already_decided",
        format!(
            "Answered at {}. The agent has that answer, and this one was not sent.",
            at.local().strftime("%H:%M")
        ),
    )
}
