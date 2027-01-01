//! Swarm Code Factory, connected (spec 042): its board, specs, approvals and one run read
//! through the person's own `scf-cli` (or `forge-cli`), and one run's event stream followed
//! into a read-only Thread; and, on a person's press, one of SCF's approvals answered, or a
//! run started in SCF from the text of one Task.
//!
//! **Everything here is SCF's, drawn as SCF's.** A row read is never a Task, an event followed
//! is never one of Tervin's gates, and an answer given here is recorded and enforced by SCF.
//! SCF's `enforceable: true` means *SCF's* gate decided; Tervin's word means a Rules denial
//! stops it, so SCF's flag is kept in the raw payload and every event Tervin stores is worded
//! "gated by SCF" or "observed by SCF", never as Tervin's decision.
//!
//! **The token is a variable's name.** Tervin stores the server URL and that name (two `kv`
//! keys) and reads the value at use: for one spawn, handed to the child as that one variable,
//! or for one follow, as a bearer header. It is in no argument, row, Ledger entry, IPC payload,
//! log or error text; every text a child or a server sent back has it taken out before it is
//! shown.
//!
//! **The deciding token is held, and never named.** SCF gives no token both powers, and a
//! variable is what every pane and every agent inherits: an agent that could read this one could
//! approve its own gate. So it is pasted, kept in [`Desk`] in this process's memory for the one
//! server it was pasted for, and gone when Tervin closes.
//!
//! **Nothing runs until a person presses.** Each read, each follow and each answer is one Ledger
//! Run, `Actor::Human` and `ungated`: the press is the consent.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use agent_runtime::listed;
use block_engine::run::{Actor, Gate, Outcome, Run};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tervin_connect::Variable;
use tervin_core::binaries::{Located, LoginVar};
use tervin_core::events::{DecisionAuthority, EventPayload, RawRef};
use tervin_core::requests::{asked, Feature, To};
use tervin_core::thread::{AgentIdentity, Thread};
use tervin_core::{RunId, TaskId, TervinEvent, ThreadId, ThreadState, Tier};
use tervin_work::{Criterion, Task};
use tokio::io::AsyncReadExt;
use tokio::sync::Notify;

use crate::project_extras::services::{MayAsk, SCF};

/// The one envelope id Tervin reads. SCF has not renamed it (`cli_remote.py`'s `SCHEMA`); a
/// new id is added beside this one with its fixture when SCF ships it, never guessed.
pub const SCHEMA: &str = "forge.cli/v1";

/// The most of one envelope read. SCF's board defaults to 100 rows; at a guessed 4 KiB a row
/// that is 400 KiB, and this is ten times it.
pub const READ_LIMIT: usize = 4 * 1024 * 1024;

/// The four reads, in SCF's own words.
pub const COMMANDS: [&str; 4] = ["board", "specs", "approvals", "runs"];

/// The two names SCF's command answers to, the renamed one first.
pub const CLI_NAMES: [&str; 2] = ["scf-cli", "forge-cli"];

/// `scf-cli runs` takes one id and SCF's command line has no list form.
pub const NO_RUN_LIST: &str = "forge-cli has no command that lists runs. Give a run's id.";

/// The one `kv` key the connection is kept under, URL and variable name together, so a read
/// never pairs one server with another's variable. Nothing about the token's value is kept.
pub const CONNECTION_KEY: &str = "scf.connection";

/// Every `kv` key this module writes starts here; `settings_set` refuses them.
pub const KEY_PREFIX: &str = "scf.";

/// A follow running now, by Thread id, holding its Ledger intent until its row is written.
const FOLLOWING_PREFIX: &str = "scf.following.";

/// An acting request on its way, holding its Ledger intent until its row is written.
const SENDING_PREFIX: &str = "scf.sending.";

/// What SCF was last asked to run for a Task, by the Task's id ([`Link`]).
const LINK_PREFIX: &str = "scf.run.";

/// How long one read or one request may take before Tervin stops waiting.
const READ_BOUND: Duration = Duration::from_secs(30);

/// The runtime id a followed run's Thread is filed under.
pub const RUNTIME_ID: &str = "scf";

/// The sentence every control a SCF Thread does not have is replaced by.
pub const STEER_IN_SCF: &str = "This run is SCF's. Steer it in SCF.";

// ------------------------------------------------------------------ the envelope

/// What one read answered, as drawn. `rows` are SCF's objects whole: a field Tervin has no
/// column for is kept, and the window offers it as raw JSON.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Envelope {
    pub kind: String,
    pub observed_by: String,
    pub recorded_at: String,
    pub rows: Vec<Value>,
}

/// Read one `forge.cli/v1` envelope. Anything else is refused with what it was.
pub fn read_envelope(bytes: &[u8]) -> Result<Envelope, String> {
    if bytes.len() > READ_LIMIT {
        return Err(too_large());
    }
    let value: Value = serde_json::from_slice(bytes).map_err(|_| {
        "forge-cli printed something that is not JSON, so nothing was drawn.".to_string()
    })?;
    let schema = value.get("schema").and_then(Value::as_str);
    if schema != Some(SCHEMA) {
        let said = schema.map_or_else(|| "no schema at all".to_string(), str::to_string);
        return Err(format!(
            "forge-cli answered in a format Tervin does not read: {said}"
        ));
    }
    let field = |name: &str| {
        value
            .get(name)
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| format!("forge-cli's answer has no {name}, so nothing was drawn."))
    };
    let rows = match value.get("data") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(rows)) => rows.clone(),
        Some(one) => vec![one.clone()],
    };
    Ok(Envelope {
        kind: field("kind")?,
        observed_by: field("observed_by")?,
        recorded_at: field("recorded_at")?,
        rows,
    })
}

fn too_large() -> String {
    format!(
        "forge-cli printed more than {} MiB. Tervin stopped reading there and drew no rows.",
        READ_LIMIT / (1024 * 1024)
    )
}

// ------------------------------------------------------------------ the event stream

/// One server-sent message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Message {
    pub id: Option<String>,
    pub event: String,
    pub data: String,
}

/// `text/event-stream`, line by line, across reads. A comment (`: keepalive`) is not an event.
#[derive(Debug, Default)]
pub struct SseReader {
    pending: Vec<u8>,
    id: Option<String>,
    event: Option<String>,
    data: Vec<String>,
    /// The frame being read went past the bound: its lines are dropped up to its end.
    skipping: bool,
    /// What was dropped and not said yet. Said by the first feed that completes no message,
    /// so the messages completed beside it are never lost to the error.
    dropped: Option<String>,
}

impl SseReader {
    /// The messages `bytes` completed. A line longer than the read bound is refused.
    pub fn feed(&mut self, bytes: &[u8]) -> Result<Vec<Message>, String> {
        self.pending.extend_from_slice(bytes);
        let mut out = Vec::new();
        while let Some(end) = self.pending.iter().position(|&b| b == b'\n') {
            let mut line: Vec<u8> = self.pending.drain(..=end).collect();
            line.pop();
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            let line = String::from_utf8_lossy(&line).into_owned();
            if line.is_empty() {
                if std::mem::take(&mut self.skipping) {
                    self.event = None;
                } else if !self.data.is_empty() || self.event.is_some() {
                    out.push(Message {
                        id: self.id.take(),
                        event: self.event.take().unwrap_or_else(|| "message".into()),
                        data: std::mem::take(&mut self.data).join("\n"),
                    });
                }
                self.id = None;
                continue;
            }
            if line.starts_with(':') || self.skipping {
                continue;
            }
            let (field, value) = line.split_once(':').unwrap_or((line.as_str(), ""));
            let value = value.strip_prefix(' ').unwrap_or(value).to_string();
            match field {
                "id" => self.id = Some(value),
                "event" => self.event = Some(value),
                "data" => {
                    self.data.push(value);
                    if self.data.iter().map(String::len).sum::<usize>() > READ_LIMIT {
                        self.data.clear();
                        self.skipping = true;
                        self.dropped =
                            Some("SCF sent an event larger than 4 MiB; Tervin dropped it.".into());
                    }
                }
                _ => {}
            }
        }
        if self.pending.len() > READ_LIMIT {
            self.pending.clear();
            self.dropped = Some("SCF sent a line longer than 4 MiB; Tervin dropped it.".into());
        }
        match self.dropped.take() {
            Some(why) if out.is_empty() => Err(why),
            later => {
                self.dropped = later;
                Ok(out)
            }
        }
    }
}

/// Where one `seq` stands against the last one drawn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Step {
    /// The next one, or the first.
    Next,
    /// Drawn already, as a replay after a reconnect sends it again.
    Seen,
    /// SCF sent nothing numbered `from..=to` before this one.
    Gap { from: u64, to: u64 },
}

/// The last `seq` drawn, which is also the `Last-Event-ID` a reconnect sends.
#[derive(Debug, Default, Clone, Copy)]
pub struct Seq {
    pub last: u64,
}

impl Seq {
    pub fn take(&mut self, seq: u64) -> Step {
        if seq <= self.last {
            return Step::Seen;
        }
        let step = if self.last > 0 && seq > self.last + 1 {
            Step::Gap {
                from: self.last + 1,
                to: seq - 1,
            }
        } else {
            Step::Next
        };
        self.last = seq;
        step
    }
}

/// The sentence a gap is drawn as. Said, never filled.
pub fn gap_words(from: u64, to: u64) -> String {
    if from == to {
        format!("SCF sent no event {from}. This Thread may be incomplete.")
    } else {
        format!("SCF sent no events {from} to {to}. This Thread may be incomplete.")
    }
}

/// SCF's `enforcement`, in words that never read as Tervin's gate.
pub fn by_scf(enforcement: &str) -> &'static str {
    match enforcement {
        "gated" => "gated by SCF",
        "observed" => "observed by SCF",
        _ => "from SCF",
    }
}

/// The identity every event of a followed run is filed under.
pub fn identity() -> AgentIdentity {
    AgentIdentity::new(RUNTIME_ID, "SCF", Tier::Structured)
}

/// One followed message as a Tervin event, with its `seq` and whether it ends the run.
///
/// The type keeps SCF's name where Tervin's payload of that name can be filled from SCF's
/// envelope without inventing a field: a message, a grant, a denial, the two ends. Every other
/// type, including one outside SCF's thirteen and data that is not JSON, is
/// `runtime.unclassified` with SCF's type as its source and the whole message as raw. A
/// `permission.requested` is among those on purpose: Tervin's payload of that name is a
/// request Tervin can answer, and this one is answered in SCF.
pub struct Followed {
    pub seq: Option<u64>,
    pub event: TervinEvent,
    pub raw: String,
    pub ends: Option<ThreadState>,
}

pub fn to_event(message: &Message, thread: &ThreadId) -> Followed {
    let parsed: Option<serde_json::Map<String, Value>> = serde_json::from_str(&message.data)
        .ok()
        .and_then(|v: Value| v.as_object().cloned());
    let seq = message
        .id
        .as_deref()
        .and_then(|id| id.trim().parse::<u64>().ok())
        .or_else(|| parsed.as_ref()?.get("seq")?.as_u64());
    let kind = parsed
        .as_ref()
        .and_then(|p| p.get("type")?.as_str().map(str::to_string))
        .unwrap_or_else(|| message.event.clone());
    let enforcement = parsed
        .as_ref()
        .and_then(|p| p.get("enforcement")?.as_str())
        .unwrap_or("");
    let said = parsed
        .as_ref()
        .and_then(|p| p.get("summary")?.as_str())
        .unwrap_or("")
        .to_string();
    let words = if said.is_empty() {
        format!("{}: {kind}", by_scf(enforcement))
    } else {
        format!("{}: {said}", by_scf(enforcement))
    };
    let (payload, ends) = match (parsed.is_some(), kind.as_str()) {
        (true, "agent.message") => (
            EventPayload::AgentMessage {
                text: said.clone(),
                is_reasoning: false,
                parent_tool_use_id: None,
            },
            None,
        ),
        (true, "permission.granted") => (
            EventPayload::PermissionGranted {
                request_id: None,
                action: said.clone(),
                authority: DecisionAuthority::ProviderNative,
                scope: "SCF".into(),
            },
            None,
        ),
        (true, "permission.denied") => (
            EventPayload::PermissionDenied {
                request_id: None,
                action: said.clone(),
                authority: DecisionAuthority::ProviderNative,
                role: None,
                reason: Some("gated by SCF".into()),
            },
            None,
        ),
        (true, "thread.completed") => (
            EventPayload::ThreadCompleted {
                result: Some(said.clone()),
                duration_ms: None,
                cost: None,
            },
            Some(ThreadState::Completed),
        ),
        (true, "thread.failed") => (
            EventPayload::ThreadFailed {
                reason: said.clone(),
                recoverable: None,
            },
            Some(ThreadState::Failed),
        ),
        _ => (
            EventPayload::RuntimeUnclassified {
                source_type: kind.clone(),
            },
            None,
        ),
    };
    let raw = serde_json::json!({
        "id": message.id,
        "event": message.event,
        "data": message.data,
    })
    .to_string();
    let mut event = TervinEvent::new(identity(), words, payload).with_thread(thread.clone());
    event.raw = Some(RawRef {
        kind: "scf/run-event".into(),
        pointer: format!("scf:{}", event.id.as_str()),
        byte_len: raw.len(),
        redacted: false,
    });
    Followed {
        seq,
        event,
        raw,
        ends,
    }
}

/// A Thread event Tervin writes about the stream itself: a gap, a loss, a silence.
fn said_by_tervin(thread: &ThreadId, words: String, payload: EventPayload) -> TervinEvent {
    TervinEvent::new(identity(), words, payload).with_thread(thread.clone())
}

/// A line Tervin writes about the stream, kept with its source and drawn as written.
fn unclassified(source: &str) -> EventPayload {
    EventPayload::RuntimeUnclassified {
        source_type: source.into(),
    }
}

/// Move the Thread to `state`, as a stored row and as the state event a reader derives it from.
fn set_state(
    store: &block_engine::Store,
    thread: &mut Thread,
    state: ThreadState,
    draw: &(dyn Fn(Drawn) + Send + Sync),
) {
    thread.state = state;
    thread.updated_at = tervin_core::now();
    let _ = store.upsert_thread(thread);
    let event = said_by_tervin(
        &thread.id,
        state.label().to_string(),
        EventPayload::ThreadState { state },
    );
    let _ = store.append_event(&event, None);
    draw(Drawn::Thread(Box::new(thread.clone())));
    draw(Drawn::Event(Box::new(event)));
}

/// The capability set a followed run declares: it reads, and it takes nothing.
pub fn capabilities() -> tervin_core::Capabilities {
    use tervin_core::CapabilityLevel as L;
    let mut caps = tervin_core::Capabilities::generic_terminal();
    caps.tier = Tier::Structured;
    caps.tool_events = L::partial(
        "Read from SCF's run stream, and never observed against a real SCF server by this build: \
         the tests ran against a recorded stream on this machine.",
    );
    caps.native_permission_bridge = L::unsupported(
        "SCF's gates decide this run's approvals, drawn as gated by SCF. Answer one in SCF, or from \
         Board, SCF, Approvals.",
    );
    caps.multi_turn = L::unsupported(STEER_IN_SCF);
    caps.steer = L::unsupported(STEER_IN_SCF);
    caps.interrupt =
        L::unsupported("This run is SCF's. Stop it in SCF; Tervin can only stop following it.");
    caps.concurrent_turns = L::unsupported(STEER_IN_SCF);
    caps.channel_relay = L::unsupported(
        "Nothing this run asks can be answered in its Thread. Answer it in SCF, or from \
                         Board, SCF, Approvals.",
    );
    caps.plan_mode = L::unsupported(STEER_IN_SCF);
    caps.resume = L::unsupported("Follow the run again from Board, SCF; SCF replays what it kept.");
    caps.hold = L::unsupported(
        "This run is SCF's and goes on without Tervin. Follow it again from Board, SCF.",
    );
    caps.fork =
        L::unsupported("This run is SCF's, and Tervin does not copy it. Start another run in SCF.");
    caps.compact = L::unsupported("This run is SCF's, and SCF takes no request to shorten it.");
    caps.file_edits = L::unsupported("SCF's run edits SCF's checkout, not this machine's.");
    caps.remote_execution = L::partial("The run is on the SCF server named in Settings.");
    caps.cost_reporting =
        L::unsupported("SCF's cost events are kept as SCF sent them and not counted here.");
    caps.model_selection = L::unsupported(STEER_IN_SCF);
    caps.image_input = L::unsupported(STEER_IN_SCF);
    caps.skills = L::unsupported("SCF's run loads what SCF gives it. Tervin claims none.");
    caps
}

// ------------------------------------------------------------------ the connection

/// The connection as stored: a URL and a variable's name, nothing else.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct Settings {
    pub url: Option<String>,
    pub token_env: Option<String>,
}

pub fn settings(store: &block_engine::Store) -> Result<Settings, String> {
    let Some(text) = store.kv_get(CONNECTION_KEY).map_err(|e| e.to_string())? else {
        return Ok(Settings::default());
    };
    let saved: Settings = serde_json::from_str(&text).map_err(|_| {
        "The saved SCF connection cannot be read. Save it again in Settings, Integrations."
    })?;
    Ok(Settings {
        url: saved.url.filter(|v| !v.is_empty()),
        token_env: saved.token_env.filter(|v| !v.is_empty()),
    })
}

/// The saved connection, checked again at use: whatever wrote it, a read or a follow reaches
/// only an HTTPS server, or HTTP on loopback, with a variable's name.
pub(crate) fn connection(store: &block_engine::Store) -> Result<(String, String), String> {
    let saved = settings(store)?;
    let url = saved
        .url
        .ok_or("No SCF server is set. Name one in Settings, Integrations.")?;
    checked_url(&url)?;
    let name = saved.token_env.unwrap_or_else(|| "SCF_TOKEN".into());
    checked_name(&name)?;
    Ok((url, name))
}

fn checked_name(token_env: &str) -> Result<(), String> {
    // The input is never repeated back: what failed here may be the token itself.
    if !tervin_connect::is_variable_name(token_env) {
        return Err(
            "That is not a variable's name. Name the variable that holds the token, such as SCF_TOKEN."
                .into(),
        );
    }
    // A name is upper case by habit; a long mixed-case word is a token pasted in the wrong row.
    if token_env.len() >= 20 && token_env.chars().any(|c| c.is_ascii_lowercase()) {
        return Err(
            "That looks like a token, not a variable's name. Put the token in a variable in your shell's profile and name the variable here."
                .into(),
        );
    }
    Ok(())
}

/// Keep `url` and `token_env`. An empty URL forgets the connection.
pub fn save_settings(
    store: &block_engine::Store,
    url: &str,
    token_env: &str,
) -> Result<Settings, String> {
    let url = url.trim().trim_end_matches('/');
    let token_env = token_env.trim();
    if !url.is_empty() {
        checked_url(url)?;
    }
    checked_name(token_env)?;
    let pair = Settings {
        url: Some(url.to_string()),
        token_env: Some(token_env.to_string()),
    };
    let text = serde_json::to_string(&pair).map_err(|e| e.to_string())?;
    store
        .kv_set(CONNECTION_KEY, &text)
        .map_err(|e| e.to_string())?;
    settings(store)
}

/// HTTPS, or HTTP on loopback: the token goes in a header, and plain HTTP off this machine
/// would carry it readable.
fn checked_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| format!("{url} is not a URL"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(
            "Put no name or password in the URL: SCF's token is read from the variable.".into(),
        );
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("The SCF server's URL is its base address, with no query.".into());
    }
    let loopback = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match parsed.scheme() {
        "https" => Ok(parsed),
        "http" if loopback => Ok(parsed),
        "http" => {
            Err("Tervin sends the token to SCF over HTTPS, or HTTP on this machine only.".into())
        }
        other => Err(format!("{other} is not a scheme Tervin reaches SCF over.")),
    }
}

pub(crate) fn host_of(url: &str) -> String {
    reqwest::Url::parse(url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| u.port().map_or(h.to_string(), |p| format!("{h}:{p}")))
        })
        .unwrap_or_else(|| url.to_string())
}

/// The token's value, read for one use, or the sentence saying why there is none.
pub(crate) fn token(
    name: &str,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Result<String, String> {
    match tervin_connect::read_variable(name, env, login) {
        Variable::Set(value) => Ok(value),
        Variable::NotSet => Err(format!(
            "{name} is not set, in Tervin's environment or your login shell. Set it to your SCF token (scf-cli login --token-env {name} prints the line)."
        )),
        Variable::Empty => Err(format!("{name} is set to an empty value.")),
        Variable::Unusable(why) => Err(format!("{name} cannot be sent: {why}")),
        Variable::CouldNotCheck(why) => Err(format!(
            "Tervin could not check whether {name} is set: {why}"
        )),
    }
}

/// `text` with every copy of `secret`, and of the deciding token held now, taken out: for
/// anything shown that a child or a server wrote.
fn without(text: &str, secret: &str) -> String {
    let deciding = desk().0.lock().deciding.clone();
    let deciding = deciding.map(|(_, value)| value).unwrap_or_default();
    [secret, deciding.as_str()]
        .into_iter()
        .filter(|s| !s.is_empty())
        .fold(text.to_string(), |text, s| text.replace(s, "<token>"))
}

// ------------------------------------------------------------------ what this process holds

/// What acting on SCF keeps in memory and nowhere else: the deciding token with the one server
/// it was given for, and the digest of each thing now on the person's screen.
///
/// No `Debug` and no `Serialize`, so the value cannot be printed or sent by accident.
#[derive(Default)]
pub struct Desk(parking_lot::Mutex<OnDesk>);

#[derive(Default)]
struct OnDesk {
    deciding: Option<(String, String)>,
    shown: HashMap<String, String>,
    /// What is on its way to SCF now. Opening the same thing again does not make it sendable.
    sending: HashSet<String>,
}

/// One thing on its way to SCF, until this is dropped.
pub(crate) struct Sending<'a>(&'a Desk, String);

impl Drop for Sending<'_> {
    fn drop(&mut self) {
        self.0 .0.lock().sending.remove(&self.1);
    }
}

impl OnDesk {
    /// The token goes, and with it what was read under it.
    fn drop_deciding(&mut self) {
        self.deciding = None;
        self.shown.clear();
    }
}

/// Whether a deciding token is held, and for which server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Deciding {
    pub server: String,
    pub held: bool,
    /// Of the server, which a paste hands back.
    pub digest: String,
}

/// The app's own. A test makes one of its own.
pub fn desk() -> &'static Desk {
    static DESK: OnceLock<Desk> = OnceLock::new();
    DESK.get_or_init(Default::default)
}

impl Desk {
    /// Hold `pasted` as the deciding token for the server that was named beside the field, which
    /// `shown` is the digest of. Refused where another was saved since: a token goes to no server
    /// but the one it was pasted for.
    pub fn hold(
        &self,
        store: &block_engine::Store,
        pasted: &str,
        shown: &str,
    ) -> Result<(), String> {
        let (url, _) = connection(store)?;
        if crate::handoff_snapshots::sha256_hex(&url) != shown {
            return Err(format!(
                "Settings now names {}. What was pasted was not kept.",
                host_of(&url)
            ));
        }
        let value = tervin_core::binaries::usable_key(pasted.trim().as_bytes())
            .map_err(|why| format!("What was pasted was not kept: it {why}."))?;
        let mut desk = self.0.lock();
        desk.drop_deciding();
        desk.deciding = Some((url, value));
        Ok(())
    }

    /// What the window draws of it: never the token.
    pub fn held(&self, store: &block_engine::Store) -> Result<Deciding, String> {
        let (server, _) = connection(store)?;
        Ok(Deciding {
            held: self.deciding(&server).is_some(),
            digest: crate::handoff_snapshots::sha256_hex(&server),
            server,
        })
    }

    pub fn forget(&self) {
        self.0.lock().drop_deciding();
    }

    /// Whether a deciding token is held for the server saved now. One held for another is
    /// dropped here.
    pub fn holds(&self, store: &block_engine::Store) -> bool {
        match connection(store) {
            Ok((url, _)) => self.deciding(&url).is_some(),
            Err(_) => {
                self.forget();
                false
            }
        }
    }

    fn deciding(&self, url: &str) -> Option<String> {
        let mut desk = self.0.lock();
        if desk.deciding.as_ref().is_some_and(|(to, _)| to != url) {
            desk.drop_deciding();
        }
        desk.deciding.as_ref().map(|(_, value)| value.clone())
    }

    pub(crate) fn show(&self, what: String, digest: &str) {
        self.0.lock().shown.insert(what, digest.to_string());
    }

    /// Take what was shown for one press, so a second press of the same thing sends nothing, nor
    /// does one from a sheet opened again before the first was answered.
    pub(crate) fn press(&self, what: &str, digest: &str) -> Result<Sending<'_>, String> {
        let mut desk = self.0.lock();
        if desk.sending.contains(what) {
            return Err("This is still being sent. Nothing more was sent.".into());
        }
        if desk.shown.get(what).is_some_and(|shown| shown == digest) {
            desk.shown.remove(what);
            desk.sending.insert(what.to_string());
            return Ok(Sending(self, what.to_string()));
        }
        Err(
            "This was already sent, or is not what Tervin last showed. Nothing was sent. Open it \
             again to read it as it is."
                .into(),
        )
    }
}

/// [`save_settings`], and the deciding token dropped unless the server is still the one it was
/// given for.
pub fn save_connection(
    store: &block_engine::Store,
    desk: &Desk,
    url: &str,
    token_env: &str,
) -> Result<Settings, String> {
    let saved = save_settings(store, url, token_env)?;
    desk.holds(store);
    Ok(saved)
}

/// [`without`] for a whole answer: every string and every key, after it is parsed, so an
/// escaped copy is found too.
pub(crate) fn cleaned(value: Value, secrets: &[&str]) -> Value {
    let clean = |text: String| secrets.iter().fold(text, |text, s| without(&text, s));
    match value {
        Value::String(text) => Value::String(clean(text)),
        Value::Array(rows) => rows.into_iter().map(|v| cleaned(v, secrets)).collect(),
        Value::Object(fields) => fields
            .into_iter()
            .map(|(k, v)| (clean(k), cleaned(v, secrets)))
            .collect(),
        other => other,
    }
}

/// [`without`] for text that may be JSON, where a copy can be written with an escape. Left as
/// it came where there is none.
fn without_escaped(text: &str, secret: &str) -> String {
    let text = without(text, secret);
    let Ok(parsed) = serde_json::from_str::<Value>(&text) else {
        return text;
    };
    let clean = cleaned(parsed.clone(), &[secret]);
    if clean == parsed {
        text
    } else {
        clean.to_string()
    }
}

// ------------------------------------------------------------------ one request

/// The one client every request to SCF goes through: no redirect, so a token goes to no other
/// address, and no proxy.
fn client() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
}

/// What became of one request. The three are kept apart because a person acts on each
/// differently: only the first is SCF's word.
#[derive(Debug, Clone, PartialEq)]
pub enum Answer {
    /// SCF answered, with the tokens taken out of what it said.
    Said { status: u16, body: Value },
    /// No connection was made, so SCF has nothing.
    NotSent(String),
    /// The request may have arrived, and no whole answer came back.
    Unseen(String),
}

/// One request to `{base}{path}` with `token` as the bearer and `body` as JSON, answered within
/// [`READ_BOUND`] and [`READ_LIMIT`]. It is sent once: nothing here or in the client repeats it.
/// `secrets` are taken out of everything SCF said.
pub async fn request(
    feature: Feature,
    method: reqwest::Method,
    base: &str,
    path: &str,
    token: &str,
    body: Option<&Value>,
    secrets: &[&str],
) -> Answer {
    let host = host_of(base);
    if let Err(why) = checked_url(base) {
        return Answer::NotSent(why);
    }
    let body = body.map(Value::to_string);
    // A second for each 100 KB, so a runner's result is not cut off on a slow line (#328).
    let extra = body.as_ref().map_or(0, |body| body.len() as u64 / 100_000);
    let bound = READ_BOUND + Duration::from_secs(extra);
    let Ok(mut auth) = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}")) else {
        return Answer::NotSent("the token cannot be sent as a header".into());
    };
    auth.set_sensitive(true);
    // The client's own default repeats a request a server says it did not process; a decision
    // is a person's press, so even that is theirs to repeat.
    let client = match client()
        .retry(reqwest::retry::never())
        .connect_timeout(READ_BOUND / 3)
        .timeout(bound)
        .build()
    {
        Ok(client) => client,
        Err(e) => return Answer::NotSent(e.to_string()),
    };
    let mut request = client
        .request(method, format!("{base}{path}"))
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::AUTHORIZATION, auth);
    if let Some(body) = body {
        request = request
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body);
    }
    let mut response = match listed::send(feature, request).await {
        Ok(response) => response,
        Err(e) if e.is_connect() || e.is_builder() => {
            return Answer::NotSent(format!("Tervin could not connect to {host}."))
        }
        Err(e) if e.is_timeout() => {
            return Answer::Unseen(format!(
                "{host} gave no answer in {} seconds.",
                bound.as_secs()
            ))
        }
        Err(_) => return Answer::Unseen(format!("The connection to {host} ended with no answer.")),
    };
    let status = response.status();
    let mut bytes = Vec::new();
    let cut = loop {
        match listed::chunk(&mut response).await {
            Ok(Some(chunk)) => bytes.extend_from_slice(&chunk),
            Ok(None) => break None,
            Err(_) => break Some(format!("{host}'s answer was cut off.")),
        }
        if bytes.len() > READ_LIMIT {
            break Some(format!(
                "{host} answered with more than {} MiB, and Tervin stopped reading.",
                READ_LIMIT / (1024 * 1024)
            ));
        }
    };
    let status_code = status.as_u16();
    if let Some(why) = cut {
        return Answer::Unseen(format!("{why} It began HTTP {status_code}."));
    }
    let body = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).trim().to_string()));
    Answer::Said {
        status: status_code,
        body: cleaned(body, secrets),
    }
}

/// What SCF said with a status that is not a success, quoted: `detail` as FastAPI writes it, a
/// sentence, an object with a `message`, or one row for each field it refused.
pub fn said_no(status: u16, body: &Value) -> String {
    let detail = body.get("detail").unwrap_or(body);
    let said = match detail {
        Value::Null => String::new(),
        Value::String(text) => text.clone(),
        Value::Array(rows) => rows
            .iter()
            .map(|row| {
                let at = row.get("loc").map(Value::to_string).unwrap_or_default();
                let why = row.get("msg").and_then(Value::as_str);
                why.map_or_else(|| row.to_string(), |why| format!("{at} {why}"))
            })
            .collect::<Vec<_>>()
            .join("; "),
        other => match other.get("message").and_then(Value::as_str) {
            Some(message) => message.to_string(),
            None => other.to_string(),
        },
    };
    // A page of HTML from something in front of SCF is not a sentence anybody reads.
    let said: String = said.chars().take(2000).collect();
    if said.is_empty() {
        format!("SCF answered HTTP {status}.")
    } else {
        format!("SCF answered HTTP {status}: {said}")
    }
}

pub(crate) fn ledger_row(
    intent: String,
    started_at: tervin_core::Timestamp,
    outcome: Outcome,
    thread: Option<ThreadId>,
) -> Run {
    Run {
        id: RunId::new(),
        parent_id: None,
        actor: Actor::Human,
        intent,
        cwd: "/".into(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at,
        ended_at: tervin_core::now(),
        exit_code: None,
        outcome,
        gate: Gate::Ungated,
        thread_id: thread,
        block_id: None,
        cost_json: None,
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
}

/// SCF answers 404 for a run held at its gates as it does for one that is not there.
fn no_run(run_id: &str) -> String {
    format!(
        "SCF has no events of a run {run_id} for this token. A run held at SCF's gates has none \
         until they pass."
    )
}

pub(crate) fn record(store: &block_engine::Store, row: &Run) -> bool {
    store
        .append_run(row)
        .map_err(|e| tracing::warn!("a request to SCF could not be recorded in the ledger: {e}"))
        .is_ok()
}

// ------------------------------------------------------------------ one approval

/// The answers SCF takes, in its own words.
pub const ACTIONS: [&str; 4] = ["approve", "reject", "request_changes", "escalate"];

/// What SCF calls a gate's state (`GateStatus`).
const STATUSES: [&str; 5] = [
    "pending",
    "approved",
    "rejected",
    "changes_requested",
    "expired",
];

/// One SCF approval as it was read, whole, and what may be pressed on it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Approval {
    pub id: String,
    pub server: String,
    pub read_at: tervin_core::Timestamp,
    /// SCF's request, and SCF's context: what it says a person must be shown.
    pub approval: Value,
    pub context: Value,
    /// Why SCF would refuse this token's answer, in SCF's words.
    pub cannot_decide: Option<String>,
    /// SCF said neither that this token may answer nor that it may not, as an older one does not.
    pub decider_unsaid: bool,
    /// SCF's votes on it, whole. Not in the digest: they are not what is decided on, and a read
    /// of them that fails takes no answer away.
    pub votes: Vec<Value>,
    /// Why the votes could not be read, which is not the same as none.
    pub votes_unread: Option<String>,
    /// Whether a deciding token was held for the read.
    pub held: bool,
    /// The answers offered: SCF's `available_actions`, without Approve where SCF says the
    /// details are missing, and none where this token could give none.
    pub actions: Vec<String>,
    /// Of the server and everything SCF said, which a press hands back.
    pub digest: String,
}

/// SCF's ids are UUIDs; anything else is kept out of a path.
pub(crate) fn checked_id(id: &str) -> Result<&str, String> {
    let id = id.trim();
    match uuid::Uuid::try_parse(id) {
        Ok(_) if id.len() == 36 => Ok(id),
        _ => Err(format!("{id:?} is not an SCF id.")),
    }
}

/// Read one thing, or the sentence saying why it could not be.
pub(crate) async fn get(
    feature: Feature,
    base: &str,
    path: &str,
    token: &str,
    secrets: &[&str],
) -> Result<Value, (Outcome, String)> {
    match request(
        feature,
        reqwest::Method::GET,
        base,
        path,
        token,
        None,
        secrets,
    )
    .await
    {
        Answer::Said { status, body } if (200..300).contains(&status) => Ok(body),
        Answer::Said { status, body } => Err((Outcome::Failed, said_no(status, &body))),
        Answer::NotSent(why) | Answer::Unseen(why) => Err((Outcome::Unobserved, why)),
    }
}

async fn read_gate(
    may: &MayAsk,
    base: &str,
    id: &str,
    token: &str,
    held: bool,
    secrets: &[&str],
) -> Result<Approval, (Outcome, String)> {
    let word = |from: &Value, name: &str| from[name].as_str().map(str::to_string);
    let named = |from: &Value, name: &str| {
        from[name]
            .as_str()
            .is_some_and(|said| said.eq_ignore_ascii_case(id))
    };
    // Before each of the three, which can take thirty seconds to answer.
    let may = || may.now().map_err(|why| (Outcome::Interrupted, why));
    may()?;
    let approval = get(
        Feature::Scf,
        base,
        &format!("/approvals/{id}"),
        token,
        secrets,
    )
    .await?;
    may()?;
    let context = get(
        Feature::Scf,
        base,
        &format!("/approvals/{id}/context"),
        token,
        secrets,
    )
    .await?;
    if !named(&approval, "id") || !named(&context, "approval_id") {
        return Err((
            Outcome::Failed,
            "SCF did not answer with this approval, so nothing was drawn.".into(),
        ));
    }
    let pending = approval["status"] == "pending";
    // SCF says who may decide for the token that asks, and an older one only in its list.
    let said = if !(held && pending) {
        Some(Value::Null)
    } else if let Some(said) = approval.get("cannot_decide") {
        Some(said.clone())
    } else {
        let mut path = "/approvals?status=pending".to_string();
        for name in ["gate_type", "project_id"] {
            let plain = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
            if let Some(value) = word(&approval, name).filter(|v| v.chars().all(plain)) {
                path.push_str(&format!("&{name}={value}"));
            }
        }
        may()?;
        let list = get(Feature::Scf, base, &path, token, secrets).await?;
        let row = list
            .as_array()
            .and_then(|rows| rows.iter().find(|row| named(row, "id")));
        match row {
            Some(row) => row.get("cannot_decide").cloned(),
            // Not in the list is not a no: SCF said nothing of it.
            None => None,
        }
    };
    let (cannot_decide, decider_unsaid) = match said {
        Some(Value::String(why)) => (Some(why), false),
        Some(Value::Null) => (None, false),
        _ => (None, true),
    };
    let offered = context["available_actions"].as_array();
    let missing = !context["details_missing"].is_null();
    let actions = ACTIONS
        .iter()
        .filter(|_| held && pending && cannot_decide.is_none())
        .filter(|a| offered.is_some_and(|all| all.iter().any(|one| one == *a)))
        .filter(|a| !(missing && **a == "approve"))
        .map(|a| a.to_string())
        .collect();
    let all = serde_json::json!([base, id, approval, context, cannot_decide]);
    Ok(Approval {
        id: id.to_string(),
        server: base.to_string(),
        read_at: tervin_core::now(),
        digest: crate::handoff_snapshots::sha256_hex(&all.to_string()),
        approval,
        context,
        cannot_decide,
        decider_unsaid,
        votes: Vec::new(),
        votes_unread: None,
        held,
        actions,
    })
}

/// SCF's votes on one approval, or why they could not be read.
async fn read_votes(
    base: &str,
    id: &str,
    token: &str,
    secrets: &[&str],
) -> Result<Vec<Value>, String> {
    let path = format!("/approvals/{id}/decisions");
    let said = get(Feature::Scf, base, &path, token, secrets).await;
    let about = |vote: &Value| {
        let of = vote["approval_request_id"].as_str();
        of.is_some_and(|of| of.eq_ignore_ascii_case(id))
    };
    match said.map_err(|(_, why)| why)? {
        Value::Array(votes) if votes.iter().all(about) => Ok(votes),
        _ => Err("SCF did not answer with this approval's votes.".into()),
    }
}

/// Read one approval for a person to look at: with the deciding token where one is held, and
/// with the named variable's otherwise, which reads and offers no answer.
pub async fn approval(
    store: &block_engine::Store,
    may: &MayAsk,
    desk: &Desk,
    id: &str,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Result<Approval, String> {
    let id = checked_id(id)?;
    may.now()?;
    let (url, name) = connection(store)?;
    let deciding = desk.deciding(&url);
    let start = token(&name, &env, &login);
    let using = match (&deciding, &start) {
        (Some(value), _) | (None, Ok(value)) => value.clone(),
        (None, Err(why)) => return Err(why.clone()),
    };
    may.now()?;
    let secrets = [using.as_str(), start.as_deref().unwrap_or_default()];
    let started_at = tervin_core::now();
    let mut read = read_gate(may, &url, id, &using, deciding.is_some(), &secrets).await;
    if let Ok(read) = &mut read {
        let votes = match may.now() {
            Ok(()) => read_votes(&url, id, &using, &secrets).await,
            Err(why) => Err(why),
        };
        match votes {
            Ok(votes) => read.votes = votes,
            Err(why) => read.votes_unread = Some(why),
        }
    }
    let outcome = match &read {
        Ok(_) => Outcome::Ok,
        Err((outcome, _)) => *outcome,
    };
    let intent = format!("read SCF approval {id} at {}", host_of(&url));
    record(store, &ledger_row(intent, started_at, outcome, None));
    let read = read.map_err(|(_, why)| why)?;
    desk.show(format!("approval:{id}"), &read.digest);
    Ok(read)
}

/// What one press that sends came to, in the words the window draws.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Sent {
    pub state: SentState,
    pub words: String,
    /// SCF's status where it refused, for the caller that acts on which refusal it was.
    #[serde(skip)]
    pub refused: Option<u16>,
}

impl Sent {
    pub(crate) fn new(state: SentState, words: impl Into<String>) -> Self {
        Self {
            state,
            words: words.into(),
            refused: None,
        }
    }

    /// Say a refusal in plain words, before SCF's own.
    fn plainly(&mut self, plain: &str) {
        let scfs = self.words.trim_start_matches("Refused. ");
        self.words = format!("Refused. {plain} {scfs}");
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SentState {
    /// SCF took it.
    Recorded,
    /// SCF answered that it did not.
    Refused,
    /// It may have arrived and SCF's answer was not seen. Never drawn as either of the others.
    Unseen,
    NotSent,
}

/// One acting request, and where it goes.
pub(crate) struct Act<'a> {
    pub feature: Feature,
    /// The Ledger's words: ids and the host, never the text sent.
    pub intent: String,
    pub method: reqwest::Method,
    pub base: &'a str,
    pub path: String,
    pub token: &'a str,
    /// `Null` is no body at all.
    pub body: Value,
    pub secrets: &'a [&'a str],
    /// Whether a success, its status and body, is about what was asked. One that is not says
    /// nothing of it.
    pub ours: &'a dyn Fn(u16, &Value) -> bool,
}

/// Send one acting request and write its one Ledger row: SCF's answer, or what became of it.
/// `may` is asked last, and is `None` only for what ends a lease, which SCF waits for.
pub(crate) async fn act(
    store: &block_engine::Store,
    may: Option<&MayAsk>,
    act: Act<'_>,
) -> Result<Result<Value, Sent>, String> {
    let started_at = tervin_core::now();
    // Kept until the row is written, so a window closed mid-request is recorded at the next start.
    // It is named by the row's own id, so a marker that outlived its row adds no second one.
    let id = RunId::new();
    let marker = format!("{SENDING_PREFIX}{}", id.as_str());
    store
        .kv_set(&marker, &act.intent)
        .map_err(|e| format!("Nothing was sent. {e}"))?;
    // After the write, which can wait for another window that is switching SCF off.
    if let Some(Err(why)) = may.map(MayAsk::now) {
        let _ = store.kv_delete(&marker);
        return Err(why);
    }
    let sent = |state, words: String| Err(Sent::new(state, words));
    let unseen = |why: String| {
        let words = format!("Sent, and SCF's answer was not seen. {why} SCF may have recorded it.");
        let said = " (answer not seen)".to_string();
        (Outcome::Unobserved, said, sent(SentState::Unseen, words))
    };
    let answer = request(
        act.feature,
        act.method,
        act.base,
        &act.path,
        act.token,
        Some(&act.body).filter(|body| !body.is_null()),
        act.secrets,
    )
    .await;
    let (outcome, said, result) = match answer {
        Answer::Said { status, body } if (200..300).contains(&status) => {
            if (act.ours)(status, &body) {
                (Outcome::Ok, String::new(), Ok(body))
            } else {
                unseen(format!(
                    "HTTP {status} came with nothing in it about this request."
                ))
            }
        }
        // A server's error can follow the write as well as precede it, and a redirect is not
        // SCF's word on either.
        Answer::Said { status, body } if !(400..500).contains(&status) => {
            unseen(said_no(status, &body))
        }
        Answer::Said { status, body } => {
            let words = format!("Refused. {}", said_no(status, &body));
            let said = format!(" (HTTP {status})");
            let refused = Sent {
                refused: Some(status),
                ..Sent::new(SentState::Refused, words)
            };
            (Outcome::Failed, said, Err(refused))
        }
        Answer::Unseen(why) => unseen(why),
        Answer::NotSent(why) => {
            let words = format!("Nothing was sent. {why}");
            let said = " (not sent)".to_string();
            (Outcome::Failed, said, sent(SentState::NotSent, words))
        }
    };
    let intent = format!("{}{said}", act.intent);
    let row = Run {
        id,
        ..ledger_row(intent, started_at, outcome, None)
    };
    if record(store, &row) {
        let _ = store.kv_delete(&marker);
    }
    Ok(result)
}

/// Answer one approval: one press, one request. `shown` is the digest of what the person read;
/// the gate is read again first, and nothing is sent where it is not the same.
#[allow(
    clippy::too_many_arguments,
    reason = "the press's own words, and the seams scf_act.rs swaps"
)]
pub async fn decide(
    store: &block_engine::Store,
    may: &MayAsk,
    desk: &Desk,
    id: &str,
    action: &str,
    note: Option<String>,
    shown: &str,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Result<Sent, String> {
    let id = checked_id(id)?;
    if !ACTIONS.contains(&action) {
        return Err(format!("{action:?} is not one of SCF's answers."));
    }
    may.now()?;
    let (url, name) = connection(store)?;
    let deciding = desk
        .deciding(&url)
        .ok_or("Tervin holds no deciding token for this server. Nothing was sent.")?;
    let _sending = desk.press(&format!("approval:{id}"), shown)?;
    let start = token(&name, &env, &login).unwrap_or_default();
    may.now()?;
    let secrets = [deciding.as_str(), start.as_str()];
    let intent = format!("{action} SCF approval {id} at {}", host_of(&url));

    let started_at = tervin_core::now();
    let now = match read_gate(may, &url, id, &deciding, true, &secrets).await {
        Ok(now) if now.digest != shown => Err(
            "This approval changed in SCF after it was shown. Nothing was sent. Read it again."
                .to_string(),
        ),
        Ok(now) if !now.actions.iter().any(|a| a == action) => Err(format!(
            "SCF does not offer {action} on this approval. Nothing was sent."
        )),
        // The reads take a while, and a person may have taken the token back meanwhile.
        Ok(_) if desk.deciding(&url).as_ref() != Some(&deciding) => {
            Err("The deciding token was forgotten or replaced. Nothing was sent.".into())
        }
        Ok(now) => Ok(now),
        Err((_, why)) => Err(format!("Nothing was sent. {why}")),
    };
    let now = match now {
        Ok(now) => now,
        Err(why) => {
            let intent = format!("{intent} (not sent)");
            record(
                store,
                &ledger_row(intent, started_at, Outcome::Failed, None),
            );
            return Err(why);
        }
    };

    let mut body = serde_json::json!({
        "decision": action,
        "note": note.filter(|n| !n.trim().is_empty()),
    });
    // The facts of the read just compared, so the ones that were on the screen. A list SCF did
    // not send was not looked up, which is not the same as none.
    if let (true, Some(facts)) = (
        action == "approve" && now.context["gate_type"] == "spec",
        now.context["knowledge_refs"].as_array(),
    ) {
        body["fact_ids"] = facts.iter().map(|f| f["fact_id"].clone()).collect();
    }
    // Of the same read, so SCF refuses an answer to anything else. An older SCF names none.
    if let Some(revision) = now.context["revision"].as_str().filter(|r| !r.is_empty()) {
        body["revision"] = revision.into();
    }
    let answer = act(
        store,
        Some(may),
        Act {
            feature: Feature::Scf,
            intent,
            method: reqwest::Method::POST,
            base: &url,
            path: format!("/approvals/{id}/decision"),
            token: &deciding,
            body,
            secrets: &secrets,
            ours: &|_, said| {
                let about = said["approval_id"].as_str();
                let status = said["status"].as_str();
                about.is_some_and(|about| about.eq_ignore_ascii_case(id))
                    && status.is_some_and(|status| STATUSES.contains(&status))
            },
        },
    )
    .await?;
    Ok(match answer {
        Ok(said) => recorded(action, &now.approval, &said),
        Err(mut sent) => {
            if sent.refused == Some(409) && sent.words.contains("approval_changed") {
                sent.plainly(
                    "This approval changed in SCF after you read it, so SCF recorded no answer. \
                     Read it again before you answer.",
                );
            }
            sent
        }
    })
}

/// SCF's resolution in words. "In SCF" in every one: SCF recorded it, and SCF enforces it.
fn recorded(action: &str, approval: &Value, said: &Value) -> Sent {
    let mut words = match (said["status"].as_str().unwrap_or_default(), action) {
        ("approved", _) if approval["enforceable"] == false => {
            "Approval recorded in SCF. SCF says it holds nothing on this kind of gate.".to_string()
        }
        ("approved", _) => "Approved in SCF.".into(),
        ("rejected", _) => "Rejected in SCF.".into(),
        ("changes_requested", _) => "Changes requested in SCF.".into(),
        ("pending", "escalate") => "Escalated in SCF. The gate is still pending.".into(),
        ("pending", _) => "Recorded in SCF. The gate is still pending.".into(),
        (other, _) => format!("Recorded in SCF, which now calls this gate {other}."),
    };
    let reasons = said["outcome"]["blocking_reasons"].as_array();
    for reason in reasons.into_iter().flatten().filter_map(Value::as_str) {
        words.push_str(&format!(" SCF says: {reason}"));
    }
    Sent::new(SentState::Recorded, words)
}

// ------------------------------------------------------------------ one run started

/// What a press of Start in SCF would send, whole but for an SCF task the person may then name.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StartSheet {
    pub server: String,
    pub body: Value,
    /// What was asked of SCF from this Task before, which a second start has to be told of.
    pub link: Option<Link>,
    /// Of all of the above, which the press hands back.
    pub digest: String,
}

/// The run SCF was asked for from one Task: SCF's, kept beside the Task and never its state.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Link {
    pub server: String,
    /// The one the person named, or the one SCF made where they named none.
    pub scf_task_id: Option<String>,
    /// The last run SCF said it accepted, absent where it has said so of none.
    pub run_id: Option<String>,
    pub workflow_run_id: Option<String>,
    pub at: tervin_core::Timestamp,
    /// When a start was sent whose answer was not seen, if none was seen since. Beside the run
    /// above and not in its place.
    #[serde(default)]
    pub unseen_at: Option<tervin_core::Timestamp>,
}

/// Every Task's link, by the Task's id.
pub fn links(store: &block_engine::Store) -> HashMap<String, Link> {
    let rows = store.kv_under(LINK_PREFIX).unwrap_or_default();
    rows.into_iter()
        .flatten()
        .filter_map(|(key, value)| {
            let id = key.strip_prefix(LINK_PREFIX)?.to_string();
            Some((id, serde_json::from_str(&value).ok()?))
        })
        .collect()
}

/// Forget a deleted Task's link. The run in SCF is not touched.
pub fn unlink(store: &block_engine::Store, task: &TaskId) {
    let _ = store.kv_delete(&format!("{LINK_PREFIX}{}", task.as_str()));
}

/// `owner/name` out of a remote's web address, which is how SCF names a repository. The host
/// goes with it, and any credential written into the address.
pub(crate) fn repository_of(remote: &str) -> Option<String> {
    let (_, rest) = remote.split_once("://")?;
    let (_, path) = rest.split_once('/')?;
    let path = path.trim_matches('/').trim_end_matches(".git");
    let plain = |c: char| c.is_ascii_alphanumeric() || "-_./".contains(c);
    (path.contains('/') && path.chars().all(plain)).then(|| path.to_string())
}

fn compose(
    server: String,
    task: &Task,
    criteria: &[Criterion],
    remote: Option<&str>,
    link: Option<&str>,
) -> Result<StartSheet, String> {
    let link: Option<Link> = link.and_then(|link| serde_json::from_str(link).ok());
    let repo = remote.and_then(repository_of).ok_or(
        "SCF starts a run on a repository it is connected to, and this project's origin remote \
         names none Tervin can read.",
    )?;
    // Unset fields stay unset: SCF then takes the repository's own base branch.
    let mut body = serde_json::json!({
        "objective": task.title,
        "acceptance_criteria": criteria
            .iter()
            .enumerate()
            .map(|(i, c)| serde_json::json!({"id": format!("AC-{}", i + 1), "text": c.text}))
            .collect::<Vec<_>>(),
        "repo_targets": [{"repo": repo}],
    });
    if !task.body.trim().is_empty() {
        body["description"] = task.body.clone().into();
    }
    let all = serde_json::json!([server, body, link]);
    Ok(StartSheet {
        link,
        digest: crate::handoff_snapshots::sha256_hex(&all.to_string()),
        server,
        body,
    })
}

fn link_before(store: &block_engine::Store, task: &TaskId) -> Result<Option<String>, String> {
    let key = format!("{LINK_PREFIX}{}", task.as_str());
    store.kv_get(&key).map_err(|e| e.to_string())
}

/// What a start from `task` would send, for a person to read. Nothing is sent.
pub fn start_sheet(
    store: &block_engine::Store,
    desk: &Desk,
    task: &Task,
    criteria: &[Criterion],
    remote: Option<&str>,
) -> Result<StartSheet, String> {
    let (url, _) = connection(store)?;
    let before = link_before(store, &task.id)?;
    let sheet = compose(url, task, criteria, remote, before.as_deref())?;
    desk.show(format!("start:{}", task.id.as_str()), &sheet.digest);
    Ok(sheet)
}

/// Start one run from `task`: one press, one request, and only of the text that was shown. With no
/// `scf_task_id`, SCF makes a task on its own board for it, which it does for a person's token only.
#[allow(
    clippy::too_many_arguments,
    reason = "the press's own words, and the seams scf_act.rs swaps"
)]
pub async fn start(
    store: &block_engine::Store,
    may: &MayAsk,
    desk: &Desk,
    task: &Task,
    criteria: &[Criterion],
    remote: Option<&str>,
    scf_task_id: Option<&str>,
    shown: &str,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Result<Sent, String> {
    let scf_task_id = scf_task_id.map(checked_id).transpose()?;
    let (url, name) = connection(store)?;
    let before = link_before(store, &task.id)?;
    let sheet = compose(url.clone(), task, criteria, remote, before.as_deref())?;
    let changed =
        "This Task, its run in SCF or the server changed after it was shown. Nothing was \
                   sent. Open it again.";
    if sheet.digest != shown {
        return Err(changed.into());
    }
    may.now()?;
    let secret = token(&name, &env, &login)?;
    let _sending = desk.press(&format!("start:{}", task.id.as_str()), shown)?;
    let mut body = sheet.body;
    if let Some(id) = scf_task_id {
        body["task_id"] = id.into();
    }

    let link = Link {
        server: url.clone(),
        scf_task_id: scf_task_id.map(str::to_string),
        run_id: None,
        workflow_run_id: None,
        at: tervin_core::now(),
        unseen_at: None,
    };
    let key = format!("{LINK_PREFIX}{}", task.id.as_str());
    let text = |link: &Link| serde_json::to_string(link).map_err(|e| e.to_string());
    // Written first, so a window closed mid-request still says a run may have been started, and
    // over what was shown only, so of two windows that showed the same one sends.
    let asked = Link {
        unseen_at: Some(tervin_core::now()),
        ..before
            .as_deref()
            .and_then(|before| serde_json::from_str(before).ok())
            .unwrap_or_else(|| link.clone())
    };
    let asked = text(&asked)?;
    let claimed = store.kv_swap(&key, before.as_deref(), &asked);
    if !claimed.map_err(|e| format!("Nothing was sent. {e}"))? {
        return Err(changed.into());
    }
    let held = desk.deciding(&url).unwrap_or_default();
    let is_id = |from: &Value, name: &str| {
        from[name]
            .as_str()
            .and_then(|id| checked_id(id).ok())
            .map(str::to_string)
    };
    let answer = act(
        store,
        Some(may),
        Act {
            feature: Feature::Scf,
            intent: format!("start SCF run for {} at {}", task.key, host_of(&url)),
            method: reqwest::Method::POST,
            base: &url,
            path: "/agent/runs".into(),
            token: &secret,
            body,
            secrets: &[&secret, &held],
            ours: &|_, said| {
                is_id(said, "run_id").is_some()
                    && (said["task_id"].is_null()
                        || is_id(said, "task_id").is_some_and(|about| {
                            scf_task_id.is_none_or(|id| about.eq_ignore_ascii_case(id))
                        }))
            },
        },
    )
    .await;
    // Only where the key is still there: a Task deleted meanwhile gets no link back.
    let keep = |link: String| {
        let kept = store.kv_replace(&key, &link).map_err(|e| e.to_string());
        kept.err()
            .map(|why| format!(" Tervin could not keep this beside the Task: {why}"))
            .unwrap_or_default()
    };
    // Where SCF was given nothing or took nothing, what was there before stands. Only over this
    // start's own claim: another window may have started a run since.
    let undo = || {
        let undone = match &before {
            Some(before) => store.kv_swap(&key, Some(&asked), before),
            None => store.kv_take(&key, &asked),
        };
        undone.err().map_or_else(String::new, |why| {
            format!(" Tervin could not take back that a run was asked for: {why}")
        })
    };
    let said = match answer {
        Ok(Ok(said)) => said,
        Ok(Err(mut sent)) if sent.state == SentState::Unseen => {
            if scf_task_id.is_none() {
                sent.words.push_str(
                    " SCF may have made a task for it too. Look on SCF's board before you start \
                     it again.",
                );
            }
            return Ok(sent);
        }
        Ok(Err(mut sent)) => {
            if scf_task_id.is_none() && sent.refused == Some(409) {
                if sent.words.contains("governed_run_requires_task") {
                    sent.plainly(
                        "This SCF makes no task for the run: it is an older one, or the token \
                         belongs to no person. Open this again and pick a task on SCF's board.",
                    );
                } else if sent.words.contains("has no project") {
                    sent.plainly(
                        "SCF has no project to make the run's task in. Make one in SCF, then \
                         start this again.",
                    );
                }
            }
            sent.words.push_str(&undo());
            return Ok(sent);
        }
        Err(why) => return Err(format!("{why}{}", undo())),
    };
    let link = Link {
        run_id: is_id(&said, "run_id"),
        workflow_run_id: is_id(&said, "workflow_run_id"),
        scf_task_id: link.scf_task_id.or_else(|| is_id(&said, "task_id")),
        ..link
    };
    let run = link.run_id.as_deref().unwrap_or_default();
    let mut words = format!("SCF accepted this as run {run}.");
    match &link.scf_task_id {
        Some(made) if scf_task_id.is_none() => {
            words.push_str(&format!(" Its task on SCF's board is {made}."));
        }
        None => words.push_str(" SCF named no task for it."),
        Some(_) => {}
    }
    if link.workflow_run_id.is_some() {
        words.push_str(
            " SCF's gates come first: until they pass its agent has not started, and there are no \
             events to follow.",
        );
    }
    words.push_str(&keep(text(&link)?));
    Ok(Sent::new(SentState::Recorded, words))
}

// ------------------------------------------------------------------ one read

/// What one read drew, and which program answered.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Read {
    /// `scf-cli` or `forge-cli`: the name that ran.
    pub cli: String,
    #[serde(flatten)]
    pub envelope: Envelope,
}

/// Where the two names are, the renamed one first.
fn find_cli(locate: &impl Fn(&str) -> Located) -> Result<(String, std::path::PathBuf), String> {
    let mut unproven = None;
    for name in CLI_NAMES {
        match locate(name) {
            Located::OnPath(path) | Located::OnLoginPath(path) => {
                return Ok((name.to_string(), path))
            }
            Located::NotInstalled => {}
            Located::Unproven { reason } => unproven = Some(reason),
        }
    }
    Err(match unproven {
        Some(reason) => format!(
            "Tervin could not check whether scf-cli or forge-cli is installed: {reason}"
        ),
        None => "Neither scf-cli nor forge-cli is installed on this machine or on your login shell's PATH.".into(),
    })
}

/// The production locator: the scannable shapes `nothing_leaves_this_machine.rs` lists.
pub fn locate_cli(name: &str) -> Located {
    match name {
        "scf-cli" => tervin_core::binaries::locate("scf-cli"),
        _ => tervin_core::binaries::locate("forge-cli"),
    }
}

/// One press of a read: `command` with its one argument (a project for `specs`, an id for
/// `runs`), through whichever of the two names is installed.
pub async fn read_with(
    ledger: &block_engine::Store,
    may: &MayAsk,
    command: &str,
    argument: Option<String>,
    locate: impl Fn(&str) -> Located,
    env: impl Fn(&str) -> Option<String>,
    login: impl Fn(&str) -> Result<LoginVar, String>,
) -> Result<Read, String> {
    if !COMMANDS.contains(&command) {
        return Err(format!("{command} is not one of SCF's reads."));
    }
    let argument = argument
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty());
    match (command, &argument) {
        ("runs", None) => return Err(NO_RUN_LIST.into()),
        ("specs", None) => return Err("Name the SCF project whose specs to read.".into()),
        (_, Some(a)) if a.starts_with('-') || a.chars().any(char::is_whitespace) => {
            return Err(format!("{a:?} is not an id or a project's name."));
        }
        _ => {}
    }
    may.now()?;
    let (url, name) = connection(ledger)?;
    let (cli, path) = find_cli(&locate)?;
    let secret = token(&name, &env, &login)?;
    may.now()?;

    let mut argv: Vec<String> = vec![command.to_string()];
    match (command, argument) {
        ("specs", Some(project)) => argv.extend(["--project".into(), project]),
        ("runs", Some(id)) => argv.push(id),
        (_, Some(other)) => return Err(format!("{command} takes no {other:?}.")),
        _ => {}
    }
    argv.extend([
        "--json".into(),
        "--url".into(),
        url.clone(),
        "--token-env".into(),
        name.clone(),
    ]);

    let started_at = tervin_core::now();
    let answer = spawn(&path, &argv, &name, &secret, &cli, &url).await;
    let host = host_of(&url);
    let intent = format!("{cli} {command} to {host}");
    let (outcome, result) = match answer {
        Err(why) => (Outcome::Unobserved, Err(without(&why, &secret))),
        Ok((code, stdout, stderr)) => {
            let stderr = without(String::from_utf8_lossy(&stderr).trim(), &secret);
            match code {
                // SCF may echo the token in what it answers; it is taken out before anything is read.
                Some(0) => match read_envelope(
                    without_escaped(&String::from_utf8_lossy(&stdout), &secret).as_bytes(),
                ) {
                    Ok(envelope) => (
                        Outcome::Ok,
                        Ok(Read {
                            cli: cli.clone(),
                            envelope,
                        }),
                    ),
                    Err(why) => (Outcome::Failed, Err(why)),
                },
                Some(2) => (
                    Outcome::Failed,
                    Err(format!("{cli} says a setting is missing: {stderr}")),
                ),
                Some(3) => (
                    Outcome::Failed,
                    Err(format!("{cli} could not read from {host}: {stderr}")),
                ),
                // Valid JSON with a failing exit is still a failure: the exit code wins.
                other => {
                    let stdout = without(String::from_utf8_lossy(&stdout).trim(), &secret);
                    let said = [stderr, stdout]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(" ");
                    let code =
                        other.map_or_else(|| "a signal".to_string(), |c| format!("exit {c}"));
                    (
                        Outcome::Failed,
                        Err(format!("{cli} ended with {code} and said: {said}")),
                    )
                }
            }
        }
    };
    drop(secret);
    if let Err(e) = ledger.append_run(&ledger_row(intent, started_at, outcome, None)) {
        tracing::warn!("an SCF read could not be recorded in the ledger: {e}");
    }
    result
}

/// Run the CLI with only `PATH`, `HOME` and the token's one variable, reading stdout to the
/// bound. `(exit code, stdout, stderr)`.
async fn spawn(
    path: &Path,
    argv: &[String],
    name: &str,
    secret: &str,
    cli: &str,
    url: &str,
) -> Result<(Option<i32>, Vec<u8>, Vec<u8>), String> {
    let mut command = tokio::process::Command::new(path);
    command
        .args(argv)
        .env_clear()
        .env(name, secret)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    for keep in ["PATH", "HOME"] {
        if let Some(value) = std::env::var_os(keep) {
            command.env(keep, value);
        }
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("{} could not be started: {e}", path.display()))?;
    let cli = CLI_NAMES.iter().find(|name| **name == cli);
    asked(
        Feature::Scf,
        cli.copied().unwrap_or("scf-cli"),
        To::Url(url),
    );
    let mut stdout = child.stdout.take().ok_or("no stdout")?;
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    let work = async {
        let mut out = Vec::new();
        let mut err = Vec::new();
        // Past the bound the read stops at once, without waiting for stderr to close; the
        // child is stopped when it is dropped.
        let read_out = async {
            (&mut stdout)
                .take(READ_LIMIT as u64 + 1)
                .read_to_end(&mut out)
                .await
                .map_err(|e| e.to_string())?;
            if out.len() > READ_LIMIT {
                return Err(too_large());
            }
            Ok(())
        };
        let read_err = async {
            (&mut stderr)
                .take(64 * 1024)
                .read_to_end(&mut err)
                .await
                .map_err(|e| e.to_string())
        };
        tokio::try_join!(read_out, read_err)?;
        let status = child.wait().await.map_err(|e| e.to_string())?;
        Ok((status.code(), out, err))
    };
    match tokio::time::timeout(READ_BOUND, work).await {
        Ok(answer) => answer,
        Err(_) => Err(format!(
            "{} gave no answer in {} seconds and was stopped.",
            path.display(),
            READ_BOUND.as_secs()
        )),
    }
}

// ------------------------------------------------------------------ following one run

/// The waits a follow keeps. Production is [`Timing::SCF`]; a test shortens them.
#[derive(Debug, Clone, Copy)]
pub struct Timing {
    pub first_retry: Duration,
    pub longest_retry: Duration,
    /// Three of SCF's fifteen-second keepalives.
    pub silence: Duration,
}

impl Timing {
    pub const SCF: Timing = Timing {
        first_retry: Duration::from_secs(1),
        longest_retry: Duration::from_secs(60),
        silence: Duration::from_secs(45),
    };
}

/// What a follow hands the window as it goes.
#[derive(Debug, Clone)]
pub enum Drawn {
    Thread(Box<Thread>),
    Event(Box<TervinEvent>),
    /// An event drawn already, that the store does not have.
    Unstored(Box<TervinEvent>),
}

/// How a follow ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum End {
    /// SCF sent the run's end.
    Ended(ThreadState),
    /// The person stopped following; the run may still be going.
    Stopped,
    /// SCF refused the stream, with what it said.
    Refused(String),
}

/// One follow of `run_id` at `base`, drawn into `thread` until the run ends, SCF refuses, or
/// `stop` is notified. Each event is stored and handed to `draw` once. `token` is asked at
/// each connection, so the value is held for one connection and a rotated one is used next.
#[allow(
    clippy::too_many_arguments,
    reason = "the test seams: timing, stop and draw are each swapped by forge_stream.rs"
)]
pub async fn follow_with(
    store: &block_engine::Store,
    base: &str,
    run_id: &str,
    token: &(dyn Fn() -> Result<String, String> + Send + Sync),
    thread: &mut Thread,
    timing: Timing,
    stop: &Notify,
    draw: &(dyn Fn(Drawn) + Send + Sync),
) -> End {
    let client = match client().build() {
        Ok(client) => client,
        Err(e) => return End::Refused(e.to_string()),
    };
    let url = format!("{base}/agent/runs/{run_id}/events");

    let mut seq = Seq::default();
    let mut wait = timing.first_retry;
    let mut lost = false;
    let id = thread.id.clone();
    let say =
        |thread: &mut Thread, words: String, payload: EventPayload, state: Option<ThreadState>| {
            let event = said_by_tervin(&id, words, payload);
            if let Some(state) = state {
                set_state(store, thread, state, draw);
            }
            let stored = store.append_event(&event, None);
            draw(Drawn::Event(Box::new(event.clone())));
            if let Err(e) = stored {
                tracing::warn!("an SCF stream line could not be stored: {e}");
                draw(Drawn::Unstored(Box::new(event)));
            }
        };
    let lost_words = || {
        format!(
            "Tervin lost the stream at {}. The run may still be going in SCF.",
            jiff::ZonedDateTime::now().strftime("%H:%M")
        )
    };

    loop {
        let secret = match token() {
            Ok(secret) => secret,
            Err(why) => return End::Refused(why),
        };
        let Ok(mut auth) = reqwest::header::HeaderValue::from_str(&format!("Bearer {secret}"))
        else {
            return End::Refused("the token cannot be sent as a header".into());
        };
        auth.set_sensitive(true);
        let mut request = client
            .get(&url)
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .header(reqwest::header::AUTHORIZATION, auth);
        if seq.last > 0 {
            request = request.header("Last-Event-ID", seq.last.to_string());
        }
        let sent = tokio::select! {
            _ = stop.notified() => return End::Stopped,
            sent = listed::send(Feature::Scf, request) => sent,
        };
        // A server error is SCF restarting or overloaded, and is waited out like a lost
        // connection; anything else it refuses ends the follow.
        let sent = sent.map_err(|_| ()).and_then(|r| {
            if r.status().is_server_error() {
                Err(())
            } else {
                Ok(r)
            }
        });
        match sent {
            Err(()) => {
                if !lost {
                    lost = true;
                    say(
                        thread,
                        lost_words(),
                        unclassified("scf.lost"),
                        Some(ThreadState::Disconnected),
                    );
                }
            }
            Ok(response) if response.status() == reqwest::StatusCode::NOT_FOUND => {
                return End::Refused(no_run(run_id));
            }
            Ok(response) if !response.status().is_success() => {
                return End::Refused(format!(
                    "SCF refused the stream with HTTP {}.",
                    response.status().as_u16()
                ));
            }
            Ok(mut response) => {
                // Following: SCF's run is going and Tervin is reading it, which Agents draws as
                // working, never as finished.
                if lost {
                    lost = false;
                    say(
                        thread,
                        "Tervin reached SCF's stream again.".into(),
                        unclassified("scf.reached"),
                        Some(ThreadState::WaitingForExternalTool),
                    );
                } else if thread.state != ThreadState::WaitingForExternalTool {
                    set_state(store, thread, ThreadState::WaitingForExternalTool, draw);
                }
                let mut reader = SseReader::default();
                let mut silent = false;
                loop {
                    let chunk = tokio::select! {
                        _ = stop.notified() => return End::Stopped,
                        chunk = tokio::time::timeout(timing.silence, listed::chunk(&mut response)) => chunk,
                    };
                    let bytes = match chunk {
                        Err(_) => {
                            if !silent {
                                silent = true;
                                say(
                                    thread,
                                    format!(
                                        "SCF has sent nothing for {} seconds, not even a keepalive. Tervin is still listening.",
                                        timing.silence.as_secs()
                                    ),
                                    EventPayload::RuntimeUnclassified { source_type: "scf.silent".into() },
                                    None,
                                );
                            }
                            continue;
                        }
                        Ok(Ok(Some(bytes))) => bytes,
                        Ok(Ok(None)) => {
                            say(
                                thread,
                                "The stream closed before SCF sent the run's end, so the end was not observed. Tervin is reconnecting."
                                    .into(),
                                EventPayload::RuntimeUnclassified { source_type: "scf.closed".into() },
                                None,
                            );
                            break;
                        }
                        Ok(Err(_)) => {
                            lost = true;
                            say(
                                thread,
                                lost_words(),
                                unclassified("scf.lost"),
                                Some(ThreadState::Disconnected),
                            );
                            break;
                        }
                    };
                    silent = false;
                    wait = timing.first_retry;
                    let messages = match reader.feed(&bytes) {
                        Ok(messages) => messages,
                        Err(why) => {
                            say(
                                thread,
                                why,
                                EventPayload::RuntimeUnclassified {
                                    source_type: "scf.overlong".into(),
                                },
                                None,
                            );
                            continue;
                        }
                    };
                    for message in messages {
                        // SCF may echo the bearer back; it is taken out before anything is kept.
                        let message = Message {
                            id: message.id.map(|v| without(&v, &secret)),
                            event: without(&message.event, &secret),
                            data: without_escaped(&message.data, &secret),
                        };
                        let followed = to_event(&message, &id);
                        if let Some(n) = followed.seq {
                            match seq.take(n) {
                                Step::Seen => continue,
                                Step::Gap { from, to } => say(
                                    thread,
                                    gap_words(from, to),
                                    EventPayload::RuntimeUnclassified {
                                        source_type: "scf.gap".into(),
                                    },
                                    None,
                                ),
                                Step::Next => {}
                            }
                        }
                        let stored = store.append_event(&followed.event, Some(&followed.raw));
                        draw(Drawn::Event(Box::new(followed.event.clone())));
                        if let Err(e) = stored {
                            tracing::warn!("an SCF event could not be stored: {e}");
                            draw(Drawn::Unstored(Box::new(followed.event)));
                        }
                        if let Some(state) = followed.ends {
                            thread.state = state;
                            thread.updated_at = tervin_core::now();
                            let _ = store.upsert_thread(thread);
                            draw(Drawn::Thread(Box::new(thread.clone())));
                            return End::Ended(state);
                        }
                    }
                }
            }
        }
        tokio::select! {
            _ = stop.notified() => return End::Stopped,
            _ = tokio::time::sleep(wait) => {}
        }
        wait = (wait * 2).min(timing.longest_retry);
    }
}

/// The follows running now: SCF run id to the Thread it draws, the follow's stop, and the project
/// it was pressed in.
type Following = Mutex<HashMap<String, (ThreadId, Arc<Notify>, MayAsk)>>;

fn following() -> &'static Following {
    static FOLLOWING: OnceLock<Following> = OnceLock::new();
    FOLLOWING.get_or_init(Default::default)
}

/// Start following `run_id` into a new Thread, and return it. The follow runs until the run
/// ends, SCF refuses, or [`unfollow`] is pressed, and writes one Ledger Run when it does.
pub fn follow(
    store: Arc<block_engine::Store>,
    may: MayAsk,
    run_id: &str,
    timing: Timing,
    env: impl Fn(&str) -> Option<String> + Send + Sync + 'static,
    login: impl Fn(&str) -> Result<LoginVar, String> + Send + Sync + 'static,
    draw: Arc<dyn Fn(Drawn) + Send + Sync>,
) -> Result<Thread, String> {
    let run_id = run_id.trim().to_string();
    if run_id.is_empty()
        || !run_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!("{run_id:?} is not an SCF run id."));
    }
    may.now()?;
    let (base, name) = connection(&store)?;
    let mut linked = links(&store).into_values();
    if let Some(link) = linked.find(|l| l.run_id.as_ref() == Some(&run_id) && l.server != base) {
        return Err(format!(
            "Run {run_id} is on {}, and Settings now names {}.",
            host_of(&link.server),
            host_of(&base)
        ));
    }
    let mut map = following()
        .lock()
        .map_err(|_| "the follow list is poisoned")?;
    if let Some((thread, ..)) = map.get(&run_id) {
        return Err(format!(
            "Tervin is already following SCF run {run_id} as Thread {}.",
            thread.as_str()
        ));
    }
    // Read once so a missing variable is said on the press; each connection reads it again.
    drop(token(&name, &env, &login)?);

    let host = host_of(&base);
    let mut thread = Thread::new(identity(), "/", format!("SCF run {run_id} at {host}"));
    thread.host = host.clone();
    thread.state = ThreadState::Starting;
    store.upsert_thread(&thread).map_err(|e| e.to_string())?;
    draw(Drawn::Thread(Box::new(thread.clone())));

    let intent = format!("follow SCF run {run_id} at {host}");
    let marker = format!("{FOLLOWING_PREFIX}{}", thread.id.as_str());
    // Kept until the row is written, so a window closed mid-follow is recorded at the next start.
    store.kv_set(&marker, &intent).map_err(|e| e.to_string())?;

    let stop = Arc::new(Notify::new());
    let listed = (thread.id.clone(), stop.clone(), may.clone());
    map.insert(run_id.clone(), listed);
    drop(map);

    let shown = thread.clone();
    tauri::async_runtime::spawn(async move {
        let started_at = tervin_core::now();
        // At every connection, after the login shell has taken its time.
        let read = move || {
            let token = token(&name, &env, &login)?;
            may.now().map(|()| token)
        };
        let end = follow_with(
            &store,
            &base,
            &run_id,
            &read,
            &mut thread,
            timing,
            &stop,
            draw.as_ref(),
        )
        .await;
        if let Ok(mut map) = following().lock() {
            map.remove(&run_id);
        }
        let outcome = match &end {
            End::Ended(ThreadState::Completed) => Outcome::Ok,
            End::Ended(_) => Outcome::Failed,
            End::Stopped => Outcome::Interrupted,
            End::Refused(_) => Outcome::Failed,
        };
        let words = match &end {
            End::Ended(_) => None,
            End::Stopped => Some(format!(
                "Tervin stopped following at {}. The run may still be going in SCF.",
                jiff::ZonedDateTime::now().strftime("%H:%M")
            )),
            End::Refused(why) => Some(why.clone()),
        };
        if let Some(words) = words {
            set_state(
                &store,
                &mut thread,
                ThreadState::Disconnected,
                draw.as_ref(),
            );
            let event = said_by_tervin(&thread.id, words, unclassified("scf.ended"));
            let _ = store.append_event(&event, None);
            draw(Drawn::Event(Box::new(event)));
        }
        let row = ledger_row(intent, started_at, outcome, Some(thread.id.clone()));
        match store.append_run(&row) {
            Ok(_) => {
                let _ = store.kv_delete(&marker);
            }
            Err(e) => tracing::warn!("an SCF follow could not be recorded in the ledger: {e}"),
        }
    });
    Ok(shown)
}

/// At start: one `Unobserved` Ledger Run for each acting request and each follow a closed window
/// left without its row, and a follow's Thread said to be followed no longer.
pub fn reconcile(store: &block_engine::Store) {
    let sending = store.kv_under(SENDING_PREFIX).unwrap_or_default();
    for (key, intent) in sending.into_iter().flatten() {
        let id = RunId::from_external(key.trim_start_matches(SENDING_PREFIX));
        let row = Run {
            id,
            ..ledger_row(
                format!("{intent} (answer not seen)"),
                tervin_core::now(),
                Outcome::Unobserved,
                None,
            )
        };
        if matches!(store.get_run(&row.marked_id()), Ok(Some(_))) || record(store, &row) {
            let _ = store.kv_delete(&key);
        }
    }
    let Ok(left) = store.kv_under(FOLLOWING_PREFIX) else {
        return;
    };
    for (key, intent) in left.into_iter().flatten() {
        let id = ThreadId::from(key[FOLLOWING_PREFIX.len()..].to_string());
        let row = ledger_row(
            intent,
            tervin_core::now(),
            Outcome::Unobserved,
            Some(id.clone()),
        );
        if let Err(e) = store.append_run(&row) {
            tracing::warn!("an SCF follow the window missed could not be recorded: {e}");
            continue;
        }
        let _ = store.kv_delete(&key);
        if let Ok(Some(mut thread)) = store.get_thread(&id) {
            set_state(store, &mut thread, ThreadState::Disconnected, &|_| {});
            let event = said_by_tervin(
                &id,
                "Tervin closed while following, so the end was not observed. The run may still be going in SCF.".into(),
                unclassified("scf.ended"),
            );
            let _ = store.append_event(&event, None);
        }
    }
}

/// Stop following `id`, an SCF run id or the Thread it is drawn in. The run in SCF is not
/// touched.
pub fn unfollow(id: &str) -> bool {
    let id = id.trim();
    let Ok(map) = following().lock() else {
        return false;
    };
    match map
        .iter()
        .find(|(run, (thread, ..))| run.as_str() == id || thread.as_str() == id)
    {
        Some((_, (_, stop, _))) => {
            stop.notify_one();
            true
        }
        None => false,
    }
}

/// Stop each follow of a project that SCF was switched off for.
pub(crate) fn stop_switched_off() {
    let Ok(map) = following().lock() else {
        return;
    };
    for (_, stop, may) in map.values() {
        if may.now().is_err() {
            stop.notify_one();
        }
    }
}

// ------------------------------------------------------------------ IPC

use crate::commands::{blocking, CommandError, Result as CommandResult};
use crate::state::AppState;
use tauri::{Emitter, State};

/// For the project a person presses in.
fn may_ask(state: &AppState) -> MayAsk {
    MayAsk::of(&state.store, &state.project_root(), SCF)
}

#[tauri::command]
pub async fn scf_settings_get(state: State<'_, Arc<AppState>>) -> CommandResult<Settings> {
    let store = state.store.clone();
    blocking(move || settings(&store).map_err(|e| CommandError::new("scf", e))).await
}

#[tauri::command]
pub async fn scf_settings_save(
    state: State<'_, Arc<AppState>>,
    url: String,
    token_env: String,
) -> CommandResult<Settings> {
    let store = state.store.clone();
    blocking(move || {
        save_connection(&store, desk(), &url, &token_env).map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_read(
    state: State<'_, Arc<AppState>>,
    command: String,
    argument: Option<String>,
) -> CommandResult<Read> {
    let state = state.inner().clone();
    blocking(move || {
        tokio::runtime::Handle::current()
            .block_on(read_with(
                &state.store,
                &may_ask(&state),
                &command,
                argument,
                locate_cli,
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
            ))
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

/// Hold a pasted deciding token. All that is answered is that one is held.
#[tauri::command]
pub async fn scf_deciding_hold(
    state: State<'_, Arc<AppState>>,
    token: String,
    shown: String,
) -> CommandResult<Deciding> {
    let store = state.store.clone();
    blocking(move || {
        let held = desk().hold(&store, &token, &shown);
        held.and_then(|()| desk().held(&store))
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_deciding_forget(state: State<'_, Arc<AppState>>) -> CommandResult<Deciding> {
    desk().forget();
    scf_deciding_held(state).await
}

#[tauri::command]
pub async fn scf_deciding_held(state: State<'_, Arc<AppState>>) -> CommandResult<Deciding> {
    let store = state.store.clone();
    blocking(move || {
        let held = desk().held(&store);
        held.map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_approval(state: State<'_, Arc<AppState>>, id: String) -> CommandResult<Approval> {
    let state = state.inner().clone();
    blocking(move || {
        tokio::runtime::Handle::current()
            .block_on(approval(
                &state.store,
                &may_ask(&state),
                desk(),
                &id,
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
            ))
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

/// One person's press on one approval. The window is the only caller: no `tervin ctl` verb, MCP
/// tool, rule or trigger reaches this.
#[tauri::command]
pub async fn scf_decide(
    state: State<'_, Arc<AppState>>,
    id: String,
    action: String,
    note: Option<String>,
    shown: String,
) -> CommandResult<Sent> {
    let state = state.inner().clone();
    blocking(move || {
        tokio::runtime::Handle::current()
            .block_on(decide(
                &state.store,
                &may_ask(&state),
                desk(),
                &id,
                &action,
                note,
                &shown,
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
            ))
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

/// A Task as the board has it now, with its project's origin remote.
fn on_board(
    state: &AppState,
    task_id: String,
) -> CommandResult<(Task, Vec<Criterion>, Option<String>)> {
    let root = state.project_root();
    let id = TaskId::from_external(task_id);
    let task = crate::work::task_row(&state.work, &crate::work::project_key(&root), &id)?;
    let criteria = state.work.criteria(&id);
    let criteria = criteria.map_err(|e| CommandError::new("board_unreadable", e))?;
    Ok((task, criteria, state.git.remote_web_url(&root)))
}

/// What Start in SCF would send for one Task. Reads this machine only.
#[tauri::command]
pub async fn scf_start_sheet(
    state: State<'_, Arc<AppState>>,
    task_id: String,
) -> CommandResult<StartSheet> {
    let state = state.inner().clone();
    blocking(move || {
        let (task, criteria, remote) = on_board(&state, task_id)?;
        start_sheet(&state.store, desk(), &task, &criteria, remote.as_deref())
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

/// One person's press on that sheet. The window is the only caller, as for [`scf_decide`].
#[tauri::command]
pub async fn scf_start(
    state: State<'_, Arc<AppState>>,
    task_id: String,
    scf_task_id: Option<String>,
    shown: String,
) -> CommandResult<Sent> {
    let state = state.inner().clone();
    blocking(move || {
        let (task, criteria, remote) = on_board(&state, task_id)?;
        // The Task's own project: another can be in front by now.
        let may = MayAsk::of(&state.store, task.project_root.as_ref(), SCF);
        tokio::runtime::Handle::current()
            .block_on(start(
                &state.store,
                &may,
                desk(),
                &task,
                &criteria,
                remote.as_deref(),
                scf_task_id.as_deref(),
                &shown,
                |name| std::env::var(name).ok(),
                tervin_core::binaries::login_env_var,
            ))
            .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_follow(
    app: tauri::AppHandle,
    state: State<'_, Arc<AppState>>,
    run_id: String,
) -> CommandResult<Thread> {
    let state = state.inner().clone();
    blocking(move || {
        let draw: Arc<dyn Fn(Drawn) + Send + Sync> = Arc::new(move |drawn| match drawn {
            Drawn::Thread(thread) => {
                let _ = app.emit("thread://observed", thread.as_ref());
            }
            Drawn::Event(event) => {
                let _ = app.emit("thread://event", event.as_ref());
            }
            Drawn::Unstored(event) => crate::commands::tell_unstored(&app, &event),
        });
        follow(
            state.store.clone(),
            may_ask(&state),
            &run_id,
            Timing::SCF,
            |name| std::env::var(name).ok(),
            tervin_core::binaries::login_env_var,
            draw,
        )
        .map_err(|e| CommandError::new("scf", e))
    })
    .await
}

#[tauri::command]
pub async fn scf_unfollow(id: String) -> CommandResult<bool> {
    Ok(unfollow(&id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn envelope(schema: &str, data: &str) -> Vec<u8> {
        format!(
            r#"{{"schema":"{schema}","kind":"board","observed_by":"https://scf.test","recorded_at":"2026-12-17T09:41:00+00:00","enforceable":false,"data":{data}}}"#
        )
        .into_bytes()
    }

    #[test]
    fn a_forge_cli_v1_envelope_is_read_with_its_provenance() {
        let read = read_envelope(&envelope(
            SCHEMA,
            r#"[{"key":"SCF-1","status":"READY","title":"t"}]"#,
        ))
        .unwrap();
        assert_eq!(read.kind, "board");
        assert_eq!(read.observed_by, "https://scf.test");
        assert_eq!(read.recorded_at, "2026-12-17T09:41:00+00:00");
        assert_eq!(read.rows.len(), 1);
        assert_eq!(read.rows[0]["key"], "SCF-1");
    }

    #[test]
    fn an_envelope_with_another_schema_is_refused_and_named() {
        let refused = read_envelope(&envelope("scf.cli/v2", "[]")).unwrap_err();
        assert_eq!(
            refused,
            "forge-cli answered in a format Tervin does not read: scf.cli/v2"
        );
    }

    #[test]
    fn a_row_with_fields_tervin_has_no_column_for_keeps_them_as_raw_json() {
        let read = read_envelope(&envelope(
            SCHEMA,
            r#"[{"key":"SCF-2","lane":{"deep":[1,2]}}]"#,
        ))
        .unwrap();
        assert_eq!(read.rows[0]["lane"]["deep"][1], 2);
    }

    #[test]
    fn an_envelope_past_four_mebibytes_is_not_drawn_and_says_where_it_stopped() {
        let big = format!("[\"{}\"]", "x".repeat(READ_LIMIT));
        let refused = read_envelope(&envelope(SCHEMA, &big)).unwrap_err();
        assert!(
            refused.contains("more than 4 MiB") && refused.contains("drew no rows"),
            "{refused}"
        );
    }

    #[test]
    fn a_message_split_across_two_reads_is_one_event() {
        let mut reader = SseReader::default();
        assert!(reader.feed(b"id: 1\nevent: agent.mes").unwrap().is_empty());
        let got = reader.feed(b"sage\ndata: {\"seq\":1}\r\n\r\n").unwrap();
        assert_eq!(
            got,
            vec![Message {
                id: Some("1".into()),
                event: "agent.message".into(),
                data: "{\"seq\":1}".into()
            }]
        );
    }

    #[test]
    fn a_keepalive_comment_is_not_an_event() {
        let mut reader = SseReader::default();
        assert!(reader.feed(b": keepalive\n\n").unwrap().is_empty());
    }

    #[test]
    fn a_gap_in_seq_is_reported_as_the_missing_numbers() {
        let mut seq = Seq::default();
        assert_eq!(seq.take(6), Step::Next);
        assert_eq!(seq.take(8), Step::Gap { from: 7, to: 7 });
        assert_eq!(
            gap_words(7, 7),
            "SCF sent no event 7. This Thread may be incomplete."
        );
        assert_eq!(seq.take(12), Step::Gap { from: 9, to: 11 });
    }

    #[test]
    fn a_repeated_seq_after_a_reconnect_is_dropped() {
        let mut seq = Seq::default();
        seq.take(1);
        seq.take(2);
        assert_eq!(seq.take(2), Step::Seen);
        assert_eq!(seq.take(1), Step::Seen);
        assert_eq!(seq.take(3), Step::Next);
    }

    fn message(kind: &str, enforcement: &str) -> Message {
        Message {
            id: Some("4".into()),
            event: kind.into(),
            data: format!(
                r#"{{"seq":4,"type":"{kind}","summary":"merge to main","enforcement":"{enforcement}","enforceable":true,"payload":{{"gate":"merge"}},"observed_by":"forge"}}"#
            ),
        }
    }

    #[test]
    fn an_event_type_outside_the_thirteen_is_runtime_unclassified_with_its_data() {
        let followed = to_event(&message("forge.novel", "observed"), &ThreadId::new());
        assert!(matches!(
            &followed.event.payload,
            EventPayload::RuntimeUnclassified { source_type } if source_type == "forge.novel"
        ));
        assert!(followed.raw.contains("merge to main"), "{}", followed.raw);
        assert_eq!(followed.seq, Some(4));
    }

    #[test]
    fn data_that_is_not_json_is_runtime_unclassified() {
        let m = Message {
            id: Some("5".into()),
            event: "agent.message".into(),
            data: "not json".into(),
        };
        let followed = to_event(&m, &ThreadId::new());
        assert!(matches!(
            &followed.event.payload,
            EventPayload::RuntimeUnclassified { .. }
        ));
        assert!(followed.raw.contains("not json"));
    }

    #[test]
    fn gated_is_drawn_gated_by_scf_and_tervins_enforceable_is_false() {
        let followed = to_event(&message("permission.denied", "gated"), &ThreadId::new());
        assert_eq!(followed.event.summary, "gated by SCF: merge to main");
        let stored = serde_json::to_string(&followed.event).unwrap();
        assert!(
            !stored.contains("\"enforceable\":true") && !stored.contains("\"interceptable\":true"),
            "{stored}"
        );
        assert!(matches!(
            &followed.event.payload,
            EventPayload::PermissionDenied {
                authority: DecisionAuthority::ProviderNative,
                ..
            }
        ));
        // SCF's own flag is kept where it was, in the raw payload.
        assert!(
            followed.raw.contains("enforceable\\\":true"),
            "{}",
            followed.raw
        );
        // A request SCF holds is never one Tervin could answer.
        let asked = to_event(&message("permission.requested", "gated"), &ThreadId::new());
        assert!(matches!(
            &asked.event.payload,
            EventPayload::RuntimeUnclassified { .. }
        ));
    }

    #[test]
    fn observed_is_drawn_observed_by_scf() {
        let followed = to_event(&message("agent.message", "observed"), &ThreadId::new());
        assert_eq!(followed.event.summary, "observed by SCF: merge to main");
        assert_eq!(by_scf("anything else"), "from SCF");
    }

    #[test]
    fn a_token_pasted_into_the_name_row_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let store = block_engine::Store::open(&dir.path().join("t.sqlite3")).unwrap();
        let refused =
            save_settings(&store, "https://scf.test", "scfpat_9f8e7d6c5b4a39281706").unwrap_err();
        assert!(refused.contains("looks like a token"), "{refused}");
        assert!(
            save_settings(&store, "http://scf.example.com", "SCF_TOKEN").is_err(),
            "plain HTTP off this machine"
        );
        let kept = save_settings(&store, "http://127.0.0.1:8000/", "SCF_TOKEN").unwrap();
        assert_eq!(kept.url.as_deref(), Some("http://127.0.0.1:8000"));
        assert_eq!(kept.token_env.as_deref(), Some("SCF_TOKEN"));
    }

    #[test]
    fn a_pasted_token_the_name_check_refuses_is_never_repeated_back() {
        let dir = tempfile::tempdir().unwrap();
        let store = block_engine::Store::open(&dir.path().join("t.sqlite3")).unwrap();
        let pasted = "scf_integration_token_abc-def12345678901234567890";
        let refused = save_settings(&store, "https://scf.test", pasted).unwrap_err();
        assert!(!refused.contains(pasted), "{refused}");
        assert!(!refused.contains("def1234"), "{refused}");
    }

    #[test]
    fn a_frame_of_many_data_lines_past_the_bound_is_dropped_whole() {
        let mut reader = SseReader::default();
        let line = format!("data: {}\n", "x".repeat(1024 * 1024));
        let mut refused = false;
        for _ in 0..6 {
            refused |= reader.feed(line.as_bytes()).is_err();
        }
        assert!(refused, "past 4 MiB in one frame is said");
        assert!(reader.data.iter().map(String::len).sum::<usize>() <= READ_LIMIT);
        // The rest of the oversized frame is skipped, and the next frame is read whole.
        let after = reader
            .feed(format!("{line}\nid: 9\ndata: next\n\n").as_bytes())
            .unwrap();
        assert_eq!(after.len(), 1, "{after:?}");
        assert_eq!(after[0].data, "next");
    }
}
