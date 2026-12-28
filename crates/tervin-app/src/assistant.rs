//! The one Thread the person let see every agent (#1034).
//!
//! It reads which agents run and what they wait on, and proposes a message, a split or a stop. It does
//! none of them: `ctl/agents.rs` puts each to the person. Nothing here starts an agent. The person
//! starts a Thread as any other and then gives it this, with [`assistant_start`], the one way in.
//!
//! In memory and one at a time. The grant holds the token of the launch it was given to, so a Thread
//! started again has to be given it again.

use std::sync::Arc;

use parking_lot::Mutex;
use tauri::State;
use tervin_core::ThreadId;

use crate::commands::{blocking, CommandError, Result};
use crate::ctl::Mode;
use crate::state::AppState;

struct Granted {
    thread: ThreadId,
    token: String,
}

/// Called when the grant ends, to take back what the assistant proposed and nobody answered.
type Ended = Arc<dyn Fn() + Send + Sync>;

#[derive(Default)]
pub struct Assistant {
    granted: Mutex<Option<Granted>>,
    ended: Mutex<Option<Ended>>,
}

impl Assistant {
    /// The Thread `token` is the assistant's token of, if it is one's.
    pub fn holding(&self, token: &str) -> Option<ThreadId> {
        self.granted
            .lock()
            .as_ref()
            .filter(|granted| granted.token == token)
            .map(|granted| granted.thread.clone())
    }

    /// Whether `thread` still has the grant it asked under. One started again holds another token,
    /// and is no longer it.
    pub fn is(&self, thread: &ThreadId) -> bool {
        self.granted.lock().as_ref().is_some_and(|granted| {
            &granted.thread == thread
                && crate::drive::token_held(thread.as_str()).as_ref() == Some(&granted.token)
        })
    }

    /// The socket that holds its proposals, which is told when the grant ends.
    pub fn watch(&self, ended: Ended) {
        *self.ended.lock() = Some(ended);
    }

    fn end(&self) -> Option<ThreadId> {
        let was = self.granted.lock().take()?.thread;
        let ended = self.ended.lock().clone();
        if let Some(ended) = ended {
            ended();
        }
        Some(was)
    }
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("assistant", why)
}

fn running(state: &AppState, thread: &ThreadId) -> bool {
    (state.threads.read())
        .get(thread)
        .is_some_and(|t| t.session.is_running() || t.session.accepts_input())
}

/// The Thread that is the assistant now, or `None`. One whose agent has ended is not, and none is
/// while the socket would not answer it as one.
pub fn now(state: &Arc<AppState>) -> Option<ThreadId> {
    if !crate::ctl::status(state).listening || Mode::read(&state.store) != Mode::Spawned {
        return None;
    }
    let thread = (state.assistant.granted.lock())
        .as_ref()
        .map(|granted| granted.thread.clone())?;
    (state.assistant.is(&thread) && running(state, &thread)).then_some(thread)
}

/// Make a running Thread the assistant, on the person's press.
pub fn start(state: &Arc<AppState>, thread: &ThreadId) -> Result<()> {
    if !crate::ctl::status(state).listening {
        return Err(refused(
            "The assistant reads and proposes through `tervin ctl`, and external control is off. \
             Turn it on under Settings, in Bridge, first.",
        ));
    }
    if Mode::read(&state.store) != Mode::Spawned {
        return Err(refused(ANY_PROGRAM));
    }
    if !running(state, thread) {
        return Err(refused("That Thread is not running."));
    }
    crate::work::judge::refuse_more(thread)?;
    crate::clarify::refuse_more(thread)?;
    if let Some(other) = now(state).filter(|other| other != thread) {
        return Err(refused(format!(
            "Thread {other} is the assistant now. Stop that first: there is one."
        )));
    }
    let token = crate::drive::token_held(thread.as_str()).ok_or_else(|| {
        refused(
            "This Tervin did not start that Thread's agent, so the agent has no token to ask with. \
             Start a new Thread and make that the assistant.",
        )
    })?;
    // Not in force unrecorded: from here on the Thread is shown what the other agents do.
    record(
        state,
        thread,
        "allowed",
        "The person made it the assistant.",
    )
    .map_err(|e| {
        refused(format!(
            "Tervin could not write it to the audit log: {}",
            e.message
        ))
    })?;
    *state.assistant.granted.lock() = Some(Granted {
        thread: thread.clone(),
        token,
    });
    Ok(())
}

/// End it, `why` said in the audit. Recorded, and never held back for want of the row.
pub fn stop(state: &AppState, why: &str) {
    if let Some(thread) = state.assistant.end() {
        if let Err(e) = record(state, &thread, "withdrawn", why) {
            tracing::warn!("the end of the assistant was not recorded: {}", e.message);
        }
    }
}

/// Why the wide access mode and an assistant do not go together.
pub const ANY_PROGRAM: &str =
    "External control answers any program running as you, so an assistant could also use `tervin ctl` \
     as one of those, and refuse what another agent asks. Choose programs started in Tervin's panes \
     under Settings, in Bridge, first.";

fn record(state: &AppState, thread: &ThreadId, verdict: &str, why: &str) -> Result<String> {
    let row = |phase, decision, detail| -> Result<String> {
        Ok(state.store.append_audit(
            Some(thread),
            "user",
            "assistant",
            phase,
            decision,
            Some("tervin"),
            None,
            None,
            detail,
        )?)
    };
    row("requested", None, None)?;
    row("decided", Some(verdict), Some(why))
}

/// The Thread that is the assistant now.
#[tauri::command]
pub fn assistant_status(state: State<'_, Arc<AppState>>) -> Option<String> {
    now(&state).map(|thread| thread.as_str().to_string())
}

/// The person making a running Thread the assistant. The one way in: no `ctl` verb, MCP tool or
/// other command calls it.
#[tauri::command]
pub async fn assistant_start(state: State<'_, Arc<AppState>>, thread_id: String) -> Result<()> {
    let state = Arc::clone(&state);
    blocking(move || start(&state, &ThreadId::from_external(thread_id))).await
}

/// The person ending it. What it proposed and nobody answered is taken back.
#[tauri::command]
pub async fn assistant_stop(state: State<'_, Arc<AppState>>) -> Result<()> {
    let state = Arc::clone(&state);
    blocking(move || {
        stop(&state, "The person ended it.");
        Ok(())
    })
    .await
}
