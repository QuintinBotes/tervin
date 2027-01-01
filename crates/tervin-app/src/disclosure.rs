//! The one place that decides what a reader outside this window may see.
//!
//! Two surfaces already hand Tervin's own record to something outside the process —
//! [`crate::mcp_server`] to an agent over stdio, [`crate::ctl`] to a script over a
//! socket — and a third will exist the moment anybody wants one. Each was free to
//! decide for itself what a row contains, which is the shape of defect the surface list
//! and the crate map are both built against: two answers to one question drift, and the
//! drift here is a field that leaves the machine because nobody was looking at both
//! copies at once.
//!
//! So the row builders live here, once, and the two surfaces call them. Adding a field
//! to what leaves Tervin is now a diff in one file, which is what makes it a deliberate
//! act rather than an accident of whichever surface was being extended that week.
//!
//! ## The floor, and why it is where it is
//!
//! CLAUDE.md: *never add a code path that sends anything the user did not attach — no
//! scrollback, no file contents, no environment — and this holds for local endpoints
//! too, because they feel safe, which is what makes the temptation real.*
//!
//! What is served is therefore **structured state**: what a Thread is, what state it
//! reached, which runtime is driving it, the steps of a plan it proposed, the runs it
//! left in the ledger, and the gate decisions and refusals recorded against it. Those
//! are facts *about* work rather than the work's contents, and they are the things a
//! reader outside cannot get any other way.
//!
//! What is not served is the contents: what a command printed, what a file holds, what
//! a pane's scrollback carries, what environment anything runs in. Not switchable, not
//! configurable, not present — [`Wider::NOT_BUILT`] says so in words, because a switch
//! that did nothing would be the honesty rule failing in its own configuration table.
//!
//! ## The one field that is arguably content, and why it is here
//!
//! `Thread::task_title` is derived from the first prompt, so a title can carry the
//! opening words of something the user typed. It is served anyway, and said plainly in
//! `docs/AGENTS.md` rather than left to be discovered: it is a field of the Thread row,
//! it is the only human-readable handle a reader has for choosing between six Threads
//! in one project, and without it `list-threads` answers with six UUIDs. The full text
//! of prompts and of agent messages is a different question and is behind
//! [`Wider::PromptText`] and [`Wider::AgentMessages`], both off.
//!
//! ## Widening is a setting, not a patch
//!
//! [`Wider`] is the table of everything a reader could be shown beyond the floor. Three
//! entries have a switch and are off; three have no code path at all and report
//! themselves as not built; and a pane's screen is served `per attach`, one read each time
//! the person attaches that pane. A sidecar form answer goes only to the launch that asked,
//! each time the person submits one. A caller can ask for the table — `tervin ctl disclosure` —
//! so a script is told what it is not being shown and why, rather than reading a short
//! answer as a complete one.

use std::collections::HashSet;

use block_engine::run::SealedRun;
use block_engine::Store;
use serde::Serialize;
use serde_json::{json, Value};
use tervin_core::thread::Thread;
use tervin_core::{EventPayload, Link, TervinEvent, ThreadId};

/// One thing Tervin could hand outside beyond the structured floor.
///
/// A table rather than loose booleans, so the surface that reports what a reader is
/// not being shown reads the same list the code that decides consults. The three with a
/// key are switches; three without are entries whose whole content is the sentence saying
/// Tervin will not do this. Screens and form answers are decided by the person each time.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Wider {
    /// The words of a prompt, as the user typed them.
    PromptText,
    /// What the agent said back, its reasoning included.
    AgentMessages,
    /// The body of a plan document, as opposed to its steps.
    PlanDocument,
    /// What a command printed.
    CommandOutput,
    /// The contents of files an agent read or changed.
    FileContents,
    /// The environment a pane or a Thread runs in.
    Environment,
    /// A pane's screen, served one read at a time when the person attaches that pane (spec 040
    /// T028). Neither a switch nor refused: the person's attach is the consent, each time.
    Screen,
    /// What the person submitted to a particular sidecar (spec 041 FR-010).
    FormAnswer,
}

impl Wider {
    /// Everything a reader could be shown beyond the floor, switchable or not.
    pub const ALL: &'static [Wider] = &[
        Wider::PromptText,
        Wider::AgentMessages,
        Wider::PlanDocument,
        Wider::CommandOutput,
        Wider::FileContents,
        Wider::Environment,
        Wider::Screen,
        Wider::FormAnswer,
    ];

    /// The three with no code path behind them, in this build or any planned one.
    ///
    /// Separate from "off" because they are a different fact and a reader acts on them
    /// differently: an off switch is something to turn on, and this is something to stop
    /// waiting for. CLAUDE.md forbids all three in absolute terms, so a setting that
    /// appeared to enable one would be a control claiming a capability the product has
    /// deliberately refused — which is the honesty rule broken in the one table whose
    /// whole job is to state what is and is not served.
    pub const NOT_BUILT: &'static [Wider] = &[
        Wider::CommandOutput,
        Wider::FileContents,
        Wider::Environment,
    ];

    /// The stored setting that turns this on, or `None` where there is nothing to turn.
    pub fn key(&self) -> Option<&'static str> {
        match self {
            Self::PromptText => Some("disclosure.prompt_text"),
            Self::AgentMessages => Some("disclosure.agent_messages"),
            Self::PlanDocument => Some("disclosure.plan_document"),
            Self::CommandOutput
            | Self::FileContents
            | Self::Environment
            | Self::Screen
            | Self::FormAnswer => None,
        }
    }

    /// What turning this on would send, written for the person deciding.
    pub fn sends(&self) -> &'static str {
        match self {
            Self::PromptText => {
                "The text of every prompt in a Thread, as you typed it, and a runtime's own words \
                 that can repeat it: why a Thread failed, and a runtime's reasons for a refusal. \
                 Never text you attached: only how long it was. A prompt is withheld whole where \
                 Tervin cannot tell the two apart, and so are those words from Codex, from Muse \
                 and in a Thread with an attachment."
            }
            Self::AgentMessages => {
                "Everything the agent said back, including the reasoning it marked as such."
            }
            Self::PlanDocument => {
                "The body of a plan the agent wrote to a file, rather than only its steps."
            }
            Self::CommandOutput => "What commands printed, which is the pane's scrollback.",
            Self::FileContents => "The contents of files, rather than their paths.",
            Self::Environment => "The environment variables a pane or a Thread runs under.",
            Self::Screen => {
                "A pane's screen as you saw it, without the scrollback, for one read within five \
                 minutes of you attaching that pane from its menu."
            }
            Self::FormAnswer => {
                "The values you submit to a sidecar form, only to the launch that asked for it."
            }
        }
    }

    /// How this entry reports itself: `on`, `off`, or that it does not exist.
    fn state(&self, disclosure: &Disclosure) -> &'static str {
        if Self::NOT_BUILT.contains(self) {
            // Not "off". See `NOT_BUILT`.
            "not built"
        } else if *self == Self::Screen {
            "per attach"
        } else if *self == Self::FormAnswer {
            "per form"
        } else if disclosure.allows(*self) {
            "on"
        } else {
            "off"
        }
    }
}

/// What this workspace has been told to hand outside, beyond the floor.
///
/// Read once per request rather than cached, because it is three key–value reads against
/// a database this process already holds open and because a cached copy would go on
/// serving a widening after the user had switched it off. The floor is not represented
/// here at all: it is not a setting, so there is nothing to read.
#[derive(Debug, Clone, Default)]
pub struct Disclosure {
    wider: HashSet<&'static str>,
}

impl Disclosure {
    /// The floor and nothing else — what a fresh profile discloses, and what every test
    /// that has not deliberately widened anything is asserting against.
    pub fn floor() -> Self {
        Self::default()
    }

    /// What this workspace's settings say.
    ///
    /// A read that fails answers "not widened", for [`crate::ctl::is_enabled`]'s reason:
    /// a surface that widened because the database could not be read would be failing in
    /// the direction that costs something.
    pub fn from_store(store: &Store) -> Self {
        let mut wider = HashSet::new();
        for entry in Wider::ALL {
            if Wider::NOT_BUILT.contains(entry) {
                continue;
            }
            let Some(key) = entry.key() else { continue };
            if store.kv_get(key).ok().flatten().as_deref() == Some("on") {
                wider.insert(key);
            }
        }
        Self { wider }
    }

    /// Whether one widening is on. Always false for a [`Wider::NOT_BUILT`] entry, whatever
    /// a stored row says — the row is not read for those, so nothing can be written that
    /// turns one on.
    pub fn allows(&self, entry: Wider) -> bool {
        match entry.key() {
            Some(key) => self.wider.contains(key),
            None => false,
        }
    }

    /// The table as a reader outside is told it: every entry, its state, and what it
    /// would send.
    ///
    /// Answered whether or not anything is widened, because the useful half is the
    /// negative one — a script that asked for a Thread and got no prompt text needs to
    /// be able to tell "there was none" from "you are not shown that".
    pub fn report(&self) -> Value {
        let widenings: Vec<Value> = Wider::ALL
            .iter()
            .map(|entry| {
                let mut row = json!({
                    "name": entry,
                    "state": entry.state(self),
                    "sends": entry.sends(),
                });
                if let Some(key) = entry.key() {
                    row["setting"] = json!(key);
                }
                row
            })
            .collect();
        json!({
            "serves": SERVES,
            "widenings": widenings,
        })
    }
}

/// `read-form` serves values only for a submitted answer, after the launch has been matched.
pub(crate) fn form_row(answer: Option<&crate::sidecar::FormAnswer>) -> Value {
    use crate::sidecar::FormAnswer;
    match answer {
        None => json!({ "ok": true, "state": "pending" }),
        Some(FormAnswer::Answered(values)) => {
            json!({ "ok": true, "state": "answered", "values": values })
        }
        Some(FormAnswer::Declined) => json!({ "ok": true, "state": "declined" }),
        Some(FormAnswer::Cancelled) => json!({ "ok": true, "state": "cancelled" }),
    }
}

/// A pane as an extension's program is told it (spec 058): which one, and where it stands.
///
/// Not its title, which `list-panes` tells other callers: the program in the pane writes that, so
/// it can be what the pane printed.
pub(crate) fn pane_cwd_row(pane: &crate::ctl::PaneRow) -> Value {
    json!({ "id": pane.id, "cwd": pane.cwd })
}

/// A screen the person attached, as `read-screen` serves it: what they saw and when.
pub fn screen_row(
    screen: &crate::ctl::screen::Screen,
    attached_at: tervin_core::Timestamp,
) -> Value {
    json!({
        "lines": screen.lines,
        "cols": screen.cols,
        "rows": screen.rows,
        "alternate": screen.alternate,
        "attached_at": attached_at.to_rfc3339(),
    })
}

/// What the floor is, in the words a reader outside is given.
///
/// A fixed list rather than a sentence assembled from the row builders: the builders
/// know their fields and not what the fields amount to, and this is the claim a person
/// reading a script's output has to be able to check the answers against.
const SERVES: &[&str] = &[
    "Thread state: which runtime, what state it reached, where it is working.",
    "Plan steps, and whether a plan was approved.",
    "Run records from the ledger: what ran, how it ended, whether a gate was real.",
    "Gate decisions and refusals, with the actor that asked.",
    "Permission requests still held: the action as the approval sheet shows it, its risk, \
     its deadline and the Thread holding it.",
    "Paths of files a Thread changed, and diffs Tervin had already computed.",
    "Settings that settings.toml may hold, by their names there, and no other setting.",
    "Blocks: the command, where and when it ran, and how it ended; how much it printed, \
     never what.",
];

/// Most events one `read-thread` may return.
///
/// A Thread's timeline is unbounded — a long session is tens of thousands of events —
/// and this surface is read by a process that will put the answer in a model's context
/// or through `jq`. Five hundred is the newest few hours of a busy Thread and is two
/// orders of magnitude below what a full stream costs to serialise. The answer says when
/// it was capped, so a short read is never mistaken for a short Thread.
pub const MOST_EVENTS: usize = 500;

/// One Thread, as a reader outside sees it.
///
/// Field by field rather than `serde_json::to_value(thread)`, for [`run_row`]'s reason:
/// the next field somebody adds to `tervin_core::thread::Thread` will not be chosen with
/// an outside reader in mind, and a serialised struct would carry it out on the day it
/// landed.
pub fn thread_row(thread: &Thread, has_plan: bool) -> Value {
    json!({
        "id": thread.id.as_str(),
        "runtime": {
            "id": thread.agent.runtime_id,
            "name": thread.agent.display_name,
            // How much of this runtime Tervin can see, which is the field a reader has
            // to have before it believes any of the others. A Tier 3 runtime's state is
            // inferred from a pane; a Tier 1 runtime's is reported.
            "tier": thread.agent.tier,
            "model": thread.agent.model,
        },
        "state": thread.state,
        // The words the interface uses, so a script's output and the window agree about
        // what a Thread is doing rather than agreeing only about the enum.
        "state_label": thread.state.label(),
        "needs_you": thread.state.needs_user(),
        "finished": thread.state.is_terminal(),
        "title": thread.task_title,
        "cwd": thread.cwd,
        "branch": thread.git_branch,
        "worktree": thread.worktree,
        "pane_id": thread.pane_id.as_ref().map(|p| p.as_str()),
        "permission_mode": thread.permission_mode,
        "has_plan": has_plan,
        "counts": {
            "events": thread.counts.events,
            "blocks": thread.counts.blocks,
            "files_changed": thread.counts.files_changed,
            "diagnostics": thread.counts.diagnostics,
            "tests": thread.counts.tests,
            "pending_approvals": thread.counts.pending_approvals,
        },
        "created_at": thread.created_at.to_rfc3339(),
        "updated_at": thread.updated_at.to_rfc3339(),
    })
}

/// One held permission request, as `tervin ctl list-approvals` serves it (spec 030).
///
/// Field by field for [`thread_row`]'s reason. The action is the sheet's own text, so it
/// carries whatever the command line or the tool's summarised input carries; nothing is
/// read to build the row. `cwd` and the blast radius are not served. `thread_id` is, so two
/// Threads holding the same command can be told apart and joined to `list-threads`, and it
/// is live state: which Thread is waiting, on what, until when. `digest` is the action's
/// SHA-256, for a later grant to name exactly what it saw.
pub fn approval_row(request: &rules_engine::ApprovalRequest) -> Value {
    json!({
        "id": request.id.as_str(),
        "thread_id": request.thread_id.as_ref().map(|t| t.as_str()),
        "action": request.action,
        "kind": request.kind,
        "risk": request.risk.level,
        "reason": request.reason,
        // "waits" rather than null: an answer to this one reaches the agent whenever it comes.
        "deadline": request
            .holds_until
            .map_or_else(|| json!("waits"), |until| json!(until.to_rfc3339())),
        "created_at": request.created_at.to_rfc3339(),
        "interceptable": request.interceptable,
        // True where the agent waits and then acts itself, and a refusal is not known to stop it.
        "unconfirmed": request.unconfirmed,
        "digest": crate::handoff_snapshots::sha256_hex(&request.action),
    })
}

/// One ledger row, as a reader outside sees it.
///
/// Moved here from `mcp_server` when the control socket became a second reader of the
/// same rows. `thread_id` and `block_id` are new with the move and are identifiers
/// rather than content: they are what lets a reader follow a run back to the Thread that
/// produced it and the Block that holds its output — the same crossing the window offers
/// from the Ledger surface — and neither of them says anything about what ran that
/// `intent` does not already say.
///
/// **`task_id` and `spec_hash` are deliberately not here**, and this sentence is the
/// decision rather than the omission. They arrived on a Run in phase 3 and reach the
/// window for free, because the window is inside the trust boundary and the row it reads
/// is the struct; a reader outside gets a field only when somebody adds it here, which
/// `docs/ARCHITECTURE.md` says is a choice taken per field. A task id and a spec hash are
/// this machine's own bookkeeping about which card a launch came from. An agent reading
/// its own ledger row has no use for either, they say nothing about what ran that
/// `intent` does not, and the rule that nothing leaves this machine the user did not
/// attach is easier to keep when the default is no. Adding one is a decision somebody
/// makes on purpose, with a reason written beside it. Spec 005's `role_id` and `role_name`
/// are left out for the same reasons: an id from this machine's board and the person's own
/// words.
///
/// **A task launch's `intent` is withheld whole (#254).** It is the JSON `attempt_launch`
/// seals: the composed prompt, the launch error, which can be an adapter or docker echoing
/// what it was sent, and the image's probe replies. A projection of its fields would trust
/// the row's shape, and any field of a row the ledger accepts can carry that text, so a
/// reader is told only that it was withheld and how long it was.
pub fn run_row(sealed: &SealedRun) -> Value {
    let run = &sealed.run;
    let intent = match &run.task_id {
        Some(_) => {
            json!({ "withheld": "task_launch", "chars": run.intent.chars().count() }).to_string()
        }
        None => run.intent.clone(),
    };
    let mut row = json!({
        "seq": sealed.seq,
        "intent": intent,
        "actor": { "kind": run.actor.kind(), "name": run.actor.name() },
        "cwd": run.cwd,
        "branch": run.branch,
        "started_at": run.started_at.to_rfc3339(),
        "ended_at": run.ended_at.to_rfc3339(),
        "exit_code": run.exit_code,
        "outcome": run.outcome.as_str(),
        "gate": run.gate.as_str(),
        // Spelled out rather than left for the client to infer from `gate`. "Was anything
        // really stopping this" is the one thing an agent must not get wrong about
        // Tervin, and a client that had to know the vocabulary would eventually guess.
        // Null for a gate this build cannot read: neither answer is known (#195).
        "was_enforceable": (run.gate != block_engine::run::Gate::Unreadable)
            .then(|| run.gate.was_enforceable()),
    });
    if let Some(thread_id) = &run.thread_id {
        row["thread_id"] = json!(thread_id.as_str());
    }
    if let Some(block_id) = &run.block_id {
        row["block_id"] = json!(block_id.as_str());
    }
    row
}

/// One Block, as `read-block` serves it: facts about the command, never what it printed.
///
/// Field by field for [`run_row`]'s reason. Left out on purpose: the output and its spill
/// file, and the paths, URLs and diagnostic messages parsed out of it, because all of them
/// are what the command printed (spec 040 T032, the owner's decision of 2026-12-10); and the
/// person's own note and tags, which are their words rather than facts about the run.
pub fn block_row(block: &block_engine::Block) -> Value {
    json!({
        "id": block.id.as_str(),
        "pane_id": block.pane_id.as_str(),
        "thread_id": block.thread_id.as_ref().map(|t| t.as_str()),
        "command": block.command,
        "cwd": block.cwd,
        "host": block.host,
        "started_at": block.started_at.to_rfc3339(),
        "ended_at": block.ended_at.map(|t| t.to_rfc3339()),
        "duration_ms": block.duration_ms,
        "exit_code": block.exit_code,
        "status": block.status,
        "git": {
            "repo_root": block.git.repo_root,
            "branch": block.git.branch,
            "dirty": block.git.dirty,
            "head_sha": block.git.head_sha,
        },
        "output": {
            "total_bytes": block.output.total_bytes,
            "truncated": block.output.truncated,
            "withheld": Wider::CommandOutput,
        },
        "parsed": {
            "error_count": block.parsed.error_count,
            "warning_count": block.parsed.warning_count,
            "tests": block.parsed.tests,
        },
    })
}

/// One row of `list-blocks`: which Block, what was run, how it ended.
pub fn block_list_row(
    id: &tervin_core::BlockId,
    command: &str,
    status: block_engine::BlockStatus,
    exit_code: Option<i32>,
    started_at: tervin_core::Timestamp,
) -> Value {
    json!({
        "id": id.as_str(),
        "command": command,
        "status": status,
        "exit_code": exit_code,
        "started_at": started_at.to_rfc3339(),
    })
}

/// The runtimes whose turn is one text, so an attachment is in the prompt's own row.
const ONE_TEXT: [&str; 2] = ["codex", agent_runtime::muse::RUNTIME_ID];

/// Why a prompt is withheld with its setting on, or a runtime's words are.
const HELD_WHOLE: &str = "Withheld: this can hold what a command printed, and Tervin has no \
                          record of which part does.";

/// How many characters at the start of a prompt were attached rather than typed, or `None` where
/// the row cannot say and so none of it may be served.
///
/// Tervin joins an attachment to what follows with a blank line, so a row with none had nothing
/// attached, whenever it was recorded. A handoff's packet is `None` whatever its row counted: it
/// quotes the prompts and the command output of the Thread it was made from.
fn attached(event: &TervinEvent, text: &str, recorded: Option<usize>) -> Option<usize> {
    if agent_runtime::handoff::holds_packet(text) {
        return None;
    }
    recorded.or((!one_text(event) || !text.contains("\n\n")).then_some(0))
}

fn one_text(event: &TervinEvent) -> bool {
    ONE_TEXT.contains(&event.agent.runtime_id.as_str())
}

/// A Thread's timeline, as a reader outside sees it. `packets` are the prompts a handoff's
/// receipt names ([`Store::handed_over_prompts`]).
///
/// Together rather than one by one, because a runtime's words can repeat what an earlier prompt
/// was given. Codex's and Muse's never leave: a steer they refused, a prompt retention removed
/// and the Thread a fork continues are all things they can repeat that no row here would show.
pub fn event_rows(
    disclosure: &Disclosure,
    events: &[TervinEvent],
    packets: &HashSet<String>,
) -> Vec<Value> {
    let packet = |event: &TervinEvent| packets.contains(event.id.as_str());
    let given = events.iter().any(|event| match &event.payload {
        EventPayload::ContextAttached { .. } => true,
        EventPayload::UserPrompted { text, attached: n } => {
            packet(event) || attached(event, text, *n) != Some(0)
        }
        _ => false,
    });
    events
        .iter()
        .map(|event| {
            let held = match &event.payload {
                EventPayload::UserPrompted { .. } => packet(event),
                _ => given || one_text(event),
            };
            event_row(disclosure, event, held)
        })
        .collect()
}

/// One event of a Thread's timeline, as a reader outside sees it. `held` says that its words may
/// repeat attached text and that nothing records where.
///
/// The largest decision in this module, and it is a `match` rather than a serialisation
/// for exactly that reason. Every payload is projected by hand onto the fields that are
/// *about* the work — which tool, which file, which exit code, which verdict — and the
/// two payloads whose whole content is text are projected onto their length and their
/// absence. A reader is told the text was withheld and which setting would serve it,
/// rather than being handed a row that looks like it had nothing in it.
///
/// A payload this build does not have an arm for cannot occur: the match is exhaustive
/// and adding a variant to `EventPayload` fails to compile here, which is the point. A
/// new event's fields are then somebody's deliberate choice rather than a default.
fn event_row(disclosure: &Disclosure, event: &TervinEvent, held: bool) -> Value {
    let mut row = json!({
        "id": event.id.as_str(),
        "ts": event.ts.to_rfc3339(),
        "kind": event.kind(),
    });
    let links: Vec<Value> = event.links.iter().filter_map(link_row).collect();
    if !links.is_empty() {
        row["links"] = json!(links);
    }
    if let Some(detail) = payload_row(disclosure, event, held) {
        row["detail"] = detail;
    }
    row
}

/// A typed cross-reference, as a reader outside sees it.
///
/// The link vocabulary is how the window crosses from a timeline row to the thing it
/// describes, and handing it out is what lets a script make the same crossing: a
/// `block_id` here is the argument to `read-block`. `Link::File` carries a path and
/// never a body, which is the whole reason it can be served at all.
fn link_row(link: &Link) -> Option<Value> {
    Some(match link {
        Link::Block { block_id } => json!({ "target": "block", "block_id": block_id.as_str() }),
        Link::Pane { pane_id } => json!({ "target": "pane", "pane_id": pane_id.as_str() }),
        Link::File { path, line } => json!({ "target": "file", "path": path, "line": line }),
        Link::DiffHunk { path, hunk_index } => {
            json!({ "target": "diff_hunk", "path": path, "hunk_index": hunk_index })
        }
        Link::Diagnostic { diagnostic_id } => {
            json!({ "target": "diagnostic", "diagnostic_id": diagnostic_id.as_str() })
        }
        Link::Artifact { artifact_id } => {
            json!({ "target": "artifact", "artifact_id": artifact_id.as_str() })
        }
        Link::Test { suite, case } => json!({ "target": "test", "suite": suite, "case": case }),
        Link::Commit { sha } => json!({ "target": "commit", "sha": sha }),
        // The one link that is not about this machine, and the one a reader outside must
        // not be handed: a URL an agent produced is somewhere for a caller to go, and a
        // caller that fetched it would be Tervin causing a request nobody chose. The
        // link is reported as present and its destination is not.
        Link::Url { .. } => json!({ "target": "url", "withheld": true }),
    })
}

/// What a withheld text says about itself.
///
/// Its length and the setting that would serve it, and never a prefix: a first line is
/// still the text, and "a bit of it" is the shape every leak in this class has.
fn withheld(text: &str, entry: Wider) -> Value {
    json!({
        "withheld": entry,
        "chars": text.chars().count(),
        "setting": entry.key(),
    })
}

/// A runtime's own free text: served where prompt text is, withheld where it is not, and never
/// served where it can repeat attached text (`held`).
fn runtime_words(disclosure: &Disclosure, text: &str, held: bool) -> Value {
    if !disclosure.allows(Wider::PromptText) {
        withheld(text, Wider::PromptText)
    } else if held {
        // A string, as the reason it stands for is, so the field keeps its type (#912).
        json!(HELD_WHOLE)
    } else {
        json!(text)
    }
}

fn payload_row(disclosure: &Disclosure, event: &TervinEvent, held: bool) -> Option<Value> {
    Some(match &event.payload {
        EventPayload::ThreadStarted { tier, .. } => json!({ "tier": tier }),

        EventPayload::UserPrompted { text, .. } if !disclosure.allows(Wider::PromptText) => {
            withheld(text, Wider::PromptText)
        }
        // The switch is for what the person typed. What a command printed has none (spec 040
        // T032), and an attachment can be exactly that (#1001).
        EventPayload::UserPrompted { text, attached: n } => {
            match attached(event, text, *n).filter(|_| !held) {
                Some(0) => json!({ "text": text }),
                Some(n) => json!({
                    "text": text.chars().skip(n).collect::<String>(),
                    "attached_chars": n,
                }),
                None => json!({
                    "withheld": Wider::CommandOutput,
                    "chars": text.chars().count(),
                    "note": HELD_WHOLE,
                }),
            }
        }

        // The description of an attachment rather than the attachment: "3 blocks",
        // "diff of src/x.rs". What was attached is content and is not here; that
        // something was is a fact about the turn and is.
        EventPayload::ContextAttached { kinds, .. } => json!({ "kinds": kinds }),

        EventPayload::ContextCompacted {
            automatic,
            tokens_before,
            tokens_after,
        } => json!({
            "automatic": automatic,
            "tokens_before": tokens_before,
            "tokens_after": tokens_after,
        }),

        EventPayload::AgentMessage {
            text, is_reasoning, ..
        } => {
            let mut row = if disclosure.allows(Wider::AgentMessages) {
                json!({ "text": text })
            } else {
                withheld(text, Wider::AgentMessages)
            };
            row["is_reasoning"] = json!(is_reasoning);
            row
        }

        EventPayload::ReasoningProgress {
            estimated_tokens, ..
        } => json!({ "estimated_tokens": estimated_tokens }),

        // The steps, which the boundary names as readable, and never `raw_text` unless
        // the plan document has been widened — the document is a file's contents, and a
        // file's contents are the floor's other side.
        EventPayload::PlanProposed { steps, raw_text } => {
            let mut row = json!({
                "steps": steps.iter().map(|step| json!({
                    "description": step.description,
                    "touches": step.touches,
                })).collect::<Vec<_>>(),
            });
            match (raw_text, disclosure.allows(Wider::PlanDocument)) {
                (Some(text), true) => row["document"] = json!(text),
                (Some(text), false) => row["document"] = withheld(text, Wider::PlanDocument),
                (None, _) => {}
            }
            row
        }

        EventPayload::PlanCleared {} => json!({}),
        EventPayload::PlanApproved { authority } => json!({ "authority": authority }),

        EventPayload::ToolRequested {
            tool_use_id,
            tool_name,
            ..
        } => json!({ "tool_use_id": tool_use_id, "tool": tool_name }),

        // That a hook answered and whether what it did is known. Neither command, for the reason
        // `tool.requested` carries no arguments.
        EventPayload::ToolRewritten {
            tool_use_id,
            tool_name,
            rewritten,
            ..
        } => json!({
            "tool_use_id": tool_use_id,
            "tool": tool_name,
            "rewrite_known": rewritten.is_some(),
        }),

        // `output_summary` is the adapter's own one-line rendering and is deliberately
        // absent: for a shell tool it is the head of what the command printed, which is
        // the scrollback arriving under another name.
        EventPayload::ToolCompleted {
            tool_use_id,
            tool_name,
            is_error,
            duration_ms,
            ..
        } => json!({
            "tool_use_id": tool_use_id,
            "tool": tool_name,
            "is_error": is_error,
            "duration_ms": duration_ms,
        }),

        EventPayload::SubagentProgress {
            tool_use_id,
            subagent_type,
            tool_uses,
            elapsed_ms,
            ..
        }
        | EventPayload::SubagentFinished {
            tool_use_id,
            subagent_type,
            tool_uses,
            elapsed_ms,
            ..
        } => json!({
            "tool_use_id": tool_use_id,
            "subagent": subagent_type,
            "tool_uses": tool_uses,
            "elapsed_ms": elapsed_ms,
        }),

        EventPayload::CommandProposed { command, cwd, risk } => json!({
            "command": command,
            "cwd": cwd,
            "risk": risk_row(risk),
        }),

        EventPayload::CommandStarted {
            command, block_id, ..
        } => json!({
            "command": command,
            "block_id": block_id.as_ref().map(|b| b.as_str()),
        }),

        // The one payload with no readable projection at all: an excerpt of output is
        // output. That an agent's command printed something is already carried by
        // `command.completed`, and the bytes are on the Block.
        EventPayload::CommandOutput {
            stream, block_id, ..
        } => json!({
            "stream": stream,
            "block_id": block_id.as_ref().map(|b| b.as_str()),
            "withheld": Wider::CommandOutput,
        }),

        EventPayload::CommandCompleted {
            command,
            exit_code,
            duration_ms,
            exit_code_reported,
            exit_observed,
            block_id,
            ..
        } => json!({
            "command": command,
            // Only where a runtime actually reported one. A derived 0/1 presented as an
            // exit status is the defect the field exists to prevent, one reader along.
            "exit_code": exit_code_reported.then_some(exit_code),
            "exit_code_reported": exit_code_reported,
            "exit_observed": exit_observed,
            "duration_ms": duration_ms,
            "block_id": block_id.as_ref().map(|b| b.as_str()),
        }),

        EventPayload::FileRead { path, lines } => json!({ "path": path, "lines": lines }),

        EventPayload::FileChanged { change } => json!({ "file": change_row(change) }),

        // The diff Tervin already computed, which the boundary names as readable: it is a
        // patch the agent proposed and Tervin recorded, not a file read off disk. Served
        // with the paths so a reader can tell what it covers before deciding to read it.
        EventPayload::PatchProposed {
            files,
            unified_diff,
        } => json!({
            "files": files.iter().map(change_row).collect::<Vec<_>>(),
            "unified_diff": unified_diff,
        }),

        EventPayload::PatchApplied { files, authority } => json!({
            "files": files.iter().map(change_row).collect::<Vec<_>>(),
            "authority": authority,
        }),

        EventPayload::GitChanged {
            branch,
            dirty,
            changed_files,
            external_commits,
        } => json!({
            "branch": branch,
            "dirty": dirty,
            "changed_files": changed_files,
            "external_commits": external_commits,
        }),

        EventPayload::TestStarted { suite, block_id } => json!({
            "suite": suite,
            "block_id": block_id.as_ref().map(|b| b.as_str()),
        }),

        EventPayload::TestCompleted {
            suite,
            outcome,
            passed,
            failed,
            skipped,
            duration_ms,
            block_id,
        } => json!({
            "suite": suite,
            "outcome": outcome,
            "passed": passed,
            "failed": failed,
            "skipped": skipped,
            "duration_ms": duration_ms,
            "block_id": block_id.as_ref().map(|b| b.as_str()),
        }),

        EventPayload::DiagnosticDetected {
            severity,
            message,
            path,
            line,
            source,
            ..
        } => json!({
            "severity": severity,
            // A refused form names the server and field in the host's words. Keep
            // those behind the same switch as the fields of a form we can draw.
            "message": if source.as_deref() == Some("codex/mcp") && !disclosure.allows(Wider::AgentMessages) {
                withheld(message, Wider::AgentMessages)
            } else if held && source.as_deref().is_some_and(|s| {
                s != "codex/mcp" && s.split('/').next() == Some(event.agent.runtime_id.as_str())
            }) {
                json!(HELD_WHOLE)
            } else {
                json!(message)
            },
            "path": path,
            "line": line,
            "source": source,
        }),

        // The three that answer "what was refused and by whom", which is the question the
        // whole read surface was asked. `interceptable` is served on all three because a
        // reader that cannot tell a gate from an observation would report the wrong thing
        // about the one product claim that must never be wrong.
        EventPayload::PermissionRequested {
            request_id,
            action,
            risk,
            interceptable,
            unconfirmed,
        } => json!({
            "request_id": request_id.as_str(),
            "action": action,
            "risk": risk_row(risk),
            "interceptable": interceptable,
            "unconfirmed": unconfirmed,
        }),

        EventPayload::PermissionGranted {
            request_id,
            action,
            authority,
            scope,
        } => json!({
            "request_id": request_id.as_ref().map(|r| r.as_str()),
            "action": action,
            "authority": authority,
            "scope": scope,
        }),

        // Tervin's own reason is its words; a runtime's is a hook's stderr or a reviewer's
        // rationale, which can quote the prompt it was given (#701).
        EventPayload::PermissionDenied {
            request_id,
            action,
            authority,
            role,
            reason,
        } => {
            let mut row = json!({
                "request_id": request_id.as_ref().map(|r| r.as_str()),
                "action": action,
                "authority": authority,
                "reason": match (reason, authority) {
                    (Some(text), tervin_core::events::DecisionAuthority::ProviderNative) => {
                        runtime_words(disclosure, text, held)
                    }
                    _ => json!(reason),
                },
            });
            if let Some(role) = role {
                row["role"] = json!(role);
            }
            row
        }

        EventPayload::ArtifactCreated { path, byte_len, .. } => {
            json!({ "path": path, "byte_len": byte_len })
        }

        EventPayload::CostUpdated { snapshot } => json!({ "cost": snapshot }),

        // The result line a runtime writes when a Thread ends is the agent's own words,
        // so it is an agent message under a different name and is held to the same
        // switch. The duration and the cost are not.
        EventPayload::ThreadCompleted {
            result,
            duration_ms,
            cost,
        } => {
            let mut row = json!({ "duration_ms": duration_ms, "cost": cost });
            match (result, disclosure.allows(Wider::AgentMessages)) {
                (Some(text), true) => row["result"] = json!(text),
                (Some(text), false) => row["result"] = withheld(text, Wider::AgentMessages),
                (None, _) => {}
            }
            row
        }

        // A runtime's failure can echo what it was sent, Role instructions included, so
        // its words are held with the prompt; that it failed and whether it can recover
        // are not (#701).
        EventPayload::ThreadFailed {
            reason,
            recoverable,
        } => json!({
            "reason": runtime_words(disclosure, reason, held),
            "recoverable": recoverable,
        }),

        EventPayload::ThreadState { state } => json!({ "state": state }),

        // Kept rather than dropped, exactly as the timeline keeps it: an event Tervin
        // could not classify is a hole in the record, and a reader told nothing about it
        // would read the timeline as complete.
        // Only the kind: an adapter may append an excerpt of the raw message after " · "
        // (Codex does), and that excerpt can be the prompt (#701).
        EventPayload::RuntimeUnclassified { source_type } => json!({
            "source_type": source_type.split(" · ").next().unwrap_or_default(),
        }),

        // Ids, a flag and a time: nothing of the packet's text, which its prompt row governs.
        // The source is a relation between two Threads; after the source is deleted its id may
        // appear in no row a reader is served, and the relation is still all that is disclosed
        // (spec 010, `review-gate.md` A.4 and its round-1 qualification).
        EventPayload::HandoffReceived {
            prompt_event_id,
            edited,
            snapshot_built_at,
            from_thread,
        } => json!({
            "prompt_event_id": prompt_event_id,
            "edited": edited,
            "snapshot_built_at": snapshot_built_at,
            "from_thread": from_thread,
        }),

        // The server, labels and choices can repeat the prompt just as the question can.
        EventPayload::FormRequested {
            form_id,
            server,
            message,
            fields,
        } => {
            let mut row = if disclosure.allows(Wider::AgentMessages) {
                json!({ "server": server, "message": message, "fields": fields })
            } else {
                withheld(message, Wider::AgentMessages)
            };
            row["form_id"] = json!(form_id);
            row["field_count"] = json!(fields.len());
            row
        }

        // A question is the agent's words and its answer a choice among them, so both are
        // governed as the agent's messages are; the id, the count and the ending are facts
        // about the Thread.
        EventPayload::QuestionAsked {
            question_id,
            question,
            options,
            ..
        } => {
            let mut row = if disclosure.allows(Wider::AgentMessages) {
                json!({ "question": question, "options": options })
            } else {
                withheld(question, Wider::AgentMessages)
            };
            row["question_id"] = json!(question_id);
            row["option_count"] = json!(options.len());
            row
        }
        EventPayload::QuestionAnswered {
            question_id,
            answers,
        } => {
            let mut row = if disclosure.allows(Wider::AgentMessages) {
                json!({ "answers": answers })
            } else {
                withheld(&answers.join("\n"), Wider::AgentMessages)
            };
            row["question_id"] = json!(question_id);
            row
        }
        EventPayload::QuestionClosed {
            question_id,
            outcome,
        } => json!({ "question_id": question_id, "outcome": outcome }),
    })
}

/// A file change, as a reader outside sees it: which file, how it changed, how much.
///
/// `FileChange` carries no body — the line counts are what Tervin computed — so this is
/// a projection for the same reason as everything else here rather than because anything
/// had to be taken out.
fn change_row(change: &tervin_core::events::FileChange) -> Value {
    json!({
        "path": change.path,
        "kind": change.kind,
        "added": change.added_lines,
        "removed": change.removed_lines,
    })
}

/// A risk assessment, as a reader outside sees it.
///
/// `enforceable` is served with the level rather than under it, because the two are
/// separate questions and a reader that took a level for a gate would report Tervin as
/// having stopped something it only watched.
fn risk_row(risk: &tervin_core::RiskAssessment) -> Value {
    json!({
        "level": risk.level,
        "categories": risk.categories,
        "reasons": risk.reasons,
        "enforceable": risk.enforceable,
    })
}

/// A Thread's plan, as a reader outside sees it.
///
/// Reconstructed from the events rather than read from the plan file, which is the same
/// reconstruction the Plan surface does and for the same reason: the events are what
/// Tervin observed, and the file is a file. The newest `plan.proposed` wins — the stream
/// is append-only and a revised plan is a new event rather than an edit — and a
/// `plan.approved` counts only if it came after the plan it would be approving.
///
/// `None` where the Thread proposed no plan. That is an answer rather than an absence,
/// and the caller says so.
pub fn plan_view(disclosure: &Disclosure, events: &[TervinEvent]) -> Option<Value> {
    let (at, proposed) = events.iter().rev().find_map(|event| match &event.payload {
        EventPayload::PlanProposed { .. } => Some((event.ts, event)),
        _ => None,
    })?;
    let approved = events
        .iter()
        .rev()
        .take_while(|event| event.ts >= at)
        .find_map(|event| match &event.payload {
            EventPayload::PlanApproved { authority } => Some(authority),
            _ => None,
        });

    let mut view = json!({ "proposed_at": at.to_rfc3339() });
    if let Some(detail) = payload_row(disclosure, proposed, false) {
        // Merged rather than nested, so `steps` sits where a caller reading the verb's
        // name would look for it rather than one level down under the event that carried
        // it.
        if let Some(fields) = detail.as_object() {
            for (name, value) in fields {
                view[name] = value.clone();
            }
        }
    }
    // Present either way, because "no plan step has an approval" and "this plan was
    // approved" are both answers and an absent key is neither.
    view["approved"] = match approved {
        Some(authority) => json!({ "authority": authority }),
        None => Value::Null,
    };
    Some(view)
}

/// Whether Tervin was actually holding a gate on this Thread, from what it observed.
///
/// The field a reader outside has to have before it acts on anything else here, and the
/// one this whole surface would be dishonest without. Tervin genuinely gates a runtime
/// routed through it; for a runtime that acts on its own, Tervin can watch and interrupt
/// but not pre-empt, and a caller that could not tell those apart would report Tervin as
/// having stopped something it only saw go past.
///
/// **An observation and never a configuration.** It is read off the Thread's own
/// `permission.requested` events, where the arbiter recorded what was true of the request
/// it was answering — not from the adapter's capability table, which says what a runtime
/// is *expected* to support. A capability becomes `Supported` when something has been
/// observed working, and this is that rule at the level of one Thread: a Thread nothing
/// has ever asked permission for has proven nothing either way, and the answer is `null`
/// with the sentence saying so rather than an optimistic `true`.
///
/// The *most recent* request rather than all of them, because it is the only one that can
/// be spoken about in the present tense: permission mode changes mid-Thread, and a Thread
/// that was gated an hour ago and is not now would otherwise report a gate it no longer
/// has. `requests` carries the count so a reader can see how thin the evidence is.
///
/// In `read-thread` and deliberately not in `list-threads`: this needs a Thread's events,
/// and answering it for two hundred rows is two hundred timeline reads for a column.
pub fn gate_evidence(events: &[TervinEvent]) -> Value {
    let mut requests = 0usize;
    let mut newest: Option<(bool, bool)> = None;
    for event in events {
        if let EventPayload::PermissionRequested {
            interceptable,
            unconfirmed,
            ..
        } = &event.payload
        {
            requests += 1;
            // Later events overwrite earlier ones: `thread_events` is in insertion order,
            // so the last one seen is the most recent one.
            // Under ACP 2 the agent waits and then acts itself, so a refusal is not known to
            // stop it.
            newest = Some((*interceptable, *interceptable && !unconfirmed));
        }
    }
    let note = match newest {
        Some((_, true)) => {
            "Tervin held the most recent permission request on this Thread and could have \
             stopped it."
        }
        Some((true, false)) => {
            "The agent waited for Tervin's answer to the most recent permission request on this \
             Thread and acts itself. Nothing confirms that a refusal would have stopped it."
        }
        Some((false, false)) => {
            "Tervin saw the most recent permission request on this Thread and could not have \
             stopped it. It is recorded, not approved."
        }
        None => {
            "Nothing has asked this Thread for permission, so nothing here says whether Tervin \
             could stop it. This is an absence of evidence rather than an absence of a gate."
        }
    };
    json!({
        "enforceable": newest.map(|(_, enforceable)| enforceable),
        "requests_observed": requests,
        "note": note,
    })
}

/// Which of these Threads ever proposed a plan, asked once for the whole list.
///
/// Here rather than at each call site because both readers want it and neither should be
/// the one that remembers to ask: a `has_plan` that is false because nobody looked is a
/// field claiming an absence it never checked.
pub fn plans_among(store: &Store, threads: &[Thread]) -> HashSet<String> {
    let ids: Vec<ThreadId> = threads.iter().map(|t| t.id.clone()).collect();
    store.threads_with_plans(&ids).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::run::{Actor, Gate, Outcome, Run};

    /// A sealed row carrying everything phase 3 can put on one.
    fn sealed() -> SealedRun {
        let at = tervin_core::now();
        let run = Run {
            id: tervin_core::RunId::from_external("run_one"),
            parent_id: None,
            actor: Actor::Agent {
                runtime_id: "claude-code".to_string(),
            },
            intent: "cargo test".to_string(),
            cwd: "/tmp/project".to_string(),
            repo_root: None,
            worktree: None,
            branch: Some("main".to_string()),
            started_at: at,
            ended_at: at,
            exit_code: Some(0),
            outcome: Outcome::Ok,
            gate: Gate::EnforcedAllow,
            thread_id: None,
            block_id: None,
            cost_json: None,
            task_id: None,
            spec_hash: None,
            role_id: None,
            role_name: None,
        }
        .caused_by(
            Some(tervin_core::TaskId::from_external("task_7f")),
            Some("c0ffee".to_string()),
        )
        .and_then(|run| {
            run.launched_as(
                Some(tervin_core::RoleId::from("role_9a".to_string())),
                Some("tester".to_string()),
            )
        })
        .expect("none is empty");
        SealedRun {
            run,
            seq: 1,
            prev_hash: block_engine::run::GENESIS.to_string(),
            hash: "a".repeat(64),
        }
    }

    #[test]
    fn which_task_and_which_spec_caused_a_run_do_not_leave_this_machine() {
        // The ruling written at `run_row`, held by a test rather than by the comment
        // alone. Both fields are on the struct and reach the window for free through
        // `#[serde(flatten)]`; a reader outside gets a field only when somebody adds it
        // to this builder, and these two are not added. The row is built field by field
        // for exactly this reason, so a new field on `Run` cannot arrive here by itself.
        let row = run_row(&sealed());
        // Spec 005's Role, by id and name, for `task_id`'s reason: board bookkeeping and
        // the person's own words.
        for withheld in ["task_id", "spec_hash", "role_id", "role_name"] {
            assert!(
                row.get(withheld).is_none(),
                "{withheld} left the machine: {row}"
            );
        }
        assert!(!row.to_string().contains("tester") && !row.to_string().contains("role_9a"));
        // The fields that are served, so this is not a test that would pass against an
        // empty object.
        assert_eq!(row["was_enforceable"], json!(true));
        assert_eq!(row["branch"], json!("main"));
    }

    #[test]
    fn a_task_launchs_intent_is_withheld_whole_and_any_other_is_served() {
        // #254: a task launch's intent is the sealed JSON holding the composed prompt, the
        // launch error and the image's probe replies, and any field of a row `append_run`
        // accepts could carry them, so none of it is served: only that it was withheld.
        let mut launch = sealed();
        let secret = "Acceptance criteria: the private roadmap";
        launch.run.intent = json!({
            "kind": "task_launch",
            "prompt": secret,
            "base": secret,
            "mounts": [secret],
            "error": "docker: refused",
            "isolation_detail": { "agent_in_image": "claude 9.9" },
        })
        .to_string();
        let row = run_row(&launch);
        let served = row.to_string();
        for leaked in [secret, "docker: refused", "claude 9.9"] {
            assert!(!served.contains(leaked), "{leaked:?} was served: {row}");
        }
        let intent: Value = serde_json::from_str(row["intent"].as_str().expect("a string"))
            .expect("the withholding is JSON");
        assert_eq!(intent["withheld"], json!("task_launch"));
        assert_eq!(
            intent["chars"],
            json!(launch.run.intent.chars().count()),
            "{intent}"
        );

        let mut command = sealed();
        command.run.task_id = None;
        command.run.spec_hash = None;
        assert_eq!(run_row(&command)["intent"], json!("cargo test"));
    }

    fn served(disclosure: &Disclosure, payload: EventPayload) -> Value {
        let event = TervinEvent::new(tervin_core::AgentIdentity::tervin(), "summary", payload);
        event_rows(disclosure, &[event], &HashSet::new()).remove(0)
    }

    #[test]
    fn a_relayed_forms_words_and_choices_are_held_with_agent_messages() {
        let form = EventPayload::FormRequested {
            form_id: "one".into(),
            server: "private server".into(),
            message: "private question".into(),
            fields: vec![tervin_core::events::FormField {
                name: "private field".into(),
                label: None,
                kind: tervin_core::events::FormFieldKind::OneOf {
                    options: vec!["private choice".into()],
                },
                required: false,
            }],
        };
        let row = served(&Disclosure::floor(), form.clone());
        assert_eq!(row["kind"], "form.requested");
        assert_eq!(row["detail"]["field_count"], 1);
        assert!(!row.to_string().contains("private"));
        let mut wide = Disclosure::floor();
        wide.wider.insert("disclosure.agent_messages");
        assert_eq!(
            served(&wide, form)["detail"]["fields"][0]["options"][0],
            "private choice"
        );
    }

    #[test]
    fn a_request_whose_refusal_nothing_confirms_is_no_evidence_of_a_gate() {
        let asked = |interceptable, unconfirmed| {
            let payload = EventPayload::PermissionRequested {
                request_id: tervin_core::RequestId::new(),
                action: "ls".into(),
                risk: tervin_core::RiskAssessment::benign(),
                interceptable,
                unconfirmed,
            };
            gate_evidence(&[TervinEvent::new(
                tervin_core::AgentIdentity::tervin(),
                "asked",
                payload,
            )])
        };
        assert_eq!(asked(true, false)["enforceable"], true);
        assert_eq!(asked(false, false)["enforceable"], false);
        let two = asked(true, true);
        assert_eq!(two["enforceable"], false);
        let note = two["note"].as_str().unwrap();
        assert!(note.contains("Nothing confirms"), "{note}");
    }

    #[test]
    fn a_role_refusal_names_the_role_beside_the_authority_only_when_present() {
        let refusal = |role| {
            served(
                &Disclosure::floor(),
                EventPayload::PermissionDenied {
                    request_id: None,
                    action: "Edit".into(),
                    authority: tervin_core::events::DecisionAuthority::Tervin,
                    role,
                    reason: None,
                },
            )
        };
        let row = refusal(Some("Reviewer".into()));
        assert_eq!(row["detail"]["authority"], "tervin");
        assert_eq!(row["detail"]["role"], "Reviewer");
        assert!(refusal(None)["detail"].get("role").is_none());
    }

    #[test]
    fn a_runtimes_own_words_that_can_echo_the_prompt_are_withheld_with_the_prompt() {
        // #701: a Codex app-server turn that fails echoes what it was sent, Role
        // instructions included, and a hook's stderr or a raw item can carry the same text.
        let prompt = "Role: keep the roadmap private. Prompt: hunter2";
        let rows = [
            served(
                &Disclosure::floor(),
                EventPayload::ThreadFailed {
                    reason: format!("turn/completed failed for input {prompt}"),
                    recoverable: Some(false),
                },
            ),
            served(
                &Disclosure::floor(),
                EventPayload::PermissionDenied {
                    request_id: None,
                    action: "UserPromptSubmit".to_string(),
                    authority: tervin_core::events::DecisionAuthority::ProviderNative,
                    role: None,
                    reason: Some(format!("hook refused: {prompt}")),
                },
            ),
            served(
                &Disclosure::floor(),
                EventPayload::RuntimeUnclassified {
                    source_type: format!("codex/item userMessage · {{\"text\":\"{prompt}\"}}"),
                },
            ),
        ];
        for row in &rows {
            assert!(!row.to_string().contains("hunter2"), "served: {row}");
        }
        assert_eq!(
            rows[0]["detail"]["reason"]["withheld"],
            json!("prompt_text")
        );
        assert_eq!(rows[0]["detail"]["recoverable"], json!(false));
        assert_eq!(
            rows[1]["detail"]["reason"]["withheld"],
            json!("prompt_text")
        );
        assert_eq!(
            rows[2]["detail"]["source_type"],
            json!("codex/item userMessage")
        );

        // Tervin's own refusal reason is its own words and stays served.
        let tervin = served(
            &Disclosure::floor(),
            EventPayload::PermissionDenied {
                request_id: None,
                action: "rm -rf /".to_string(),
                authority: tervin_core::events::DecisionAuthority::Tervin,
                role: None,
                reason: Some("Deletes outside the worktree.".to_string()),
            },
        );
        assert_eq!(
            tervin["detail"]["reason"],
            json!("Deletes outside the worktree.")
        );
    }

    #[test]
    fn a_failures_words_are_served_once_prompt_text_is_widened() {
        let mut wide = Disclosure::floor();
        wide.wider.insert("disclosure.prompt_text");
        let row = served(
            &wide,
            EventPayload::ThreadFailed {
                reason: "401 Unauthorized".to_string(),
                recoverable: None,
            },
        );
        assert_eq!(row["detail"]["reason"], json!("401 Unauthorized"));
    }

    #[test]
    fn a_gate_this_build_cannot_read_is_served_as_unreadable_and_not_as_unenforceable() {
        let mut unread = sealed();
        unread.run.gate = block_engine::run::Gate::Unreadable;
        let row = run_row(&unread);
        assert_eq!(row["gate"], json!("unreadable"));
        assert_eq!(row["was_enforceable"], json!(null));
    }
}
