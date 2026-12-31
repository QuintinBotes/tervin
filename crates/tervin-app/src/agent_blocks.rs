//! Commands an agent ran, as Blocks.
//!
//! A command an agent runs is the same kind of thing as a command you ran: it has a
//! command line, output, an outcome, and diagnostics worth jumping to. Until now it was
//! only a row on a Thread's timeline — so it could not be searched with the rest of your
//! history, bookmarked, or found again next week, and `Block::thread_id` sat unused.
//!
//! This turns `command.started` / `command.output` / `command.completed` into Blocks
//! attributed to the Thread that produced them.
//!
//! ## Two things it deliberately does not claim
//!
//! **The exit code, unless a runtime actually reported one.** An ACP terminal reports a
//! real status, and one it could not read (Tervin killed the process, or the wait failed)
//! leaves its Block Unknown with no code rather than an outcome inferred from a stand-in. Claude Code reports success or failure and nothing more, and the 0/1/130
//! on its events is Tervin's inference — so a Block from it carries `exit_code: None` and
//! a status of Succeeded or Failed. A Block claiming "exit 1" that no runtime ever said
//! would be worse than one that admits it does not know, because an exit code is the one
//! field people read as fact.
//!
//! **Complete output.** Adapters pass a bounded excerpt — 4000 characters — because the
//! timeline needs to stay cheap to render. So these Blocks are marked truncated, which is
//! what stops a partial log being read as the whole story.
//!
//! Both are visible in the UI rather than explained in a doc comment nobody reads.
//!
//! ## Keyed Blocks
//!
//! A terminal Tervin hosts for an ACP agent stamps one Block id on its start, output and
//! completion, and that id is this Block's. Several can run at once, so they are kept by
//! id rather than one per Thread, and only its own completion closes one: no Thread event
//! does. A turn ending, cancelled or failed says nothing about a process that outlives it,
//! and while the app runs the completion comes when the process ends, because the waiter
//! that reports it is Tervin's own and a session or agent process that ends kills its
//! terminals first. A process the kill could not reach keeps its Block running for exactly
//! as long as it runs. A teardown that stops the runtime can cut a waiter's drain short,
//! and the Block in memory goes with the app: nothing persisted says it is running, since
//! a Block is written only when it completes.

use crate::recorder::Rows;
use block_engine::{Block, BlockOutput, BlockStatus, BlockSummary, Store};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tervin_core::events::{as_asked, split_as_asked};
use tervin_core::{BlockId, EventPayload, PaneId, SessionId, ThreadId};

/// Bytes of excerpt kept for one Block, across however many output events arrive.
///
/// Generous next to a single excerpt and far below the inline cap, so a chatty command
/// cannot make a Thread's Blocks the largest rows in the database.
pub(crate) const MAX_OUTPUT: usize = 64 * 1024;

/// Commands in flight.
#[derive(Default)]
pub struct AgentBlocks {
    open: Mutex<Open>,
}

#[derive(Default)]
struct Open {
    /// Commands with no id, one per Thread. One at a time is the right model there: such
    /// a runtime reports its tool calls in sequence, and a second `command.started` before
    /// a completion means the first will never be completed, so it is closed as Unknown
    /// rather than left open forever.
    by_thread: HashMap<ThreadId, InFlight>,
    /// Terminals Tervin hosts, by the Block id their events carry.
    by_block: HashMap<BlockId, InFlight>,
    /// Calls the host named, by Thread and the host's own id (#303). Several can be open
    /// at once, and each result closes only its own call.
    by_call: HashMap<(ThreadId, String), InFlight>,
}

/// Serialised for a held Thread's hand-over and read back by another run, or build, of Tervin
/// (#911): see `agent_runtime::hold::STATE` before changing it.
#[derive(Serialize, Deserialize)]
struct InFlight {
    block: Block,
    output: String,
    /// True once output was dropped, so the Block can say the log is partial for the
    /// right reason rather than always.
    over_cap: bool,
    /// Tervin Rules allowed it and Tervin started it (`CommandStarted::allowed`).
    allowed: bool,
    /// The person ran it in the agent's session (`CommandStarted::by_person`).
    by_person: bool,
}

/// One Thread's commands in flight, handed from one window to the next (#911).
#[derive(Serialize, Deserialize, Default)]
pub struct Carried {
    plain: Option<InFlight>,
    calls: Vec<(String, InFlight)>,
}

/// What the caller should do with one event.
#[derive(Default)]
pub struct BlockUpdate {
    /// A Block that just started, to show as running.
    pub started: Option<Block>,
    /// A Block that finished, to persist and show.
    pub finished: Option<Block>,
    /// Whether Tervin Rules allowed the finished Block and Tervin started it.
    pub finished_allowed: bool,
    /// The host's id for the finished call, set only when the host reported its result.
    pub finished_call: Option<String>,
    /// The host reported the finished call refused rather than run.
    pub finished_refused: bool,
    /// The person, not the agent, ran the finished call.
    pub finished_by_person: bool,
    /// Calls that ended with no result from the host: kept as Blocks, and no Run, because
    /// nothing says they ran.
    pub abandoned: Vec<Block>,
}

impl AgentBlocks {
    pub fn new() -> Self {
        Self::default()
    }

    /// Feed one Thread event, returning any Block activity it produced.
    ///
    /// `cwd` comes from the event rather than from the Thread, because an agent can run a
    /// command somewhere other than where the Thread started.
    pub fn observe(&self, thread_id: &ThreadId, event: &tervin_core::TervinEvent) -> BlockUpdate {
        let mut update = BlockUpdate::default();
        let mut guard = self.open.lock();
        let open = &mut *guard;

        match &event.payload {
            EventPayload::CommandStarted {
                command,
                block_id,
                allowed,
                call_id,
                by_person,
            } => {
                // A previous command with no completion: close it as Unknown rather than
                // leaving a row that says "running" for the rest of the session. A keyed
                // start says nothing about it: terminals run beside the agent's own calls.
                if block_id.is_none() && call_id.is_none() {
                    if let Some(stale) = open.by_thread.remove(thread_id) {
                        update.finished_allowed = stale.allowed;
                        update.finished =
                            Some(finish(stale, None, BlockStatus::Unknown, 0, event.ts));
                    }
                }

                let mut block = Block::new(
                    // Agent commands have no pane. A synthetic id keyed to the Thread
                    // keeps the column non-null and honest about where it came from,
                    // rather than borrowing a pane the command never ran in.
                    PaneId::from_external(format!("thread:{}", thread_id.as_str())),
                    SessionId::new(),
                    command.clone(),
                    event.cwd.clone().unwrap_or_default(),
                    "local".to_string(),
                );
                if let Some(id) = block_id {
                    block.id = id.clone();
                } else if let Some(call) = call_id {
                    // From the call, so a replayed transcript's call is the same Block.
                    block.id = call_block_id(thread_id, call);
                }
                block.thread_id = Some(thread_id.clone());
                block.project = event.project.clone();
                // No shell: the agent invoked the command, and naming one would imply
                // rc files and aliases applied when they may not have.
                block.shell = None;
                block.status = BlockStatus::Running;
                // When it happened, which for an agent that was held is not when it is read.
                block.started_at = event.ts;

                update.started = Some(block.clone());
                let flight = InFlight {
                    block,
                    output: String::new(),
                    over_cap: false,
                    allowed: *allowed,
                    by_person: *by_person,
                };
                match (block_id, call_id) {
                    (Some(id), _) => open.by_block.insert(id.clone(), flight),
                    (None, Some(call)) => open
                        .by_call
                        .insert((thread_id.clone(), call.clone()), flight),
                    (None, None) => open.by_thread.insert(thread_id.clone(), flight),
                };
            }

            // The start was said before another hook's answer was read (#824).
            EventPayload::ToolRewritten {
                tool_use_id,
                shown,
                rewritten,
                ..
            } => {
                let call = (thread_id.clone(), tool_use_id.clone());
                let flight = match open.by_call.get_mut(&call) {
                    Some(flight) => Some(flight),
                    // A background call's start names no call, so by the command it asked for.
                    None => (open.by_thread.get_mut(thread_id))
                        .filter(|f| split_as_asked(&f.block.command).0 == shown),
                };
                if let Some(flight) = flight {
                    flight.block.command = as_asked(shown, rewritten.is_some());
                    update.started = Some(flight.block.clone());
                }
            }

            EventPayload::CommandOutput {
                excerpt,
                block_id,
                call_id,
                ..
            } => {
                let flight = match (block_id, call_id) {
                    (Some(id), _) => open.by_block.get_mut(id),
                    (None, Some(call)) => open.by_call.get_mut(&(thread_id.clone(), call.clone())),
                    (None, None) => open.by_thread.get_mut(thread_id),
                };
                if let Some(flight) = flight {
                    let room = MAX_OUTPUT.saturating_sub(flight.output.len());
                    if room == 0 {
                        flight.over_cap = true;
                    } else if excerpt.len() > room {
                        // Cut on a character boundary: this is displayed, and a split
                        // multi-byte character renders as a replacement glyph.
                        let mut end = room;
                        while end > 0 && !excerpt.is_char_boundary(end) {
                            end -= 1;
                        }
                        flight.output.push_str(&excerpt[..end]);
                        flight.over_cap = true;
                    } else {
                        flight.output.push_str(excerpt);
                    }
                }
            }

            EventPayload::CommandCompleted {
                exit_code,
                duration_ms,
                exit_code_reported,
                block_id: Some(id),
                ..
            } => {
                // A terminal Tervin hosts gives a status or nothing: there is no success
                // flag to infer an outcome from, so an unread status is Unknown.
                let (code, status) = if *exit_code_reported {
                    (
                        Some(*exit_code),
                        BlockStatus::from_exit_code(Some(*exit_code)),
                    )
                } else {
                    (None, BlockStatus::Unknown)
                };
                if let Some(flight) = open.by_block.remove(id) {
                    update.finished_allowed = flight.allowed;
                    update.finished = Some(finish(flight, code, status, *duration_ms, event.ts));
                }
            }

            EventPayload::CommandCompleted {
                exit_code,
                duration_ms,
                exit_code_reported,
                block_id: None,
                call_id,
                refused,
                ..
            } => {
                let flight = match call_id {
                    Some(call) => open.by_call.remove(&(thread_id.clone(), call.clone())),
                    None => open.by_thread.remove(thread_id),
                };
                if let Some(flight) = flight {
                    update.finished_call = call_id.clone();
                    update.finished_refused = *refused;
                    update.finished_by_person = flight.by_person;
                    // Reported: the number is real and the status follows shell
                    // convention. Not reported: the number is Tervin's inference, so the
                    // Block keeps the outcome and drops the number.
                    let (code, status) = if *exit_code_reported {
                        (
                            Some(*exit_code),
                            BlockStatus::from_exit_code(Some(*exit_code)),
                        )
                    } else if *exit_code == 130 {
                        (None, BlockStatus::Interrupted)
                    } else if *exit_code == 0 {
                        (None, BlockStatus::Succeeded)
                    } else {
                        (None, BlockStatus::Failed)
                    };
                    update.finished_allowed = flight.allowed;
                    update.finished = Some(finish(flight, code, status, *duration_ms, event.ts));
                }
            }

            // A turn that ends with a call still open: the host will report nothing more
            // for it (Codex's declined command, say), so it is closed and says nothing ran.
            EventPayload::ThreadState {
                state: tervin_core::ThreadState::Idle,
            } => update.abandoned = open.abandon_calls(thread_id, event.ts),

            // A Thread that ends mid-command leaves a Block that would otherwise say
            // "running" forever.
            EventPayload::ThreadCompleted { .. }
            | EventPayload::ThreadFailed { .. }
            | EventPayload::ThreadState {
                state:
                    tervin_core::ThreadState::Completed
                    | tervin_core::ThreadState::Failed
                    | tervin_core::ThreadState::Interrupted
                    | tervin_core::ThreadState::Disconnected,
            } => {
                if let Some(flight) = open.by_thread.remove(thread_id) {
                    update.finished_allowed = flight.allowed;
                    update.finished = Some(finish(flight, None, BlockStatus::Unknown, 0, event.ts));
                }
                update.abandoned = open.abandon_calls(thread_id, event.ts);
            }

            _ => {}
        }

        update
    }

    /// Close the calls a turn left open, for a host whose turn's end is not an event (#303).
    pub fn turn_ended(&self, thread_id: &ThreadId) -> BlockUpdate {
        BlockUpdate {
            abandoned: (self.open.lock()).abandon_calls(thread_id, tervin_core::now()),
            ..BlockUpdate::default()
        }
    }

    /// Close anything still open for a Thread, for a session that ended abruptly.
    pub fn close_thread(&self, thread_id: &ThreadId) -> Option<Block> {
        let flight = self.open.lock().by_thread.remove(thread_id)?;
        Some(finish(
            flight,
            None,
            BlockStatus::Unknown,
            0,
            tervin_core::now(),
        ))
    }

    /// Take what `thread_id` has in flight, for the window that takes its agent back (#911). A
    /// terminal Tervin hosts is left: it is this process's own and does not outlive it.
    pub fn carry(&self, thread_id: &ThreadId) -> Carried {
        let mut open = self.open.lock();
        let plain = open.by_thread.remove(thread_id);
        let mut calls = Vec::new();
        for (key, flight) in std::mem::take(&mut open.by_call) {
            if &key.0 == thread_id {
                calls.push((key.1, flight));
            } else {
                open.by_call.insert(key, flight);
            }
        }
        Carried { plain, calls }
    }

    /// Put back what [`Self::carry`] took, before the first event of the agent taken back.
    pub fn restore(&self, thread_id: &ThreadId, carried: Carried) {
        let mut open = self.open.lock();
        if let Some(flight) = carried.plain {
            open.by_thread.insert(thread_id.clone(), flight);
        }
        for (call, flight) in carried.calls {
            open.by_call.insert((thread_id.clone(), call), flight);
        }
    }

    /// How many commands are open. Exposed so a leak is observable rather than inferred.
    pub fn in_flight(&self) -> usize {
        let open = self.open.lock();
        open.by_thread.len() + open.by_block.len() + open.by_call.len()
    }
}

impl Open {
    /// Close every call `thread_id` still has open, as Unknown.
    fn abandon_calls(&mut self, thread_id: &ThreadId, at: tervin_core::Timestamp) -> Vec<Block> {
        let keys: Vec<_> = self
            .by_call
            .keys()
            .filter(|(thread, _)| thread == thread_id)
            .cloned()
            .collect();
        keys.into_iter()
            .filter_map(|key| self.by_call.remove(&key))
            .map(|flight| finish(flight, None, BlockStatus::Unknown, 0, at))
            .collect()
    }
}

/// What a call's Block id starts with.
const CALL_BLOCK: &str = "blk_call_";

/// The Block id of one host call: the same for the same call, however often it is read.
fn call_block_id(thread_id: &ThreadId, call: &str) -> BlockId {
    use sha2::Digest as _;
    let digest = sha2::Sha256::digest(format!("{}\0{call}", thread_id.as_str()));
    let hex: String = digest[..16].iter().map(|b| format!("{b:02x}")).collect();
    BlockId::from_external(format!("{CALL_BLOCK}{hex}"))
}

/// A call's Block already written: a replay of it, which would otherwise write over the
/// bookmark, note and tags the person gave it (#303). Only Blocks are written when they end.
fn replayed(store: &Store, block: &Block) -> bool {
    block.id.as_str().starts_with(CALL_BLOCK) && matches!(store.get_block(&block.id), Ok(Some(_)))
}

/// Finish a Block: attach output, parse it, and stamp the outcome.
fn finish(
    flight: InFlight,
    exit_code: Option<i32>,
    status: BlockStatus,
    duration_ms: u64,
    at: tervin_core::Timestamp,
) -> Block {
    let InFlight {
        mut block,
        output,
        over_cap,
        ..
    } = flight;

    let bytes = output.into_bytes();
    block.output = BlockOutput {
        total_bytes: bytes.len() as u64,
        // Always truncated, and for two reasons worth keeping apart: adapters pass a
        // bounded excerpt rather than the full stream, and a very chatty command can also
        // exceed the cap here. Either way the log is partial, and a Block that did not say
        // so would be read as complete.
        truncated: true,
        inline: bytes,
        spill_path: None,
    };
    let _ = over_cap;

    block.parsed = block_engine::parse::extract(&block.output.inline_text(), &block.cwd);
    block.exit_code = exit_code;
    block.status = status;
    block.duration_ms = Some(duration_ms).filter(|d| *d > 0);
    block.ended_at = Some(at);
    block
}

/// Persist and announce Block activity from an agent. The answer is the command that finished
/// just now, if one did: not one the host refused to run, nor one read again from a transcript.
pub fn apply(
    rows: &Rows,
    watch: &crate::block_watch::BlockWatch,
    app: &impl crate::window::Tells,
    update: BlockUpdate,
) -> Option<Block> {
    // Told to the watch as a pane's Blocks are, so `ctl` can follow an agent's command too.
    if let Some(block) = &update.started {
        crate::circuit_breaker::command_started(block);
        watch.started(block);
        app.tell("block://started", BlockSummary::from(block));
    }
    let new = update
        .finished
        .as_ref()
        .is_some_and(|b| b.status != BlockStatus::Unknown && !replayed(&rows.store, b));
    for block in persist(rows, &update) {
        watch.finished(block);
        app.tell("block://finished", BlockSummary::from(block));
    }
    let block = update.finished?;
    watch.finished(&block);
    app.tell("block://finished", BlockSummary::from(&block));
    (new && !update.finished_refused).then_some(block)
}

/// Write what `update` finished, and hand back the Blocks it abandoned that are new. A row that
/// could not be written is noted against its Thread ([`Rows::not_stored`]).
pub fn persist<'a>(rows: &Rows, update: &'a BlockUpdate) -> Vec<&'a Block> {
    let mut stored = persist_finished(&rows.store, update);
    let mut abandoned = Vec::new();
    for block in &update.abandoned {
        // No Run, so nothing to keep the reading for.
        let _ = crate::circuit_breaker::session_during(block);
        if replayed(&rows.store, block) {
            continue;
        }
        if let Err(e) = rows.store.upsert_block(block) {
            tracing::warn!("could not persist an agent Block: {e}");
            stored = false;
        }
        abandoned.push(block);
    }
    let of = update.finished.iter().chain(&update.abandoned);
    if let (false, Some(thread)) = (stored, of.filter_map(|b| b.thread_id.as_ref()).next()) {
        rows.not_stored(thread);
    }
    abandoned
}

/// Persist a finished agent Block, then its ledger row (#303), and say whether both were written.
///
/// The row after the Block, as the pane path orders them: a Run naming a Block that was
/// never written would point at nothing, and a Block with no Run is a gap the ledger can
/// survive.
fn persist_finished(store: &Store, update: &BlockUpdate) -> bool {
    let Some(block) = &update.finished else {
        return true;
    };
    let session = crate::circuit_breaker::session_during(block);
    if replayed(store, block) {
        return true;
    }
    if let Err(e) = store.upsert_block(block) {
        tracing::warn!("could not persist an agent Block: {e}");
        return false;
    }
    match crate::ledger::record_agent_block(store, block, update) {
        Ok(run) => crate::circuit_breaker::keep_session(store, run, session),
        Err(e) => {
            tracing::warn!("could not record an agent's command in the ledger: {e}");
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use tervin_core::{AgentIdentity, TervinEvent, Tier};

    fn identity() -> AgentIdentity {
        AgentIdentity::new("claude-code", "Claude Code", Tier::Structured)
    }

    fn event(payload: EventPayload) -> TervinEvent {
        let mut event = TervinEvent::new(identity(), "summary".to_string(), payload);
        event.cwd = Some("/proj".to_string());
        event.project = Some("proj".to_string());
        event
    }

    fn started(command: &str) -> TervinEvent {
        event(EventPayload::CommandStarted {
            command: command.to_string(),
            block_id: None,
            allowed: false,
            call_id: None,
            by_person: false,
        })
    }

    fn output(text: &str) -> TervinEvent {
        event(EventPayload::CommandOutput {
            stream: tervin_core::events::OutputStream::Stdout,
            excerpt: text.to_string(),
            block_id: None,
            call_id: None,
        })
    }

    fn completed(exit_code: i32, reported: bool) -> TervinEvent {
        event(EventPayload::CommandCompleted {
            command: "cargo test".to_string(),
            exit_code,
            duration_ms: 1500,
            exit_code_reported: reported,
            exit_observed: false,
            block_id: None,
            call_id: None,
            refused: false,
        })
    }

    fn thread() -> ThreadId {
        ThreadId::new()
    }

    fn keyed_started(command: &str, id: &BlockId) -> TervinEvent {
        event(EventPayload::CommandStarted {
            command: command.to_string(),
            block_id: Some(id.clone()),
            allowed: false,
            call_id: None,
            by_person: false,
        })
    }

    fn keyed_output(text: &str, id: &BlockId) -> TervinEvent {
        event(EventPayload::CommandOutput {
            stream: tervin_core::events::OutputStream::Stdout,
            excerpt: text.to_string(),
            block_id: Some(id.clone()),
            call_id: None,
        })
    }

    fn keyed_completed(exit_code: i32, reported: bool, id: &BlockId) -> TervinEvent {
        event(EventPayload::CommandCompleted {
            command: "cargo test".to_string(),
            exit_code,
            duration_ms: 1500,
            exit_code_reported: reported,
            exit_observed: reported,
            block_id: Some(id.clone()),
            call_id: None,
            refused: false,
        })
    }

    /// A store holding a Thread run by `runtime`, and that Thread's id.
    fn store_with_thread(runtime: &str) -> (Store, tempfile::TempDir, ThreadId) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        let thread = tervin_core::thread::Thread::new(
            AgentIdentity::new(runtime, runtime, Tier::Structured),
            "/proj",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();
        let id = thread.id.clone();
        (store, dir, id)
    }

    /// A command Tervin started for an ACP agent after Tervin Rules allowed it.
    fn allowed_terminal(command: &str, id: &BlockId) -> TervinEvent {
        event(EventPayload::CommandStarted {
            command: command.to_string(),
            block_id: Some(id.clone()),
            allowed: true,
            call_id: None,
            by_person: false,
        })
    }

    fn call_started(command: &str, call: &str) -> TervinEvent {
        event(EventPayload::CommandStarted {
            command: command.to_string(),
            block_id: None,
            allowed: false,
            call_id: Some(call.to_string()),
            by_person: false,
        })
    }

    fn call_output(text: &str, call: &str) -> TervinEvent {
        event(EventPayload::CommandOutput {
            stream: tervin_core::events::OutputStream::Stdout,
            excerpt: text.to_string(),
            block_id: None,
            call_id: Some(call.to_string()),
        })
    }

    fn call_completed(exit_code: i32, call: &str, refused: bool) -> TervinEvent {
        event(EventPayload::CommandCompleted {
            command: "cargo test".to_string(),
            exit_code,
            duration_ms: 1500,
            exit_code_reported: false,
            exit_observed: false,
            block_id: None,
            call_id: Some(call.to_string()),
            refused,
        })
    }

    /// The gate's `decided` row for one call, as the arbiter writes it.
    fn decided(store: &Store, thread: &ThreadId, call: &str, word: &str) {
        store
            .append_call_audit(
                Some(thread),
                "tervin",
                "cargo test",
                "decided",
                Some(word),
                Some("tervin"),
                None,
                None,
                None,
                Some(call),
            )
            .unwrap();
    }

    /// Feed `events` in order, persisting each update as the app does.
    fn feed(store: &Store, blocks: &AgentBlocks, thread: &ThreadId, events: &[TervinEvent]) {
        for event in events {
            let update = blocks.observe(thread, event);
            persist_finished(store, &update);
            for block in &update.abandoned {
                store.upsert_block(block).unwrap();
            }
        }
    }

    #[test]
    fn a_hosts_call_is_recorded_with_the_decision_made_for_that_call() {
        // #303: Claude, Codex and observed transcripts wrote no Run at all.
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        decided(&store, &thread_id, "toolu_a", "allowed");
        let blocks = AgentBlocks::new();
        feed(
            &store,
            &blocks,
            &thread_id,
            &[
                call_started("cargo test", "toolu_a"),
                call_completed(0, "toolu_a", false),
            ],
        );
        let runs = store.recent_runs(5).unwrap();
        assert_eq!(runs.len(), 1);
        let run = &runs[0].run;
        assert_eq!(run.gate, block_engine::run::Gate::EnforcedAllow);
        assert_eq!(run.outcome, block_engine::run::Outcome::Ok);
        assert_eq!(
            run.actor,
            block_engine::run::Actor::Agent {
                runtime_id: "claude-code".to_string()
            }
        );
        assert_eq!(run.thread_id.as_ref(), Some(&thread_id));
    }

    /// #824: what Tervin allowed is not what ran, so the row names the rewrite and claims no gate,
    /// and every reader of the row is told which of the two it holds.
    #[test]
    fn a_call_another_hook_answered_on_is_never_recorded_as_the_one_a_gate_allowed() {
        use block_engine::run::Gate;
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        let blocks = AgentBlocks::new();
        for (call, to) in [("known", Some("rm -r build")), ("not-known", None)] {
            decided(&store, &thread_id, call, "allowed");
            let mut answered = event(EventPayload::ToolRewritten {
                tool_use_id: call.into(),
                tool_name: "Bash".into(),
                hook: "PreToolUse:Bash".into(),
                shown: "ls build".into(),
                rewritten: to.map(String::from),
            });
            answered.summary = format!("sentence of {call}");
            feed(
                &store,
                &blocks,
                &thread_id,
                &[call_started("ls build", call)],
            );
            let row = crate::ledger::rewrite_row(&thread_id, &answered).unwrap();
            assert_eq!(
                (row.phase.as_str(), row.action.as_str()),
                ("observed", "ls build")
            );
            store
                .append_call_audit(
                    Some(&thread_id),
                    &row.actor,
                    &row.action,
                    &row.phase,
                    row.decision.as_deref(),
                    row.authority.as_deref(),
                    None,
                    None,
                    row.detail.as_deref(),
                    row.call_id.as_deref(),
                )
                .unwrap();
            // The start was said with the first command, so the Block is corrected and told again.
            let update = blocks.observe(&thread_id, &answered);
            assert_eq!(
                update.started.unwrap().command,
                as_asked("ls build", to.is_some())
            );
            feed(
                &store,
                &blocks,
                &thread_id,
                &[call_completed(0, call, false)],
            );
        }

        let drawn = crate::ledger::recent(&store, 5).unwrap();
        let [unknown, known] = &drawn[..] else {
            panic!("{drawn:?}");
        };
        for (row, call) in [(known, "known"), (unknown, "not-known")] {
            let run = &row.run.run;
            assert_eq!(run.gate, Gate::Observed);
            assert_eq!(run.intent, as_asked("ls build", call == "known"));
            assert_eq!(row.rewritten, Some(format!("sentence of {call}")));
            let trace = crate::work::read_run_trace(&store, &run.id).unwrap();
            assert_eq!(trace.rewritten, row.rewritten);
            // What the hook put in its place is a new text, and stays in the window.
            let outside = crate::disclosure::run_row(&row.run).to_string();
            let block = crate::disclosure::block_row(&trace.block.unwrap()).to_string();
            assert!(!outside.contains("rm -r") && !block.contains("rm -r"));
        }
        // Not among what a person is offered to run again.
        assert!(store.command_history(None, 10).unwrap().is_empty());
    }

    /// The words are in the command, so a gate is not claimed where the audit log lost its row.
    #[test]
    fn a_rewritten_call_with_no_audit_row_left_claims_no_gate() {
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        decided(&store, &thread_id, "t1", "allowed");
        let command = as_asked("ls build", true);
        let events = [call_started(&command, "t1"), call_completed(0, "t1", false)];
        feed(&store, &AgentBlocks::new(), &thread_id, &events);
        let drawn = crate::ledger::recent(&store, 5).unwrap();
        assert_eq!(drawn[0].run.run.gate, block_engine::run::Gate::Observed);
        assert_eq!(drawn[0].run.run.intent, command);
    }

    #[test]
    fn parallel_calls_pair_with_their_own_results_and_decisions() {
        // Review round 1, finding 5: B's start closed A as unobserved and A's result closed B.
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        decided(&store, &thread_id, "a", "allowed");
        let blocks = AgentBlocks::new();
        feed(
            &store,
            &blocks,
            &thread_id,
            &[
                call_started("echo a", "a"),
                call_started("echo b", "b"),
                call_output("from a", "a"),
                call_completed(0, "a", false),
                call_completed(1, "b", false),
            ],
        );
        let mut runs: Vec<_> = store
            .recent_runs(5)
            .unwrap()
            .into_iter()
            .map(|r| (r.run.intent, r.run.outcome, r.run.gate))
            .collect();
        runs.sort_by(|x, y| x.0.cmp(&y.0));
        use block_engine::run::{Gate, Outcome};
        assert_eq!(
            runs,
            [
                ("echo a".to_string(), Outcome::Ok, Gate::EnforcedAllow),
                ("echo b".to_string(), Outcome::Failed, Gate::Observed),
            ]
        );
    }

    #[test]
    fn a_refused_call_writes_no_run_of_its_own() {
        // Review round 1, finding 4: a call Tervin denied was also sealed as a failed run.
        for (word, refused_by_host) in [("denied", false), ("unanswered", false), ("allowed", true)]
        {
            let (store, _dir, thread_id) = store_with_thread("claude-code");
            decided(&store, &thread_id, "c", word);
            let blocks = AgentBlocks::new();
            feed(
                &store,
                &blocks,
                &thread_id,
                &[
                    call_started("rm -rf build", "c"),
                    call_completed(1, "c", refused_by_host),
                ],
            );
            assert!(store.recent_runs(5).unwrap().is_empty(), "{word}");
        }
    }

    #[test]
    fn a_replayed_call_is_recorded_once() {
        // Review round 1, finding 6: a resumed transcript replayed under a new Block id.
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        let calls = [
            call_started("cargo test", "t1"),
            call_completed(0, "t1", false),
        ];
        feed(&store, &AgentBlocks::new(), &thread_id, &calls);
        feed(&store, &AgentBlocks::new(), &thread_id, &calls);
        assert_eq!(store.recent_runs(5).unwrap().len(), 1);
    }

    #[test]
    fn a_pane_turn_that_ends_closes_its_open_calls() {
        // Review round 1, finding 10: an observed session's turn end is not an event, so a
        // call with no result stayed running.
        let thread_id = thread();
        let blocks = AgentBlocks::new();
        blocks.observe(&thread_id, &call_started("sleep 9", "t1"));
        let ended = blocks.turn_ended(&thread_id);
        assert_eq!(ended.abandoned.len(), 1);
        assert_eq!(blocks.in_flight(), 0);
    }

    #[test]
    fn a_replayed_call_keeps_what_the_person_gave_its_block() {
        // Review round 1, finding 4: the replay's fresh Block wrote over the bookmark and note.
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        let calls = [
            call_started("cargo test", "t1"),
            call_completed(0, "t1", false),
        ];
        let blocks = AgentBlocks::new();
        let id = blocks.observe(&thread_id, &calls[0]).started.unwrap().id;
        persist_finished(&store, &blocks.observe(&thread_id, &calls[1]));
        store.set_bookmark(&id, true).unwrap();
        store.set_note(&id, Some("the flaky one")).unwrap();
        feed(&store, &AgentBlocks::new(), &thread_id, &calls);
        let kept = store.get_block(&id).unwrap().unwrap();
        assert!(kept.bookmarked);
        assert_eq!(kept.note.as_deref(), Some("the flaky one"));
        assert_eq!(store.recent_runs(5).unwrap().len(), 1);
    }

    #[test]
    fn a_call_the_turn_left_open_is_closed_and_writes_no_run() {
        // Codex's declined command never completes; nothing says it ran.
        let (store, _dir, thread_id) = store_with_thread("codex");
        let blocks = AgentBlocks::new();
        let update = blocks.observe(&thread_id, &call_started("rm -rf /", "c1"));
        let id = update.started.unwrap().id;
        let ended = blocks.observe(
            &thread_id,
            &event(EventPayload::ThreadState {
                state: tervin_core::ThreadState::Idle,
            }),
        );
        assert_eq!(ended.abandoned.len(), 1);
        assert_eq!(ended.abandoned[0].id, id);
        assert_eq!(ended.abandoned[0].status, BlockStatus::Unknown);
        assert_eq!(blocks.in_flight(), 0);
        persist_finished(&store, &ended);
        assert!(store.recent_runs(5).unwrap().is_empty());
    }

    #[test]
    fn a_command_the_person_ran_in_an_agents_session_is_recorded_as_theirs() {
        let (store, _dir, thread_id) = store_with_thread("muse");
        let blocks = AgentBlocks::new();
        let mut start = call_started("git status", "u1");
        if let EventPayload::CommandStarted { by_person, .. } = &mut start.payload {
            *by_person = true;
        }
        feed(
            &store,
            &blocks,
            &thread_id,
            &[start, call_completed(0, "u1", false)],
        );
        let runs = store.recent_runs(5).unwrap();
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].run.actor, block_engine::run::Actor::Human);
        assert_eq!(runs[0].run.gate, block_engine::run::Gate::Observed);
    }

    #[test]
    fn a_command_tervin_ran_for_an_agent_is_recorded_in_the_ledger_as_the_agents() {
        // #303: the Block reached History and no Run was written.
        let (store, _dir, thread_id) = store_with_thread("gemini");
        let blocks = AgentBlocks::new();
        let id = BlockId::new();
        blocks.observe(&thread_id, &allowed_terminal("cargo test", &id));
        let update = blocks.observe(&thread_id, &keyed_completed(0, true, &id));
        persist_finished(&store, &update);

        let runs = store.recent_runs(5).unwrap();
        assert_eq!(runs.len(), 1);
        let run = &runs[0].run;
        assert_eq!(run.intent, "cargo test");
        assert_eq!(
            run.actor,
            block_engine::run::Actor::Agent {
                runtime_id: "gemini".to_string()
            }
        );
        assert_eq!(run.gate, block_engine::run::Gate::EnforcedAllow);
        assert_eq!(run.outcome, block_engine::run::Outcome::Ok);
        assert_eq!(run.block_id.as_ref(), Some(&id));
        assert_eq!(run.thread_id.as_ref(), Some(&thread_id));
        assert!(store.get_block(&id).unwrap().is_some());
    }

    #[test]
    fn a_command_only_the_host_reported_writes_no_run() {
        // Review round 1: a host's report can be a proposal Tervin refused, a replayed
        // transcript, or a result paired with the wrong call, so it is not a Run's evidence.
        let (store, _dir, thread_id) = store_with_thread("claude-code");
        let blocks = AgentBlocks::new();
        blocks.observe(&thread_id, &started("rm -rf build"));
        let update = blocks.observe(&thread_id, &completed(1, false));
        assert!(update.finished.is_some());
        persist_finished(&store, &update);
        assert!(store.recent_runs(5).unwrap().is_empty());
        assert!(store
            .get_block(&update.finished.unwrap().id)
            .unwrap()
            .is_some());
    }

    #[test]
    fn a_command_still_running_writes_no_run() {
        let (store, _dir, thread_id) = store_with_thread("gemini");
        let blocks = AgentBlocks::new();
        let update = blocks.observe(&thread_id, &allowed_terminal("sleep 9", &BlockId::new()));
        persist_finished(&store, &update);
        assert!(store.recent_runs(5).unwrap().is_empty());
    }

    #[test]
    fn overlapping_terminals_each_keep_their_own_output_and_exit() {
        let blocks = AgentBlocks::new();
        let thread = thread();
        let (a, b) = (BlockId::new(), BlockId::new());
        let started_a = blocks
            .observe(&thread, &keyed_started("make a", &a))
            .started;
        assert_eq!(started_a.map(|block| block.id), Some(a.clone()));
        blocks.observe(&thread, &keyed_started("make b", &b));
        blocks.observe(&thread, &keyed_output("from b\n", &b));
        blocks.observe(&thread, &keyed_output("from a\n", &a));

        let done_b = blocks
            .observe(&thread, &keyed_completed(2, true, &b))
            .finished
            .unwrap();
        let done_a = blocks
            .observe(&thread, &keyed_completed(0, true, &a))
            .finished
            .unwrap();
        assert_eq!((done_a.id.clone(), done_a.exit_code), (a, Some(0)));
        assert_eq!((done_b.id.clone(), done_b.exit_code), (b, Some(2)));
        assert_eq!(done_a.output.inline_text(), "from a\n");
        assert_eq!(done_b.output.inline_text(), "from b\n");
    }

    #[test]
    fn a_completion_for_another_execution_never_closes_this_block() {
        let blocks = AgentBlocks::new();
        let thread = thread();
        let mine = BlockId::new();
        blocks.observe(&thread, &keyed_started("sleep 5", &mine));
        // An id-less completion, and a keyed one for an id never started.
        assert!(blocks
            .observe(&thread, &completed(0, true))
            .finished
            .is_none());
        assert!(blocks
            .observe(&thread, &keyed_completed(0, true, &BlockId::new()))
            .finished
            .is_none());
        // Nor does an id-less start close it, as it would an id-less command.
        blocks.observe(&thread, &started("ls"));
        assert_eq!(blocks.in_flight(), 2);
    }

    #[test]
    fn no_thread_event_closes_a_running_terminal_block() {
        // A turn that ends, is cancelled or fails (ACP reports a cancel and a crash with
        // the same `thread.failed`) says nothing about a process that outlives it. Its
        // own completion closes it, with the output that arrived in between.
        let blocks = AgentBlocks::new();
        let thread = thread();
        let id = BlockId::new();
        blocks.observe(&thread, &keyed_started("cargo test", &id));
        for ending in [
            EventPayload::ThreadCompleted {
                result: None,
                duration_ms: None,
                cost: None,
            },
            EventPayload::ThreadFailed {
                reason: "Cancelled".to_string(),
                recoverable: Some(true),
            },
            EventPayload::ThreadState {
                state: tervin_core::ThreadState::Interrupted,
            },
        ] {
            assert!(blocks.observe(&thread, &event(ending)).finished.is_none());
        }
        assert_eq!(blocks.in_flight(), 1);

        blocks.observe(&thread, &keyed_output("test result: FAILED\n", &id));
        let done = blocks
            .observe(&thread, &keyed_completed(101, true, &id))
            .finished
            .expect("the terminal's own completion did not close it");
        assert_eq!(
            (done.exit_code, done.status),
            (Some(101), BlockStatus::Failed)
        );
        assert_eq!(done.output.inline_text(), "test result: FAILED\n");
    }

    #[test]
    fn a_terminal_that_gave_no_status_is_unknown_not_failed() {
        // Killed by Tervin, or a wait that failed: no status and no success flag.
        let blocks = AgentBlocks::new();
        let thread = thread();
        let id = BlockId::new();
        blocks.observe(&thread, &keyed_started("sleep 120", &id));
        let block = blocks
            .observe(&thread, &keyed_completed(-1, false, &id))
            .finished
            .unwrap();
        assert_eq!(
            (block.exit_code, block.status),
            (None, BlockStatus::Unknown)
        );
    }

    #[test]
    fn a_command_becomes_a_block_attributed_to_its_thread() {
        let blocks = AgentBlocks::new();
        let id = thread();

        let start = blocks.observe(&id, &started("cargo test --workspace"));
        let block = start.started.expect("a Block should have started");
        assert_eq!(block.command, "cargo test --workspace");
        // The field that existed for this and was never set.
        assert_eq!(block.thread_id.as_ref(), Some(&id));
        assert_eq!(block.status, BlockStatus::Running);
        assert_eq!(block.cwd, "/proj");
        assert_eq!(block.project.as_deref(), Some("proj"));
        // No shell: naming one would imply rc files and aliases applied.
        assert_eq!(block.shell, None);
        // The pane is synthetic and says where it came from, rather than borrowing a
        // pane the command never ran in.
        assert!(block.pane_id.as_str().starts_with("thread:"));

        blocks.observe(&id, &output("running 470 tests\n"));
        let done = blocks.observe(&id, &completed(0, true));
        let finished = done.finished.expect("a Block should have finished");
        assert_eq!(
            finished.id, block.id,
            "the finished Block is a different one"
        );
        assert!(finished.output.inline_text().contains("470 tests"));
        assert_eq!(finished.duration_ms, Some(1500));
    }

    #[test]
    fn a_reported_exit_code_is_kept() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("false"));
        let block = blocks.observe(&id, &completed(3, true)).finished.unwrap();

        // An ACP terminal reports a real status, so the number is fact and is shown.
        assert_eq!(block.exit_code, Some(3));
        assert_eq!(block.status, BlockStatus::Failed);
    }

    #[test]
    fn a_derived_exit_code_is_not_presented_as_fact() {
        let blocks = AgentBlocks::new();
        let id = thread();

        // Claude Code reports failure and never a status; the 1 is Tervin's inference.
        blocks.observe(&id, &started("cargo test"));
        let failed = blocks.observe(&id, &completed(1, false)).finished.unwrap();
        assert_eq!(
            failed.exit_code, None,
            "a Block claimed an exit code no runtime reported"
        );
        // The outcome is still known, and is what the row shows.
        assert_eq!(failed.status, BlockStatus::Failed);

        blocks.observe(&id, &started("cargo test"));
        let ok = blocks.observe(&id, &completed(0, false)).finished.unwrap();
        assert_eq!(ok.exit_code, None);
        assert_eq!(ok.status, BlockStatus::Succeeded);

        blocks.observe(&id, &started("sleep 100"));
        let stopped = blocks
            .observe(&id, &completed(130, false))
            .finished
            .unwrap();
        assert_eq!(stopped.exit_code, None);
        assert_eq!(stopped.status, BlockStatus::Interrupted);
    }

    #[test]
    fn output_is_marked_partial_because_an_adapter_only_passes_an_excerpt() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("cargo test"));
        blocks.observe(&id, &output("a short line"));
        let block = blocks.observe(&id, &completed(0, true)).finished.unwrap();

        // The adapters truncate to 4000 characters before the event is even built, so no
        // agent Block holds a complete log. Saying so is what stops a partial log being
        // read as the whole story.
        assert!(
            block.output.truncated,
            "a partial log was presented as complete"
        );
    }

    #[test]
    fn diagnostics_are_parsed_out_of_the_output() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("cargo build"));
        blocks.observe(
            &id,
            &output("error[E0433]: cannot find crate\n --> src/main.rs:4:5\n"),
        );
        let block = blocks.observe(&id, &completed(1, true)).finished.unwrap();

        // The reason a Block is worth more than a timeline row: the error is jumpable.
        assert!(block.parsed.error_count > 0, "no diagnostics were parsed");
    }

    #[test]
    fn a_second_start_closes_the_first_as_unknown() {
        // A runtime that reports a new command without completing the previous one would
        // otherwise leave a row saying "running" for the rest of the session.
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("first"));

        let update = blocks.observe(&id, &started("second"));
        let closed = update
            .finished
            .expect("the first Block should have been closed");
        assert_eq!(closed.command, "first");
        assert_eq!(closed.status, BlockStatus::Unknown);
        assert_eq!(closed.exit_code, None);
        assert_eq!(blocks.in_flight(), 1);
    }

    #[test]
    fn a_thread_ending_mid_command_closes_it() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("sleep 100"));

        let update = blocks.observe(
            &id,
            &event(EventPayload::ThreadFailed {
                reason: "the agent exited".to_string(),
                recoverable: Some(false),
            }),
        );
        assert_eq!(
            update.finished.map(|b| b.status),
            Some(BlockStatus::Unknown),
            "a command open when the Thread died was left running"
        );
        assert_eq!(blocks.in_flight(), 0);
    }

    #[test]
    fn two_threads_do_not_share_a_command() {
        let blocks = AgentBlocks::new();
        let (a, b) = (thread(), thread());

        blocks.observe(&a, &started("in-a"));
        blocks.observe(&b, &started("in-b"));
        blocks.observe(&a, &output("output for a"));

        let done_a = blocks.observe(&a, &completed(0, true)).finished.unwrap();
        assert_eq!(done_a.command, "in-a");
        assert!(done_a.output.inline_text().contains("output for a"));

        let done_b = blocks.observe(&b, &completed(0, true)).finished.unwrap();
        assert_eq!(done_b.command, "in-b");
        // The output belonged to the other Thread's command.
        assert!(done_b.output.inline_text().is_empty());
    }

    #[test]
    fn output_with_no_open_command_is_ignored_rather_than_starting_one() {
        // An adapter can report output for a call Tervin never saw start. Inventing a
        // Block for it would produce a row with no command line.
        let blocks = AgentBlocks::new();
        let id = thread();
        let update = blocks.observe(&id, &output("orphaned"));
        assert!(update.started.is_none() && update.finished.is_none());
        assert_eq!(blocks.in_flight(), 0);
    }

    #[test]
    fn a_completion_with_no_start_produces_nothing() {
        let blocks = AgentBlocks::new();
        assert!(blocks
            .observe(&thread(), &completed(0, true))
            .finished
            .is_none());
    }

    #[test]
    fn a_flood_of_output_is_capped_on_a_character_boundary() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("yes"));
        // Multi-byte, so a byte-wise cut would split a character.
        for _ in 0..40 {
            blocks.observe(&id, &output(&"é".repeat(4000)));
        }
        let block = blocks.observe(&id, &completed(0, true)).finished.unwrap();

        assert!(block.output.inline.len() <= MAX_OUTPUT);
        // Valid UTF-8 throughout, with no replacement glyph from a split character.
        let text = block.output.inline_text();
        assert!(!text.contains('\u{FFFD}'), "output was cut mid-character");
    }

    #[test]
    fn a_zero_duration_is_reported_as_unknown_rather_than_as_instant() {
        // Claude Code omits the duration for some calls, and the adapter passes 0. A
        // Block saying "0ms" would look like a measurement.
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("cargo test"));
        let block = blocks
            .observe(
                &id,
                &event(EventPayload::CommandCompleted {
                    command: "cargo test".to_string(),
                    exit_code: 0,
                    duration_ms: 0,
                    exit_code_reported: true,
                    exit_observed: false,
                    block_id: None,
                    call_id: None,
                    refused: false,
                }),
            )
            .finished
            .unwrap();
        assert_eq!(block.duration_ms, None);
    }

    #[test]
    fn closing_a_thread_returns_whatever_was_open() {
        let blocks = AgentBlocks::new();
        let id = thread();
        blocks.observe(&id, &started("still going"));

        let closed = blocks
            .close_thread(&id)
            .expect("the open command should be returned");
        assert_eq!(closed.status, BlockStatus::Unknown);
        assert_eq!(blocks.in_flight(), 0);
        // And closing again is harmless.
        assert!(blocks.close_thread(&id).is_none());
    }

    #[test]
    fn a_command_with_no_cwd_does_not_invent_one() {
        let blocks = AgentBlocks::new();
        let id = thread();
        let mut start = started("ls");
        start.cwd = None;

        let block = blocks.observe(&id, &start).started.unwrap();
        // Empty rather than a guess. A wrong directory makes every parsed path wrong too.
        assert_eq!(block.cwd, "");
    }
}
