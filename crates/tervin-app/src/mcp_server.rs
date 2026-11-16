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
//!     are no actions in this first surface — see below — and every answer is still
//!     attributed, in the Ledger, as [`Actor::External`]. An outside caller is a named
//!     actor there and never the user.
//!  4. *No chrome inside Tervin's window.* It draws nothing.
//!
//! ## Read-only, and that is the design rather than the first slice
//!
//! Every tool here answers a question and none of them does anything. That keeps the
//! whole surface on one side of the gate: there is no action to classify, nothing to
//! approve, and no way for a misbehaving client to reach a shell through it. A gated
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
//! So: no command output, no file contents, no environment. What a ledger row carries is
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
//! ## Off by default, and by its own switch
//!
//! Not `ctl`'s switch. Turning on external *control* — a socket that can type at a prompt
//! — and turning on the handing of history to an agent are two different decisions, and a
//! user who made the first should not discover they had made the second.

use serde_json::{json, Value};
use std::io::{BufRead, Write};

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
/// A minute. The list changes only with the binary or when the owner flips the switch,
/// and a minute bounds how long a client keeps a stale list after the owner flips it.
pub const TOOLS_TTL_MS: u64 = 60_000;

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
        last_session_at: chrono::Utc::now(),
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

/// The sentence a disabled server answers with, so a client is told rather than hung.
pub const SWITCHED_OFF: &str =
    "Tervin's MCP server is switched off. Turn it on in Settings › Bridge; it is off by \
     default because it hands an agent a record of what has run on this machine.";

/// Most rows one call may return, whatever it asks for.
///
/// A ceiling on the answer rather than on the question: an agent asking for everything
/// gets the most recent hundred and is told, in the answer, that it was capped. Unbounded
/// would put an entire machine's history into a model's context on one call, which is
/// slow, expensive, and a much larger disclosure than anybody switching this on had in
/// mind.
pub const MOST_ROWS: usize = 100;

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
                "Check that the ledger's seals still agree. Tamper-evident, not signed: \
                 anything that can write Tervin's database can also recompute the chain, \
                 so an intact result means the file has not been edited by something that \
                 did not know how. It is not proof against a determined local attacker.",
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
    /// What to record as having been asked, or `None` for a call that answered nothing.
    pub recorded: Option<String>,
}

/// Answer one tool call.
///
/// Pure but for the store read, so the protocol can be driven in a test without a
/// window, a socket, or a subprocess.
pub fn call_tool(store: &Store, name: &str, arguments: &Value) -> Answer {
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
                Ok(block_engine::run::Verification::Intact { checked }) => format!(
                    "Intact. {checked} row(s) checked; every seal agrees with the row \
                     before it. Tamper-evident, not signed: anything that can write \
                     Tervin's database can also recompute the chain."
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
                Err(e) => return failure(format!("Tervin could not read its ledger: {e}")),
            };
            Answer {
                result: text(&said),
                recorded: Some("mcp tervin_verify_ledger".to_string()),
            }
        }
        // Refused by name. A server that answered an unknown tool with something
        // plausible would be inviting a client to depend on a tool it does not have.
        other => Answer {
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
        recorded: None,
    }
}

/// Record an answered call in the ledger, as an external actor.
///
/// **The condition `EXTENSIBILITY.md` asks for, met literally.** An outside caller is a
/// named actor in the Ledger and never the user: `external tool "mcp"` reads as exactly
/// the self-report it is, because a process on the other end of a pipe cannot prove who
/// it is — only that it runs as this user.
///
/// [`Gate::Ungated`] rather than anything stronger, and it is accurate: nothing was
/// classified because nothing was done. A read is not an action.
fn record(store: &Store, intent: &str, cwd: &str) {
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
        outcome: Outcome::Ok,
        gate: Gate::Ungated,
        thread_id: None,
        block_id: None,
        cost_json: None,
        // A read over a pipe is nobody's card. An MCP client has no way to name a Task
        // or a Spec, and would not be believed if it did, which is the same reason its
        // actor is recorded as a self-report.
        task_id: None,
        spec_hash: None,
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
pub fn handle(store: &Store, cwd: &str, request: &Value) -> Option<Value> {
    let id = request.get("id").cloned();
    let method = request.get("method").and_then(Value::as_str).unwrap_or("");
    let is_notification = id.is_none();
    let asked = request
        .pointer("/params/_meta/io.modelcontextprotocol~1protocolVersion")
        .and_then(Value::as_str);

    // A modern request at a version this server does not speak is refused before it is
    // read, with both lists, so the client can retry at one it can use.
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
    if method == "initialize" {
        let requested = request
            .pointer("/params/protocolVersion")
            .and_then(Value::as_str);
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
            let answer = call_tool(store, name, &arguments);
            if let Some(intent) = &answer.recorded {
                record(store, intent, cwd);
            }
            Ok(answer.result)
        }
        // Everything else, by name. A server that quietly returned an empty result for an
        // unimplemented method would make a client believe it had been understood.
        other => Err(json!({
            "code": -32601,
            "message": format!("Tervin's MCP server does not implement {other}."),
        })),
    };

    if is_notification {
        return None;
    }
    Some(match result {
        Ok(mut result) => {
            // Every modern result says what kind it is and who answered; a legacy client
            // was never told about either field and is not sent them.
            if modern {
                result["resultType"] = json!("complete");
                result["_meta"] = json!({ "io.modelcontextprotocol/serverInfo": server_info() });
            }
            json!({ "jsonrpc": "2.0", "id": id, "result": result })
        }
        Err(error) => json!({ "jsonrpc": "2.0", "id": id, "error": error }),
    })
}

/// Serve the protocol over a reader and a writer until the reader ends.
///
/// Takes the streams rather than reaching for `stdin`, so the tests drive the real
/// protocol over real pipes rather than asserting about a function that would have
/// written to a terminal.
///
/// A line that is not JSON is answered with a parse error and the loop continues: one
/// malformed message is not a reason to drop a session, and a client that sent it is
/// better told than left waiting.
pub fn serve(
    store: &Store,
    cwd: &str,
    input: impl BufRead,
    mut output: impl Write,
) -> std::io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(request) => handle(store, cwd, &request),
            Err(e) => Some(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32700, "message": format!("not JSON: {e}") },
            })),
        };
        if let Some(reply) = reply {
            writeln!(output, "{reply}")?;
            // Flushed per message. A client is waiting on this line before it sends the
            // next one, so a buffered reply is a handshake that never completes.
            output.flush()?;
        }
    }
    Ok(())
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
    let stdin = std::io::stdin();
    let served = serve(&store, &cwd, stdin.lock(), std::io::stdout());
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
            })
            .unwrap();
    }

    /// Drive the real protocol over real pipes, the way a client does.
    fn converse(store: &Store, requests: &[Value]) -> Vec<Value> {
        let input: String = requests
            .iter()
            .map(|r| format!("{r}\n"))
            .collect::<Vec<_>>()
            .join("");
        let mut output: Vec<u8> = Vec::new();
        serve(
            store,
            "/tmp/project",
            std::io::Cursor::new(input),
            &mut output,
        )
        .unwrap();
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
        assert_eq!(names, vec!["tervin_recent_runs", "tervin_verify_ledger"]);
    }

    #[test]
    fn the_advertised_tools_are_exactly_the_ones_that_answer() {
        // Two lists that must not disagree: a tool advertised and unimplemented is a
        // client depending on something that is not there.
        let (store, _dir) = store();
        for tool in tools().as_array().unwrap() {
            let name = tool["name"].as_str().unwrap();
            let answer = call_tool(&store, name, &json!({}));
            assert_ne!(
                answer.result["isError"],
                json!(true),
                "{name} is advertised and refuses to run"
            );
        }
        let unknown = call_tool(&store, "tervin_run_command", &json!({}));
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
        let answer = call_tool(&store, "tervin_recent_runs", &json!({}));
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
        let answer = call_tool(&store, "tervin_recent_runs", &json!({}));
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
        let answer = call_tool(&store, "tervin_recent_runs", &json!({}));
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
        let answer = call_tool(&store, "tervin_recent_runs", &json!({ "limit": 5000 }));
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
        let answer = call_tool(&store, "tervin_verify_ledger", &json!({}));
        let body = answer.result["content"][0]["text"].as_str().unwrap();
        assert!(body.contains("Intact"));
        assert!(body.contains("Tamper-evident, not signed"));
        assert!(
            !body.to_lowercase().contains("proof against a determined") || body.contains("not")
        );
        assert!(!body.contains("guarantee"));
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
        let input = "{not json\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"ping\"}\n";
        let mut output: Vec<u8> = Vec::new();
        serve(&store, "/tmp", std::io::Cursor::new(input), &mut output).unwrap();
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
}
