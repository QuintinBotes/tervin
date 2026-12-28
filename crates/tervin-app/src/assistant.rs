//! The one Thread the person let see every agent (#1034).
//!
//! It reads which agents run and what they wait on, and proposes a message, a split or a stop. It does
//! none of them: `ctl/agents.rs` puts each to the person. Nothing here starts an agent. The person
//! starts a Thread as any other and then gives it this, with [`assistant_start`], the one way in.
//!
//! In memory and one at a time. The grant holds the token of the launch it was given to, so a Thread
//! started again has to be given it again.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use parking_lot::Mutex;
use tauri::{AppHandle, Emitter, State};
use tervin_core::ThreadId;

use crate::commands::{blocking, CommandError, Result};
use crate::ctl::Mode;
use crate::state::AppState;

#[derive(Clone)]
struct Granted {
    /// Which grant it is. A proposal made under one is nothing under the next.
    id: u64,
    thread: ThreadId,
    token: String,
}

/// Called with the grant that ended, to take back what the assistant proposed and nobody answered.
type Ended = Arc<dyn Fn(u64) + Send + Sync>;

/// The event the window asks again on who the assistant is. It carries nothing.
pub const ASSISTANT_EVENT: &str = "agent://assistant";

#[derive(Default)]
pub struct Assistant {
    granted: Mutex<Option<Granted>>,
    last: AtomicU64,
    ended: Mutex<Option<Ended>>,
    /// Held while the person makes one, so two windows cannot make two.
    starting: Mutex<()>,
}

impl Assistant {
    /// The Thread `token` is the assistant's token of, and which grant, if it is one's.
    pub fn holding(&self, token: &str) -> Option<(ThreadId, u64)> {
        self.granted
            .lock()
            .as_ref()
            .filter(|granted| granted.token == token)
            .map(|granted| (granted.thread.clone(), granted.id))
    }

    /// Whether the grant `id` still stands. One whose Thread was started again does not: its agent
    /// holds another token.
    pub fn stands(&self, id: u64) -> bool {
        let granted = self.granted.lock().clone();
        granted.is_some_and(|granted| {
            granted.id == id
                && crate::drive::token_held(granted.thread.as_str()).as_ref()
                    == Some(&granted.token)
        })
    }

    /// The socket that holds its proposals, which is told when a grant ends.
    pub fn watch(&self, ended: Ended) {
        *self.ended.lock() = Some(ended);
    }

    fn end(&self, when: impl Fn(&Granted) -> bool) -> Option<ThreadId> {
        let was = self.granted.lock().take_if(|granted| when(granted))?;
        let ended = self.ended.lock().clone();
        if let Some(ended) = ended {
            ended(was.id);
        }
        Some(was.thread)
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
    let granted = state.assistant.granted.lock().clone()?;
    if !crate::ctl::status(state).listening || Mode::read(&state.store) != Mode::Spawned {
        return None;
    }
    (state.assistant.stands(granted.id) && running(state, &granted.thread))
        .then_some(granted.thread)
}

/// Make a running Thread the assistant, on the person's press.
pub fn start(state: &Arc<AppState>, thread: &ThreadId) -> Result<()> {
    let _one = state.assistant.starting.lock();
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
    // A model with no tools, as one behind a local address, has no shell to run `tervin ctl` in.
    let acts = (state.threads.read().get(thread))
        .is_some_and(|t| t.session.capabilities().tool_events.is_usable());
    if !acts {
        return Err(refused(
            "Tervin does not know that Thread's agent to run commands, and an assistant asks with one.",
        ));
    }
    match now(state) {
        Some(other) if &other == thread => return Ok(()),
        Some(other) => {
            return Err(refused(format!(
                "Thread {other} is the assistant now. Stop that first: there is one."
            )))
        }
        // One that no longer stands and that no sweep has met yet.
        None => stop(state, None, OVER),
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
        id: state.assistant.last.fetch_add(1, Ordering::SeqCst) + 1,
        thread: thread.clone(),
        token,
    });
    Ok(())
}

/// End it, `why` said in the audit; only if it is `only`, where one is named. Recorded, and never
/// held back for want of the row.
pub fn stop(state: &AppState, only: Option<&ThreadId>, why: &str) {
    ended(
        state,
        |granted| only.is_none_or(|only| &granted.thread == only),
        why,
    );
}

fn ended(state: &AppState, when: impl Fn(&Granted) -> bool, why: &str) {
    if let Some(thread) = state.assistant.end(when) {
        if let Err(e) = record(state, &thread, "withdrawn", why) {
            tracing::warn!("the end of the assistant was not recorded: {}", e.message);
        }
    }
}

const OVER: &str = "Its Thread ended or was started again, or external control was widened.";

/// End a grant that no longer stands, on the timer that ends drive sessions, so that it does not
/// come back with the access mode.
pub fn sweep(state: &Arc<AppState>) {
    let Some(id) = state.assistant.granted.lock().as_ref().map(|g| g.id) else {
        return;
    };
    if now(state).is_none() {
        ended(state, |granted| granted.id == id, OVER);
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
pub async fn assistant_status(state: State<'_, Arc<AppState>>) -> Result<Option<String>> {
    let state = Arc::clone(&state);
    blocking(move || Ok(now(&state).map(|thread| thread.as_str().to_string()))).await
}

/// The person making a running Thread the assistant. The one way in: no `ctl` verb, MCP tool or
/// other command calls it.
#[tauri::command]
pub async fn assistant_start(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<()> {
    let state = Arc::clone(&state);
    let started = blocking(move || start(&state, &ThreadId::from_external(thread_id))).await;
    let _ = app.emit(ASSISTANT_EVENT, ());
    started
}

/// The person ending `thread_id`, the one their window showed: another window can have made another
/// Thread the assistant since. What it proposed and nobody answered is taken back.
#[tauri::command]
pub async fn assistant_stop(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    thread_id: String,
) -> Result<()> {
    let state = Arc::clone(&state);
    let stopped = blocking(move || {
        let only = ThreadId::from_external(thread_id);
        stop(&state, Some(&only), "The person ended it.");
        Ok(())
    })
    .await;
    let _ = app.emit(ASSISTANT_EVENT, ());
    stopped
}
