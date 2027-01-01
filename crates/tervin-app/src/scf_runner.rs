//! Tervin as SCF's local runner (#328): on a person's press it registers with one SCF server,
//! leases one named run, and turns it into an ordinary Task; what the Task's agent does is
//! reported to SCF as names, decisions and counts, and the commits are sent on a second press.
//!
//! **A lease is taken only by a press, of a run that was shown.** SCF leases a run once and fails
//! it when the lease is lost, so there is no "next run": the person names one, Tervin reads which
//! repository it is on, and refuses unless this project has that repository as a remote.
//!
//! **The lease token is in [`Runner`] and nowhere else.** Not in a variable, an argument, `kv`,
//! the Ledger, a log or an answer to the window. It dies with the process, and so does the lease:
//! the next start says "lease lost". The work stays in the Task's worktree either way.
//!
//! **SCF's text is not the person's.** It becomes the Task's body, is shown whole in the launch
//! sheet, and only a person's own launch carries it: a routine or `tervin ctl` is refused.
//!
//! **"Sent" is Tervin's word and the rest is SCF's.** SCF imports, checks and delivers what it is
//! sent; Tervin repeats what SCF says when asked, and says "delivered" of nothing.

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use block_engine::run::{Gate, Outcome, Run};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tervin_core::binaries::LoginVar;
use tervin_core::events::{DecisionAuthority, EventPayload};
use tervin_core::requests::Feature;
use tervin_core::work::Isolation;
use tervin_core::{EventId, RunId, TaskId, TervinEvent, ThreadId, Timestamp};
use tokio::sync::Notify;

use crate::handoff_snapshots::sha256_hex;
use crate::project_extras::services::{MayAsk, SCF};
use crate::scf::{
    act, checked_id, cleaned, connection, get, host_of, ledger_row, record, repository_of, request,
    said_no, settings, token, Act, Answer, Desk, Sent, SentState,
};
use crate::work::{hold_if_free, hold_task_alone, TaskHold};

/// This machine's registration with one server, by the digest of its URL.
const RUNNER_PREFIX: &str = "scf.runner.";

/// What is kept of a lease beside its Task, by the Task's id. Never the token.
const LEASE_PREFIX: &str = "scf.lease.";

/// The name SCF lists this runner under. No machine's or person's name: the token says whose.
const RUNNER_NAME: &str = "Tervin";

/// The lock file that is one lease's, over every window on this board.
const LOCK: &str = "scf-lease";

/// The lock a lease is taken under and SCF is switched off under, so that neither happens in the
/// other. Not [`LOCK`], which another project's run can hold all along.
const SWITCH_LOCK: &str = "scf-switch";

/// Events waiting to be sent. SCF keeps 10,000 for a run, so a tenth of a run can wait out a
/// server that is away before one is dropped.
const QUEUE: usize = 1_000;

/// SCF's own bounds: events in one request, tool names in one result, a name's length, and the
/// commits one bundle may hold.
const BATCH: usize = 100;
const TOOL_NAMES: usize = 1_000;
const NAME: usize = 200;
const COMMITS: usize = 200;

/// The most of SCF's text put in a Task. A launch sheet a person is to read is not longer, and
/// 64 KiB is what a card's body holds comfortably.
const TEXT: usize = 64 * 1024;

/// The largest bundle built in memory: four times SCF's own default of 16 MiB, which SCF says
/// itself where a server's is lower.
const BUNDLE: u64 = 64 * 1024 * 1024;

/// The waits a held lease keeps. Production is [`Timing::SCF`]; a test shortens them.
#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// Between two renewals at the least.
    pub shortest: Duration,
    /// And at the most: a third of SCF's default 300 seconds, so a clock here that runs behind
    /// SCF's cannot make a lease look longer than it is.
    pub longest: Duration,
    /// What one batch of events waits for, so a burst is one request.
    pub gather: Duration,
}

impl Timing {
    pub const SCF: Timing = Timing {
        shortest: Duration::from_secs(5),
        longest: Duration::from_secs(100),
        gather: Duration::from_secs(1),
    };
}

// ------------------------------------------------------------------ what is kept

/// The runner SCF registered for this server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Registration {
    pub id: String,
    /// How SCF names this runner's events.
    pub observed_by: String,
    pub at: Timestamp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LeaseState {
    Held,
    /// A result is on its way, or its answer was not seen and the lease is still being renewed.
    Sending,
    /// SCF took the result. What it did with it is SCF's to say.
    Sent,
    GivenBack,
    /// Sent, and nothing can say any more whether it arrived.
    Unseen,
    Lost,
}

/// One lease as kept beside its Task and drawn on its card.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lease {
    pub server: String,
    pub run_id: String,
    pub repo: String,
    pub base_branch: String,
    pub base_commit: String,
    pub branch: String,
    pub at: Timestamp,
    pub state: LeaseState,
    /// The last thing to be said of it, by Tervin or as SCF said it.
    pub words: String,
}

/// Every Task's lease, by the Task's id.
pub fn leases(store: &block_engine::Store) -> HashMap<String, Lease> {
    let rows = store.kv_under(LEASE_PREFIX).unwrap_or_default();
    rows.into_iter()
        .flatten()
        .filter_map(|(key, value)| {
            let id = key.strip_prefix(LEASE_PREFIX)?.to_string();
            Some((id, serde_json::from_str(&value).ok()?))
        })
        .collect()
}

fn lease_of(store: &block_engine::Store, task: &TaskId) -> Option<Lease> {
    leases(store).remove(task.as_str())
}

/// Forget a deleted Task's lease. A held one's Task is refused its deletion ([`refusal`]).
pub fn unlink(store: &block_engine::Store, task: &TaskId) {
    let _ = store.kv_delete(&format!("{LEASE_PREFIX}{}", task.as_str()));
}

/// Why this Task cannot be deleted, archived, merged or given to another agent now, if SCF still
/// waits for it.
pub fn refusal(store: &block_engine::Store, task: &TaskId) -> Option<String> {
    lease_of(store, task)
        .filter(|l| matches!(l.state, LeaseState::Held | LeaseState::Sending))
        .map(|l| {
            format!(
                "Tervin holds SCF run {} for this Task. Send it to SCF or give it back first.",
                l.run_id
            )
        })
}

/// Whether the lease a launch was shown is still held and waits for no result, read again just
/// before the agent starts: a fetch and a checkout take time.
pub fn still_held(store: &block_engine::Store, run: &Leased) -> Result<(), String> {
    match lease_of(store, &run.task) {
        Some(lease) if lease.run_id == run.run_id && lease.state == LeaseState::Held => Ok(()),
        _ => Err("This Task's SCF lease ended or its result is on its way. Preview again.".into()),
    }
}

/// Write what is said of a lease now. Only where the row still is: a Task deleted meanwhile gets
/// none back.
fn keep(store: &block_engine::Store, task: &TaskId, state: LeaseState, words: &str) {
    let Some(mut lease) = lease_of(store, task) else {
        return;
    };
    lease.state = state;
    lease.words = words.to_string();
    let key = format!("{LEASE_PREFIX}{}", task.as_str());
    let kept = serde_json::to_string(&lease)
        .map_err(|e| e.to_string())
        .and_then(|text| store.kv_replace(&key, &text).map_err(|e| e.to_string()));
    if let Err(e) = kept {
        tracing::warn!("what became of an SCF lease could not be kept beside its Task: {e}");
    }
    changed();
}

/// Tell the windows a card has something new.
fn changed() {
    if let Some(app) = crate::work::ORBIT_APP.get() {
        let _ = app.emit("board://scf", ());
    }
}

fn registration(store: &block_engine::Store, server: &str) -> Option<Registration> {
    let key = format!("{RUNNER_PREFIX}{}", sha256_hex(server));
    serde_json::from_str(&store.kv_get(&key).ok()??).ok()
}

// ------------------------------------------------------------------ the lease held now

/// One event waiting to be sent, and the call whose decision says whether it was gated.
struct Queued {
    event: Value,
    call: Option<(ThreadId, String)>,
}

/// What changes while a lease is held. `token` is `None` once the lease has ended, by whatever
/// end, and that is what makes the first end the only one.
struct Live {
    token: Option<String>,
    hold: Option<TaskHold>,
    expires: Timestamp,
    silent_since: Option<Timestamp>,
    /// A result's request is out now.
    sending: bool,
    /// A result's answer was not seen, and no renewal has settled it yet.
    unseen: bool,
    /// Why the lease ended, learnt while a result was out: its answer is heard first.
    over: Option<String>,
    /// The lease is being ended, so no result starts now.
    closed: bool,
    /// How many of the queue's first were sent and not answered, so a repeat is the same batch.
    batch: usize,
    queue: VecDeque<Queued>,
    sent: u64,
    dropped: u64,
    /// SCF takes no more events of this run.
    full: bool,
    model: Option<String>,
    tools: Vec<String>,
    /// Calls that began, and whether as a command, which some hosts report beside the call.
    calls: HashMap<String, bool>,
    /// Calls another hook answered on, until they end.
    rewritten: std::collections::HashSet<String>,
    /// A tool finished since the worktree was last read.
    touched: bool,
    git: Option<(u64, u64)>,
}

struct Held {
    server: String,
    run_id: String,
    repo: String,
    branch: String,
    base_commit: String,
    project: String,
    task: TaskId,
    live: Mutex<Live>,
    /// There are events to send, or the lease ended.
    wake: Notify,
    over: Notify,
    /// Held over one batch, so two flushes cannot send the same events at once.
    flushing: tokio::sync::Mutex<()>,
}

/// The one lease this process holds, if any.
#[derive(Clone)]
pub struct Runner {
    now: Arc<Mutex<Option<Arc<Held>>>>,
    timing: Timing,
}

/// The app's own. A test makes one of its own.
pub fn runner() -> &'static Runner {
    static RUNNER: OnceLock<Runner> = OnceLock::new();
    RUNNER.get_or_init(|| Runner::new(Timing::SCF))
}

/// A Task under a lease, as a launch reads it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Leased {
    pub task: TaskId,
    pub run_id: String,
    pub base_branch: String,
    pub base_commit: String,
    pub branch: String,
    /// Whether this process holds the lease. Another window's agent would report to nobody.
    pub here: bool,
}

/// The Tasks whose lease is held now, by this window or another.
pub fn leased(store: &block_engine::Store, runner: &Runner) -> Vec<Leased> {
    let here = runner.held().map(|held| held.task.clone());
    leases(store)
        .into_iter()
        .filter(|(_, l)| matches!(l.state, LeaseState::Held | LeaseState::Sending))
        .map(|(id, l)| {
            let task = TaskId::from_external(id);
            Leased {
                here: here.as_ref() == Some(&task),
                task,
                run_id: l.run_id,
                base_branch: l.base_branch,
                base_commit: l.base_commit,
                branch: l.branch,
            }
        })
        .collect()
}

/// A tool's name as it may leave: a plain word. Some hosts put a title there, which can name a
/// file, so no dot, or quote a command.
fn plain(name: &str) -> &str {
    let word = |c: char| c.is_ascii_alphanumeric() || "_-:".contains(c);
    if !name.is_empty() && name.len() <= NAME && name.chars().all(word) {
        name
    } else {
        "other"
    }
}

impl Live {
    fn push(&mut self, id: &EventId, kind: &str, summary: String, payload: Value, gated: bool) {
        self.queue_call(id, kind, summary, payload, gated, None);
    }

    fn queue_call(
        &mut self,
        id: &EventId,
        kind: &str,
        summary: String,
        payload: Value,
        gated: bool,
        call: Option<(ThreadId, String)>,
    ) {
        // The newest is dropped and not the oldest, whose batch may be on its way.
        if self.full || self.queue.len() >= QUEUE {
            self.dropped += 1;
            return;
        }
        let event = json!({
            "type": kind, "summary": summary, "payload": payload, "gated": gated,
            "event_id": id.as_str(),
        });
        self.queue.push_back(Queued { event, call });
    }

    /// Read one event of the Task's agent for what may leave this machine. Every field sent is
    /// named here; an event of any other kind is not sent.
    fn take(&mut self, runtime: &str, event: &TervinEvent) {
        let id = &event.id;
        let kind_of = |name: &str| {
            agent_runtime::runtime::tool_kind(runtime, name).map_or("unknown", |k| k.word())
        };
        let by = |authority: &DecisionAuthority| match authority {
            DecisionAuthority::Tervin => (true, "tervin"),
            DecisionAuthority::TervinPolicy => (true, "tervin_rule"),
            DecisionAuthority::ProviderNative => (false, "agent"),
            DecisionAuthority::TervinUnconfirmed => (false, "tervin"),
        };
        match &event.payload {
            EventPayload::ToolRequested {
                tool_use_id,
                tool_name,
                ..
            } => {
                self.calls.insert(tool_use_id.clone(), false);
                self.requested(id, plain(tool_name), kind_of(tool_name));
            }
            // A host that reports a command as nothing else. One that reports the call too has
            // named it already.
            EventPayload::CommandStarted {
                call_id: Some(call),
                by_person: false,
                ..
            } if !self.calls.contains_key(call) => {
                self.calls.insert(call.clone(), true);
                self.requested(id, "shell", "shell");
            }
            // Whatever was decided was about another command (#824). Said by neither text.
            EventPayload::ToolRewritten { tool_use_id, .. } => {
                self.rewritten.insert(tool_use_id.clone());
            }
            EventPayload::ToolCompleted {
                tool_use_id,
                tool_name,
                is_error,
                duration_ms,
                ..
            } => {
                let name = plain(tool_name);
                if self.calls.remove(tool_use_id).is_none() {
                    self.name(name);
                }
                let kind = kind_of(tool_name);
                let numbers = json!({"error": is_error, "duration_ms": duration_ms});
                self.completed(id, name, kind, numbers, event, tool_use_id);
            }
            EventPayload::CommandCompleted {
                call_id: Some(call),
                exit_code,
                duration_ms,
                ..
            } if self.calls.get(call) == Some(&true) => {
                self.calls.remove(call);
                let numbers = json!({"error": *exit_code != 0, "duration_ms": duration_ms});
                self.completed(id, "shell", "shell", numbers, event, call);
            }
            EventPayload::PermissionRequested {
                interceptable,
                unconfirmed,
                ..
            } => self.push(
                id,
                "permission.requested",
                "Permission requested".into(),
                json!({"decision": "requested"}),
                *interceptable && !unconfirmed,
            ),
            EventPayload::PermissionGranted { authority, .. } => {
                let (gated, by) = by(authority);
                let payload = json!({"decision": "granted", "by": by});
                let summary = "Permission granted".into();
                self.push(id, "permission.granted", summary, payload, gated);
            }
            EventPayload::PermissionDenied { authority, .. } => {
                let (gated, by) = by(authority);
                let payload = json!({"decision": "denied", "by": by});
                let summary = "Permission denied".into();
                self.push(id, "permission.denied", summary, payload, gated);
            }
            EventPayload::CostUpdated { snapshot } => {
                // The last observed, or none: a host that stops naming one may have changed it.
                let word = |c: char| c.is_ascii_alphanumeric() || "_-.:/[]@".contains(c);
                self.model = snapshot
                    .model
                    .clone()
                    .filter(|m| m.len() <= NAME && m.chars().all(word));
                let payload = json!({
                    "input_tokens": snapshot.input_tokens,
                    "output_tokens": snapshot.output_tokens,
                    "cache_read_tokens": snapshot.cache_read_tokens,
                    "cache_write_tokens": snapshot.cache_write_tokens,
                    "total_cost_usd": snapshot.total_cost_usd,
                });
                self.push(id, "cost.updated", "Cost updated".into(), payload, false);
            }
            _ => {}
        }
    }

    fn name(&mut self, name: &str) {
        if self.tools.len() < TOOL_NAMES {
            self.tools.push(name.to_string());
        }
    }

    fn requested(&mut self, id: &EventId, name: &str, kind: &str) {
        self.name(name);
        let payload = json!({"tool": name, "kind": kind});
        // SCF says nothing gates a request, and refuses one that claims it.
        self.push(
            id,
            "tool.requested",
            format!("Tool requested: {name}"),
            payload,
            false,
        );
    }

    fn completed(
        &mut self,
        id: &EventId,
        name: &str,
        kind: &str,
        numbers: Value,
        event: &TervinEvent,
        call: &str,
    ) {
        self.touched = true;
        let mut payload = numbers;
        payload["tool"] = name.into();
        payload["kind"] = kind.into();
        let call = event.thread_id.clone().filter(|_| !call.is_empty());
        let call = call.map(|thread| (thread, call_id(event)));
        // Not looked up, so said as not gated.
        let call = call.filter(|(_, call)| !self.rewritten.remove(call));
        let summary = format!("Tool completed: {name}");
        self.queue_call(id, "tool.completed", summary, payload, false, call);
    }
}

fn call_id(event: &TervinEvent) -> String {
    match &event.payload {
        EventPayload::ToolCompleted { tool_use_id, .. } => tool_use_id.clone(),
        EventPayload::CommandCompleted {
            call_id: Some(call),
            ..
        } => call.clone(),
        _ => String::new(),
    }
}

impl Held {
    fn token(&self) -> Option<String> {
        self.live.lock().token.clone()
    }

    fn path(&self, what: &str) -> String {
        format!("/runner/runs/{}/{what}", self.run_id)
    }

    /// Say something of a lease that still stands, where `now` agrees. Decided and written under
    /// the one lock its end takes, so nothing said late is written over how it ended.
    fn say(
        &self,
        store: &block_engine::Store,
        state: LeaseState,
        words: &str,
        now: impl FnOnce(&mut Live) -> bool,
    ) {
        let mut live = self.live.lock();
        if live.token.is_some() && now(&mut live) {
            keep(store, &self.task, state, words);
        }
    }

    /// Whether Settings still names the server this lease is with. A read that fails is no change.
    fn moved(&self, store: &block_engine::Store) -> Option<String> {
        let now = settings(store).ok()?.url.unwrap_or_default();
        (now != self.server).then(|| {
            format!(
                "Settings no longer names {}, so Tervin stopped renewing it.",
                host_of(&self.server)
            )
        })
    }

    fn wait(&self, timing: Timing) -> Duration {
        let live = self.live.lock();
        let left = live.expires.timestamp_millis() - tervin_core::now().timestamp_millis();
        if left <= 0 && live.silent_since.is_some() {
            // Run out as far as this clock knows; SCF alone says so, once it answers.
            return timing.shortest * 6;
        }
        Duration::from_millis(left.max(0) as u64 / 3).clamp(timing.shortest, timing.longest)
    }
}

/// A result on its way, until this is dropped.
struct InFlight<'a>(&'a Held);

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        self.0.live.lock().sending = false;
    }
}

fn clock() -> String {
    jiff::ZonedDateTime::now().strftime("%H:%M").to_string()
}

const IN_WORKTREE: &str = "Any work stays in the Task's worktree.";

impl Runner {
    pub fn new(timing: Timing) -> Self {
        Self {
            now: Arc::default(),
            timing,
        }
    }

    fn held(&self) -> Option<Arc<Held>> {
        self.now.lock().clone()
    }

    fn holding(&self, task: &TaskId) -> Result<Arc<Held>, String> {
        self.held()
            .filter(|held| held.task == *task)
            .ok_or_else(|| {
                "This window holds no SCF lease for this Task. Nothing was sent.".to_string()
            })
    }

    /// Hand one event of a Task's Thread to the lease held for that Task, if there is one.
    pub fn observe(&self, task: &TaskId, event: &TervinEvent) {
        let Some(held) = self.held().filter(|held| held.task == *task) else {
            return;
        };
        held.live.lock().take(&event.agent.runtime_id, event);
        held.wake.notify_one();
    }

    /// The lease is over, as a renewal or Settings says. Decided under the lock that sending takes:
    /// while a result is out, its own answer says what became of it, and [`Host::finish`] reads
    /// this after.
    fn over(&self, store: &block_engine::Store, held: &Held, why: &str) {
        {
            let mut live = held.live.lock();
            if live.sending {
                live.over = Some(why.to_string());
                return;
            }
            live.closed = true;
        }
        self.lose(store, held, why);
    }

    /// End a lease: the token and the lock go, the card and the Ledger say why. The first end is
    /// the only one.
    fn end(&self, store: &block_engine::Store, held: &Held, state: LeaseState, words: &str) {
        let (hold, sent, unsent) = {
            let mut live = held.live.lock();
            if live.token.take().is_none() {
                return;
            }
            let unsent = live.dropped + live.queue.len() as u64;
            live.queue.clear();
            (live.hold.take(), live.sent, unsent)
        };
        let mut words = words.to_string();
        if unsent > 0 {
            words.push_str(&format!(" {unsent} of its events were not sent to SCF."));
        }
        keep(store, &held.task, state, &words);
        let row = end_row(&held.run_id, &held.server, state, Some((sent, unsent)));
        record(store, &row);
        let mut now = self.now.lock();
        if now.as_ref().is_some_and(|now| now.run_id == held.run_id) {
            *now = None;
        }
        drop(now);
        // After the row above, so another window that takes the lock reads it as ended.
        drop(hold);
        held.over.notify_one();
        held.wake.notify_one();
        changed();
    }

    fn lose(&self, store: &block_engine::Store, held: &Held, why: &str) {
        let why = format!("{}.", why.trim_end_matches('.'));
        if held.live.lock().unseen {
            let words = format!("Sent, and SCF's answer was not seen. {why} Ask SCF what it has.");
            return self.end(store, held, LeaseState::Unseen, &words);
        }
        let words = format!("Lease lost. {why} {IN_WORKTREE}");
        self.end(store, held, LeaseState::Lost, &words);
    }

    /// Renew until the lease ends. Only a refusal is SCF's no: a renewal nobody answered is
    /// tried again, and the card says since when.
    async fn renewing(self, store: Arc<block_engine::Store>, held: Arc<Held>) {
        loop {
            tokio::select! {
                () = held.over.notified() => return,
                () = tokio::time::sleep(held.wait(self.timing)) => {}
            }
            let (Some(token), was_unseen) = ({
                let live = held.live.lock();
                (live.token.clone(), live.unseen)
            }) else {
                return;
            };
            if let Some(why) = held.moved(&store) {
                self.over(&store, &held, &why);
                continue;
            }
            let post = reqwest::Method::POST;
            let path = held.path("renew");
            let answer = request(
                Feature::ScfRunner,
                post,
                &held.server,
                &path,
                &token,
                None,
                &[&token],
            )
            .await;
            let until = |body: &Value| Timestamp::parse_rfc3339(body["expires_at"].as_str()?).ok();
            let silent = match answer {
                Answer::Said { status, body } if (200..300).contains(&status) => {
                    match until(&body) {
                        Some(expires) => {
                            self.renewed(&store, &held, expires, was_unseen);
                            continue;
                        }
                        None => format!("HTTP {status} came with no time in it."),
                    }
                }
                Answer::Said { status, body }
                    if (400..500).contains(&status) && !matches!(status, 408 | 429) =>
                {
                    self.over(&store, &held, &said_no(status, &body));
                    continue;
                }
                Answer::Said { status, body } => said_no(status, &body),
                Answer::NotSent(why) | Answer::Unseen(why) => why,
            };
            let words = format!(
                "SCF has not renewed the lease since {}: {silent} Tervin keeps asking.",
                clock()
            );
            held.say(&store, LeaseState::Held, &words, |live| {
                let first = live.silent_since.is_none();
                live.silent_since.get_or_insert_with(tervin_core::now);
                first && !live.sending && !live.unseen
            });
        }
    }

    fn renewed(
        &self,
        store: &block_engine::Store,
        held: &Held,
        expires: Timestamp,
        was_unseen: bool,
    ) {
        let mut arrived = true;
        held.say(store, LeaseState::Held, HELD, |live| {
            live.expires = expires;
            let silent = live.silent_since.take().is_some();
            // Asked after the result went unanswered, and the run is still leased.
            if was_unseen && live.unseen && !live.sending {
                live.unseen = false;
                arrived = false;
            }
            silent && !live.sending && !live.unseen
        });
        if !arrived {
            let words = "SCF still holds this lease, so the result did not arrive. It can be sent \
                         again.";
            held.say(store, LeaseState::Held, words, |live| {
                !live.sending && !live.unseen
            });
        }
        // What a server that was away left waiting.
        held.wake.notify_one();
    }

    /// Send events as they come, until the lease ends.
    async fn reporting(self, window: Kept, held: Arc<Held>) {
        let timing = self.timing;
        loop {
            held.wake.notified().await;
            tokio::time::sleep(timing.gather).await;
            let mut wait = timing.shortest;
            while !flush(&window, &held).await {
                if held.token().is_none() {
                    return;
                }
                tokio::time::sleep(wait).await;
                wait = (wait * 2).min(timing.longest);
            }
            if held.token().is_none() {
                return;
            }
        }
    }
}

const HELD: &str = "Leased from SCF.";

/// What a loop keeps of the window it started in.
#[derive(Clone)]
struct Kept {
    store: Arc<block_engine::Store>,
    board: Arc<tervin_work::Store>,
    git: git_service::GitService,
}

/// The Ledger's one row for a lease's end, named by the run, which SCF leases once.
fn end_row(run_id: &str, server: &str, state: LeaseState, events: Option<(u64, u64)>) -> Run {
    let (said, outcome) = match state {
        LeaseState::Sent => ("result sent", Outcome::Ok),
        LeaseState::GivenBack => ("given back", Outcome::Ok),
        LeaseState::Unseen => ("result sent, answer not seen", Outcome::Unobserved),
        _ => ("lease lost", Outcome::Interrupted),
    };
    let events = events.map_or(String::new(), |(sent, unsent)| {
        format!("; {sent} events sent, {unsent} not sent")
    });
    let intent = format!("SCF run {run_id} at {}: {said}{events}", host_of(server));
    Run {
        id: RunId::from_external(format!("scf-lease-end-{run_id}")),
        ..ledger_row(intent, tervin_core::now(), outcome, None)
    }
}

/// A lease a closed window left is lost, because its token went with the process. One another
/// window holds is left alone, which the lock tells apart. At start, and again where a person
/// meets a lease: the other window may have closed since.
pub fn reconcile(store: &block_engine::Store, board: &tervin_work::Store) {
    if let Some(_free) = hold_if_free(board, &TaskId::from_external(LOCK.to_string())) {
        settle_left(store);
    }
}

/// Why SCF cannot be switched off now for the project kept under `folder`, or the lock that keeps a
/// lease from being taken while the switch is written.
pub(crate) fn none_leased(
    store: &block_engine::Store,
    board: &tervin_work::Store,
    folder: &str,
) -> Result<TaskHold, String> {
    let switching = TaskId::from_external(SWITCH_LOCK.to_string());
    let switching = hold_task_alone(board, &switching, "switching SCF").map_err(|_| {
        "Tervin may be leasing an SCF run now, so SCF was left on. Try again in a moment."
    })?;
    if let Some(_free) = hold_if_free(board, &TaskId::from_external(LOCK.to_string())) {
        settle_left(store);
        return Ok(switching);
    }
    // A lease is kept before its taker lets the lock above go, so what is kept now is all there is.
    let mut held: Vec<(String, Lease)> = leases(store).into_iter().collect();
    held.retain(|(_, l)| matches!(l.state, LeaseState::Held | LeaseState::Sending));
    for (id, lease) in held {
        let task = board.task(&TaskId::from_external(id)).ok().flatten();
        let of = task.and_then(|t| crate::project_extras::folder(Path::new(&t.project_root)));
        // One whose project cannot be told is taken to be this one's.
        if of.is_none_or(|of| of == folder) {
            return Err(format!(
                "Tervin holds SCF run {} for this project. Send it to SCF or give it back first, \
                 from its card on the Board. SCF was left on.",
                lease.run_id
            ));
        }
    }
    Ok(switching)
}

/// Every lease still kept as held is one nobody holds. The caller has the lock.
fn settle_left(store: &block_engine::Store) {
    for (id, lease) in leases(store) {
        let (state, words) = match lease.state {
            LeaseState::Held => (
                LeaseState::Lost,
                format!("Lease lost. Tervin closed while it held it. {IN_WORKTREE}"),
            ),
            LeaseState::Sending => (
                LeaseState::Unseen,
                "Sent, and Tervin closed before it saw SCF's answer. Ask SCF what it has.".into(),
            ),
            _ => continue,
        };
        let row = end_row(&lease.run_id, &lease.server, state, None);
        if matches!(store.get_run(&row.marked_id()), Ok(Some(_))) || record(store, &row) {
            keep(store, &TaskId::from_external(id), state, &words);
        }
    }
}

// ------------------------------------------------------------------ events

/// Tervin's own reading of the worktree, as two counts, where a tool finished since the last.
async fn read_worktree(window: &Kept, held: &Held) {
    if !std::mem::take(&mut held.live.lock().touched) {
        return;
    }
    let window = window.clone();
    let (project, task, base) = (
        held.project.clone(),
        held.task.clone(),
        held.base_commit.clone(),
    );
    let read = tokio::task::spawn_blocking(move || {
        let task = crate::work::task_row(&window.board, &project, &task).ok()?;
        let worktree = task.worktree?;
        let at = Path::new(&worktree);
        let files = window.git.status(at).ok()?.files.len() as u64;
        Some((window.git.commits_since(at, &base).ok()?, files))
    });
    let Ok(Some(now)) = read.await else { return };
    let mut live = held.live.lock();
    if live.git == Some(now) {
        return;
    }
    live.git = Some(now);
    let (commits, files) = now;
    let payload = json!({"commits": commits, "uncommitted_files": files});
    let summary = format!("Worktree: {commits} commits, {files} uncommitted files");
    live.push(&EventId::new(), "git.changed", summary, payload, false);
}

/// Send what waits. `false` where some still does and is to be tried again.
async fn flush(window: &Kept, held: &Held) -> bool {
    let _one = held.flushing.lock().await;
    read_worktree(window, held).await;
    loop {
        let (token, batch) = {
            let mut live = held.live.lock();
            let Some(token) = live.token.clone() else {
                return true;
            };
            if live.batch == 0 {
                live.batch = live.queue.len().min(BATCH);
            }
            let size = live.batch;
            let batch: Vec<Value> = live
                .queue
                .iter_mut()
                .take(size)
                .map(|queued| {
                    // Asked once, late enough that the audit has the decision, and kept, so a
                    // repeat of the batch says the same.
                    if let Some((thread, call)) = queued.call.take() {
                        let gate = window.store.gate_of_call(&thread, &call).ok().flatten();
                        let gated = matches!(gate, Some(Gate::EnforcedAllow | Gate::EnforcedDeny));
                        queued.event["gated"] = gated.into();
                    }
                    queued.event.clone()
                })
                .collect();
            (token, batch)
        };
        if batch.is_empty() {
            return true;
        }
        if held.moved(&window.store).is_some() {
            return false;
        }
        let count = batch.len();
        let post = reqwest::Method::POST;
        let body = json!({ "events": batch });
        let path = held.path("events");
        let answer = request(
            Feature::ScfRunner,
            post,
            &held.server,
            &path,
            &token,
            Some(&body),
            &[&token],
        )
        .await;
        let Answer::Said { status, .. } = answer else {
            return false;
        };
        let mut live = held.live.lock();
        if live.token.is_none() {
            return true;
        }
        // 204 is SCF's one answer that it stored them, and a repeat of one it did store is harmless.
        match status {
            204 => {
                live.batch = 0;
                live.queue.drain(..count);
                live.sent += count as u64;
            }
            // SCF holds all the events it will of this run.
            409 => {
                live.batch = 0;
                live.full = true;
                live.dropped += live.queue.len() as u64;
                live.queue.clear();
            }
            // Sent again, the same batch would be refused again.
            413 | 422 => {
                live.batch = 0;
                live.queue.drain(..count);
                live.dropped += count as u64;
            }
            // Anything else is waited out; whether the lease is over is the renewal's to learn.
            _ => return false,
        }
    }
}

/// Hand an agent's event to the lease held for its Task. Called for every event of every Thread,
/// so it answers at once where there is no lease.
pub fn observe(state: &AppState, thread: &ThreadId, event: &TervinEvent) {
    let runner = runner();
    if runner.held().is_none() {
        return;
    }
    let threads = state.threads.read();
    let on = threads.get(thread).and_then(|t| t.task_hold.as_ref());
    if let Some(task) = on.map(|hold| hold.task.clone()) {
        drop(threads);
        runner.observe(&task, event);
    }
}

// ------------------------------------------------------------------ registering and leasing

/// What a press works on: the open project, and the seams `scf_runner.rs`'s tests swap.
pub struct Host<'a> {
    pub store: &'a Arc<block_engine::Store>,
    pub board: &'a Arc<tervin_work::Store>,
    pub git: &'a git_service::GitService,
    pub root: &'a Path,
    pub desk: &'a Desk,
    pub runner: &'a Runner,
    pub env: &'a (dyn Fn(&str) -> Option<String> + Sync),
    pub login: &'a (dyn Fn(&str) -> Result<LoginVar, String> + Sync),
}

/// What the window draws before anything is pressed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RunnerState {
    pub server: String,
    pub registered: Option<Registration>,
    /// The run this window holds a lease of.
    pub holding: Option<String>,
    /// Of the server, which Register hands back.
    pub digest: String,
}

/// One runner as SCF lists it. SCF does not say whether it holds a run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ListedRunner {
    pub id: String,
    pub name: String,
    pub observed_by: String,
    /// The one registered from this Tervin's data.
    pub here: bool,
}

/// The runners SCF has for the person whose token asked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RunnerList {
    pub server: String,
    pub runners: Vec<ListedRunner>,
    /// Of the server and every runner, which a removal hands back.
    pub digest: String,
}

/// A run as it was read, before it is leased.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LeaseSheet {
    pub server: String,
    pub run_id: String,
    pub title: String,
    pub repo: String,
    pub status: String,
    /// What SCF says of the run, such as why it has not started.
    pub summary: Option<String>,
    /// Of the server and everything above, which the press hands back.
    pub digest: String,
}

/// What a press of Lease came to, and the Task it became.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Taken {
    pub sent: Sent,
    pub task_id: Option<TaskId>,
    pub task_key: Option<String>,
}

/// SCF's text as it goes into a Task: with nothing that is not drawn, and no `@`, by which Claude
/// Code attaches the file a path names.
pub(crate) fn tamed(text: &str) -> String {
    let hidden = |c: char| {
        (c.is_control() && c != '\n' && c != '\t')
            || matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
    };
    text.replace("\r\n", "\n")
        .chars()
        .filter(|c| !hidden(*c))
        .map(|c| if c == '@' { '\u{ff20}' } else { c })
        .collect()
}

/// The Task a lease becomes: its title, and SCF's text whole up to [`TEXT`].
fn as_task(run_id: &str, server: &str, said: &Value) -> crate::work::TaskDraft {
    let word = |name: &str| tamed(said[name].as_str().unwrap_or_default().trim());
    let objective = word("objective");
    let first = objective.lines().next().unwrap_or_default().trim();
    let title: String = first.chars().take(200).collect();
    let mut body = format!(
        "From SCF run {run_id} at {}. The text below is SCF's.\nCommit the work on this Task's \
         branch: only what is committed can be sent to SCF.\n",
        host_of(server)
    );
    if title != objective {
        body.push_str(&format!("\nObjective:\n{objective}\n"));
    }
    let description = word("description");
    if !description.is_empty() {
        body.push_str(&format!("\n{description}\n"));
    }
    for (name, heading) in [("guidance", "Guidance"), ("context", "Context")] {
        if said[name].as_object().is_some_and(|all| !all.is_empty()) {
            let text = serde_json::to_string_pretty(&said[name]).unwrap_or_default();
            body.push_str(&format!("\n{heading} from SCF:\n{}\n", tamed(&text)));
        }
    }
    if body.len() > TEXT {
        let end = (0..=TEXT).rev().find(|at| body.is_char_boundary(*at));
        body.truncate(end.unwrap_or_default());
        body.push_str("\n\nTervin cut SCF's text here, at 64 KiB. Read the rest in SCF.");
    }
    crate::work::TaskDraft {
        title: if title.is_empty() {
            format!("SCF run {run_id}")
        } else {
            title
        },
        body,
        ..Default::default()
    }
}

/// The criteria SCF sent, each with its id, which is what SCF calls it.
fn criteria(said: &Value) -> Vec<crate::work::CriterionDraft> {
    let rows = said["acceptance_criteria"].as_array();
    rows.into_iter()
        .flatten()
        .filter_map(|row| {
            let text = tamed(row["text"].as_str()?.trim());
            let id = tamed(row["id"].as_str().unwrap_or_default());
            let text = [id, text].into_iter().filter(|part| !part.is_empty());
            Some(text.collect::<Vec<_>>().join(": ")).filter(|text| !text.is_empty())
        })
        .map(|text| crate::work::CriterionDraft {
            text,
            ..Default::default()
        })
        .collect()
}

impl Host<'_> {
    /// For the open project. What a held lease sends is not under it: SCF cannot be switched off
    /// while a run is leased ([`none_leased`]), and a run that is not sent back is work lost.
    fn may_ask(&self) -> MayAsk {
        MayAsk::of(self.store, self.root, SCF)
    }

    pub fn state(&self) -> Result<RunnerState, String> {
        let (server, _) = connection(self.store)?;
        reconcile(self.store, self.board);
        let digest = sha256_hex(&server);
        self.desk.show("runner".into(), &digest);
        Ok(RunnerState {
            registered: registration(self.store, &server),
            holding: self.runner.held().map(|held| held.run_id.clone()),
            digest,
            server,
        })
    }

    /// Register with the server that was shown: one press, one request, once for each server.
    pub async fn register(&self, shown: &str) -> Result<Sent, String> {
        let may = self.may_ask();
        may.now()?;
        let (url, name) = connection(self.store)?;
        if sha256_hex(&url) != shown {
            return Err(format!(
                "Settings now names {}. Nothing was sent.",
                host_of(&url)
            ));
        }
        if registration(self.store, &url).is_some() {
            return Err("Tervin is registered with this server already. Nothing was sent.".into());
        }
        let secret = token(&name, self.env, self.login)?;
        let _sending = self.desk.press("runner", shown)?;
        let id = |said: &Value| Some(checked_id(said["id"].as_str()?).ok()?.to_string());
        let answer = act(
            self.store,
            Some(&may),
            Act {
                feature: Feature::ScfRunner,
                intent: format!("register Tervin as a runner at {}", host_of(&url)),
                method: reqwest::Method::POST,
                base: &url,
                path: "/runner/registrations".into(),
                token: &secret,
                body: json!({ "name": RUNNER_NAME }),
                secrets: &[&secret],
                ours: &|_, said| id(said).is_some(),
            },
        )
        .await?;
        let said = match answer {
            Ok(said) => said,
            Err(sent) => return Ok(sent),
        };
        let runner = Registration {
            id: id(&said).unwrap_or_default(),
            observed_by: said["observed_by"].as_str().unwrap_or_default().to_string(),
            at: tervin_core::now(),
        };
        let mut words = format!("SCF registered this runner as {}.", runner.id);
        let key = format!("{RUNNER_PREFIX}{}", sha256_hex(&url));
        let text = serde_json::to_string(&runner).map_err(|e| e.to_string())?;
        if let Err(e) = self.store.kv_set(&key, &text) {
            words.push_str(&format!(
                " Tervin could not keep that, so register again: {e}"
            ));
        }
        Ok(Sent::new(SentState::Recorded, words))
    }

    /// What a list is shown under, one runner at a time, so that each can be pressed once.
    fn runner_key(url: &str, runner: &str) -> String {
        format!("runner:{url}:{}", runner.to_ascii_lowercase())
    }

    /// Ask SCF which runners this token's person has registered.
    pub async fn runners(&self) -> Result<RunnerList, String> {
        let may = self.may_ask();
        may.now()?;
        let (url, name) = connection(self.store)?;
        let secret = token(&name, self.env, self.login)?;
        // SCF is not expected to repeat a lease's token, and it is kept out of the window if it does.
        let held = self.runner.held().and_then(|held| held.token());
        let secrets = [Some(secret.as_str()), held.as_deref()];
        let secrets: Vec<&str> = secrets.into_iter().flatten().collect();
        may.now()?;
        let started_at = tervin_core::now();
        let answer = request(
            Feature::ScfRunner,
            reqwest::Method::GET,
            &url,
            "/runner/registrations",
            &secret,
            None,
            &secrets,
        )
        .await;
        let own = registration(self.store, &url).map(|own| own.id);
        let row = |said: &Value| {
            let id = checked_id(said["id"].as_str()?).ok()?.to_string();
            Some(ListedRunner {
                here: own
                    .as_ref()
                    .is_some_and(|own| own.eq_ignore_ascii_case(&id)),
                id,
                name: said["name"].as_str()?.to_string(),
                observed_by: said["observed_by"].as_str().unwrap_or_default().to_string(),
            })
        };
        let read = match answer {
            Answer::Said { status, body } if (200..300).contains(&status) => body
                .as_array()
                .and_then(|rows| rows.iter().map(row).collect::<Option<Vec<_>>>())
                .ok_or((
                    Outcome::Failed,
                    "SCF did not answer with a list of runners, so none is drawn.".to_string(),
                )),
            Answer::Said { status, body } => {
                let why = match status {
                    405 => "This SCF is older than its list of runners, so Tervin cannot say which are registered. ",
                    404 => "Runners are not switched on in this SCF, or it is too old for them. ",
                    _ => "",
                };
                Err((Outcome::Failed, format!("{why}{}", said_no(status, &body))))
            }
            Answer::NotSent(why) | Answer::Unseen(why) => Err((Outcome::Unobserved, why)),
        };
        let outcome = read
            .as_ref()
            .map_or_else(|(outcome, _)| *outcome, |_| Outcome::Ok);
        let intent = format!("list SCF runners at {}", host_of(&url));
        record(self.store, &ledger_row(intent, started_at, outcome, None));
        let runners = read.map_err(|(_, why)| why)?;
        let digest = sha256_hex(&json!([url, runners]).to_string());
        for runner in &runners {
            self.desk.show(Self::runner_key(&url, &runner.id), &digest);
        }
        Ok(RunnerList {
            server: url,
            runners,
            digest,
        })
    }

    /// Remove one runner that was listed: one press, one request. SCF voids a lease the runner
    /// holds and ends its run as failed, so none is removed while Tervin holds one.
    pub async fn remove_runner(&self, runner: &str, shown: &str) -> Result<Sent, String> {
        let runner = checked_id(runner)?;
        let may = self.may_ask();
        may.now()?;
        let (url, name) = connection(self.store)?;
        let secret = token(&name, self.env, self.login)?;
        let _sending = self.desk.press(&Self::runner_key(&url, runner), shown)?;
        // Every lease is held under this over every window, so none is taken meanwhile either.
        let lock = TaskId::from_external(LOCK.to_string());
        // And not where the file system cannot say that no other window holds one.
        let _none_held = hold_if_free(self.board, &lock).ok_or(
            "Tervin holds an SCF run, in this window or another, or cannot tell. Removing a runner \
             can end that run: send it to SCF or give it back first. Nothing was sent.",
        )?;
        // This Tervin's own is forgotten before SCF is asked. SCF can still be removing it after
        // its answer was lost, and no run may be leased through it then.
        let key = format!("{RUNNER_PREFIX}{}", sha256_hex(&url));
        let own = self.store.kv_get(&key).map_err(|e| e.to_string())?;
        let own = own.filter(|own| {
            let own: Option<Registration> = serde_json::from_str(own).ok();
            own.is_some_and(|own| own.id.eq_ignore_ascii_case(runner))
        });
        if own.is_some() {
            let forgotten = self.store.kv_delete(&key);
            forgotten.map_err(|e| format!("Nothing was sent. {e}"))?;
        }
        let back = || match &own {
            Some(own) => match self.store.kv_swap(&key, None, own) {
                Ok(_) => String::new(),
                Err(e) => {
                    format!(" Tervin could not keep its registration, so register again: {e}")
                }
            },
            None => String::new(),
        };
        let answer = act(
            self.store,
            Some(&may),
            Act {
                feature: Feature::ScfRunner,
                intent: format!("remove SCF runner {runner} at {}", host_of(&url)),
                method: reqwest::Method::DELETE,
                base: &url,
                path: format!("/runner/registrations/{runner}"),
                token: &secret,
                body: Value::Null,
                secrets: &[&secret],
                ours: &|status, _| status == 204,
            },
        )
        .await
        .map_err(|why| format!("{why}{}", back()))?;
        let gone = said_no(404, &json!({ "detail": "runner not found" }));
        let mut sent = match answer {
            Ok(_) => {
                let words = format!("SCF removed runner {runner}. It can lease nothing more.");
                Sent::new(SentState::Recorded, words)
            }
            // Only SCF's own words say the runner is gone; another 404 is a route that is not there.
            Err(sent) if sent.words == format!("Refused. {gone}") => sent,
            Err(sent) if sent.state == SentState::Unseen => sent,
            Err(mut sent) => {
                sent.words.push_str(&back());
                return Ok(sent);
            }
        };
        if own.is_some() {
            sent.words
                .push_str(" It was this Tervin's own, so register again before you lease.");
        }
        Ok(sent)
    }

    /// Read one run and the repository it is on, which SCF names on the run's board task and not
    /// on the run.
    async fn read_run(
        &self,
        may: &MayAsk,
        url: &str,
        run_id: &str,
        secret: &str,
    ) -> Result<LeaseSheet, (Outcome, String)> {
        let not_it = |why: &str| (Outcome::Failed, why.to_string());
        let named = |said: &Value, name: &str, id: &str| {
            said[name]
                .as_str()
                .is_some_and(|said| said.eq_ignore_ascii_case(id))
        };
        // Before each of the two, which can take thirty seconds to answer.
        let may = || may.now().map_err(|why| (Outcome::Interrupted, why));
        may()?;
        let run = get(
            Feature::ScfRunner,
            url,
            &format!("/agent/runs/{run_id}"),
            secret,
            &[secret],
        )
        .await?;
        if !named(&run, "run_id", run_id) {
            return Err(not_it("SCF did not answer with this run."));
        }
        let status = run["status"].as_str().unwrap_or_default().to_string();
        if status != "pending" {
            return Err(not_it(&format!(
                "SCF calls this run {status:?}, and only one that has not started can be leased."
            )));
        }
        let Some(task) = run["task_id"].as_str().and_then(|id| checked_id(id).ok()) else {
            return Err(not_it(NO_REPOSITORY));
        };
        may()?;
        let about = get(
            Feature::ScfRunner,
            url,
            &format!("/board/tasks/{task}"),
            secret,
            &[secret],
        )
        .await?;
        let targets = about["repo_targets"].as_array().map_or(&[][..], |t| t);
        let (true, [one]) = (named(&about, "id", task), targets) else {
            return Err(not_it(NO_REPOSITORY));
        };
        let repo = one["repo"].as_str().unwrap_or_default();
        let remotes = self.git.remote_web_urls(self.root);
        let remotes: Vec<_> = remotes
            .iter()
            .filter_map(|url| repository_of(url))
            .collect();
        if !remotes
            .iter()
            .any(|remote| remote.eq_ignore_ascii_case(repo))
        {
            return Err(not_it(&format!(
                "This run is on {repo:?}, and no remote of the open project is. Open the project \
                 it is on."
            )));
        }
        let summary = run["summary"].as_str().map(tamed);
        let title = tamed(about["title"].as_str().unwrap_or_default());
        let all = json!([url, self.root, run_id, task, title, repo, status, summary]);
        Ok(LeaseSheet {
            server: url.to_string(),
            run_id: run_id.to_string(),
            title,
            repo: repo.to_string(),
            status,
            summary,
            digest: sha256_hex(&all.to_string()),
        })
    }

    /// What a look is shown under, so a press after the server or the project changed is refused
    /// before anything is asked of the other one.
    fn lease_key(&self, url: &str) -> String {
        format!("lease:{url}:{}", self.root.display())
    }

    /// Read one run for a person to look at. Nothing is leased.
    pub async fn look(&self, run_id: &str) -> Result<LeaseSheet, String> {
        let run_id = checked_id(run_id)?;
        let may = self.may_ask();
        may.now()?;
        let (url, name) = connection(self.store)?;
        let secret = token(&name, self.env, self.login)?;
        let started_at = tervin_core::now();
        let read = self.read_run(&may, &url, run_id, &secret).await;
        let outcome = read
            .as_ref()
            .map_or_else(|(outcome, _)| *outcome, |_| Outcome::Ok);
        let intent = format!("read SCF run {run_id} at {}", host_of(&url));
        record(self.store, &ledger_row(intent, started_at, outcome, None));
        let sheet = read.map_err(|(_, why)| format!("{why} Nothing was leased."))?;
        self.desk.show(self.lease_key(&url), &sheet.digest);
        Ok(sheet)
    }

    /// Lease the run that was shown, by its id, and file it as a Task.
    pub async fn lease(&self, run_id: &str, shown: &str) -> Result<Taken, String> {
        let run_id = checked_id(run_id)?;
        let may = self.may_ask();
        may.now()?;
        let (url, name) = connection(self.store)?;
        let secret = token(&name, self.env, self.login)?;
        let _sending = self.desk.press(&self.lease_key(&url), shown)?;
        // Over every window, and for as long as the lease is held.
        let lock = TaskId::from_external(LOCK.to_string());
        let hold = hold_task_alone(self.board, &lock, "holding an SCF lease").map_err(|_| {
            "Tervin works on one SCF run at a time, and this window or another holds one now. \
             Nothing was sent."
                .to_string()
        })?;
        // Read under the lock: a removal that is out holds it.
        let runner = registration(self.store, &url)
            .ok_or("Tervin is not registered with this server. Nothing was sent.")?;
        settle_left(self.store);
        // Until the lease is kept, which is what then holds SCF on.
        let switching = TaskId::from_external(SWITCH_LOCK.to_string());
        let switching = hold_task_alone(self.board, &switching, "taking an SCF lease")
            .map_err(|_| "SCF is being switched on or off. Nothing was sent. Try again.")?;
        let now = self.read_run(&may, &url, run_id, &secret).await;
        let now = now.map_err(|(_, why)| format!("{why} Nothing was leased."))?;
        if now.digest != shown || connection(self.store)?.0 != url {
            return Err(
                "This run or the server changed after it was shown. Nothing was leased. Read it \
                 again."
                    .into(),
            );
        }
        let is = |said: &Value, name: &str, what: &str| {
            said[name]
                .as_str()
                .is_some_and(|said| said.eq_ignore_ascii_case(what))
        };
        let answer = act(
            self.store,
            Some(&may),
            Act {
                feature: Feature::ScfRunner,
                intent: format!("lease SCF run {run_id} at {}", host_of(&url)),
                method: reqwest::Method::POST,
                base: &url,
                path: "/runner/leases".into(),
                token: &secret,
                body: json!({ "runner_id": runner.id, "run_id": run_id }),
                secrets: &[&secret],
                ours: &|status, said| {
                    let token = said["token"].as_str().is_some_and(|t| !t.is_empty());
                    status == 204 || (is(said, "run_id", run_id) && token)
                },
            },
        )
        .await?;
        let none = |sent: Sent| Taken {
            sent,
            task_id: None,
            task_key: None,
        };
        let mut said = match answer {
            Ok(said) => said,
            Err(mut sent) => {
                if sent.refused == Some(404) {
                    // SCF's one 404 here is a runner it does not know.
                    let key = format!("{RUNNER_PREFIX}{}", sha256_hex(&url));
                    let _ = self.store.kv_delete(&key);
                    sent.words
                        .push_str(" Register Tervin with this server again.");
                }
                if sent.state == SentState::Unseen {
                    sent.words.push_str(
                        " If it did, SCF ends that run when the lease runs out: Tervin has no \
                         token for it.",
                    );
                }
                return Ok(none(sent));
            }
        };
        if said["token"].is_null() {
            let words = "SCF had nothing to lease. Nothing was taken.";
            return Ok(none(Sent::new(SentState::Refused, words)));
        }
        let lease_token = match said["token"].take() {
            Value::String(token) => token,
            _ => String::new(),
        };
        let said = cleaned(said, &[&lease_token]);
        // Leased, and not a run Tervin can work on: the token is dropped and SCF ends the run.
        let unusable = |why: String| {
            let words = format!(
                "SCF leased the run, and Tervin cannot work on it: {why} Tervin kept no token, so \
                 SCF ends the run when the lease runs out."
            );
            none(Sent::new(SentState::Refused, words))
        };
        let word = |name: &str| said[name].as_str().unwrap_or_default().to_string();
        let expires = Timestamp::parse_rfc3339(&word("expires_at"));
        let (base_commit, branch) = (word("base_commit"), word("branch"));
        if !is(&said, "repo", &now.repo) {
            return Ok(unusable(format!("it is on {:?}.", word("repo"))));
        }
        // The branch goes into the prompt too, so it is a plain name or it is not used.
        let plain = |c: char| c.is_ascii_alphanumeric() || "/_-.".contains(c);
        if !git_service::is_object_id(&base_commit)
            || branch.is_empty()
            || !branch.chars().all(plain)
        {
            return Ok(unusable(
                "it names no commit to start from, or no branch Tervin can use.".into(),
            ));
        }
        let project = crate::work::project_key(self.root);
        let draft = as_task(run_id, &url, &said);
        let card = match crate::work::file_task(self.board, &project, &draft, &criteria(&said)) {
            Ok(card) => card,
            Err(e) => {
                return Ok(unusable(format!(
                    "its Task could not be filed: {}",
                    e.message
                )))
            }
        };
        let lease = Lease {
            server: url.clone(),
            run_id: run_id.to_string(),
            repo: now.repo.clone(),
            base_branch: word("base_branch"),
            base_commit: base_commit.clone(),
            branch: branch.clone(),
            at: tervin_core::now(),
            state: LeaseState::Held,
            words: HELD.into(),
        };
        let key = format!("{LEASE_PREFIX}{}", card.task.id.as_str());
        let kept = serde_json::to_string(&lease)
            .map_err(|e| e.to_string())
            .and_then(|text| self.store.kv_set(&key, &text).map_err(|e| e.to_string()));
        if let Err(why) = kept {
            return Ok(unusable(format!(
                "it could not be kept beside its Task: {why}."
            )));
        }
        self.hold(Held {
            server: url,
            run_id: run_id.to_string(),
            repo: now.repo,
            branch,
            base_commit: base_commit.clone(),
            project,
            task: card.task.id.clone(),
            live: Mutex::new(Live {
                token: Some(lease_token),
                hold: Some(hold),
                // No time SCF gave is a time to ask at once.
                expires: expires.unwrap_or_else(|_| tervin_core::now()),
                silent_since: None,
                sending: false,
                unseen: false,
                over: None,
                closed: false,
                batch: 0,
                queue: VecDeque::new(),
                sent: 0,
                dropped: 0,
                full: false,
                model: None,
                tools: Vec::new(),
                calls: HashMap::new(),
                rewritten: Default::default(),
                touched: false,
                git: None,
            }),
            wake: Notify::new(),
            over: Notify::new(),
            flushing: tokio::sync::Mutex::new(()),
        });
        drop(switching);
        changed();
        let mut words = format!("SCF leased this run to Tervin as {}.", card.task.key);
        // After the renewals began: a fetch is as long as the remote makes it.
        if !self.git.has_commit(self.root, &base_commit) {
            let fetched = self.git.fetch_if_remote(self.root);
            if !self.git.has_commit(self.root, &base_commit) {
                let why = fetched.err().map(|e| format!(" {e}")).unwrap_or_default();
                words.push_str(&format!(
                    " This project does not have the commit it starts from, {base_commit}.{why} \
                     Fetch it before you launch, or give the run back."
                ));
            }
        }
        Ok(Taken {
            sent: Sent::new(SentState::Recorded, words),
            task_id: Some(card.task.id),
            task_key: Some(card.task.key),
        })
    }

    fn hold(&self, held: Held) {
        let held = Arc::new(held);
        *self.runner.now.lock() = Some(held.clone());
        let window = Kept {
            store: self.store.clone(),
            board: self.board.clone(),
            git: self.git.clone(),
        };
        tokio::spawn(
            self.runner
                .clone()
                .renewing(self.store.clone(), held.clone()),
        );
        tokio::spawn(self.runner.clone().reporting(window, held));
    }
}

const NO_REPOSITORY: &str = "SCF does not say which one repository this run is on, so Tervin \
                             cannot tell that it belongs to this project.";

// ------------------------------------------------------------------ the result

/// The files a checkout holds that no commit does, its submodules' own included at any depth.
fn uncommitted_in(
    git: &git_service::GitService,
    at: &Path,
) -> Result<Vec<String>, git_service::GitError> {
    let files = git.status(at)?.files;
    let mut all: Vec<String> = files.into_iter().map(|file| file.path).collect();
    for submodule in git.submodules(at)? {
        for path in uncommitted_in(git, &submodule)? {
            all.push(submodule.join(path).display().to_string());
        }
    }
    Ok(all)
}

/// What a press of Send to SCF would send, whole, and what stops it.
#[derive(Debug, Clone, Serialize)]
pub struct ResultSheet {
    pub server: String,
    pub run_id: String,
    pub repo: String,
    pub branch: String,
    pub base: String,
    pub head: Option<String>,
    /// Every commit that would go, newest first, with its message and its own change: what one
    /// added and a later one took away goes too, and the diff of the whole does not show it.
    pub commits: Vec<Commit>,
    pub files: Vec<git_service::FileDiff>,
    /// Files in the worktree that no commit holds. Any stops the sending.
    pub uncommitted: Vec<String>,
    /// The result's body but for the bundle.
    pub body: Value,
    pub blocked: Option<String>,
    /// Of the server, the commits and the body, which the press hands back.
    pub digest: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Commit {
    #[serde(flatten)]
    pub commit: git_service::Outgoing,
    pub files: Vec<git_service::FileDiff>,
}

const STILL_UNSEEN: &str =
    "The answer to what was sent before was not seen. The next renewal says \
                            whether SCF still holds this lease.";

impl Host<'_> {
    /// Every commit of `base..head` with its own change, and the change they come to.
    fn outgoing(
        &self,
        repo: &Path,
        base: &str,
        head: &str,
    ) -> Result<(Vec<Commit>, Vec<git_service::FileDiff>), String> {
        let read = || {
            let diff = |base: &str, candidate: &str| {
                let range = git_service::DiffMode::Range {
                    base: base.into(),
                    candidate: candidate.into(),
                };
                self.git.diff(repo, range, "")
            };
            let commits = self.git.outgoing(repo, base, head, COMMITS)?;
            if commits.len() > COMMITS {
                return Ok(None);
            }
            let files = diff(base, head)?;
            let commits = commits
                .into_iter()
                .map(|commit| {
                    let files = diff(&commit.parent, &commit.id)?;
                    Ok(Commit { commit, files })
                })
                .collect::<Result<_, git_service::GitError>>()?;
            Ok(Some((commits, files)))
        };
        read()
            .map_err(|e: git_service::GitError| e.to_string())?
            .ok_or_else(|| format!("SCF takes at most {COMMITS} commits, and the branch has more."))
    }

    /// Read the Task's branch and worktree as they are now. Sends nothing.
    fn compose(&self, held: &Held) -> Result<ResultSheet, String> {
        let task =
            crate::work::task_row(self.board, &held.project, &held.task).map_err(|e| e.message)?;
        let repo = Path::new(&task.project_root);
        let base = &held.base_commit;
        let mut blocked = None;
        let mut stop = |why: String| {
            blocked.get_or_insert(why);
        };
        let head = task.branch.as_ref().and_then(|branch| {
            let name = format!("refs/heads/{branch}");
            self.git.resolve_commit(repo, &name).ok()
        });
        let (mut uncommitted, mut commits, mut files) = (Vec::new(), Vec::new(), Vec::new());
        let worktree = task.worktree.as_deref().map(Path::new);
        if let Some(at) = worktree.filter(|at| at.exists()) {
            match uncommitted_in(self.git, at) {
                Ok(paths) => uncommitted = paths,
                // Said and not returned: a run whose worktree git cannot read can still be given
                // back.
                Err(e) => stop(format!("The worktree could not be read: {e}")),
            }
            if !uncommitted.is_empty() {
                stop("These files are not committed, and SCF gets only commits. Commit or discard them.".into());
            }
            if self.git.head_commit(at) != head {
                stop("The worktree is not on the Task's branch, so what it holds is not what would be sent.".into());
            }
        }
        match &head {
            None => {
                stop("This Task has no branch now. Launch it first, or give the run back.".into())
            }
            Some(head) if head == base => {
                stop("Nothing is committed on this Task's branch yet.".into());
            }
            Some(head) => match self.outgoing(repo, base, head) {
                Ok((all, whole)) => (commits, files) = (all, whole),
                Err(why) => stop(why),
            },
        }
        let live = held.live.lock();
        if live.unseen {
            stop(STILL_UNSEEN.into());
        }
        let mut summary = format!(
            "{} {} made with Tervin on a person's machine.",
            commits.len(),
            if commits.len() == 1 {
                "commit"
            } else {
                "commits"
            }
        );
        if live.dropped > 0 {
            summary.push_str(&format!(
                " {} of the run's events were dropped and not sent.",
                live.dropped
            ));
        }
        let mut attestation = json!({ "tool_calls": live.tools });
        if let Some(model) = &live.model {
            attestation["model"] = model.as_str().into();
        }
        if head.is_some() {
            attestation["isolation"] = match task.isolation {
                Isolation::Worktree => "git worktree on a person's machine, no container",
                Isolation::Container => "Docker container on a person's machine",
                Isolation::Gvisor => "gVisor container on a person's machine",
            }
            .into();
        }
        drop(live);
        let body = json!({"status": "succeeded", "summary": summary, "attestation": attestation});
        let all = json!([
            held.server,
            held.run_id,
            held.branch,
            base,
            head,
            uncommitted,
            body
        ]);
        Ok(ResultSheet {
            server: held.server.clone(),
            run_id: held.run_id.clone(),
            repo: held.repo.clone(),
            branch: held.branch.clone(),
            base: base.clone(),
            head,
            commits,
            files,
            uncommitted,
            body,
            blocked,
            digest: sha256_hex(&all.to_string()),
        })
    }

    /// What Send to SCF would send now, for a person to read.
    pub fn result_sheet(&self, task: &TaskId) -> Result<ResultSheet, String> {
        let held = self.runner.holding(task)?;
        let sheet = self.compose(&held)?;
        self.desk
            .show(format!("result:{}", held.run_id), &sheet.digest);
        Ok(sheet)
    }

    /// Send the commits that were shown: one press, one request.
    pub async fn send_result(&self, task: &TaskId, shown: &str) -> Result<Sent, String> {
        let held = self.runner.holding(task)?;
        let _sending = self.desk.press(&format!("result:{}", held.run_id), shown)?;
        let window = Kept {
            store: self.store.clone(),
            board: self.board.clone(),
            git: self.git.clone(),
        };
        // What the run did comes before its end, after which SCF takes no event of it.
        if !flush(&window, &held).await {
            return Err(
                "SCF has not taken this run's last events yet, and takes none after the result. \
                 Nothing was sent. Try again in a moment."
                    .into(),
            );
        }
        let now = self.compose(&held)?;
        if let Some(why) = now.blocked {
            return Err(format!("{why} Nothing was sent."));
        }
        let (true, Some(head)) = (now.digest == shown, now.head) else {
            return Err(
                "The work changed after it was shown. Nothing was sent. Open it again.".into(),
            );
        };
        let bundle = self.bundle(&held, &head)?;
        let mut body = now.body;
        body["bundle"] = {
            use base64::Engine as _;
            base64::engine::general_purpose::STANDARD
                .encode(bundle)
                .into()
        };
        self.finish(&held, body, LeaseState::Sent).await
    }

    fn bundle(&self, held: &Held, head: &str) -> Result<Vec<u8>, String> {
        use std::os::unix::fs::DirBuilderExt as _;
        let scratch = std::env::temp_dir().join(format!("tervin-scf-{}", uuid::Uuid::new_v4()));
        let made = std::fs::DirBuilder::new().mode(0o700).create(&scratch);
        made.map_err(|e| format!("Nothing was sent. {e}"))?;
        let root = Path::new(&held.project);
        let bundle = self.git.bundle(
            root,
            &scratch,
            &held.base_commit,
            head,
            &held.branch,
            BUNDLE,
        );
        let _ = std::fs::remove_dir_all(&scratch);
        bundle.map_err(|e| format!("Nothing was sent. {e}"))
    }

    /// End the run in SCF with nothing sent: SCF has no other way to take a leased run back.
    pub async fn give_back(&self, task: &TaskId, shown: &str) -> Result<Sent, String> {
        let held = self.runner.holding(task)?;
        let _sending = self.desk.press(&format!("result:{}", held.run_id), shown)?;
        if held.live.lock().unseen {
            return Err(format!("{STILL_UNSEEN} Nothing was sent."));
        }
        let summary = "Given back from Tervin by the person who leased it. No work was sent.";
        let body = json!({"status": "failed", "summary": summary});
        self.finish(&held, body, LeaseState::GivenBack).await
    }

    /// The one request that ends a leased run, and what its answer leaves of the lease.
    async fn finish(&self, held: &Held, body: Value, to: LeaseState) -> Result<Sent, String> {
        if let Some(why) = held.moved(self.store) {
            self.runner.lose(self.store, held, &why);
            return Err(format!("Lease lost. {why} Nothing was sent."));
        }
        // A batch still out is answered first, or it would be counted as not sent.
        let _quiet = held.flushing.lock().await;
        let mut token = None;
        // Written first, so a window closed mid-request does not say afterwards that it was lost.
        let words = "On its way to SCF.";
        held.say(self.store, LeaseState::Sending, words, |live| {
            if live.closed {
                return false;
            }
            live.sending = true;
            token.clone_from(&live.token);
            true
        });
        let token = token.ok_or("The lease ended while this was prepared. Nothing was sent.")?;
        let in_flight = InFlight(held);
        let what = if to == LeaseState::Sent {
            "send the result of"
        } else {
            "give back"
        };
        let answer = act(
            self.store,
            None,
            Act {
                feature: Feature::ScfRunner,
                intent: format!(
                    "{what} SCF run {} at {}",
                    held.run_id,
                    host_of(&held.server)
                ),
                method: reqwest::Method::POST,
                base: &held.server,
                path: held.path("result"),
                token: &token,
                body,
                secrets: &[&token],
                // SCF answers 204; a page from something in front of it is not that.
                ours: &|status, _| status == 204,
            },
        )
        .await;
        let sent = match answer {
            Ok(Ok(_)) if to == LeaseState::Sent => {
                let words = "Sent to SCF. SCF checks and delivers it; ask SCF what became of it.";
                self.runner.end(self.store, held, to, words);
                Sent::new(SentState::Recorded, words)
            }
            Ok(Ok(_)) => {
                let words = format!("Given back. SCF ends the run as failed. {IN_WORKTREE}");
                self.runner.end(self.store, held, to, &words);
                Sent::new(SentState::Recorded, words)
            }
            Ok(Err(sent)) if matches!(sent.refused, Some(401 | 409)) => {
                self.runner.lose(self.store, held, &sent.words);
                sent
            }
            Ok(Err(sent)) if sent.state == SentState::Unseen => {
                held.say(self.store, LeaseState::Sending, &sent.words, |live| {
                    live.unseen = true;
                    true
                });
                sent
            }
            Ok(Err(sent)) => {
                held.say(self.store, LeaseState::Held, &sent.words, |_| true);
                sent
            }
            Err(why) => {
                held.say(self.store, LeaseState::Held, &why, |_| true);
                Sent::new(SentState::NotSent, why)
            }
        };
        drop(in_flight);
        // Learnt while the result was out, and its answer did not end the lease itself.
        let over = held.live.lock().over.take();
        if let Some(why) = over {
            self.runner.lose(self.store, held, &why);
        }
        Ok(sent)
    }

    /// Ask SCF what it says of the run now, and keep its words on the card.
    pub async fn ask(&self, task: &TaskId) -> Result<Sent, String> {
        let lease = lease_of(self.store, task).ok_or("This Task is not an SCF run's.")?;
        // The Task's own project, which need not be the one in front.
        let row = self.board.task(task).map_err(|e| e.to_string())?;
        let root = row.as_ref().map(|row| Path::new(&row.project_root));
        let may = MayAsk::about(self.store, root, SCF);
        may.now()?;
        let (url, name) = connection(self.store)?;
        if url != lease.server {
            return Err(format!(
                "Run {} is on {}, and Settings now names {}.",
                lease.run_id,
                host_of(&lease.server),
                host_of(&url)
            ));
        }
        let secret = token(&name, self.env, self.login)?;
        may.now()?;
        let started_at = tervin_core::now();
        let path = format!("/agent/runs/{}", lease.run_id);
        // SCF is not expected to repeat the lease's token, and it is kept out of the words if it does.
        let held = self.runner.holding(task).ok().and_then(|held| held.token());
        let secrets = [Some(secret.as_str()), held.as_deref()];
        let secrets: Vec<&str> = secrets.into_iter().flatten().collect();
        let read = get(Feature::ScfRunner, &url, &path, &secret, &secrets).await;
        let read = read.and_then(|said| {
            let ours = said["run_id"].as_str();
            if ours.is_some_and(|id| id.eq_ignore_ascii_case(&lease.run_id)) {
                Ok(said)
            } else {
                let why = "SCF did not answer with this run.".to_string();
                Err((Outcome::Failed, why))
            }
        });
        let outcome = read
            .as_ref()
            .map_or_else(|(outcome, _)| *outcome, |_| Outcome::Ok);
        let intent = format!("read SCF run {} at {}", lease.run_id, host_of(&url));
        record(self.store, &ledger_row(intent, started_at, outcome, None));
        let said = read.map_err(|(_, why)| why)?;
        let status = said["status"].as_str().unwrap_or("nothing of its state");
        let mut words = format!("At {} SCF said: {status}.", clock());
        for name in ["summary", "stop_detail"] {
            if let Some(more) = said[name].as_str().filter(|more| !more.trim().is_empty()) {
                let more: String = tamed(more).chars().take(2000).collect();
                words.push_str(&format!(" {more}"));
            }
        }
        // A held lease's own line says what the lease does, which this read does not know.
        if !matches!(lease.state, LeaseState::Held | LeaseState::Sending) {
            keep(self.store, task, lease.state, &words);
        }
        Ok(Sent::new(SentState::Recorded, words))
    }
}

// ------------------------------------------------------------------ IPC

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::state::AppState;
use tauri::{Emitter, State};

/// Run one press on the open project, off the window's thread.
async fn pressed<T: Send + 'static>(
    state: State<'_, Arc<AppState>>,
    work: impl FnOnce(&Host<'_>, &tokio::runtime::Handle) -> Result<T, String> + Send + 'static,
) -> CommandResult<T> {
    let state = state.inner().clone();
    blocking(move || {
        let root = state.project_root();
        let host = Host {
            store: &state.store,
            board: &state.work,
            git: &state.git,
            root: &root,
            desk: crate::scf::desk(),
            runner: runner(),
            env: &|name| std::env::var(name).ok(),
            login: &tervin_core::binaries::login_env_var,
        };
        work(&host, &tokio::runtime::Handle::current()).map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_runner_state(state: State<'_, Arc<AppState>>) -> CommandResult<RunnerState> {
    pressed(state, |host, _| host.state()).await
}

/// One person's press. The window is the only caller of every command here: no `tervin ctl` verb,
/// MCP tool, rule, trigger or routine reaches one.
#[tauri::command]
pub async fn scf_runner_register(
    state: State<'_, Arc<AppState>>,
    shown: String,
) -> CommandResult<Sent> {
    pressed(state, move |host, on| on.block_on(host.register(&shown))).await
}

#[tauri::command]
pub async fn scf_runner_list(state: State<'_, Arc<AppState>>) -> CommandResult<RunnerList> {
    pressed(state, |host, on| on.block_on(host.runners())).await
}

#[tauri::command]
pub async fn scf_runner_remove(
    state: State<'_, Arc<AppState>>,
    runner_id: String,
    shown: String,
) -> CommandResult<Sent> {
    pressed(state, move |host, on| {
        on.block_on(host.remove_runner(&runner_id, &shown))
    })
    .await
}

#[tauri::command]
pub async fn scf_lease_look(
    state: State<'_, Arc<AppState>>,
    run_id: String,
) -> CommandResult<LeaseSheet> {
    pressed(state, move |host, on| on.block_on(host.look(&run_id))).await
}

#[tauri::command]
pub async fn scf_lease_take(
    state: State<'_, Arc<AppState>>,
    run_id: String,
    shown: String,
) -> CommandResult<Taken> {
    pressed(state, move |host, on| {
        on.block_on(host.lease(&run_id, &shown))
    })
    .await
}

#[tauri::command]
pub async fn scf_result_sheet(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> CommandResult<ResultSheet> {
    let task = TaskId::from_external(task_id);
    pressed(state, move |host, _| host.result_sheet(&task)).await
}

#[tauri::command]
pub async fn scf_result_send(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    shown: String,
) -> CommandResult<Sent> {
    let task = TaskId::from_external(task_id);
    pressed(state, move |host, on| {
        on.block_on(host.send_result(&task, &shown))
    })
    .await
}

#[tauri::command]
pub async fn scf_lease_give_back(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    shown: String,
) -> CommandResult<Sent> {
    let task = TaskId::from_external(task_id);
    pressed(state, move |host, on| {
        on.block_on(host.give_back(&task, &shown))
    })
    .await
}

#[tauri::command]
pub async fn scf_lease_ask(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> CommandResult<Sent> {
    let task = TaskId::from_external(task_id);
    pressed(state, move |host, on| on.block_on(host.ask(&task))).await
}
