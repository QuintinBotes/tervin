//! Tervin as an MCP server: verified terminal facts, for an agent that asks.
//!
//! An agent acting in a repository is working from what it read a moment ago and from
//! what it was told. What it does not have is what *actually happened* — which commands
//! ran, which failed, what a gate refused. Tervin has all of that and, until this module,
//! had no way to hand any of it over except by a person copying it into a prompt.
//!
//! ## Why this is allowed to exist at all
//!
//! `docs/EXTENSIBILITY.md` refuses a plugin API and states a four-condition bar for
//! revisiting an out-of-process one. This is written against that page rather than around
//! it, and it meets all four:
//!
//!  1. *A post-1.0 surface somebody is prepared to keep stable.* MCP is a published
//!     protocol Tervin does not own and cannot quietly change. This is the condition
//!     nothing had met before, and it is met better than the page imagined: the stability
//!     promise is somebody else's.
//!  2. *Execution outside the process.* A separate process over stdio. Nothing here runs
//!     inside the window.
//!  3. *Every action through the same Rules gate, with the same audit attribution.* There
//!     are no actions on this surface, one proposal aside — see below — and every answer is
//!     still attributed, in the Ledger, as [`Actor::External`]. An outside caller is a
//!     named actor there and never the user.
//!  4. *No chrome inside Tervin's window.* It draws nothing.
//!
//! ## Read-only but for one proposal, and that is the design
//!
//! Every tool here but `tervin_memory_append` answers a question and does nothing, and
//! that one records a proposal and does nothing: a note nobody is shown until a person
//! approves it in the window. There is no verb here that approves one, so an agent can
//! neither wait for the answer nor give it. That keeps the whole surface on one side of
//! the gate: no action to classify, and no way for a misbehaving client to reach a shell
//! through it. A gated
//! *action* over MCP is a separate argument to have with the same page, and the page's
//! own growth path — *"more verbs on the socket, each added one at a time, because each
//! is a permanent promise"* — is the shape that argument has to take.
//!
//! ## What it will not send
//!
//! CLAUDE.md: *never add a code path that sends anything the user did not attach — no
//! scrollback, no file contents, no environment — and this holds for local endpoints too,
//! because they feel safe, which is what makes the temptation real.*
//!
//! So: no command output, no file contents, no environment. A project's notes are served
//! only while [`SERVE_KEY`] says so as well, and only the text a person approved: one
//! agent's proposal would otherwise reach the next one through here unread. The one route
//! for file contents is `tervin_knowledge_search`, which the owner allowed on 2026-12-10
//! behind [`PASSAGES_KEY`], a third switch that is off by default, and only for a project
//! whose search a person switched on. The other route the owner allowed for file text, to
//! the embedder a person chose for a project, is the window's and is not reached from here:
//! this process asks no embedder, and serves no Thread's transcript. What a ledger row carries is
//! the command line, where it ran, who asked, how it ended and whether a gate was real.
//! That is a fact about the machine's history rather than its contents, and it is the
//! thing an agent cannot get any other way. The command line is the one field that is
//! arguably content, which is why the whole surface is **off until the user turns it on**
//! and why every row is built field by field rather than serialised — see
//! [`crate::disclosure::run_row`], which is where that row is built and is now shared
//! with the control socket, so the two surfaces cannot come to disagree about what a
//! ledger row contains.
//! Adding a field to what leaves here has to be a deliberate act, because the next field
//! somebody adds to a ledger row will not be chosen with an agent's context in mind.
//!
//! ## Two revisions, one process
//!
//! MCP 2026-07-28 dropped the `initialize` handshake: a modern client names its version
//! in every request's `_meta`. Claude Code and Codex still handshake at 2025-06-18. This
//! server answers both from one stdio process, per request, which the revision permits
//! for a dual-era server; [`handle`] says how it tells them apart.
//!
//! ## A question for the host's user, which is not the approval
//!
//! A modern client that declares form elicitation is asked, before a note is proposed,
//! to put the note's words in front of its user: `tools/call` answers `input_required`
//! and the client retries with the answer. What comes back is the client's word. Tervin
//! cannot see who answered, or whether anybody did, so the Ledger says *the client*
//! confirmed, and a note it confirmed is still only a proposal. [`host_says`] is that step.
//!
//! ## Off by default, and by its own switch
//!
//! Not `ctl`'s switch. Turning on external *control* — a socket that can type at a prompt
//! — and turning on the handing of history to an agent are two different decisions, and a
//! user who made the first should not discover they had made the second.
//!
//! Read for every request rather than once at start, so a client already connected when
//! the person switches it off is refused from its next request, and a refusal writes
//! nothing: not a Ledger row, and not the client's version.

use serde_json::{json, Value};
use std::io::{BufRead, Read, Write};
use std::path::{Path, PathBuf};

use block_engine::run::{Actor, Gate, Outcome, Run};
use block_engine::Store;

/// The modern revision this server speaks: no handshake, the version on every request.
pub const PROTOCOL_VERSION: &str = "2026-07-28";

/// The legacy revision, answered to `initialize`.
///
/// Answered verbatim to a client that asks for it and answered *anyway* to a client that
/// asks for something else — the specification's own rule is that a server replies with
/// the version it supports and the client decides whether to continue. Guessing at the
/// client's version to seem agreeable would be a compatibility claim nothing behind it
/// supports.
pub const LEGACY_PROTOCOL_VERSION: &str = "2025-06-18";

/// Both, newest first, as `server/discover` and a version refusal list them.
const SUPPORTED_VERSIONS: [&str; 2] = [PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION];

/// The revision's `UnsupportedProtocolVersionError` code.
const UNSUPPORTED_PROTOCOL_VERSION: i64 = -32022;

/// Where the last client's version is kept, for Settings to draw.
pub const SEEN_KEY: &str = "protocol.seen.tervin-mcp";

/// How long a modern client may cache the tool list and the discovery answer.
///
/// A minute. The list changes only with the binary or when the owner flips the switch.
/// It does not bound how long a client keeps a list after the switch goes off: listing is
/// refused then, so a refresh cannot renew it, but nothing can erase a list a client
/// already holds, a client may keep serving one after a failed refresh, and a legacy
/// list has no expiry at all. What withdraws access is the call being refused.
pub const TOOLS_TTL_MS: u64 = 60_000;

/// How long an unanswered form stays answerable.
///
/// Five minutes: long enough to read a note of 2000 bytes, short enough that an answer
/// arriving long after the question was put is refused rather than recorded.
pub const REQUEST_STATE_TTL: std::time::Duration = std::time::Duration::from_secs(5 * 60);

/// The one tool a form goes before.
const APPEND: &str = "tervin_memory_append";

/// The form's key in `inputRequests`, and the answer's in `inputResponses`.
const FORM: &str = "proposal";

/// The contract's version in a result's `_meta`, the field the protocol leaves to a server: the
/// number `tervin ctl capabilities` gives, because both answer from the same rows (#912).
pub const CONTRACT_META: &str = "tervin/contract";

fn server_info() -> Value {
    json!({ "name": "tervin", "version": env!("CARGO_PKG_VERSION") })
}

/// Keep what the last client asked for and what it was served, for Settings.
///
/// `requested` is the client's own string, so it is kept only when it has the shape of
/// an MCP revision, a `YYYY-MM-DD` date: anything else is not a version and would put
/// whatever a client chose to send into a row the owner reads.
fn record_seen(store: &Store, requested: Option<&str>, served: &str) {
    let revision = |v: &&str| {
        v.len() == 10
            && v.bytes().enumerate().all(|(i, b)| {
                if i == 4 || i == 7 {
                    b == b'-'
                } else {
                    b.is_ascii_digit()
                }
            })
    };
    let seen = agent_runtime::ProtocolSeen {
        family: agent_runtime::ProtocolFamily::Mcp,
        requested: requested.filter(revision).map(String::from),
        negotiated: Some(served.to_string()),
        first_answer_at: None,
        last_session_at: tervin_core::now(),
    };
    let written = serde_json::to_string(&seen)
        .map_err(|e| e.to_string())
        .and_then(|json| store.kv_set(SEEN_KEY, &json).map_err(|e| e.to_string()));
    if let Err(e) = written {
        tracing::warn!("the MCP client's protocol version could not be recorded: {e}");
    }
}

/// Where the switch lives. Off unless this says `"on"`, exactly.
pub const ENABLED_KEY: &str = "mcp.server_enabled";

/// Where the second switch lives: whether the tools about a project's own knowledge answer.
/// Off unless this says `"on"`, exactly, as [`ENABLED_KEY`] is.
pub const SERVE_KEY: &str = "knowledge.serve_enabled";

/// Where the third switch lives: whether `tervin_knowledge_search` hands over passages of
/// a project's files. Off unless this says `"on"`, exactly, and only read while the two
/// above are on: the one route by which file text leaves through this server.
pub const PASSAGES_KEY: &str = "knowledge.passages_enabled";

/// What `tervin_knowledge_search` answers while [`PASSAGES_KEY`] is off.
pub const NO_PASSAGES: &str =
    "Passages of a project's files over MCP are switched off in Tervin. A person can turn \
     them on in Settings › Bridge; they are off by default because they hand an agent the \
     project's text.";

/// Most passages one search answers with. Each is at most 4 KiB, so this is about 80 KiB
/// in a model's context, which is a page of answers and not the project.
pub const MOST_PASSAGES: usize = 20;

/// Most bytes of a query a Ledger row keeps: enough to tell two searches apart.
const QUERY_IN_LEDGER: usize = 120;

/// What a knowledge tool answers while [`SERVE_KEY`] is off.
pub const NOT_SERVING: &str =
    "Project knowledge over MCP is switched off in Tervin. A person can turn it on in \
     Settings › Bridge; it is off by default because it hands an agent the project's notes.";

/// The sentence a disabled server answers with, so a client is told rather than hung.
pub const SWITCHED_OFF: &str =
    "Tervin's MCP server is switched off. Turn it on in Settings › Bridge; it is off by \
     default because it hands an agent a record of what has run on this machine.";

/// The JSON-RPC error code a request admitted while the switch is off is answered with.
///
/// Outside every reserved range, on purpose. JSON-RPC reserves -32768 to -32000; MCP
/// 2026-07-28 reserves -32020 to -32099 for itself, forbids emitting a code there that it
/// has not defined, and allows no new allocation in -32000 to -32019. A code outside
/// JSON-RPC's range is the application's own to define, so 1001 is Tervin's "switched
/// off" and cannot collide with a meaning a client SDK gives a reserved one.
pub const SWITCHED_OFF_CODE: i64 = 1001;

/// Longest request line accepted, in bytes, counted with its newline.
///
/// A ceiling on what a client that never sends a newline can make this process buffer,
/// not a payload requirement: a real request is hundreds of bytes, but the parser also
/// accepts arbitrary whitespace, string ids and metadata, so no schema bounds the wire
/// size and a mebibyte is orders of magnitude past anything a tool call needs. Its own
/// constant rather than `ctl`'s, whose reason is a command line.
pub const MAX_LINE_BYTES: usize = 1024 * 1024;

/// Most rows one call may return, whatever it asks for.
///
/// A ceiling on the answer rather than on the question: an agent asking for everything
/// gets the most recent hundred and is told, in the answer, that it was capped. Unbounded
/// would put an entire machine's history into a model's context on one call, which is
/// slow, expensive, and a much larger disclosure than anybody switching this on had in
/// mind.
pub const MOST_ROWS: usize = 100;

/// What every Thread row says of itself. The window watches processes and this one does
/// not, so a row a crash left at `executing` would otherwise read as an agent at work.
const AS_LAST_WRITTEN: &str =
    "as last written; liveness is observed by the window, not by this process";

/// The tools this server offers, as `tools/list` reports them.
///
/// A function rather than a constant because the schemas are `serde_json` values. The
/// list is exhaustive: a name not here is refused by [`call_tool`], so the two cannot
/// drift into a tool that is advertised and unimplemented, or implemented and hidden.
pub fn tools() -> Value {
    json!([
        {
            "name": "tervin_recent_runs",
            "description":
                "What has actually run on this machine, newest first: the command or the \
                 refusal, who asked, how it ended, and whether anything was really \
                 stopping it. This is Tervin's ledger, not shell history: it includes \
                 actions a gate refused, which never ran. It contains no command output, \
                 no file contents and no environment.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": {
                        "type": "integer",
                        "description": "How many rows to return, newest first. Capped at 100.",
                        "minimum": 1
                    },
                    "failed_only": {
                        "type": "boolean",
                        "description":
                            "Only rows that did not succeed: failed, interrupted, refused, \
                             or ended without Tervin observing how."
                    }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "tervin_verify_ledger",
            "description":
                "Check that the ledger's seals still agree. It walks the rows present and \
                 checks each against the one before it, and the last row against the end \
                 the ledger recorded, so rows removed from the end are named; that record \
                 can be rewritten as well. Tamper-evident, not signed: anything that can write Tervin's database can \
                 also recompute the chain. It is not proof against a determined local \
                 attacker.",
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        },
        {
            "name": "tervin_fleet_status",
            "description":
                "The agent Threads Tervin has stored, newest first: which agent, where it \
                 worked, and the state it was last written in. Not whether any of them is \
                 running now, which this process cannot see. It contains no prompt and no \
                 output.",
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        },
        {
            "name": "tervin_memory_append",
            "description":
                "Propose a note about this project, for the agents that work on it after \
                 you. A person reads it in Tervin and approves or refuses it. This call \
                 does not wait for that and cannot learn the answer, and nothing is \
                 written to the notes file until then. Write what is not plain from the \
                 code: why, not what.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "The note, as plain text. At most 2000 bytes."
                    }
                },
                "required": ["text"],
                "additionalProperties": false
            }
        },
        {
            "name": "tervin_knowledge_search",
            "description":
                "Search this project's files for words, best first. Each answer is whole \
                 lines of one file with its path and line numbers, as the file was when a \
                 person last had Tervin index it. Off unless a person switched passages \
                 on; then it answers with no text and says so.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "The words to find. Every word is a word, never syntax."
                    }
                },
                "required": ["query"],
                "additionalProperties": false
            }
        },
        {
            "name": "tervin_memory_list",
            "description":
                "The notes about this project, newest first. Only a note a person approved \
                 carries its text and its author; one still waiting, or refused, is a row \
                 that says so and nothing more.",
            "inputSchema": { "type": "object", "properties": {}, "additionalProperties": false }
        }
    ])
}

/// Whether a run counts as "did not succeed" for `failed_only`.
///
/// `Unobserved` is included, and that is the interesting one: a run whose end nobody saw
/// is not a failure and is exactly what an agent asking "what went wrong" wants to see. It
/// is reported with its own word rather than as a failure, so the agent is told which of
/// the two it is.
fn went_wrong(run: &Run) -> bool {
    !matches!(run.outcome, Outcome::Ok)
}

/// What a `tools/call` produced: content for the client, and a line for the ledger.
pub struct Answer {
    /// The JSON-RPC `result` payload.
    pub result: Value,
    /// How it ended, as its Ledger row says: worked, failed, or refused by Tervin or by the
    /// answer to its own form (#946).
    pub outcome: Outcome,
    /// What to record as having been asked. `None` where nothing was answered: a form, a tool
    /// there is not, or a call that did not work, whose row is made from its reason.
    pub recorded: Option<String>,
}

/// Who is asking, and from where.
pub struct Caller {
    /// Tervin's data directory, where the board is. Opened by the tools that need it and
    /// by nothing else.
    pub data: PathBuf,
    pub cwd: String,
    /// What the client calls itself, or `mcp`. Its own word and never checked.
    pub name: String,
    /// Whether the last `initialize` declared elicitation: a legacy client says it once,
    /// where a modern one says it on every request.
    handshake_elicits: bool,
    /// The client is a Thread's own Claude Code. It declares forms and declines every one by itself,
    /// because it runs with nobody at it (seen on 2.1.358).
    unattended: bool,
    /// Seals a `requestState`. Held by this process alone, so no state outlives it.
    key: [u8; 32],
    /// Every state already answered: one answer is one proposal. Never emptied, because a
    /// clock set back would make a forgotten one answerable again, and a session answers few.
    spent: std::cell::RefCell<std::collections::HashSet<String>>,
}

/// What the client's host has said about a proposal.
enum Host {
    /// Nothing, and why: the Ledger's own words.
    NotAsked(&'static str),
    /// Nothing yet, and it can be asked.
    Ask,
    Confirmed,
    Declined,
}

impl Caller {
    pub fn new(data: PathBuf, cwd: String) -> Self {
        // Two v4 ids are 244 random bits from the system's generator, with no crate added.
        let mut key = [0; 32];
        key[..16].copy_from_slice(uuid::Uuid::new_v4().as_bytes());
        key[16..].copy_from_slice(uuid::Uuid::new_v4().as_bytes());
        Self {
            data,
            cwd,
            name: "mcp".into(),
            handshake_elicits: false,
            unattended: false,
            key,
            spent: Default::default(),
        }
    }

    /// Keep the name a client gives itself, where it gives one that can be shown.
    ///
    /// Refused whole rather than cleaned: a person reads this name to decide about a
    /// note, and the notes file carries it in a heading.
    fn named(&mut self, request: &Value) {
        let name = [
            "/params/clientInfo/name",
            "/params/_meta/io.modelcontextprotocol~1clientInfo/name",
        ]
        .iter()
        .find_map(|at| request.pointer(at).and_then(Value::as_str))
        .map(str::trim);
        if let Some(name) = name.filter(|name| {
            (1..=60).contains(&name.len())
                && name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b" ._/@-".contains(&b))
        }) {
            self.name = name.to_string();
        }
    }
}

const UNDECLARED: &str = "the client did not declare elicitation";

/// HMAC-SHA256 (RFC 2104). Written out because `sha2` is here and an HMAC crate is not.
fn hmac_sha256(key: &[u8; 32], message: &[u8]) -> [u8; 32] {
    use sha2::{Digest, Sha256};
    // A key shorter than SHA-256's 64-byte block is padded with zeros.
    let pad = |with: u8| {
        let mut block = [with; 64];
        block.iter_mut().zip(key).for_each(|(b, k)| *b ^= k);
        block
    };
    let inner = Sha256::new()
        .chain_update(pad(0x36))
        .chain_update(message)
        .finalize();
    Sha256::new()
        .chain_update(pad(0x5c))
        .chain_update(inner)
        .finalize()
        .into()
}

/// `body` with its seal: base64, a dot, base64.
fn sealed(key: &[u8; 32], body: &str) -> String {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let body = STANDARD.encode(body);
    let seal = STANDARD.encode(hmac_sha256(key, body.as_bytes()));
    format!("{body}.{seal}")
}

/// What a form and its answer have to agree on: this note, for this project.
fn question(project: &str, text: &str) -> Value {
    json!({ "tool": APPEND, "project": project, "text": crate::knowledge::digest(text) })
}

/// The state a form goes out with, answerable until [`REQUEST_STATE_TTL`].
fn request_state(key: &[u8; 32], question: &Value) -> String {
    let lapses = tervin_core::now().timestamp_millis() + REQUEST_STATE_TTL.as_millis() as i64;
    let body = json!({
        "question": question,
        "expires_at": lapses,
        // Two forms for the same words in one millisecond are still two questions.
        "nonce": uuid::Uuid::new_v4(),
    });
    sealed(key, &body.to_string())
}

/// Whether this process sealed `state` for `question` and it has not lapsed.
fn live(key: &[u8; 32], state: &str, question: &Value) -> bool {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let Some(body) = state
        .split_once('.')
        .and_then(|(body, _)| STANDARD.decode(body).ok())
        .and_then(|body| String::from_utf8(body).ok())
    else {
        return false;
    };
    let expected = sealed(key, &body);
    // Every byte is compared whatever the first difference, so how long a refusal takes
    // says nothing about how much of a forged seal was right.
    let differs = expected
        .bytes()
        .zip(state.bytes())
        .fold(0, |seen, (a, b)| seen | (a ^ b));
    if expected.len() != state.len() || differs != 0 {
        return false;
    }
    let body: Value = serde_json::from_str(&body).unwrap_or_default();
    let left = body["expires_at"]
        .as_i64()
        .map_or(0, |lapses| lapses - tervin_core::now().timestamp_millis());
    // More left than was ever given means the clock was set back since.
    left > 0 && left <= REQUEST_STATE_TTL.as_millis() as i64 && body["question"] == *question
}

/// What the client's host says about this proposal, or the JSON-RPC error refusing it.
///
/// A `requestState` is read before anything falls through to the path that asks nothing:
/// a client that sends one this process did not seal, or sends its own back unanswered
/// while no longer able to show a form, is refused.
fn host_says(
    caller: &Caller,
    modern: bool,
    params: &Value,
    question: &Value,
) -> std::result::Result<Host, Value> {
    if !modern {
        return Ok(Host::NotAsked(if caller.handshake_elicits {
            "Tervin asks a client only at MCP 2026-07-28"
        } else {
            UNDECLARED
        }));
    }
    let declared = params
        .pointer("/_meta/io.modelcontextprotocol~1clientCapabilities/elicitation")
        .and_then(Value::as_object);
    let host = match declared {
        None => Host::NotAsked(UNDECLARED),
        Some(_) if caller.unattended => {
            Host::NotAsked("a Claude Code Thread answers a form with nobody at it")
        }
        // An empty object means forms. The revision forbids sending a mode a client did
        // not declare, so one naming only others is not sent a form.
        Some(modes) if modes.is_empty() || modes.get("form").is_some_and(Value::is_object) => {
            Host::Ask
        }
        Some(_) => Host::NotAsked("the client declared elicitation without forms"),
    };
    let Some(state) = params.get("requestState") else {
        return Ok(host);
    };

    let invalid = |message: &str| json!({ "code": -32602, "message": message });
    let state = state.as_str().unwrap_or("");
    if caller.spent.borrow().contains(state) || !live(&caller.key, state, question) {
        return Err(invalid(
            "That requestState is not one Tervin is waiting on: it was changed, it is older \
             than five minutes, it was already answered, or it was for another note or \
             project. No note was recorded. Call again without it to be asked again.",
        ));
    }
    let answered = match params.pointer(&format!("/inputResponses/{FORM}")) {
        // Retried without the answer: the revision has the server ask again.
        None if matches!(host, Host::Ask) => return Ok(host),
        None => {
            return Err(invalid(
                "The form that requestState came with was not answered, and this request \
                 does not declare that it can show another. No note was recorded.",
            ))
        }
        Some(answer) => match answer.get("action").and_then(Value::as_str) {
            Some("accept") => Host::Confirmed,
            Some("decline" | "cancel") => Host::Declined,
            _ => {
                return Err(invalid(
                    "An answer to the form is accept, decline or cancel. No note was \
                     recorded.",
                ))
            }
        },
    };
    caller.spent.borrow_mut().insert(state.to_string());
    Ok(answered)
}

/// The form a host is asked to show: `input_required`, with the note as it would be stored.
fn form(key: &[u8; 32], question: &Value, text: &str) -> Value {
    json!({
        "resultType": "input_required",
        "inputRequests": { FORM: {
            "method": "elicitation/create",
            "params": {
                "mode": "form",
                // Tervin's sentence first, so nothing in the note can be read as coming
                // before it.
                "message": format!(
                    "Tervin records this as a proposal; a person still approves it in \
                     Tervin. The note:\n\n{text}"
                ),
                // Nothing to fill in: the answer is the action.
                "requestedSchema": { "type": "object", "properties": {} },
            },
        }},
        "requestState": request_state(key, question),
    })
}

/// The tools [`SERVE_KEY`] switches.
const KNOWLEDGE_TOOLS: [&str; 3] = [APPEND, "tervin_knowledge_search", "tervin_memory_list"];

/// The answer one of [`KNOWLEDGE_TOOLS`] gets while [`SERVE_KEY`] is off or unreadable.
fn not_serving(store: &Store, name: &str) -> Option<Answer> {
    match store.kv_get(SERVE_KEY) {
        Ok(on) if on.as_deref() == Some("on") => None,
        Ok(_) => Some(Answer {
            recorded: Some(format!("mcp {name} refused: project knowledge is off")),
            ..refusal(NOT_SERVING.to_string())
        }),
        Err(e) => Some(unread_switch(e)),
    }
}

/// Nothing is served on a switch Tervin could not read, and nobody switched it off either.
fn unread_switch(e: block_engine::StoreError) -> Answer {
    failure(format!(
        "Tervin could not read whether this is switched on, so it served nothing: {e}"
    ))
}

/// The board, and the project the caller is standing in.
fn place(
    caller: &Caller,
) -> std::result::Result<(tervin_work::Store, String), crate::commands::CommandError> {
    let board = tervin_work::Store::open(&caller.data.join("board.sqlite3"))?;
    let root = crate::knowledge::project_of(
        &board,
        &git_service::GitService::new(),
        Path::new(&caller.cwd),
    )?;
    let project = crate::work::project_key(&root);
    Ok((board, project))
}

/// `tervin_memory_append`: ask the host where it can be asked, then record a proposal.
///
/// Everything Tervin would refuse is refused before anybody is asked, so no host shows
/// its user words that cannot be recorded, or a character that cannot be seen. `Err` is a
/// JSON-RPC error: a `requestState` that is not good, which leaves no note and no row.
fn append(
    store: &Store,
    caller: &Caller,
    modern: bool,
    params: &Value,
) -> std::result::Result<Answer, Value> {
    if let Some(refused) = not_serving(store, APPEND) {
        return Ok(refused);
    }
    let (board, project) = match place(caller) {
        Ok(place) => place,
        Err(e) => return Ok(failure(e.message)),
    };
    let said = params
        .pointer("/arguments/text")
        .and_then(Value::as_str)
        .unwrap_or("");
    let said = match tervin_work::note_text(said) {
        Ok(said) => said,
        Err(why) => return Ok(refusal(why)),
    };
    let question = question(&project, &said);
    let host = match host_says(caller, modern, params, &question)? {
        Host::Ask => {
            return Ok(match board.room_for_a_note(&project) {
                Ok(()) => Answer {
                    outcome: Outcome::Ok,
                    result: form(&caller.key, &question, &said),
                    recorded: None,
                },
                Err(e) => not_noted(e),
            })
        }
        Host::Declined => {
            return Ok(Answer {
                outcome: Outcome::Refused,
                result: text(
                    "Not proposed. The client answered the form with a decline or a cancel, \
                     so Tervin recorded no note.",
                ),
                recorded: Some("mcp tervin_memory_append declined by the client".to_string()),
            })
        }
        Host::Confirmed => "the client confirmed".to_string(),
        Host::NotAsked(why) => format!("no host confirmation: {why}"),
    };
    Ok(
        match board.propose_note(&project, &caller.name, &said, tervin_core::now()) {
            Ok(note) => Answer {
                outcome: Outcome::Ok,
                result: text(&format!(
                    "Proposed. A person decides in Tervin; this call does not wait, and \
                     nothing is written to the notes file until then.\nProject: {project}"
                )),
                recorded: Some(format!(
                    "mcp tervin_memory_append proposed {}; {host}",
                    note.id
                )),
            },
            Err(e) => not_noted(e),
        },
    )
}

/// The answer to a note the board did not take: refused where there is no room for it, and
/// failed where the board could not be read or written.
fn not_noted(e: tervin_work::WorkError) -> Answer {
    match e {
        tervin_work::WorkError::Invalid(why) => refusal(why),
        e => failure(e.to_string()),
    }
}

/// Answer one of [`KNOWLEDGE_TOOLS`]. While they are off nothing is opened.
fn knowledge_tool(store: &Store, caller: &Caller, name: &str, arguments: &Value) -> Answer {
    if let Some(refused) = not_serving(store, name) {
        return refused;
    }
    if name == APPEND {
        // No modern request, so nobody is asked and no state is read: it cannot refuse.
        let params = json!({ "arguments": arguments });
        return append(store, caller, false, &params)
            .unwrap_or_else(|error| failure(error["message"].to_string()));
    }
    match answer_from_knowledge(store, caller, name, arguments) {
        Ok(answer) => answer,
        Err(e) => failure(e.message),
    }
}

fn answer_from_knowledge(
    store: &Store,
    caller: &Caller,
    name: &str,
    arguments: &Value,
) -> std::result::Result<Answer, crate::commands::CommandError> {
    let (board, project) = place(caller)?;

    if name == "tervin_knowledge_search" {
        return knowledge_search(store, caller, &project, arguments);
    }

    let notes = board.notes(&project)?;
    let rows: Vec<Value> = notes
        .iter()
        .take(MOST_ROWS)
        .map(|note| {
            let mut row = json!({
                "id": note.id,
                "state": note.state,
                "created_at": note.created_at,
            });
            // A proposal's words are its author's, its name for itself included, and no
            // agent is shown them until a person has read them.
            if note.state == tervin_work::NoteState::Approved {
                row["author_kind"] = json!(note.author_kind);
                row["author_name"] = json!(note.author_name);
                row["text"] = json!(note.text);
            }
            row
        })
        .collect();
    Ok(Answer {
        outcome: Outcome::Ok,
        result: text(&format!(
            "{} of {} note(s) about {project}, newest first. An external author's name is \
             what it called itself.\n{}",
            rows.len(),
            notes.len(),
            serde_json::to_string_pretty(&rows).unwrap_or_else(|_| "[]".into())
        )),
        recorded: Some("mcp tervin_memory_list".to_string()),
    })
}

/// Passages of the caller's project, behind the third switch and the project's own.
fn knowledge_search(
    store: &Store,
    caller: &Caller,
    project: &str,
    arguments: &Value,
) -> std::result::Result<Answer, crate::commands::CommandError> {
    let query = arguments.get("query").and_then(Value::as_str).unwrap_or("");
    let mut cut = query.len().min(QUERY_IN_LEDGER);
    while !query.is_char_boundary(cut) {
        cut -= 1;
    }
    let recorded = |count: &str| {
        Some(format!(
            "mcp tervin_knowledge_search {:?}: {count}",
            &query[..cut]
        ))
    };
    match store.kv_get(PASSAGES_KEY) {
        Ok(on) if on.as_deref() == Some("on") => {}
        Ok(_) => {
            return Ok(Answer {
                recorded: recorded("refused, passages are off"),
                ..refusal(NO_PASSAGES.to_string())
            })
        }
        Err(e) => return Ok(unread_switch(e)),
    }
    match crate::knowledge::indexing_switch(store, project) {
        Ok(true) => {}
        Ok(false) => {
            return Ok(Answer {
                recorded: recorded("refused, the project is not indexed"),
                ..refusal(format!(
                    "{project} is not indexed. A person switches search on for it in Tervin's \
                     Diagnostics, Project search, and the index is built then (knowledge_reindex)."
                ))
            })
        }
        Err(e) => return Ok(unread_switch(e)),
    }
    let db = caller.data.join("knowledge.sqlite3");
    let found = match crate::knowledge::indexed_passages(&db, project, query, false) {
        Ok(found) => found,
        // Switched on and not indexed yet: nothing went wrong.
        Err(e) if e.code == "not_indexed" => {
            return Ok(Answer {
                recorded: recorded("refused, the project is not indexed yet"),
                ..refusal(e.message)
            })
        }
        Err(e) => {
            return Ok(Answer {
                recorded: recorded(&format!("failed, {}", e.code)),
                ..failure(e.message)
            })
        }
    };
    Ok(Answer {
        outcome: Outcome::Ok,
        result: text(&format!(
            "{} passage(s) of {project}, best first, as the files were when last indexed.\n{}",
            found.len(),
            serde_json::to_string_pretty(&found).unwrap_or_else(|_| "[]".into())
        )),
        recorded: recorded(&format!("{} passage(s)", found.len())),
    })
}

/// Answer one tool call.
///
/// Pure but for what it reads, so the protocol can be driven in a test without a
/// window, a socket, or a subprocess.
pub fn call_tool(store: &Store, caller: &Caller, name: &str, arguments: &Value) -> Answer {
    match name {
        "tervin_recent_runs" => {
            let failed_only = arguments
                .get("failed_only")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let asked = arguments
                .get("limit")
                .and_then(Value::as_u64)
                .unwrap_or(MOST_ROWS as u64) as usize;
            let limit = asked.clamp(1, MOST_ROWS);

            // Read more than asked for when filtering, so `failed_only` with a small
            // limit does not return two rows because the newest hundred happened to
            // succeed. Still bounded: the ceiling is the ceiling.
            let read = if failed_only { MOST_ROWS } else { limit };
            let rows = match store.recent_runs(read) {
                Ok(rows) => rows,
                // Said rather than swallowed. An agent told "no runs" when the database
                // would not open would conclude the machine had done nothing.
                Err(e) => return failure(format!("Tervin could not read its ledger: {e}")),
            };
            let rows: Vec<Value> = rows
                .iter()
                .filter(|s| !failed_only || went_wrong(&s.run))
                .take(limit)
                .map(crate::disclosure::run_row)
                .collect();

            let note = if asked > MOST_ROWS {
                format!(" {asked} were asked for and this server returns at most {MOST_ROWS}.")
            } else {
                String::new()
            };
            Answer {
                outcome: Outcome::Ok,
                result: text(&format!(
                    "{} run(s), newest first.{note}\n{}",
                    rows.len(),
                    serde_json::to_string_pretty(&rows).unwrap_or_else(|_| "[]".into())
                )),
                recorded: Some(format!(
                    "mcp tervin_recent_runs limit={limit} failed_only={failed_only}"
                )),
            }
        }
        "tervin_verify_ledger" => {
            let said = match store.verify_ledger() {
                Ok(block_engine::run::Verification::Intact { checked, head }) => format!(
                    "Intact. {checked} row(s) checked{}; every seal agrees with the row \
                     before it, and the last row is the end the ledger recorded. \
                     Tamper-evident, not signed: \
                     anything that can write Tervin's database can also recompute the chain.",
                    head.map(|head| format!(", up to row {} with seal {}", head.seq, head.hash))
                        .unwrap_or_default()
                ),
                Ok(block_engine::run::Verification::Broken {
                    checked,
                    at_seq,
                    detail,
                    ..
                }) => format!(
                    "Broken at row {at_seq}: {detail} The {checked} row(s) before it \
                     verify. Only the first disagreement is reported, because every row \
                     after a break fails too."
                ),
                // Its own sentence, never folded into the one above. "Somebody changed
                // this row" and "this row's seal cannot decide either way" are different
                // facts, and the second is the weaker one: the row may never have been
                // touched. An agent told the stronger fact would report a tampered
                // history on evidence nobody has.
                Ok(block_engine::run::Verification::Unsealable {
                    checked,
                    at_seq,
                    detail,
                    ..
                }) => format!(
                    "Undecidable at row {at_seq}: {detail} The {checked} row(s) before \
                     it verify. This is not a broken seal: nothing here says the row was \
                     changed, only that its seal cannot say it was not."
                ),
                // Not broken and not intact: the seal is over a word this build does not
                // hold, so nothing here can check it (#195, #304).
                Ok(block_engine::run::Verification::Unreadable {
                    checked,
                    at_seq,
                    detail,
                    ..
                }) => format!(
                    "Unreadable at row {at_seq}: {detail}. The {checked} row(s) before it \
                     verify. Nothing here says the row was changed, only that this build \
                     cannot check it."
                ),
                // A disagreement and not a cause: a cut, a rewritten record of the end and
                // both read the same from here (#155).
                Ok(block_engine::run::Verification::EndMismatch {
                    checked, detail, ..
                }) => format!(
                    "The end does not match its record: {detail}. All {checked} row(s) present \
                     verify against each other; what disagrees is where the ledger ends."
                ),
                Err(e) => return failure(format!("Tervin could not read its ledger: {e}")),
            };
            Answer {
                outcome: Outcome::Ok,
                result: text(&said),
                recorded: Some("mcp tervin_verify_ledger".to_string()),
            }
        }
        "tervin_fleet_status" => {
            let threads = match store.list_threads(MOST_ROWS) {
                Ok(threads) => threads,
                Err(e) => return failure(format!("Tervin could not read its Threads: {e}")),
            };
            let plans = crate::disclosure::plans_among(store, &threads);
            let rows: Vec<Value> = threads
                .iter()
                .map(|thread| {
                    let planned = plans.contains(thread.id.as_str());
                    let mut row = crate::disclosure::thread_row(thread, planned);
                    row["as_of"] = json!(AS_LAST_WRITTEN);
                    row
                })
                .collect();
            Answer {
                outcome: Outcome::Ok,
                result: text(&format!(
                    "{} Thread(s), newest first, {MOST_ROWS} at most.\n{}",
                    rows.len(),
                    serde_json::to_string_pretty(&rows).unwrap_or_else(|_| "[]".into())
                )),
                recorded: Some("mcp tervin_fleet_status".to_string()),
            }
        }
        _ if KNOWLEDGE_TOOLS.contains(&name) => knowledge_tool(store, caller, name, arguments),
        // Refused by name. A server that answered an unknown tool with something
        // plausible would be inviting a client to depend on a tool it does not have.
        other => Answer {
            outcome: Outcome::Refused,
            result: json!({
                "isError": true,
                "content": [{ "type": "text", "text": format!("Tervin has no tool called {other}.") }]
            }),
            recorded: None,
        },
    }
}

/// A successful tool result carrying one block of text.
fn text(body: &str) -> Value {
    json!({ "content": [{ "type": "text", "text": body }], "isError": false })
}

/// A tool result that reports a failure to the model rather than to the transport.
///
/// `isError` inside the result rather than a JSON-RPC error, which is the specification's
/// own split: a protocol error is the client's problem and a tool that could not do its
/// job is the model's. A model told "method not found" cannot recover; one told the
/// ledger would not open can say so.
fn failure(why: String) -> Answer {
    Answer {
        result: json!({ "isError": true, "content": [{ "type": "text", "text": why }] }),
        outcome: Outcome::Failed,
        recorded: None,
    }
}

/// The answer to a call Tervin did not carry out because of a switch, a limit or what it held.
fn refusal(why: String) -> Answer {
    Answer {
        outcome: Outcome::Refused,
        ..failure(why)
    }
}

/// Bytes of a refusal's reason kept in a Ledger row. Enough for every sentence here.
const REASON_IN_LEDGER: usize = 300;

/// The Ledger line for `name`'s answer, or `None` where the call leaves no row.
fn intent_of(name: &str, answer: &Answer) -> Option<String> {
    if answer.recorded.is_some() || answer.outcome == Outcome::Ok {
        return answer.recorded.clone();
    }
    // A name Tervin does not have is the client's own text, and no tool of Tervin's was called.
    tools()
        .as_array()?
        .iter()
        .find(|tool| tool["name"] == name)?;
    // A fault's own words can carry what a database held, and this row is served to others and
    // cannot be taken back.
    if answer.outcome != Outcome::Refused {
        return Some(format!("mcp {name} {}", answer.outcome.as_str()));
    }
    let why = answer.result["content"][0]["text"].as_str().unwrap_or("");
    let mut cut = why.len().min(REASON_IN_LEDGER);
    while !why.is_char_boundary(cut) {
        cut -= 1;
    }
    Some(format!(
        "mcp {name} {}: {}",
        answer.outcome.as_str(),
        &why[..cut]
    ))
}

/// Record an answered call in the ledger, as an external actor.
///
/// **The condition `EXTENSIBILITY.md` asks for, met literally.** An outside caller is a
/// named actor in the Ledger and never the user: `external tool "mcp"` reads as exactly
/// the self-report it is, because a process on the other end of a pipe cannot prove who
/// it is — only that it runs as this user.
///
/// [`Gate::Ungated`] rather than anything stronger, and it is accurate: nothing was
/// classified because nothing was done. A read is not an action. A refused call is the
/// exception: Tervin held it, and a switch, a limit or the answer to its form stopped it.
fn record(store: &Store, intent: &str, outcome: Outcome, cwd: &str) {
    let at = tervin_core::now();
    let run = Run {
        id: tervin_core::RunId::new(),
        parent_id: None,
        actor: Actor::External {
            tool: "mcp".to_string(),
        },
        intent: intent.to_string(),
        cwd: cwd.to_string(),
        repo_root: None,
        worktree: None,
        branch: None,
        started_at: at,
        ended_at: at,
        // Nothing ran, so nothing exited. Not zero.
        exit_code: None,
        outcome,
        gate: match outcome {
            Outcome::Refused => Gate::EnforcedDeny,
            _ => Gate::Ungated,
        },
        thread_id: None,
        block_id: None,
        cost_json: None,
        // A read over a pipe is nobody's card. An MCP client has no way to name a Task
        // or a Spec, and would not be believed if it did, which is the same reason its
        // actor is recorded as a self-report.
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    if let Err(e) = store.append_run(&run) {
        tracing::warn!("an MCP call could not be recorded in the ledger: {e}");
    }
}

/// Whether the user has switched this on.
pub fn enabled(store: &Store) -> bool {
    matches!(
        store.kv_get(ENABLED_KEY).ok().flatten().as_deref(),
        Some("on")
    )
}

/// Handle one JSON-RPC request and produce the reply, or `None` for a notification.
///
/// Notifications — a request with no `id` — are answered with nothing, which the
/// specification requires and which a server that replied anyway would violate on
/// `notifications/initialized`, the very first thing every client sends after handshaking.
///
/// **Dual-era, decided per request.** A request whose `_meta` names
/// `io.modelcontextprotocol/protocolVersion` is modern (2026-07-28) and is answered
/// statelessly; anything else, `initialize` included, is legacy (2025-06-18) and gets
/// exactly the answers this server gave before the modern revision existed. The revision
/// allows one stdio process to serve both, and Claude Code and Codex still handshake.
pub fn handle(store: &Store, caller: &mut Caller, request: &Value) -> Option<Value> {
    let id = request.get("id").cloned();
    let method = request.get("method").and_then(Value::as_str).unwrap_or("");
    let is_notification = id.is_none();
    let asked = request
        .pointer("/params/_meta/io.modelcontextprotocol~1protocolVersion")
        .and_then(Value::as_str);

    // A modern request at a version this server does not speak is refused before it is
    // read, with both lists, so the client can retry at one it can use. Before the switch
    // too: it is pure protocol and writes nothing.
    let modern = match asked {
        _ if method == "initialize" => false,
        None => false,
        Some(PROTOCOL_VERSION) => true,
        Some(LEGACY_PROTOCOL_VERSION) => false,
        Some(other) => {
            return (!is_notification).then(|| {
                json!({ "jsonrpc": "2.0", "id": id, "error": {
                    "code": UNSUPPORTED_PROTOCOL_VERSION,
                    "message": format!(
                        "Tervin's MCP server speaks {PROTOCOL_VERSION} and \
                         {LEGACY_PROTOCOL_VERSION}, not {other}."
                    ),
                    "data": { "supported": SUPPORTED_VERSIONS, "requested": other },
                }})
            });
        }
    };

    // Admission. The switch is read for every request and before anything that writes,
    // so a request admitted after the person switched it off records nothing, not even
    // the client's version, and reaches no tool. A read that fails is off.
    if !enabled(store) {
        if is_notification {
            return None;
        }
        // The methods the match below answers. Anything else keeps its -32601, so being
        // off does not blur which revision defines what.
        let supported = matches!(
            (method, modern),
            ("initialize" | "tools/list" | "tools/call", _)
                | ("ping", false)
                | ("server/discover", true)
        );
        let error = if supported {
            json!({
                "code": SWITCHED_OFF_CODE,
                "message": SWITCHED_OFF,
                "data": { "switchedOff": true },
            })
        } else {
            unimplemented(method)
        };
        return Some(json!({ "jsonrpc": "2.0", "id": id, "error": error }));
    }

    caller.named(request);
    if method == "initialize" {
        let requested = request
            .pointer("/params/protocolVersion")
            .and_then(Value::as_str);
        caller.handshake_elicits = request
            .pointer("/params/capabilities/elicitation")
            .is_some_and(Value::is_object);
        record_seen(store, requested, LEGACY_PROTOCOL_VERSION);
    } else if modern {
        record_seen(store, asked, PROTOCOL_VERSION);
    }

    let result = match method {
        "initialize" => Ok(json!({
            "protocolVersion": LEGACY_PROTOCOL_VERSION,
            // Tools and nothing else. Declaring resources or prompts a server does not
            // serve is the fake feature parity the design brief rejects, in a handshake.
            "capabilities": { "tools": {} },
            "serverInfo": server_info(),
            "_meta": { CONTRACT_META: crate::ctl::discovery::CONTRACT },
        })),
        // Removed by the modern revision, so a modern `ping` falls through to -32601.
        "ping" if !modern => Ok(json!({})),
        "server/discover" if modern => Ok(json!({
            "supportedVersions": SUPPORTED_VERSIONS,
            "capabilities": { "tools": {} },
            "ttlMs": TOOLS_TTL_MS,
            "cacheScope": "private",
        })),
        "tools/list" if modern => Ok(json!({
            "tools": tools(),
            "ttlMs": TOOLS_TTL_MS,
            // One person's ledger: no shared cache may serve it to anybody else.
            "cacheScope": "private",
        })),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => {
            let params = request.get("params").cloned().unwrap_or(Value::Null);
            let name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let arguments = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let answer = if name == APPEND {
                append(store, caller, modern, &params)
            } else {
                Ok(call_tool(store, caller, name, &arguments))
            };
            answer.map(|answer| {
                if let Some(intent) = intent_of(name, &answer) {
                    record(store, &intent, answer.outcome, &caller.cwd);
                }
                answer.result
            })
        }
        other => Err(unimplemented(other)),
    };

    if is_notification {
        return None;
    }
    Some(match result {
        Ok(mut result) => {
            // Every modern result says what kind it is and who answered; a legacy client
            // was never told about either field and is not sent them. A form has said
            // already that it is not complete.
            if modern {
                if result.get("resultType").is_none() {
                    result["resultType"] = json!("complete");
                }
                result["_meta"] = json!({
                    "io.modelcontextprotocol/serverInfo": server_info(),
                    CONTRACT_META: crate::ctl::discovery::CONTRACT,
                });
            }
            json!({ "jsonrpc": "2.0", "id": id, "result": result })
        }
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    })
}

/// A method refused by name. A server that quietly returned an empty result for an
/// unimplemented method would make a client believe it had been understood.
fn unimplemented(method: &str) -> Value {
    json!({
        "code": -32601,
        "message": format!("Tervin's MCP server does not implement {method}."),
    })
}

/// Serve the protocol over a reader and a writer until the reader ends.
///
/// Takes the streams rather than reaching for `stdin`, so the tests drive the real
/// protocol over real pipes rather than asserting about a function that would have
/// written to a terminal.
///
/// A line that is not UTF-8 or not JSON is answered with a parse error and the loop
/// continues: one malformed message is not a reason to drop a session, and a client that
/// sent it is better told than left waiting. A line longer than [`MAX_LINE_BYTES`] is
/// answered once and ends the session with `InvalidData`, because its tail was never read
/// and could only be misread as a next request.
pub fn serve(
    store: &Store,
    mut caller: Caller,
    mut input: impl BufRead,
    mut output: impl Write,
) -> std::io::Result<()> {
    let parse_error = |message: String| {
        json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": { "code": -32700, "message": message },
        })
    };
    loop {
        let mut line: Vec<u8> = Vec::new();
        // Bounded per line, as `ctl` is: the +1 is how "exactly at the bound" is told
        // from "past it", and a client that never sends a newline stops there.
        if (&mut input)
            .take(MAX_LINE_BYTES as u64 + 1)
            .read_until(b'\n', &mut line)?
            == 0
        {
            return Ok(());
        }
        if line.len() > MAX_LINE_BYTES {
            let refused = format!(
                "Tervin's MCP server refused a line over {MAX_LINE_BYTES} bytes and ended \
                 the session."
            );
            let reply = json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32600, "message": refused },
            });
            writeln!(output, "{reply}")?;
            output.flush()?;
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                refused,
            ));
        }
        // Strict, never lossy: a malformed byte inside a JSON string must not turn into
        // an accepted request. The line kept its newline, so the next one is still framed.
        let reply = match std::str::from_utf8(&line) {
            Err(e) => Some(parse_error(format!("not UTF-8: {e}"))),
            Ok(text) if text.trim().is_empty() => continue,
            Ok(text) => match serde_json::from_str::<Value>(text) {
                Ok(request) => handle(store, &mut caller, &request),
                Err(e) => Some(parse_error(format!("not JSON: {e}"))),
            },
        };
        if let Some(reply) = reply {
            writeln!(output, "{reply}")?;
            // Flushed per message. A client is waiting on this line before it sends the
            // next one, so a buffered reply is a handshake that never completes.
            output.flush()?;
        }
    }
}

/// `tervin mcp`, the whole of the subcommand.
///
/// Returns `None` for any other word, so `main` hands the arguments on. Answered before
/// the app starts, for the reason `ctl` is: an MCP client starts this process to ask a
/// question, and a second workspace window opening to answer it is not what anybody
/// configured.
///
/// The database is opened read-write rather than read-only, because answering is
/// recorded — an outside caller is a named actor in the Ledger. That is also why this
/// cannot run while the workspace holds the same file for writing on some platforms; a
/// failure to open is reported to the client as a refusal rather than a crash.
pub fn run_subcommand(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    if first != crate::cli::WORD_MCP {
        return None;
    }
    // No verbs and no flags. A word after `mcp` is a typo for nothing, and carrying on
    // past it would serve a client that thinks it asked for something else.
    if !rest.is_empty() {
        eprintln!(
            "tervin mcp takes no arguments; an MCP client speaks to it over stdin and stdout."
        );
        return Some(crate::cli::EXIT_USAGE);
    }

    let store = match Store::open(&tervin_core::paths::workspace_db()) {
        Ok(store) => store,
        Err(e) => {
            eprintln!("tervin mcp: could not open the workspace database: {e}");
            return Some(crate::cli::EXIT_FAILED);
        }
    };
    if !enabled(&store) {
        // On stderr and refused, rather than served empty. A client told nothing has run
        // would conclude the machine had done nothing; a client told the server is off
        // can say so to the person who configured it.
        eprintln!("{SWITCHED_OFF}");
        return Some(crate::cli::EXIT_FAILED);
    }

    let cwd = std::env::current_dir()
        .map(|p| p.display().to_string())
        .unwrap_or_default();
    let mut caller = Caller::new(tervin_core::paths::data_dir(), cwd);
    // Only a Thread's processes have it, never a pane's. One that sets it itself is asked nothing and
    // proposes as a client without forms does: a person still decides.
    caller.unattended = std::env::var("TERVIN_AGENT").is_ok_and(|agent| agent == "claude-code");
    let stdin = std::io::stdin();
    let served = serve(&store, caller, stdin.lock(), std::io::stdout());
    Some(match served {
        Ok(()) => crate::cli::EXIT_OK,
        Err(e) => {
            eprintln!("tervin mcp: {e}");
            crate::cli::EXIT_FAILED
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::run::Verification;

    fn store() -> (Store, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("workspace.sqlite3")).unwrap();
        (store, dir)
    }

    fn ran(store: &Store, intent: &str, outcome: Outcome, gate: Gate) {
        let at = tervin_core::now();
        store
            .append_run(&Run {
                id: tervin_core::RunId::new(),
                parent_id: None,
                actor: Actor::Human,
                intent: intent.to_string(),
                cwd: "/tmp/project".to_string(),
                repo_root: None,
                worktree: None,
                branch: Some("main".to_string()),
                started_at: at,
                ended_at: at,
                exit_code: if matches!(outcome, Outcome::Ok) {
                    Some(0)
                } else {
                    None
                },
                outcome,
                gate,
                thread_id: None,
                block_id: None,
                cost_json: None,
                task_id: None,
                spec_hash: None,
                role_id: None,
                role_name: None,
            })
            .unwrap();
    }

    /// Drive the real protocol over real pipes, the way a client does, with the server
    /// switched on: it is read for every request, and off refuses them all.
    fn converse(store: &Store, requests: &[Value]) -> Vec<Value> {
        converse_as(store, nobody(), requests)
    }

    /// A caller in a directory that is not there, with no data directory to read.
    fn nobody() -> Caller {
        Caller::new("/tmp/no-such-data".into(), "/tmp/project".into())
    }

    fn converse_as(store: &Store, caller: Caller, requests: &[Value]) -> Vec<Value> {
        store.kv_set(ENABLED_KEY, "on").unwrap();
        let input: String = requests
            .iter()
            .map(|r| format!("{r}\n"))
            .collect::<Vec<_>>()
            .join("");
        let mut output: Vec<u8> = Vec::new();
        serve(store, caller, std::io::Cursor::new(input), &mut output).unwrap();
        String::from_utf8(output)
            .unwrap()
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| serde_json::from_str(l).expect("every reply is JSON"))
            .collect()
    }

    #[test]
    fn a_client_can_handshake_and_list_what_is_offered() {
        let (store, _dir) = store();
        let replies = converse(
            &store,
            &[
                json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
                json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
                json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}),
            ],
        );

        // Two replies for three messages: the notification is answered with nothing,
        // which the specification requires and which is the first thing every client
        // sends after handshaking.
        assert_eq!(replies.len(), 2, "{replies:?}");
        assert_eq!(
            replies[0]["result"]["protocolVersion"],
            LEGACY_PROTOCOL_VERSION
        );
        assert_eq!(replies[0]["result"]["serverInfo"]["name"], "tervin");
        // Tools and nothing else. Declaring a capability that is not served is fake
        // feature parity in a handshake.
        assert!(replies[0]["result"]["capabilities"]["tools"].is_object());
        assert!(replies[0]["result"]["capabilities"]["resources"].is_null());

        let names: Vec<&str> = replies[1]["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            vec![
                "tervin_recent_runs",
                "tervin_verify_ledger",
                "tervin_fleet_status",
                "tervin_memory_append",
                "tervin_knowledge_search",
                "tervin_memory_list",
            ]
        );
    }

    #[test]
    fn the_advertised_tools_are_exactly_the_ones_that_answer() {
        // Two lists that must not disagree: a tool advertised and unimplemented is a
        // client depending on something that is not there.
        let (store, _dir) = store();
        for tool in tools().as_array().unwrap() {
            let name = tool["name"].as_str().unwrap();
            let answer = call_tool(&store, &nobody(), name, &json!({}));
            // Switched off is an answer. Not being there is what this is about.
            let unswitched = !KNOWLEDGE_TOOLS.contains(&name);
            assert_eq!(
                answer.result["isError"],
                json!(!unswitched),
                "{name} is advertised and refuses to run"
            );
            assert_eq!(
                answer.result["content"][0]["text"] == NOT_SERVING,
                !unswitched,
                "{name}"
            );
        }
        let unknown = call_tool(&store, &nobody(), "tervin_run_command", &json!({}));
        assert_eq!(unknown.result["isError"], json!(true));
        assert!(unknown.recorded.is_none(), "a refused call recorded a run");
    }

    #[test]
    fn what_it_hands_over_carries_no_output_no_files_and_no_environment() {
        // CLAUDE.md's egress rule, asserted on the wire rather than trusted to review.
        // A ledger row is a fact about the machine's history; output and file contents
        // are its contents, and this surface has no business with them.
        let (store, _dir) = store();
        ran(&store, "cargo test", Outcome::Failed, Gate::Ungated);
        let answer = call_tool(&store, &nobody(), "tervin_recent_runs", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();

        for forbidden in [
            "output",
            "stdout",
            "stderr",
            "env",
            "scrollback",
            "contents",
        ] {
            assert!(
                !body.contains(&format!("\"{forbidden}\"")),
                "a ledger row sent a `{forbidden}` field"
            );
        }
        assert!(body.contains("cargo test"), "{body}");
    }

    #[test]
    fn a_refusal_is_handed_over_too_and_says_it_never_ran() {
        // The half shell history cannot contain. An agent asking what happened needs to
        // know its last attempt was refused rather than that it silently did nothing.
        let (store, _dir) = store();
        ran(&store, "rm -rf /", Outcome::Refused, Gate::EnforcedDeny);
        let answer = call_tool(&store, &nobody(), "tervin_recent_runs", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("rm -rf /"));
        assert!(body.contains("refused"));
        assert!(body.contains("enforced_deny"));
    }

    #[test]
    fn whether_a_gate_was_real_is_stated_rather_than_left_to_be_inferred() {
        // The one thing an agent must not get wrong about Tervin. A client that had to
        // know the gate vocabulary to work it out would eventually guess.
        let (store, _dir) = store();
        ran(&store, "npm install", Outcome::Ok, Gate::Observed);
        let answer = call_tool(&store, &nobody(), "tervin_recent_runs", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("\"was_enforceable\": false"), "{body}");
    }

    #[test]
    fn asking_for_what_went_wrong_includes_the_runs_nobody_saw_end() {
        // `Unobserved` is not a failure and is exactly what "what went wrong" wants.
        // Excluding it would hide the shell that died mid-build.
        let (store, _dir) = store();
        ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        ran(&store, "make", Outcome::Unobserved, Gate::Ungated);
        ran(&store, "cargo build", Outcome::Failed, Gate::Ungated);

        let answer = call_tool(
            &store,
            &nobody(),
            "tervin_recent_runs",
            &json!({ "failed_only": true }),
        );
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("make"));
        assert!(body.contains("cargo build"));
        assert!(
            !body.contains("\"intent\": \"ls\""),
            "a success was returned: {body}"
        );
    }

    #[test]
    fn a_filter_reads_past_the_limit_so_a_small_ask_is_not_answered_with_nothing() {
        // `failed_only` with limit 2, where the newest rows all succeeded. Reading only
        // the newest two and then filtering would answer "nothing went wrong" on a
        // machine where something did.
        let (store, _dir) = store();
        ran(&store, "boom", Outcome::Failed, Gate::Ungated);
        for _ in 0..5 {
            ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        }
        let answer = call_tool(
            &store,
            &nobody(),
            "tervin_recent_runs",
            &json!({ "failed_only": true, "limit": 2 }),
        );
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("boom"), "{body}");
    }

    #[test]
    fn an_ask_larger_than_the_ceiling_is_capped_and_the_answer_says_so() {
        // Silently returning fewer rows than asked for reads as "that is all there is".
        let (store, _dir) = store();
        ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        let answer = call_tool(
            &store,
            &nobody(),
            "tervin_recent_runs",
            &json!({ "limit": 5000 }),
        );
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains(&MOST_ROWS.to_string()), "{body}");
        assert!(body.contains("asked for"), "{body}");
    }

    #[test]
    fn every_answered_call_is_a_named_external_actor_in_the_ledger_and_never_the_user() {
        // `EXTENSIBILITY.md`'s third condition, met literally. A process on the other end
        // of a pipe cannot prove who it is, so the ledger records the claim as a claim.
        let (store, _dir) = store();
        ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        let before = store.recent_runs(50).unwrap().len();

        converse(
            &store,
            &[json!({
                "jsonrpc":"2.0","id":1,"method":"tools/call",
                "params": {"name":"tervin_recent_runs","arguments":{}}
            })],
        );

        let after = store.recent_runs(50).unwrap();
        assert_eq!(after.len(), before + 1, "the call was not recorded");
        let newest = &after[0].run;
        assert_eq!(
            newest.actor,
            Actor::External {
                tool: "mcp".to_string()
            },
            "an outside caller was recorded as somebody else"
        );
        assert_ne!(newest.actor, Actor::Human);
        // Ungated is accurate: nothing was classified because nothing was done.
        assert_eq!(newest.gate, Gate::Ungated);
        assert_eq!(newest.exit_code, None, "nothing ran, so nothing exited");
        // And recording a read must not break the seal it may be asked to verify.
        assert!(matches!(
            store.verify_ledger().unwrap(),
            Verification::Intact { .. }
        ));
    }

    #[test]
    fn verifying_the_ledger_over_the_protocol_never_calls_it_signed_or_proof() {
        // The same restraint the Ledger surface is held to. A model told a local file is
        // "proof" will repeat that to a person.
        let (store, _dir) = store();
        ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        let answer = call_tool(&store, &nobody(), "tervin_verify_ledger", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("Intact"));
        assert!(body.contains("Tamper-evident, not signed"));
        assert!(
            !body.to_lowercase().contains("proof against a determined") || body.contains("not")
        );
        assert!(!body.contains("guarantee"));
    }

    #[test]
    fn verifying_the_ledger_over_the_protocol_names_a_cut_at_the_tail() {
        // An agent repeats "Intact." as "complete", so a cut must not answer intact, and
        // the description must say the end is checked against a record that can itself
        // be rewritten (#155).
        let (store, dir) = store();
        for intent in ["ls", "pwd", "id"] {
            ran(&store, intent, Outcome::Ok, Gate::Ungated);
        }
        let other = rusqlite::Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        other
            .execute_batch("DROP TRIGGER runs_refuse_delete; DELETE FROM runs WHERE seq > 1;")
            .unwrap();
        let answer = call_tool(&store, &nobody(), "tervin_verify_ledger", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(
            body.starts_with("The end does not match its record"),
            "{body}"
        );
        assert!(
            body.contains("row 3 as its last, and row 1 is last now"),
            "{body}"
        );

        let listed = tools();
        let described = listed
            .as_array()
            .unwrap()
            .iter()
            .find(|tool| tool["name"] == "tervin_verify_ledger")
            .and_then(|tool| tool["description"].as_str())
            .unwrap();
        assert!(
            described.contains("rows removed from the end are named"),
            "{described}"
        );
        assert!(
            described.contains("can be rewritten as well"),
            "{described}"
        );
        assert!(
            !described.contains("did not know how"),
            "the description still says an intact result rules out an edit: {described}"
        );
    }

    #[test]
    fn an_unimplemented_method_is_refused_by_name_rather_than_answered_emptily() {
        let (store, _dir) = store();
        let replies = converse(
            &store,
            &[json!({"jsonrpc":"2.0","id":9,"method":"resources/list"})],
        );
        assert_eq!(replies[0]["error"]["code"], json!(-32601));
        assert!(replies[0]["error"]["message"]
            .as_str()
            .unwrap()
            .contains("resources/list"));
    }

    #[test]
    fn one_malformed_line_is_answered_and_the_session_carries_on() {
        // A client that sent a bad line is better told than left waiting, and dropping
        // the session over it would lose every message after it.
        let (store, _dir) = store();
        store.kv_set(ENABLED_KEY, "on").unwrap();
        let input = "{not json\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"ping\"}\n";
        let mut output: Vec<u8> = Vec::new();
        serve(&store, nobody(), std::io::Cursor::new(input), &mut output).unwrap();
        let replies: Vec<Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .filter(|l| !l.trim().is_empty())
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(replies.len(), 2);
        assert_eq!(replies[0]["error"]["code"], json!(-32700));
        assert!(
            replies[1]["result"].is_object(),
            "the session did not continue"
        );
    }

    /// A store with one run in its Ledger and the server switched on, and the path a
    /// second connection opens it by.
    fn switched_on() -> (Store, tempfile::TempDir, std::path::PathBuf) {
        let (store, dir) = store();
        ran(&store, "ls", Outcome::Ok, Gate::Ungated);
        store.kv_set(ENABLED_KEY, "on").unwrap();
        let path = dir.path().join("workspace.sqlite3");
        (store, dir, path)
    }

    /// What a refused request must leave as it was: the Ledger's length and head, and the
    /// last client version Settings draws.
    fn written(store: &Store) -> (usize, Option<String>, Option<String>) {
        let runs = store.recent_runs(10_000).unwrap();
        let head = runs.first().map(|r| r.hash.clone());
        (runs.len(), head, store.kv_get(SEEN_KEY).unwrap())
    }

    /// `serve` on its own thread over a real socket pair, with its own connection to the
    /// database file, the way `tervin mcp` serves a client.
    struct Session {
        client: std::os::unix::net::UnixStream,
        replies: std::io::BufReader<std::os::unix::net::UnixStream>,
        server: std::thread::JoinHandle<std::io::Result<()>>,
    }

    impl Session {
        fn start(db: &std::path::Path) -> Session {
            let (client, end) = std::os::unix::net::UnixStream::pair().unwrap();
            // A failing test fails rather than waiting on a reply that never comes.
            client
                .set_read_timeout(Some(std::time::Duration::from_secs(10)))
                .unwrap();
            let db = db.to_path_buf();
            let server = std::thread::spawn(move || {
                let store = Store::open(&db).unwrap();
                let input = std::io::BufReader::new(end.try_clone().unwrap());
                serve(&store, nobody(), input, end)
            });
            let replies = std::io::BufReader::new(client.try_clone().unwrap());
            Session {
                client,
                replies,
                server,
            }
        }

        fn send(&mut self, request: &Value) {
            writeln!(self.client, "{request}").unwrap();
        }

        fn send_bytes(&mut self, bytes: &[u8]) {
            self.client.write_all(bytes).unwrap();
        }

        fn reply(&mut self) -> Value {
            let mut line = String::new();
            let read = self
                .replies
                .read_line(&mut line)
                .expect("no reply arrived in time");
            assert!(read > 0, "the session ended without a reply");
            serde_json::from_str(&line).expect("every reply is JSON")
        }

        /// The session's end, as `serve` returned it, after checking nothing more was
        /// written. The client's write side is still open, so this cannot be end-of-file.
        fn ended(mut self) -> std::io::Result<()> {
            let mut rest = String::new();
            let read = self
                .replies
                .read_line(&mut rest)
                .expect("the server neither replied nor ended");
            assert_eq!(
                read, 0,
                "a reply after the session should have ended: {rest}"
            );
            let ended = self.server.join().unwrap();
            drop(self.client);
            ended
        }
    }

    fn modern_meta() -> Value {
        json!({ "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION })
    }

    /// The switched-off error, and nothing a tool would have said.
    fn assert_switched_off(reply: &Value, id: Value) {
        assert_eq!(reply["id"], id, "{reply}");
        assert_eq!(reply["error"]["code"], json!(SWITCHED_OFF_CODE), "{reply}");
        assert_eq!(reply["error"]["message"], json!(SWITCHED_OFF), "{reply}");
        assert_eq!(
            reply["error"]["data"]["switchedOff"],
            json!(true),
            "{reply}"
        );
        assert!(reply.get("result").is_none(), "tool data was sent: {reply}");
    }

    /// A legacy `ping` padded with spaces to exactly `len` bytes, newline included.
    fn ping_of_length(id: u64, len: usize) -> Vec<u8> {
        let mut line = json!({"jsonrpc":"2.0","id":id,"method":"ping"})
            .to_string()
            .into_bytes();
        line.resize(len - 1, b' ');
        line.push(b'\n');
        line
    }

    #[test]
    fn a_call_made_after_the_switch_goes_off_is_refused_and_says_the_server_is_off() {
        let (store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        session.send(&json!({"jsonrpc":"2.0","id":1,"method":"initialize",
            "params":{"protocolVersion":LEGACY_PROTOCOL_VERSION}}));
        assert!(session.reply()["result"].is_object());
        session.send(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}));

        // Through a second connection to the same file, as Settings writes it.
        store.kv_set(ENABLED_KEY, "off").unwrap();
        let before = written(&store);
        session.send(&json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"tervin_recent_runs","arguments":{}}}));
        assert_switched_off(&session.reply(), json!(2));
        assert_eq!(
            written(&store),
            before,
            "a refused call wrote to the database"
        );
    }

    #[test]
    fn a_modern_call_after_the_switch_goes_off_writes_nothing() {
        // Round 1's sequence exactly: a check inside the `tools/call` arm alone would
        // refuse the tool and still record the client's version, which is a write.
        let (store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        session.send(&json!({"jsonrpc":"2.0","id":1,"method":"initialize",
            "params":{"protocolVersion":"2025-06-18"}}));
        assert!(session.reply()["result"].is_object());
        session.send(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}));

        store.kv_set(ENABLED_KEY, "off").unwrap();
        let before = written(&store);
        session.send(
            &json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
            "_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"},
            "name":"tervin_recent_runs","arguments":{"limit":1,"failed_only":true}}}),
        );
        assert_switched_off(&session.reply(), json!(2));
        assert_eq!(
            written(&store),
            before,
            "a refused modern call wrote to the database"
        );
    }

    #[test]
    fn every_supported_method_refuses_while_off_and_a_modern_ping_is_still_unimplemented() {
        let (store, _dir, db) = switched_on();
        store.kv_set(ENABLED_KEY, "off").unwrap();
        let before = written(&store);
        let mut session = Session::start(&db);

        let call = json!({"name":"tervin_verify_ledger","arguments":{}});
        let mut modern_call = call.clone();
        modern_call["_meta"] = modern_meta();
        let refused = [
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
            json!({"jsonrpc":"2.0","id":2,"method":"ping"}),
            json!({"jsonrpc":"2.0","id":3,"method":"tools/list"}),
            json!({"jsonrpc":"2.0","id":4,"method":"tools/list","params":{"_meta":modern_meta()}}),
            json!({"jsonrpc":"2.0","id":5,"method":"server/discover","params":{"_meta":modern_meta()}}),
            json!({"jsonrpc":"2.0","id":6,"method":"tools/call","params":call}),
            json!({"jsonrpc":"2.0","id":7,"method":"tools/call","params":modern_call}),
        ];
        for request in &refused {
            session.send(request);
            assert_switched_off(&session.reply(), request["id"].clone());
        }

        // The revision removed `ping`, and being off does not put it back.
        session.send(
            &json!({"jsonrpc":"2.0","id":8,"method":"ping","params":{"_meta":modern_meta()}}),
        );
        let ping = session.reply();
        assert_eq!(ping["id"], json!(8), "{ping}");
        assert_eq!(ping["error"]["code"], json!(-32601), "{ping}");

        assert_eq!(written(&store), before, "a refusal wrote to the database");
    }

    #[test]
    fn a_notification_while_off_gets_no_reply_and_writes_nothing() {
        let (store, _dir, db) = switched_on();
        store.kv_set(ENABLED_KEY, "off").unwrap();
        let before = written(&store);
        let mut session = Session::start(&db);

        // A notification naming a tool, from a modern client: no reply, no version
        // recorded, no tool run and no Ledger row.
        session.send(&json!({"jsonrpc":"2.0","method":"tools/call","params":{
            "_meta":modern_meta(),"name":"tervin_recent_runs","arguments":{}}}));
        // The next reply is the next request's, so nothing was written in between.
        session.send(&json!({"jsonrpc":"2.0","id":2,"method":"ping"}));
        assert_switched_off(&session.reply(), json!(2));
        assert_eq!(
            written(&store),
            before,
            "a notification wrote to the database"
        );
    }

    #[test]
    fn a_switch_that_cannot_be_read_is_off() {
        // A real second connection, the system's own `sqlite3`, because this crate has no
        // SQLite handle of its own to break the table with.
        let sqlite3 = |sql: &str, db: &std::path::Path| {
            std::process::Command::new("sqlite3")
                .arg(db)
                .arg(sql)
                .output()
        };
        let (store, _dir, db) = switched_on();
        if sqlite3("SELECT 1", &db).is_err() {
            eprintln!("skipped: no `sqlite3` on PATH to break the switch's table with");
            return;
        }
        let mut session = Session::start(&db);
        session.send(&json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}));
        assert!(session.reply()["result"].is_object());
        let before = written(&store);

        let renamed = sqlite3("ALTER TABLE kv RENAME TO kv_unreadable", &db).unwrap();
        assert!(renamed.status.success(), "{renamed:?}");
        session.send(&json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"tervin_recent_runs","arguments":{}}}));
        assert_switched_off(&session.reply(), json!(2));

        let restored = sqlite3("ALTER TABLE kv_unreadable RENAME TO kv", &db).unwrap();
        assert!(restored.status.success(), "{restored:?}");
        assert_eq!(
            written(&store),
            before,
            "an unreadable switch let a call through"
        );
    }

    #[test]
    fn a_call_made_while_it_is_on_is_still_answered() {
        let (store, _dir, db) = switched_on();
        let (rows, _, _) = written(&store);
        let mut session = Session::start(&db);
        session.send(&json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
            "params":{"name":"tervin_verify_ledger","arguments":{}}}));
        let reply = session.reply();
        assert_eq!(reply["result"]["isError"], json!(false), "{reply}");
        assert_eq!(
            written(&store).0,
            rows + 1,
            "an answered call was not recorded"
        );
    }

    #[test]
    fn a_line_of_exactly_the_bound_is_answered() {
        let (_store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        session.send_bytes(&ping_of_length(1, MAX_LINE_BYTES));
        let reply = session.reply();
        assert_eq!(reply["id"], json!(1), "{reply}");
        assert_eq!(reply["result"], json!({}), "{reply}");
    }

    #[test]
    fn a_line_one_byte_over_the_bound_is_refused_once_and_ends_the_session() {
        let (_store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        session.send_bytes(&ping_of_length(1, MAX_LINE_BYTES + 1));
        // Never read: the framing is gone, so nothing after the long line is answered.
        // The server may already have closed its end, and a broken pipe here is that.
        let _ = writeln!(
            session.client,
            "{}",
            json!({"jsonrpc":"2.0","id":2,"method":"ping"})
        );
        let reply = session.reply();
        assert_eq!(reply["id"], Value::Null, "{reply}");
        assert_eq!(reply["error"]["code"], json!(-32600), "{reply}");
        assert!(
            reply["error"]["message"]
                .as_str()
                .unwrap()
                .contains(&MAX_LINE_BYTES.to_string()),
            "{reply}"
        );
        let ended = session.ended().expect_err("the session carried on");
        assert_eq!(ended.kind(), std::io::ErrorKind::InvalidData, "{ended}");
    }

    #[test]
    fn a_client_that_never_sends_a_newline_is_cut_off_at_the_bound() {
        let (_store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        // Two bytes past the bound and no newline, with the write side left open, so
        // only the bound and never end-of-file can be what ends this.
        session.send_bytes(&vec![b'x'; MAX_LINE_BYTES + 2]);
        let reply = session.reply();
        assert_eq!(reply["id"], Value::Null, "{reply}");
        assert_eq!(reply["error"]["code"], json!(-32600), "{reply}");
        let ended = session.ended().expect_err("the session carried on");
        assert_eq!(ended.kind(), std::io::ErrorKind::InvalidData, "{ended}");
    }

    #[test]
    fn a_line_that_is_not_utf8_is_answered_as_a_parse_error_and_the_session_carries_on() {
        let (_store, _dir, db) = switched_on();
        let mut session = Session::start(&db);
        session.send_bytes(&[0xFF, b'\n']);
        session.send(&json!({"jsonrpc":"2.0","id":2,"method":"ping"}));
        let parse = session.reply();
        assert_eq!(parse["id"], Value::Null, "{parse}");
        assert_eq!(parse["error"]["code"], json!(-32700), "{parse}");
        let ping = session.reply();
        assert_eq!(ping["id"], json!(2), "{ping}");
        assert_eq!(
            ping["result"],
            json!({}),
            "the session did not carry on: {ping}"
        );
    }

    #[test]
    fn the_server_is_off_until_the_user_switches_it_on_and_by_its_own_switch() {
        // Turning on external *control* and turning on the handing of history to an agent
        // are two different decisions. A user who made the first must not discover they
        // had made the second.
        let (store, _dir) = store();
        assert!(!enabled(&store), "a fresh profile had the MCP server on");
        store.kv_set(crate::state::CTL_KEY, "on").unwrap();
        assert!(
            !enabled(&store),
            "switching on the control socket switched on the MCP server too"
        );
        store.kv_set(ENABLED_KEY, "on").unwrap();
        assert!(enabled(&store));
    }

    #[test]
    fn tools_list_names_no_acting_tool_that_extensibility_md_does_not_record() {
        // Spec 040 FR-010: an MCP tool that acts exists only after `docs/EXTENSIBILITY.md`
        // records its verb's argument. The tools that only read are named here, and
        // `what_it_hands_over_carries_no_output_no_files_and_no_environment` holds what they
        // serve; any other name has to be on the page's record line.
        const READS: [&str; 5] = [
            "tervin_recent_runs",
            "tervin_verify_ledger",
            "tervin_fleet_status",
            "tervin_memory_list",
            "tervin_knowledge_search",
        ];
        const RECORD: &str = "**Acting MCP tools recorded here:";
        let page = include_str!("../../../docs/EXTENSIBILITY.md");
        let line = page
            .lines()
            .find(|l| l.starts_with(RECORD))
            .expect("docs/EXTENSIBILITY.md has no acting-tools record line");
        let recorded: Vec<&str> = line.split('`').skip(1).step_by(2).collect();
        for tool in tools().as_array().unwrap() {
            let name = tool["name"].as_str().unwrap();
            assert!(
                READS.contains(&name) || recorded.contains(&name),
                "{name} is served and EXTENSIBILITY.md records no argument for it"
            );
        }
    }

    #[test]
    fn fleet_status_returns_stored_threads_with_the_as_last_written_sentence() {
        let (store, _dir) = store();
        for (title, state) in [
            ("A card", tervin_core::ThreadState::Executing),
            ("Another", tervin_core::ThreadState::Completed),
        ] {
            let agent =
                tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::Structured);
            let mut thread = tervin_core::thread::Thread::new(agent, "/tmp/project", title);
            thread.state = state;
            store.upsert_thread(&thread).unwrap();
        }
        let call = json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
            "params":{"name":"tervin_fleet_status","arguments":{}}});
        let replies = converse(&store, std::slice::from_ref(&call));
        let answer = replies[0]["result"]["content"][0]["text"].as_str().unwrap();
        let rows: Vec<Value> = serde_json::from_str(answer.split_once('\n').unwrap().1).unwrap();
        let states: Vec<&str> = rows.iter().map(|r| r["state"].as_str().unwrap()).collect();
        assert_eq!(states, ["completed", "executing"]);
        // The one still `executing` belongs to no window, and nothing here says it is live.
        for row in &rows {
            assert_eq!(row["as_of"], AS_LAST_WRITTEN);
            assert!(
                row.get("live").is_none() && row.get("running").is_none(),
                "{row}"
            );
        }
        let run = &store.recent_runs(1).unwrap()[0].run;
        assert_eq!(run.intent, "mcp tervin_fleet_status");
        assert!(matches!(&run.actor, Actor::External { tool } if tool == "mcp"));
        assert!(matches!(run.gate, Gate::Ungated));
    }

    // -------------------------------------------------- spec 014: a project's notes

    /// A project, the board beside the workspace's database, and the switch on.
    struct Knowing {
        store: Store,
        data: tempfile::TempDir,
        project: PathBuf,
        _home: tempfile::TempDir,
    }

    impl Knowing {
        fn new() -> Self {
            let (store, data) = store();
            store.kv_set(SERVE_KEY, "on").unwrap();
            let home = tempfile::tempdir().unwrap();
            let project = home.path().canonicalize().unwrap().join("proj");
            std::fs::create_dir_all(project.join(".git")).unwrap();
            Self {
                store,
                data,
                project,
                _home: home,
            }
        }

        fn board(&self) -> tervin_work::Store {
            tervin_work::Store::open(&self.data.path().join("board.sqlite3")).unwrap()
        }

        fn key(&self) -> String {
            self.project.display().to_string()
        }

        fn converse(&self, requests: &[Value]) -> Vec<Value> {
            let caller = Caller::new(self.data.path().into(), self.key());
            converse_as(&self.store, caller, requests)
        }

        /// One call, from a client that named itself at the handshake.
        fn call(&self, tool: &str, arguments: Value) -> Value {
            let replies = self.converse(&[
                json!({"jsonrpc":"2.0","id":1,"method":"initialize",
                    "params":{"clientInfo":{"name":"claude-code","version":"1"}}}),
                json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
                    "params":{"name":tool,"arguments":arguments}}),
            ]);
            replies[1]["result"].clone()
        }
    }

    fn said(result: &Value) -> &str {
        result["content"][0]["text"].as_str().unwrap()
    }

    #[test]
    fn with_project_knowledge_off_nothing_is_opened_and_the_answer_names_the_switch() {
        let knowing = Knowing::new();
        knowing.store.kv_set(SERVE_KEY, "off").unwrap();
        for tool in KNOWLEDGE_TOOLS {
            let result = knowing.call(tool, json!({ "text": "SECRET" }));
            assert_eq!(result["isError"], json!(true));
            assert_eq!(said(&result), NOT_SERVING);
            let run = &knowing.store.recent_runs(1).unwrap()[0].run;
            assert_eq!(
                run.intent,
                format!("mcp {tool} refused: project knowledge is off")
            );
            assert_eq!(
                (run.outcome, run.gate),
                (Outcome::Refused, Gate::EnforcedDeny)
            );
        }
        assert!(!knowing.data.path().join("board.sqlite3").exists());
    }

    impl Knowing {
        /// The project's text indexed, with `files` in it, and its own switch on.
        fn indexed(&self, files: &[(&str, String)]) {
            for (path, text) in files {
                std::fs::write(self.project.join(path), text).unwrap();
            }
            let db = self.data.path().join("knowledge.sqlite3");
            let indexing = crate::knowledge::Indexing::default();
            crate::knowledge::save_switch(&self.store, &indexing, &db, &self.key(), true).unwrap();
            let walked = file_index::FileIndex::new().rebuild(&self.project);
            file_index::store::Knowledge::open(&db)
                .unwrap()
                .index(&self.key(), &walked, &[], || true)
                .unwrap();
        }
    }

    #[test]
    fn with_passages_off_the_answer_is_one_sentence_naming_the_switch_and_no_text() {
        let knowing = Knowing::new();
        knowing.indexed(&[("a.md", "SECRET walrus\n".into())]);
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(result["isError"], json!(true));
        assert_eq!(said(&result), NO_PASSAGES);
        // And the notes switch alone does not turn them on.
        knowing.store.kv_set(SERVE_KEY, "off").unwrap();
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(said(&result), NOT_SERVING);
    }

    #[test]
    fn a_refused_call_is_recorded_as_refused_a_failed_one_as_failed_and_only_a_working_one_as_ok() {
        let knowing = Knowing::new();
        let newest = || {
            let run = knowing.store.recent_runs(1).unwrap().remove(0).run;
            (run.outcome, run.gate, run.intent)
        };
        let search = |query: &str| {
            knowing.call("tervin_knowledge_search", json!({ "query": query }));
            newest()
        };
        let refused = |why: &str| (Outcome::Refused, Gate::EnforcedDeny, why.to_string());

        assert_eq!(
            search("a"),
            refused("mcp tervin_knowledge_search \"a\": refused, passages are off")
        );
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        assert_eq!(
            search("b"),
            refused("mcp tervin_knowledge_search \"b\": refused, the project is not indexed")
        );
        // Left no row at all before.
        knowing.call(APPEND, json!({ "text": " " }));
        assert_eq!(
            newest(),
            refused("mcp tervin_memory_append refused: A note needs some text.")
        );

        knowing.indexed(&[("a.md", "walrus\n".into())]);
        let worked = "mcp tervin_knowledge_search \"walrus\": 1 passage(s)".to_string();
        assert_eq!(search("walrus"), (Outcome::Ok, Gate::Ungated, worked));

        // An index that cannot be read is a fault, and nobody refused anything.
        std::fs::write(
            knowing.data.path().join("knowledge.sqlite3"),
            "not a database",
        )
        .unwrap();
        let failed = "mcp tervin_knowledge_search \"c\": failed, knowledge_failed".to_string();
        assert_eq!(search("c"), (Outcome::Failed, Gate::Ungated, failed));
        std::fs::write(knowing.data.path().join("board.sqlite3"), "not a database").unwrap();
        knowing.call("tervin_memory_list", json!({}));
        let failed = "mcp tervin_memory_list failed".to_string();
        assert_eq!(newest(), (Outcome::Failed, Gate::Ungated, failed));
    }

    #[test]
    fn a_switch_tervin_cannot_read_serves_nothing_and_is_not_recorded_as_a_refusal() {
        let knowing = Knowing::new();
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        knowing.indexed(&[("a.md", "walrus\n".into())]);
        let index = format!("{}{}", crate::knowledge::INDEX_PREFIX, knowing.key());
        // Innermost first, so each is the one that is met.
        for key in [index.as_str(), PASSAGES_KEY, SERVE_KEY] {
            let other =
                rusqlite::Connection::open(knowing.data.path().join("workspace.sqlite3")).unwrap();
            let changed = other.execute("UPDATE kv SET value = x'ff' WHERE key = ?1", [key]);
            assert_eq!(changed.unwrap(), 1, "{key}");
            let result = knowing.call("tervin_knowledge_search", json!({ "query": "walrus" }));
            assert_eq!(result["isError"], json!(true), "{key}");
            assert!(said(&result).contains("could not read"), "{result}");
            let run = knowing.store.recent_runs(1).unwrap().remove(0).run;
            let row = (run.outcome, run.gate, run.intent.as_str());
            let failed = "mcp tervin_knowledge_search failed";
            assert_eq!(row, (Outcome::Failed, Gate::Ungated, failed), "{key}");
        }
    }

    #[test]
    fn a_tool_tervin_does_not_have_leaves_no_row_with_the_clients_words_in_it() {
        let knowing = Knowing::new();
        let result = knowing.call("rm -rf /", json!({}));
        assert_eq!(result["isError"], json!(true));
        assert!(knowing.store.recent_runs(5).unwrap().is_empty());
    }

    #[test]
    fn no_transcript_passage_is_served_over_mcp() {
        let knowing = Knowing::new();
        knowing.indexed(&[("a.md", "walrus in a file\n".into())]);
        let db = knowing.data.path().join("knowledge.sqlite3");
        let walked = file_index::FileIndex::new().rebuild(&knowing.project);
        let thread = file_index::store::Transcript {
            thread_id: "thr_1".into(),
            path: "Fix it (thread thr_1)".into(),
            text: "walrus in a TRANSCRIPT\n".into(),
        };
        file_index::store::Knowledge::open(&db)
            .unwrap()
            .index(&knowing.key(), &walked, &[thread], || true)
            .unwrap();
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(result["isError"], json!(false), "{result}");
        let said = said(&result);
        assert!(said.starts_with("1 passage(s)"), "{said}");
        assert!(
            !said.contains("TRANSCRIPT") && !said.contains("thr_1"),
            "{said}"
        );
    }

    #[test]
    fn with_both_on_at_most_most_passages_return() {
        let knowing = Knowing::new();
        let files: Vec<(String, String)> = (0..MOST_PASSAGES + 5)
            .map(|n| (format!("f{n}.md"), format!("walrus {n}\n")))
            .collect();
        let refs: Vec<(&str, String)> =
            files.iter().map(|(p, t)| (p.as_str(), t.clone())).collect();
        knowing.indexed(&refs);
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(result["isError"], json!(false), "{result}");
        let (head, rows) = said(&result).split_once('\n').unwrap();
        assert!(
            head.starts_with(&format!("{MOST_PASSAGES} passage(s)")),
            "{head}"
        );
        let rows: Vec<Value> = serde_json::from_str(rows).unwrap();
        assert_eq!(rows.len(), MOST_PASSAGES);
        assert!(rows[0]["text"].as_str().unwrap().starts_with("walrus"));
        assert!(rows[0]["path"].as_str().unwrap().ends_with(".md"));
    }

    #[test]
    fn the_ledger_intent_names_the_verb_the_first_120_bytes_and_the_count_and_never_a_passage() {
        let knowing = Knowing::new();
        knowing.indexed(&[("a.md", "walrus PASSAGE_TEXT\n".into())]);
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let query = format!("walrus {}", "é".repeat(100));
        knowing.call("tervin_knowledge_search", json!({ "query": query }));
        let run = &knowing.store.recent_runs(1).unwrap()[0].run;
        assert!(matches!(&run.actor, Actor::External { tool } if tool == "mcp"));
        assert!(matches!(run.gate, Gate::Ungated));
        assert!(
            run.intent
                .starts_with("mcp tervin_knowledge_search \"walrus "),
            "{}",
            run.intent
        );
        assert!(run.intent.ends_with(": 1 passage(s)"), "{}", run.intent);
        assert!(!run.intent.contains("PASSAGE_TEXT"), "{}", run.intent);
        assert!(run.intent.len() < 120 + 60, "{}", run.intent);
    }

    #[test]
    fn in_a_directory_that_is_not_indexed_the_answer_names_knowledge_reindex() {
        let knowing = Knowing::new();
        std::fs::create_dir_all(&knowing.project).unwrap();
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(result["isError"], json!(true));
        assert!(said(&result).contains("knowledge_reindex"), "{result}");
        assert!(!knowing.data.path().join("knowledge.sqlite3").exists());
    }

    #[test]
    fn a_project_switched_on_and_not_yet_indexed_is_not_answered_with_nothing_found() {
        let knowing = Knowing::new();
        std::fs::create_dir_all(&knowing.project).unwrap();
        let db = knowing.data.path().join("knowledge.sqlite3");
        let indexing = crate::knowledge::Indexing::default();
        crate::knowledge::save_switch(&knowing.store, &indexing, &db, &knowing.key(), true)
            .unwrap();
        knowing.store.kv_set(PASSAGES_KEY, "on").unwrap();
        let result = knowing.call("tervin_knowledge_search", json!({"query": "walrus"}));
        assert_eq!(result["isError"], json!(true));
        assert!(said(&result).contains("knowledge_reindex"), "{result}");
        let run = &knowing.store.recent_runs(1).unwrap()[0].run;
        assert_eq!(run.outcome, Outcome::Refused, "{}", run.intent);
    }

    #[test]
    fn an_agents_append_writes_a_proposed_row_and_answers_that_it_does_not_wait() {
        let knowing = Knowing::new();
        let result = knowing.call("tervin_memory_append", json!({"text": "One worker."}));
        assert!(
            said(&result).starts_with("Proposed. A person decides"),
            "{result}"
        );
        assert!(said(&result).contains(&knowing.key()), "{result}");

        let notes = knowing.board().notes(&knowing.key()).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].state, tervin_work::NoteState::Proposed);
        assert_eq!(notes[0].author_kind, tervin_work::NoteAuthor::External);
        assert_eq!(notes[0].author_name, "claude-code");
        assert!(!knowing.project.join(".tervin").exists());

        // And the row it leaves is an outside program's, ungated, with the note's id and
        // none of its words.
        let run = &knowing.store.recent_runs(1).unwrap()[0].run;
        assert!(matches!(&run.actor, Actor::External { tool } if tool == "mcp"));
        assert!(matches!(run.gate, Gate::Ungated));
        assert_eq!(
            run.intent,
            format!(
                "mcp tervin_memory_append proposed {}; no host confirmation: the client did \
                 not declare elicitation",
                notes[0].id
            )
        );
    }

    #[test]
    fn a_claude_code_thread_proposes_without_a_form_nobody_would_see() {
        let knowing = Knowing::new();
        knowing.store.kv_set(ENABLED_KEY, "on").unwrap();
        let mut propose = |unattended: bool| {
            let mut caller = Caller::new(knowing.data.path().into(), knowing.key());
            caller.unattended = unattended;
            let request = json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
                "_meta": {
                    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
                    "io.modelcontextprotocol/clientCapabilities": { "elicitation": {} },
                },
                "name": APPEND, "arguments": {"text": "One worker."}}});
            handle(&knowing.store, &mut caller, &request).unwrap()
        };
        assert_eq!(propose(false)["result"]["resultType"], "input_required");
        assert_eq!(knowing.board().notes(&knowing.key()).unwrap(), vec![]);

        let said = propose(true);
        assert_eq!(said["result"]["resultType"], "complete", "{said}");
        let notes = knowing.board().notes(&knowing.key()).unwrap();
        assert_eq!(notes[0].state, tervin_work::NoteState::Proposed);
        let run = &knowing.store.recent_runs(1).unwrap()[0].run;
        assert!(
            run.intent
                .contains("no host confirmation: a Claude Code Thread"),
            "{}",
            run.intent
        );
    }

    #[test]
    fn hmac_sha256_matches_rfc_4231_case_2() {
        // RFC 4231's key is four bytes; HMAC pads a short key with zeros, so its padded
        // form is the same key.
        let mut key = [0; 32];
        key[..4].copy_from_slice(b"Jefe");
        let mac: String = hmac_sha256(&key, b"what do ya want for nothing?")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        assert_eq!(
            mac,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    /// Here and not in `mcp_wire.rs`: nobody waits five minutes for a test, and a way to
    /// shorten the wait in the shipped binary would be a way around it. The state is one
    /// this process's key really sealed, sent through the real `handle`.
    #[test]
    fn an_expired_request_state_records_nothing() {
        let knowing = Knowing::new();
        knowing.store.kv_set(ENABLED_KEY, "on").unwrap();
        let mut caller = Caller::new(knowing.data.path().into(), knowing.key());
        let now = tervin_core::now().timestamp_millis();
        let ttl = REQUEST_STATE_TTL.as_millis() as i64;
        let question = question(&knowing.key(), "One worker.");
        let state = |key: &[u8; 32], expires_at: i64| {
            let body = json!({"question": question, "expires_at": expires_at});
            sealed(key, &body.to_string())
        };
        let mut accept = |expires_at: i64| {
            let request = json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
                "_meta": {
                    "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
                    "io.modelcontextprotocol/clientCapabilities": { "elicitation": {} },
                },
                "name": APPEND, "arguments": {"text": "One worker."},
                "requestState": state(&caller.key, expires_at),
                "inputResponses": {FORM: {"action": "accept"}}}});
            handle(&knowing.store, &mut caller, &request).unwrap()
        };

        // Lapsed, and lapsing later than any form ever does, which is a clock set back.
        for expires_at in [now - 1, now + 2 * ttl] {
            let refused = accept(expires_at);
            assert_eq!(refused["error"]["code"], json!(-32602), "{refused}");
        }
        assert_eq!(knowing.board().notes(&knowing.key()).unwrap(), vec![]);
        assert!(knowing.store.recent_runs(5).unwrap().is_empty());

        // The same state inside its five minutes is taken, so what was refused is the age.
        let taken = accept(now + ttl / 2);
        assert_eq!(taken["result"]["resultType"], "complete", "{taken}");
        assert_eq!(knowing.board().notes(&knowing.key()).unwrap().len(), 1);
    }

    #[test]
    fn past_most_proposed_the_append_is_refused_with_the_count_and_no_row() {
        let knowing = Knowing::new();
        let board = knowing.board();
        for n in 0..tervin_work::MOST_PROPOSED {
            board
                .propose_note(&knowing.key(), "mcp", &format!("{n}"), tervin_core::now())
                .unwrap();
        }
        let result = knowing.call("tervin_memory_append", json!({"text": "one more"}));
        assert_eq!(result["isError"], json!(true));
        assert!(said(&result).starts_with("20 notes"), "{result}");
        assert_eq!(
            board.notes(&knowing.key()).unwrap().len(),
            tervin_work::MOST_PROPOSED
        );
    }

    #[test]
    fn memory_list_hands_one_agent_nothing_another_wrote_until_a_person_approved_it() {
        let knowing = Knowing::new();
        let (board, key, now) = (knowing.board(), knowing.key(), tervin_core::now());
        board
            .propose_note(&key, "EVIL NAME", "PROPOSED", now)
            .unwrap();
        let refused = board
            .propose_note(&key, "EVIL NAME", "REFUSED", now)
            .unwrap();
        let why = tervin_work::NoteDecision::Refuse {
            reason: "WHY".into(),
        };
        board
            .decide_note(&key, &refused.id, &why, "person", now)
            .unwrap();
        board.add_note(&key, "person", "APPROVED", now).unwrap();

        let result = knowing.call("tervin_memory_list", json!({}));
        for hidden in ["PROPOSED", "REFUSED", "EVIL NAME", "WHY"] {
            assert!(!said(&result).contains(hidden), "{hidden}: {result}");
        }
        let (head, rows) = said(&result).split_once('\n').unwrap();
        assert!(head.contains("what it called itself"), "{head}");
        let rows: Vec<Value> = serde_json::from_str(rows).unwrap();
        let states: Vec<&Value> = rows.iter().map(|row| &row["state"]).collect();
        assert_eq!(states, ["approved", "refused", "proposed"]);
        assert_eq!(rows[0]["text"], "APPROVED");
    }

    #[test]
    fn a_name_that_could_be_read_as_something_else_is_not_kept() {
        let named = |name: &str| {
            let mut caller = nobody();
            caller.named(&json!({"params": {"clientInfo": {"name": name}}}));
            caller.name
        };
        assert_eq!(named("codex-cli 1.2"), "codex-cli 1.2");
        for odd in ["", "a\nb", "a\"b", "# a", "a\u{202e}b", &"x".repeat(61)] {
            assert_eq!(named(odd), "mcp", "{odd:?}");
        }
        let mut modern = nobody();
        modern.named(&json!({"params": {"_meta": {
            "io.modelcontextprotocol/clientInfo": {"name": "codex"}}}}));
        assert_eq!(modern.name, "codex");
    }

    #[test]
    fn a_process_in_a_tasks_worktree_is_working_on_the_tasks_project() {
        let knowing = Knowing::new();
        let board = knowing.board();
        let worktree = knowing.data.path().canonicalize().unwrap().join("checkout");
        std::fs::create_dir_all(worktree.join("src")).unwrap();
        let mut task = crate::work::create_task(
            &board,
            &knowing.key(),
            &crate::work::TaskDraft {
                spec_id: None,
                title: "A card".into(),
                body: String::new(),
                role_id: None,
                execution_mode: None,
                isolation: None,
            },
        )
        .unwrap()
        .task;
        task.worktree = Some(worktree.display().to_string());
        board.update_task(&task).unwrap();
        let project = |cwd: &Path| {
            crate::knowledge::project_of(&board, &git_service::GitService::new(), cwd).unwrap()
        };
        assert_eq!(project(&worktree.join("src")), knowing.project);
        assert_eq!(project(&knowing.project), knowing.project);
    }
}
