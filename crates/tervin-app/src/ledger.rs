//! Turning what Tervin observed into ledger rows.
//!
//! `block_engine::run` owns what a [`Run`] *is* and how it is sealed; this module owns
//! the much narrower question of **when Tervin knows enough to write one**. The two are
//! separate because the first is a pure data structure with no opinion about Tervin, and
//! the second is entirely opinion — every function here is an argument about what can
//! honestly be claimed from what was seen.
//!
//! ## Fifteen moments, and no others
//!
//! A row is written once, at the moment the outcome is known, and never updated — the
//! chain cannot survive a mutation. This module owns the first two of the fifteen moments
//! where an outcome becomes known, and the other thirteen are named here so that this list is
//! the whole of them (spec 001's review gate, section D, read against every
//! `append_run` call site on 2026-11-19, and the fifth with `gates.rs`):
//!
//!  1. **A pane's Block closes** ([`record_block`]). Something ran and Tervin watched it
//!     end; a Block that closed without its completion mark says `Unobserved` rather than
//!     guess. A command an agent's session ran is this moment too
//!     ([`record_agent_block`], #303): an ACP terminal Tervin started, or a call the host
//!     named, paired with its own result and its own decision by the host's call id.
//!  2. **A gate refuses** ([`record_refusal`], called by the agent arbiter in
//!     `state.rs`). Something did not run, and Tervin is the reason: a Rules denial, or a
//!     held request that ended unanswered.
//!  3. **An MCP Ledger tool answers** (`mcp_server.rs`). `tervin mcp` records a supported
//!     tool call that produced a result, as the actor `External { tool: "mcp" }`: the same
//!     name for every client, because a process on a pipe cannot prove who it is.
//!  4. **A Task launch attempt returns** (`task_launch` in `work.rs`). A claimed launch
//!     records its attempt once it succeeds or fails, a failure before the runtime started
//!     included, caused by the Task, and by the approved Spec digest where the Task has one.
//!  5. **A pull request is opened or merged** (`pull_request.rs`). One row for each run of `gh`
//!     that a person's press started, `Unobserved` where Tervin stopped waiting for it. A read
//!     of GitHub writes nothing.
//!  6. **A project's check ends** (`gates.rs`). One that Rules or a person refused, or that
//!     nobody answered for, is a Run too, and says it was refused.
//!  7. **A person's press writes a notes file** (`knowledge.rs`). A note approved, added or
//!     taken back in the window is rendered under `.tervin/`, or an approved one promoted to
//!     a skill there, and the row names the file. A write that failed has no row: the window
//!     says so, and no file changed.
//!  8. **A person's press approves and runs a Proofmesh verification recipe**
//!     (`verification.rs`, #344). One row for `proofmesh verification approve` and one for
//!     `run`, each the person's and each put to Rules first; a command Rules refused started
//!     nothing and has no row.
//!  9. **A person's press hands a packet to an agent** (`deliver_handoff` in `commands.rs`,
//!     spec 028 US3). One row once the adapter handed the bytes over, filed under the
//!     receiving Thread and naming both Threads and the sha256 of the bytes sent. A send
//!     refused, failed, possibly sent or only queued has no row, as it has no receipt.
//!
//! 10. **A person's press tests a connector** (`test_with` in `connect.rs`, spec 015). One
//!     row once the one request to GitHub, Slack or a tracker has an answer or ran out of time,
//!     `Actor::Human` and `ungated` because the press is the consent, naming the host and the
//!     path (Slack's host alone: its path is the secret). A variable that is not set sent
//!     nothing and has no row. A notification posted to Slack is not a moment here: its
//!     record is the board's `notifications` table.
//! 11. **An Orbit run or resume child ends** (`orbit.rs`, spec 018). One row per child a
//!     person's press started, as the actor `External { tool: "orbit" }`, with the gate
//!     Rules gave the press: Orbit's workers ran outside Tervin's hooks. A child whose end
//!     a closed window missed is `Unobserved` at the next start.
//! 12. **A person's press reads SCF or acts on it, or a follow of an SCF run ends** (`scf.rs`,
//!     spec 042). One row per approval read and one per answer or start sent, with SCF's refusal as the
//!     outcome and `Unobserved` where its answer was not seen, a closed window included; the
//!     row has the ids and the host, never the note or a token. One row per `scf-cli` or `forge-cli` read once it answered, failed or ran out of
//!     time, and one per follow once the run ended, SCF refused the stream or the person
//!     stopped following, filed under the Thread it drew; a follow a closed window missed is
//!     `Unobserved` at the next start. `Actor::Human` and `ungated`: the press is the consent.
//!     SCF's rows and events are never rows here.
//! 13. **A person's press tells circuit-breaker something** (`tell` in `circuit_breaker.rs`, spec
//!     022). One row per `cb acknowledge`, `cb interrupt` or `cb end` that started, with the
//!     command line as run and the exit as observed, `Unobserved` where Tervin stopped waiting.
//!     `Actor::Human` and `ungated`: the press is the consent. What circuit-breaker logs in its own
//!     session is never a row here.
//! 14. **A review-voice review ends** (`review_voice_run.rs`, spec 020 US1). One row per review a
//!     person's press started from its sheet, `Actor::Human` and `ungated`: the sheet is the
//!     consent, and its agents ran under review-voice's limits. A review Tervin did not see the
//!     end of is `Unobserved` at the next start, one it died while starting included. One it
//!     saw not start has no row.
//! 15. **A merge queue step ends** (`work/merge_queue.rs`, spec 013). One row per step with
//!     its Task, `Actor::Human` and `ungated`, because the press of Approve or Merge next is the
//!     consent: `Ok` once git moved the target, written once per commit before the board records it, and
//!     `Failed` with why where the step stopped. The checks it ran are rows of their own.
//!
//! Nothing else writes here; a sixteenth moment moves this list in the same commit. In
//! particular, an *allowed* action does not get a row when it is allowed — it gets one
//! when it finishes, as a Block, because until then there is no outcome to record and a
//! row saying "allowed" would be a row about a decision rather than about a thing that
//! happened.
//!
//! ## Under-claiming on purpose
//!
//! The gate on a command Run is read back out of the audit table, which is where the
//! arbiter already wrote it. When no audit row is found, the Run says
//! [`Gate::Ungated`] — "no rule asked about this" — which is exactly true for a command a
//! person typed at a prompt and is the *weakest* thing that can be said about anything
//! else. That direction is deliberate: over-claiming here would put "Tervin approved
//! this" beside an action nothing ever gated, in the one record the product asks to be
//! believed about. A ledger that occasionally understates its own involvement is
//! recoverable; one that overstates it is the whole product broken.
//!
//! **An under-claim is still a false sentence, and three routes were making it for every
//! row.** A trigger's command, a `send-text --submit` and a `.tervin/` workflow step write
//! their audit pair with `thread_id` NULL, and the Run said `Ungated` — *nothing asked
//! about this* — with the decision sitting in the database three columns away.
//! [`Store::gate_of_decision`] is the key that reaches it, and what carries the key is the
//! gate itself: an origin holds the id of the row it wrote, so the gate a Run reports is
//! the gate that ran for *that* command and not for a command that reads the same. Where
//! the origin carries no id, or the row it names is not a decision, the Run is `Ungated`
//! again — the direction above, unchanged.
//!
//! **It is the only key.** A lookup by a Block's Thread and command line was here until
//! #226 and #313, and every decision it found was another call's: a managed agent's own
//! commands reach [`record_agent_block`] and never [`record_block`], so the Blocks
//! carrying a Thread there are a pane's, from a pane opened for that Thread, and the newest decision about the same
//! line in that Thread was made for some earlier call, of any age.
//!
//! The third of those routes was closed last and separately, because it is the one where
//! the two columns come apart. A step is the user by decision rather than by default, so
//! its origin exists for the gate alone and names [`Actor::Human`] — the value this module
//! would have reached anyway. Getting a row's gate right must not cost it its name.
//!
//! **That safeguard is about the gate and has never covered the actor**, and the
//! difference is the reason [`crate::origin`] exists. `Gate::Ungated` on something Tervin
//! did gate says less than the truth; [`Actor::Human`] on a command a trigger dispatched
//! says something else entirely — *a person at a prompt in this window* — about work
//! nobody was present for. There is no under-claiming direction available for a name. So
//! the actor is read from the two things that are evidence: the Thread a Block carries,
//! and a dispatch an unattended route left behind *after its bytes were seen going to a
//! pane*, matched in that pane, consumed once and expiring. Where neither answers, the row
//! is still [`Actor::Human`], which is what it was for all of them before.

use block_engine::run::{Actor, Gate, Outcome, Run, SealedRun};
use block_engine::{Block, BlockStatus, Store};
use tervin_core::{RunId, ThreadId};

use crate::origin::PendingOrigins;

/// How a Block's status reads as a ledger outcome.
///
/// `Running` and `Unknown` both become [`Outcome::Unobserved`], and that is the honest
/// pair rather than a shrug. A Block still marked `Running` when its pane went away
/// ended in a way nobody saw; a shell that exited mid-command leaves `Unknown`. Neither
/// is a failure — calling them one would put a red row in the ledger for work that may
/// well have succeeded — and neither is a success.
fn outcome_of(status: BlockStatus) -> Outcome {
    match status {
        BlockStatus::Succeeded => Outcome::Ok,
        BlockStatus::Failed => Outcome::Failed,
        BlockStatus::Interrupted => Outcome::Interrupted,
        BlockStatus::Running | BlockStatus::Unknown => Outcome::Unobserved,
    }
}

/// Who ran a Block.
///
/// Three answers and an order, and the order is what makes each of them evidence rather
/// than a guess.
///
/// **A claimed dispatch names its dispatcher**: a trigger, a tool over the control socket,
/// or a `.tervin/` step, matched to the Block by [`PendingOrigins::claim`] in the pane its
/// bytes were seen going to, narrowly, once, and inside a window. A command the rules merely
/// *allowed* is not one of them: an unsent dispatch is never claimed. What the match will and
/// will not rule out is that module's header.
///
/// **A pane's Block nothing claimed is [`Actor::Human`]**, which is what a command typed at a
/// prompt in this window is, and what a `.tervin/` step is too: a decision, not the place the
/// other answers ran out. A step's origin names `Actor::Human` as well, for its gate. The
/// person pressing Run had every line of the sequence in front of them, so the person who
/// gave that consent is who is asking for step three. Every route into `lib/steprunner.ts`
/// is that press except `lib/triggers.ts`, which names its trigger, and
/// `every_sequence_a_person_did_not_start_names_who_did` keeps a fifth from arriving
/// unnoticed. docs/ARCHITECTURE.md carries the argument.
///
/// **Unless the pane was opened for a Thread** (#307). A line there nothing claimed was
/// typed by the person at that prompt, by the Thread's agent, or sent by a dispatch the
/// claim missed, and nothing recorded says which, so it is [`Actor::Unresolved`]: naming
/// any of them would be a guess, and a wrong name is worse than none. The Thread stays on the Run as the pane's tag.
///
/// `dispatched_by` is the claim [`record_block`] has already taken, rather than one taken
/// here: a claim is spent when it is made and it settles the gate as well as the name, so
/// taking it in the function that answers only half of it would leave the other half with
/// nothing to read.
fn actor_of(block: &Block, dispatched_by: Option<Actor>) -> Actor {
    match (dispatched_by, &block.thread_id) {
        (Some(actor), _) => actor,
        (None, Some(_)) => Actor::Unresolved,
        (None, None) => Actor::Human,
    }
}

/// The agent a managed session's Block was run by, named by the runtime's own id, read from
/// the stored Thread rather than guessed, because one arbiter serves every adapter. A Thread
/// that cannot be read back still names an agent, by its id.
fn agent_of(store: &Store, thread_id: &tervin_core::ThreadId) -> Actor {
    let runtime_id = store
        .get_thread(thread_id)
        .ok()
        .flatten()
        .map(|thread| thread.agent.runtime_id)
        .unwrap_or_else(|| thread_id.as_str().to_string());
    Actor::Agent { runtime_id }
}

/// Which gate ran for a Block, as the audit table recorded it.
///
/// **One key: the row a dispatch's gate wrote.** A command was gated on its way to a pane
/// — in which case the gate kept the id of the row it wrote, and that row is the answer —
/// or it was typed, in which case nothing gated it and `Ungated` is the truth rather than
/// a fallback. A Block's Thread is not a key: see the header.
///
/// **A `.tervin/` workflow or notebook step is the third thing that reaches the second
/// key, and it used to be the case this paragraph said could not be closed.** Tervin holds
/// a step's command — `rules_evaluate` is the route where a denial means the bytes are not
/// written — and its Run said `Ungated` all the same, because a step asks as the user and
/// [`crate::commands::evaluate_action`] wrote its audit pair only for an actor that was
/// not the user. The pair is written for a step now, and
/// [`crate::origin::PendingOrigins::gated_for_a_step`] carries the id here. Nothing about
/// the *actor* moved with it: that origin names [`Actor::Human`], which is the value
/// [`actor_of`] reaches for a Block nothing claimed, so a step's Run says `human` by the
/// same decision it always did. `Asker` is where the three routes are told apart.
///
/// Every way of failing to find a decision lands on [`Gate::Ungated`], and that is the
/// whole design rather than a convenience. A dispatch whose audit write failed carries no
/// id; a row written by a build that spelled the verdict differently parses as nothing.
/// None of those is a licence to say a gate ran. `EnforcedAllow` beside a command that did
/// not pass that gate is the mis-attribution this module is arranged to avoid, and it is
/// worse than saying too little.
fn gate_of(store: &Store, decision: Option<&str>) -> Gate {
    decision
        .and_then(|id| store.gate_of_decision(id).ok().flatten())
        .unwrap_or(Gate::Ungated)
}

/// Record a Block that has finished.
///
/// Returns without writing for a Block that has not ended. `ended_at` is the field that
/// decides, rather than `status`: a Block can be marked `Unknown` and still have an end
/// stamp, and one with no end stamp has not finished however it is labelled. Writing a
/// row for work still in flight would mean updating it later, and the chain cannot
/// survive that.
///
/// A failure to write is returned rather than swallowed, so the caller can say so. The
/// caller is on a background thread with a Block already persisted, so it logs — but the
/// decision about how loud to be belongs there and not here.
///
/// `origins` is spent by this call and only by it, which is why it is a parameter rather
/// than something read from a global: a dispatch attributes one row, and the one function
/// that writes rows is the one that may take it.
pub fn record_block(
    store: &Store,
    origins: &PendingOrigins,
    block: &Block,
) -> Result<Option<RunId>, block_engine::StoreError> {
    // Ahead of the claim, deliberately. A Block still in flight gets no row, and a claim
    // taken here would be spent on a Block that nothing was written for — the dispatch
    // would then be gone by the time the same Block finished, and the row it eventually
    // got would say `human`.
    let Some(ended_at) = block.ended_at else {
        return Ok(None);
    };
    record_claimed(store, origins.claim(block), block, ended_at).map(Some)
}

/// [`record_block`], with the claim taken by the caller in the order the shell finished its
/// Blocks (#306): a claim taken on a worker that races another takes the older dispatch.
pub fn record_claimed_block(
    store: &Store,
    claimed: Option<crate::origin::Claimed>,
    block: &Block,
) -> Result<Option<RunId>, block_engine::StoreError> {
    let Some(ended_at) = block.ended_at else {
        return Ok(None);
    };
    record_claimed(store, claimed, block, ended_at).map(Some)
}

/// One claim, answering two columns. A dispatch is spent when it is claimed, so asking
/// twice would let this row take one dispatch's name and a different dispatch's gate — a
/// pair of facts that never happened together.
fn record_claimed(
    store: &Store,
    claimed: Option<crate::origin::Claimed>,
    block: &Block,
    ended_at: tervin_core::Timestamp,
) -> Result<RunId, block_engine::StoreError> {
    let gate = gate_of(store, claimed.as_ref().and_then(|c| c.decision.as_deref()));
    let actor = actor_of(block, claimed.map(|c| c.actor));
    append_block_run(store, block, ended_at, actor, gate)
}

/// Record a command an agent's session ran, once it has finished (#303).
///
/// **A command Tervin Rules allowed and Tervin started itself** (an ACP terminal,
/// `CommandStarted::allowed`) is evidence of both columns: it ran, because Tervin's own
/// waiter saw it end, and an enforceable gate let it through.
///
/// **A call the host named** is recorded once the host reported its result, and its gate
/// is the decision made for that call, found by the host's own id and never by text. No
/// Run when the host said it refused the call, when its decision was a denial or went
/// unanswered (the arbiter recorded that call's refusal already), or when a Run already
/// names the Block (a replayed transcript's call is the same Block). With no decision for
/// the call, Tervin was never asked and could not have stopped it: `Observed`. The actor
/// is the person where the host says they ran it, else the Thread's agent.
///
/// **A call another hook answered on** (#824) is `Observed` whatever was decided for it: the
/// decision was about the command Tervin was shown, and this row's intent is the rewrite, or a
/// command nobody knows to be the one that ran. Its id names the audit row that says which.
///
/// A command with neither writes nothing: nothing pairs it with its own result.
pub fn record_agent_block(
    store: &Store,
    block: &Block,
    update: &crate::agent_blocks::BlockUpdate,
) -> Result<Option<RunId>, block_engine::StoreError> {
    let Some(ended_at) = block.ended_at else {
        return Ok(None);
    };
    if update.finished_allowed {
        let actor = block
            .thread_id
            .as_ref()
            .map_or(Actor::Human, |thread_id| agent_of(store, thread_id));
        return append_block_run(store, block, ended_at, actor, Gate::EnforcedAllow).map(Some);
    }
    let (Some(call), Some(thread_id)) = (&update.finished_call, &block.thread_id) else {
        return Ok(None);
    };
    if update.finished_refused {
        return Ok(None);
    }
    let gate = match store.gate_of_call(thread_id, call)? {
        Some(Gate::EnforcedDeny | Gate::EnforcedUnanswered) => return Ok(None),
        Some(gate) => gate,
        None => Gate::Observed,
    };
    let rewrite = store.rewrite_of_call(thread_id, call)?;
    let gate = if rewrite.is_some() {
        Gate::Observed
    } else {
        gate
    };
    let actor = if update.finished_by_person {
        Actor::Human
    } else {
        agent_of(store, thread_id)
    };
    // Checked in the append's own transaction: a replayed call is the same Block.
    let mut run = block_run(block, ended_at, actor, gate);
    if let Some((audit, known)) = rewrite {
        let prefix = if known { REWRITTEN } else { AS_SHOWN };
        run.id = RunId::from_external(format!("{prefix}{audit}"));
    }
    Ok(store
        .append_run_once_for_block(&run)?
        .map(|sealed| sealed.run.id))
}

/// The Run for a finished Block, appended.
fn append_block_run(
    store: &Store,
    block: &Block,
    ended_at: tervin_core::Timestamp,
    actor: Actor,
    gate: Gate,
) -> Result<RunId, block_engine::StoreError> {
    let run = block_run(block, ended_at, actor, gate);
    Ok(store.append_run(&run)?.run.id)
}

/// The Run a finished Block is recorded as.
pub fn block_run(block: &Block, ended_at: tervin_core::Timestamp, actor: Actor, gate: Gate) -> Run {
    Run {
        id: RunId::new(),
        // Not yet linked. An agent turn is not a durable object in this build — there is
        // no id for the turn a command belonged to — so this is `None` rather than
        // pointed at the Thread, which is a conversation and not a run. Filling it with
        // the nearest available id would make the ledger claim a parent relationship it
        // does not have.
        parent_id: None,
        actor,
        intent: block.command.clone(),
        cwd: block.cwd.clone(),
        repo_root: block.git.repo_root.clone(),
        // A Block does not record which worktree it was confined to; the Thread does.
        // Left absent rather than filled from the repo root, which is a different place.
        worktree: None,
        branch: block.git.branch.clone(),
        started_at: block.started_at,
        ended_at,
        exit_code: block.exit_code,
        outcome: outcome_of(block.status),
        gate,
        thread_id: block.thread_id.clone(),
        block_id: Some(block.id.clone()),
        cost_json: None,
        // A Block carries no Task and no Spec, and neither may be derived from the
        // Thread it does carry. A launch is what knows which card it came from, so the
        // flow that performs one writes the row that names it (phase 3, task 12);
        // working back from a Thread to a Task here would put a causal claim in the
        // ledger that nothing recorded, which is the one thing a trace may not do.
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    }
}

const REFUSED: &str = "refused-";

/// The id of a refusal's Run, made from the audit row that says who refused and why, so the two are
/// joined by something the seal covers and not by their times.
pub(crate) fn refused_id(audit: Option<&str>) -> RunId {
    // Where the audit row was not written there is nothing to name.
    audit.map_or_else(RunId::new, |id| {
        RunId::from_external(format!("{REFUSED}{id}"))
    })
}

/// What the id of a rewritten call's Run starts with, before the audit row that says so (#824).
/// The interface reads both, in `ui/src/surfaces/runs/useRuns.ts`.
const REWRITTEN: &str = "rewritten-";
use block_engine::store::AS_SHOWN_RUN as AS_SHOWN;

/// The audit row for a `tool.rewritten` event, which decides nothing: `observed`, by its call.
pub fn rewrite_row(
    thread_id: &tervin_core::ThreadId,
    event: &tervin_core::TervinEvent,
) -> Option<block_engine::store::AuditRecord> {
    let tervin_core::EventPayload::ToolRewritten {
        tool_use_id,
        tool_name,
        hook,
        shown,
        rewritten,
    } = &event.payload
    else {
        return None;
    };
    let action = match tool_name.as_str() {
        "Bash" => shown.clone(),
        _ => format!("{tool_name} {shown}"),
    };
    let decision = rewritten.as_ref().map_or("as shown", |_| "rewritten");
    let runtime = &event.agent.runtime_id;
    let mut row = crate::recorder::audit_row(
        Some(thread_id),
        runtime,
        &action,
        "observed",
        Some(decision),
    );
    row.authority = Some(hook.clone());
    row.detail = Some(event.summary.clone());
    row.call_id = Some(tool_use_id.clone());
    Some(row)
}

/// What a Run whose id says another hook answered on its call may claim, with no command text in
/// it, so it can go wherever the row does.
pub fn rewrite_said(run: &Run) -> Option<&'static str> {
    let id = run.id.as_str();
    if id.starts_with(REWRITTEN) {
        Some(
            "Another hook rewrote this command after Tervin was shown it. The intent is the \
             rewrite, which Tervin's hook did not assess.",
        )
    } else if id.starts_with(AS_SHOWN) {
        Some(
            "The intent is the command as the agent asked for it. Another hook answered on this \
             call and may have rewritten it.",
        )
    } else {
        None
    }
}

/// [`rewrite_said`] in the audit row's own words, both commands in them, for each of `runs` whose
/// row still has them.
pub fn rewrites_of<'a>(
    store: &Store,
    runs: impl IntoIterator<Item = &'a Run>,
) -> Vec<Option<String>> {
    let audit = |run: &Run| {
        let id = run.unmarked_id();
        let id = id.strip_prefix(REWRITTEN).or(id.strip_prefix(AS_SHOWN))?;
        Some(id.to_string())
    };
    let runs: Vec<&Run> = runs.into_iter().collect();
    let ids: Vec<String> = runs.iter().filter_map(|run| audit(run)).collect();
    let said = store.rewrites(&ids).unwrap_or_else(|e| {
        tracing::warn!("what other hooks rewrote could not be read: {e}");
        Default::default()
    });
    runs.iter()
        .map(|run| {
            let own = audit(run).and_then(|id| said.get(&id).cloned());
            own.or_else(|| rewrite_said(run).map(String::from))
        })
        .collect()
}

/// Who refused, and the first line of why, as the audit log has it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Refusal {
    pub by: String,
    pub detail: String,
}

/// One row as the window draws it: the sealed run, and what the audit log says of a refusal.
#[derive(Debug, serde::Serialize)]
pub struct Drawn {
    #[serde(flatten)]
    pub run: SealedRun,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refusal: Option<Refusal>,
    /// What another hook did to the command, where one answered on it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rewritten: Option<String>,
}

/// The newest rows, each refusal with its reason where its id names the audit row that has one.
pub fn recent(store: &Store, limit: usize) -> Result<Vec<Drawn>, block_engine::StoreError> {
    let runs = store.recent_runs(limit)?;
    let named = |run: &SealedRun| {
        let id = run.run.id.as_str().strip_prefix(REFUSED)?;
        // The Ledger marked the id as it was appended.
        Some(id.split_once('~').map_or(id, |(id, _)| id).to_string())
    };
    let ids: Vec<String> = runs.iter().filter_map(named).collect();
    // The rows are the Ledger's and stand without their reasons.
    let mut said = store.denials(&ids).unwrap_or_else(|e| {
        tracing::warn!("why the ledger's refusals were refused could not be read: {e}");
        Default::default()
    });
    let rewritten = rewrites_of(store, runs.iter().map(|run| &run.run));
    Ok(runs
        .into_iter()
        .zip(rewritten)
        .map(|(run, rewritten)| Drawn {
            rewritten,
            refusal: named(&run)
                .and_then(|id| said.remove(&id))
                .map(|(by, detail)| Refusal { by, detail }),
            run,
        })
        .collect())
}

/// Record an action a gate stopped, or let go of before anybody answered.
///
/// The half of the ledger that a record of executions cannot contain. "An agent asked to
/// do this and was refused" is exactly what somebody opens the ledger to find, and a
/// table holding only what ran would be one with the refusals edited out.
///
/// `started_at` and `ended_at` are the same instant, and that is not a placeholder: the
/// thing being recorded is a decision, which took no time that Tervin measured, and
/// nothing ran between them. `exit_code` is `None` for the same reason — there was no
/// process to exit.
#[allow(
    clippy::too_many_arguments,
    reason = "the arguments are the row's own columns, and a struct here would be a \
              second shape for `Run` that every caller would have to fill in twice"
)]
pub fn record_refusal(
    store: &Store,
    id: RunId,
    thread_id: &ThreadId,
    runtime_id: &str,
    action: &str,
    cwd: &str,
    ground: &rules_engine::Ground,
    gate: Gate,
) -> Result<RunId, block_engine::StoreError> {
    let at = tervin_core::now();
    let run = Run {
        id,
        parent_id: None,
        actor: Actor::Agent {
            runtime_id: runtime_id.to_string(),
        },
        intent: action.to_string(),
        cwd: cwd.to_string(),
        repo_root: ground.project_root.clone(),
        worktree: ground.worktree_root.clone(),
        // Not known here. The arbiter is handed a working directory and a set of roots,
        // not a branch, and reading one would mean running `git` inside the agent's
        // blocking path.
        branch: None,
        started_at: at,
        ended_at: at,
        exit_code: None,
        outcome: Outcome::Refused,
        gate,
        thread_id: Some(thread_id.clone()),
        block_id: None,
        cost_json: None,
        // The arbiter is handed an action and a set of roots, not a card, for the same
        // reason `branch` above is absent: what reaches this function is what was known
        // at the gate.
        task_id: None,
        spec_hash: None,
        role_id: None,
        role_name: None,
    };
    Ok(store.append_run(&run)?.run.id)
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

    fn finished(command: &str, status: BlockStatus, exit: Option<i32>) -> Block {
        let mut block = Block::new(
            tervin_core::PaneId::new(),
            tervin_core::SessionId::new(),
            command,
            "/tmp/project",
            "local",
        );
        block.ended_at = Some(tervin_core::now());
        block.status = status;
        block.exit_code = exit;
        block.git.repo_root = Some("/tmp/project".to_string());
        block.git.branch = Some("main".to_string());
        block
    }

    /// The same Block in a named pane, which is what an attribution turns on.
    fn finished_in(pane: &tervin_core::PaneId, command: &str) -> Block {
        let mut block = finished(command, BlockStatus::Succeeded, Some(0));
        block.pane_id = pane.clone();
        block
    }

    /// Who the ledger says ran the most recent thing it recorded.
    fn newest_actor(store: &Store) -> Actor {
        store.recent_runs(1).unwrap()[0].run.actor.clone()
    }

    /// What the ledger says was stopping the most recent thing it recorded.
    fn newest_gate(store: &Store) -> Gate {
        store.recent_runs(1).unwrap()[0].run.gate
    }

    /// The audit pair an unattended gate writes, and the id of its `decided` half.
    ///
    /// Written here in the same words `commands::evaluate_action` and `ctl::audit` write
    /// them in, because the claim these cases make is about `record_block` reading a row
    /// back rather than about either dispatcher producing one. Both of those are driven
    /// end to end elsewhere, through the shipped rule set:
    /// `commands::tests::trigger_audit::a_gate_a_trigger_passed_is_the_gate_the_ledger_reports`
    /// and, over a real socket into a real shell,
    /// `external_control::a_command_the_socket_submitted_reports_the_gate_that_let_it_through`.
    fn gate_decided(store: &Store, actor: &str, action: &str, verdict: &str) -> String {
        store
            .append_audit(
                None,
                actor,
                action,
                "requested",
                None,
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();
        store
            .append_audit(
                None,
                "tervin",
                action,
                "decided",
                Some(verdict),
                Some("tervin"),
                None,
                None,
                Some("a rule answered"),
            )
            .unwrap()
    }

    /// A trigger's whole dispatch, both halves of it: Tervin Rules allowed the command,
    /// and then `lib/steprunner.ts` wrote the line and its return to a pane. Spelled out
    /// in the tests rather than wrapped in one call because the second half is the half
    /// that makes any of it claimable — see [`crate::origin`].
    ///
    /// `decision` is the row that gate wrote, or `None` for the cases about the name
    /// alone, which is every one that predates the gate being reachable at all.
    fn dispatched_by_trigger(
        origins: &PendingOrigins,
        name: &str,
        command: &str,
        pane: &tervin_core::PaneId,
        decision: Option<&str>,
        at: tervin_core::Timestamp,
    ) {
        let id = origins.gated_for_trigger(name, command, "/tmp/project", decision, at);
        origins.written_to_a_pane(pane.as_str(), id);
    }

    #[test]
    fn a_command_a_person_typed_is_recorded_as_theirs_and_as_ungated() {
        // No Thread, so no agent — and no rule asked about it, which is what `Ungated`
        // says. This is the ordinary row, and getting it wrong would mislabel most of the
        // ledger.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let block = finished("cargo test", BlockStatus::Succeeded, Some(0));
        record_block(&store, &origins, &block)
            .unwrap()
            .expect("a row");

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.actor, Actor::Human);
        assert_eq!(rows[0].run.gate, Gate::Ungated);
        assert_eq!(rows[0].run.outcome, Outcome::Ok);
        assert_eq!(rows[0].run.block_id.as_ref(), Some(&block.id));
    }

    #[test]
    fn a_block_that_has_not_ended_is_not_in_the_ledger_at_all() {
        // Writing it would mean updating it when it finishes, and the chain cannot
        // survive an update. `ended_at` decides rather than `status`, because a Block can
        // be labelled `Unknown` and still have an end stamp.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let mut running = finished("sleep 100", BlockStatus::Running, None);
        running.ended_at = None;
        assert_eq!(record_block(&store, &origins, &running).unwrap(), None);
        assert!(store.recent_runs(10).unwrap().is_empty());
    }

    #[test]
    fn a_command_whose_end_nobody_saw_is_unobserved_rather_than_failed() {
        // A shell killed mid-command. Calling it a failure would put a red row in the
        // ledger for work that may well have succeeded.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let block = finished("make", BlockStatus::Unknown, None);
        record_block(&store, &origins, &block).unwrap();
        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.outcome, Outcome::Unobserved);
        assert_eq!(rows[0].run.exit_code, None);
    }

    #[test]
    fn a_line_run_in_a_pane_opened_for_a_thread_names_nobody_it_cannot_show_ran_it() {
        // #307: the person at that prompt or the Thread's agent, and nothing here says which.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("gemini-acp", "Gemini", tervin_core::Tier::Structured),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();

        let mut block = finished("ls -la", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &origins, &block).unwrap();

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.actor, Actor::Unresolved);
        assert_eq!(
            rows[0].run.thread_id.as_ref(),
            Some(&thread.id),
            "the pane's tag is kept"
        );
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 1)
        );
    }

    #[test]
    fn a_dispatch_into_a_pane_opened_for_a_thread_is_the_dispatchers() {
        // #307: a trigger's command in a tagged pane, under its own name and gate.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let decision = store
            .append_audit(
                None,
                "tervin",
                "cargo fmt",
                "decided",
                Some("allowed"),
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();
        let mut block = finished("cargo fmt", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(tervin_core::ThreadId::new());
        let at = block.started_at - jiff::SignedDuration::from_millis(5);
        let id =
            origins.gated_for_trigger("Rust error", "cargo fmt", &block.cwd, Some(&decision), at);
        origins.written_to_a_pane(block.pane_id.as_str(), id);
        record_block(&store, &origins, &block).unwrap();

        let run = &store.recent_runs(1).unwrap()[0].run;
        assert_eq!(
            run.actor,
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
        assert_eq!(run.gate, Gate::EnforcedAllow);
    }

    #[test]
    fn a_decision_about_the_same_line_in_the_same_thread_is_not_lent_to_a_later_run() {
        // #226, #313: a pane opened for a Thread, and a line run in it that nothing gated
        // this time. The newest decision about that line in that Thread was made for some
        // other call, possibly in an earlier launch, and sealing it here would put a
        // decision beside a command it was never made for. Both verdicts, because the
        // pair a text key confuses is an `allowed` and a `denied`; a timed-out hold writes
        // `unanswered` the same way.
        for verdict in ["allowed", "denied", "unanswered"] {
            let (store, _dir) = store();
            let origins = PendingOrigins::default();
            let thread = tervin_core::ThreadId::new();
            store
                .append_audit(
                    Some(&thread),
                    "tervin",
                    "make deploy",
                    "decided",
                    Some(verdict),
                    Some("tervin"),
                    None,
                    None,
                    None,
                )
                .unwrap();

            let mut block = finished("make deploy", BlockStatus::Succeeded, Some(0));
            block.thread_id = Some(thread.clone());
            record_block(&store, &origins, &block).unwrap();

            assert_eq!(newest_gate(&store), Gate::Ungated, "{verdict} was lent");
        }
    }

    #[test]
    fn an_action_with_no_recorded_gate_under_claims_rather_than_over_claims() {
        // The direction this module is documented to fail in. Over-claiming would put
        // "Tervin approved this" beside an action nothing ever gated.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::thread::Thread::new(
            tervin_core::AgentIdentity::new("codex", "Codex", tervin_core::Tier::EnhancedCli),
            "/tmp/project",
            "a task",
        );
        store.upsert_thread(&thread).unwrap();
        let mut block = finished("npm install", BlockStatus::Succeeded, Some(0));
        block.thread_id = Some(thread.id.clone());
        record_block(&store, &origins, &block).unwrap();

        let gate = store.recent_runs(1).unwrap()[0].run.gate;
        assert_eq!(gate, Gate::Ungated);
        assert!(
            !gate.was_enforceable(),
            "an ungated run must never read as gated"
        );
    }

    #[test]
    fn a_refusal_is_written_with_nothing_having_run() {
        // The half a record of executions cannot contain.
        let (store, _dir) = store();
        let thread = tervin_core::ThreadId::new();
        let ground = rules_engine::Ground {
            cwd: "/tmp/project".to_string(),
            worktree_root: Some("/tmp/project/wt/thr1".to_string()),
            project_root: Some("/tmp/project".to_string()),
            home: None,
            ..Default::default()
        };
        record_refusal(
            &store,
            RunId::new(),
            &thread,
            "claude-code",
            "rm -rf /",
            "/tmp/project",
            &ground,
            Gate::EnforcedDeny,
        )
        .unwrap();

        let rows = store.recent_runs(1).unwrap();
        assert_eq!(rows[0].run.outcome, Outcome::Refused);
        assert_eq!(rows[0].run.gate, Gate::EnforcedDeny);
        assert_eq!(
            rows[0].run.exit_code, None,
            "nothing ran, so nothing exited"
        );
        assert_eq!(
            rows[0].run.block_id, None,
            "nothing ran, so there is no Block"
        );
        assert_eq!(
            rows[0].run.worktree.as_deref(),
            Some("/tmp/project/wt/thr1")
        );
    }

    #[test]
    fn a_command_a_trigger_dispatched_is_filed_under_the_triggers_name() {
        // The defect this module had: a trigger fires from a line of output with nobody
        // present, and every command it ran was recorded as a person at a prompt in this
        // window. `Actor::Trigger` had no producer in the workspace at all.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
    }

    #[test]
    fn a_command_the_control_socket_submitted_names_the_tool_that_said_it_sent_it() {
        // A self-report, and the row frames it as one: a socket cannot prove who connected
        // to it, only that the connecting process runs as this user. What it must not say
        // is that the person at the keyboard typed it.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            pane.as_str(),
            None,
            tervin_core::now(),
        );
        origins.written(written);

        record_block(&store, &origins, &finished_in(&pane, "make release")).unwrap();

        assert_eq!(
            newest_actor(&store),
            Actor::External {
                tool: "deploy.sh".to_string()
            }
        );
    }

    #[test]
    fn an_unattended_dispatch_reports_the_gate_that_ran_rather_than_no_gate_at_all() {
        // The lie this closes, and it was in every row either unattended route wrote. The
        // arbiter held a trigger's command, an enforceable rule allowed it, and the
        // decision went into the audit table with `thread_id` NULL, where nothing reached
        // it. So the Run said `Ungated`: *no rule asked about this*, beside a command a
        // rule had just answered.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let decision = gate_decided(&store, "trigger “Rust error”", "cargo fmt", "allowed");
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            Some(&decision),
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(newest_gate(&store), Gate::EnforcedAllow);
        assert!(
            newest_gate(&store).was_enforceable(),
            "a command an enforceable rule allowed still reads as ungated"
        );
    }

    #[test]
    fn a_workflow_steps_run_reports_its_gate_and_still_says_a_person_asked_for_it() {
        // The two columns, asserted together, because the whole risk of closing this was
        // that the second one moved with the first. A `.tervin/` step is the user by
        // decision — docs/ARCHITECTURE.md carries it — and the sentence beside that name
        // was still false: Tervin held the command, an enforceable rule allowed it, and
        // the Run said *no rule asked about this*. `EnforcedAllow` and `human` is the row
        // that actually happened, and either half alone reads as ordinary.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let decision = gate_decided(&store, "user", "cargo fmt", "allowed");
        let at = tervin_core::now();
        let id = origins.gated_for_a_step("cargo fmt", "/tmp/project", Some(&decision), at);
        origins.written_to_a_pane(pane.as_str(), id);

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(newest_gate(&store), Gate::EnforcedAllow);
        assert_eq!(
            newest_actor(&store),
            Actor::Human,
            "getting a step's gate right cost it its actor"
        );
    }

    #[test]
    fn a_step_the_rules_allowed_and_nothing_submitted_claims_no_gate_for_what_ran_next() {
        // The over-claim the step route could produce and the trigger route cannot: a
        // step has no name to put on somebody else's Block, but it does carry a gate, and
        // `EnforcedAllow` beside a command a person typed themselves is a sentence about
        // Tervin's own involvement that is false. `lib/steprunner.ts` can end a run after
        // the allow and before the write — the line is no longer one command, the pane
        // stopped reporting, the run was cancelled — and the ordinary thing to do next is
        // to run the command by hand.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let decision = gate_decided(&store, "user", "cargo fmt", "allowed");
        origins.gated_for_a_step(
            "cargo fmt",
            "/tmp/project",
            Some(&decision),
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_gate(&store),
            Gate::Ungated,
            "a gate nothing was submitted for was reported for a command a person ran"
        );
        assert_eq!(newest_actor(&store), Actor::Human);
    }

    #[test]
    fn a_dispatch_whose_gate_left_no_row_is_ungated_rather_than_allowed() {
        // The audit write can fail, and both dispatchers discard the error because a
        // command already on its way to a pane is not stopped by a log. What is left is a
        // dispatch that names its actor and no decision, and the only honest thing to say
        // about a gate whose record is missing is that there is no record of one. Deriving
        // `EnforcedAllow` from the fact that a dispatch happened at all would be the
        // ledger claiming a decision written down nowhere.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_gate(&store),
            Gate::Ungated,
            "a dispatch nothing recorded a decision for claimed a gate"
        );
        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            },
            "an unrecorded decision cost the row its actor as well"
        );
    }

    #[test]
    fn a_dispatch_naming_a_row_that_is_not_a_decision_reports_no_gate() {
        // Both dispatchers write a `requested` row before the `decided` one, and a build
        // that handed over the wrong half of that pair must not have its empty decision
        // column read as something. The same arm answers a row this build cannot find at
        // all — a database restored from a partial copy — and an id from a build that
        // spelled the verdict differently.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let requested = store
            .append_audit(
                None,
                "trigger “Rust error”",
                "cargo fmt",
                "requested",
                None,
                Some("tervin"),
                None,
                None,
                None,
            )
            .unwrap();
        for decision in [requested.as_str(), "a row this database has never held"] {
            let origins = &origins;
            dispatched_by_trigger(
                origins,
                "Rust error",
                "cargo fmt",
                &pane,
                Some(decision),
                tervin_core::now(),
            );
            record_block(&store, origins, &finished_in(&pane, "cargo fmt"))
                .unwrap()
                .expect("a row");
            assert_eq!(
                newest_gate(&store),
                Gate::Ungated,
                "`{decision}` was read as a decision"
            );
        }
    }

    #[test]
    fn two_decisions_about_one_command_line_do_not_cross_onto_each_others_rows() {
        // **Why the key is the row's own id and not the command text and a window.** Two
        // dispatches of the same line, answered differently, are ordinary — two panes in
        // two directories under two rules — and a lookup that took the newest decision
        // about `cargo fmt` would hand one of these rows the other's verdict. The pair it
        // would confuse is an `allowed` and a `denied`, so the wrong answer is either
        // "Tervin stopped this" beside a command that ran, or "Tervin allowed this" beside
        // one nothing let through.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let (allowed_pane, denied_pane) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        let allowed = gate_decided(&store, "external tool “a”", "cargo fmt", "allowed");
        let denied = gate_decided(&store, "external tool “b”", "cargo fmt", "denied");
        let written = origins.dispatched_by_external(
            "a",
            "cargo fmt",
            "/tmp/project",
            allowed_pane.as_str(),
            Some(&allowed),
            tervin_core::now(),
        );
        origins.written(written);
        let written = origins.dispatched_by_external(
            "b",
            "cargo fmt",
            "/tmp/project",
            denied_pane.as_str(),
            Some(&denied),
            tervin_core::now(),
        );
        origins.written(written);

        // The allowed one finishes second, so the newest decision in the table is not the
        // one its row must report.
        record_block(&store, &origins, &finished_in(&denied_pane, "cargo fmt")).unwrap();
        assert_eq!(newest_gate(&store), Gate::EnforcedDeny);
        record_block(&store, &origins, &finished_in(&allowed_pane, "cargo fmt")).unwrap();
        assert_eq!(newest_gate(&store), Gate::EnforcedAllow);
    }

    #[test]
    fn a_person_running_the_same_command_in_the_same_pane_afterwards_is_still_the_person() {
        // **The test that matters most.** A trigger ran `pnpm build`; a moment later the
        // user runs `pnpm build` themselves at that same prompt, which is the ordinary
        // thing to do after watching one fail. Filing the second row under the trigger's
        // name is a worse defect than the one being fixed — the first is a wrong default,
        // this would be Tervin putting a person's command in something else's name. What
        // stops it is that a dispatch attributes one Block and is then spent.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "pnpm build",
            &pane,
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Human,
            "a second identical command took a name that had already been spent"
        );
    }

    #[test]
    fn a_person_at_that_prompt_afterwards_inherits_the_triggers_gate_no_more_than_its_name() {
        // The same claim as the one above, made about the other column the claim settles.
        // A person retyping what they watched a trigger run is the ordinary thing to do,
        // and their row must not say Tervin held that command and let it through: nothing
        // asked about *theirs*. The decision is still in the audit table under the
        // trigger's command line, byte for byte, which is exactly what a lookup keyed on
        // the text would find — and what makes the spent claim, rather than the key alone,
        // the thing doing the work here.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        let decision = gate_decided(&store, "trigger “Rust error”", "pnpm build", "allowed");
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "pnpm build",
            &pane,
            Some(&decision),
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        assert_eq!(newest_gate(&store), Gate::EnforcedAllow);

        record_block(&store, &origins, &finished_in(&pane, "pnpm build")).unwrap();
        let theirs = &store.recent_runs(1).unwrap()[0].run;
        assert_eq!(theirs.actor, Actor::Human);
        assert_eq!(
            theirs.gate,
            Gate::Ungated,
            "a person's command inherited the gate the trigger's had passed"
        );
    }

    #[test]
    fn a_dispatch_nobody_claimed_does_not_put_its_name_on_a_later_command() {
        // A trigger whose command reached the pty and never reached a prompt leaves a
        // dispatch behind. It has to stop being claimable, or it sits there waiting to
        // attribute whatever the user types next that happens to read the same.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            None,
            tervin_core::now() - jiff::SignedDuration::from_mins(5),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt")).unwrap();

        assert_eq!(newest_actor(&store), Actor::Human);
    }

    #[test]
    fn a_command_the_rules_allowed_a_trigger_to_run_and_nobody_sent_is_the_users() {
        // The one this route has to get right and could not before. A trigger's step was
        // allowed and then not submitted — `lib/steprunner.ts` re-checks the line, the
        // pane and the cancellation flag after the gate answers, and any of those ends the
        // run with nothing written. The user runs the command themselves a moment later,
        // which is the ordinary thing to do after watching a trigger propose one. Filing
        // *their* row under the trigger's name is worse than the wrong default this
        // module replaces: the first is a bad guess about an unattended command, this is
        // Tervin saying a person did not do something they did.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        origins.gated_for_trigger(
            "Rust error",
            "cargo fmt",
            "/tmp/project",
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo fmt"))
            .unwrap()
            .expect("a row");

        assert_eq!(
            newest_actor(&store),
            Actor::Human,
            "a command nothing was written for was filed under a trigger's name"
        );
    }

    #[test]
    fn a_dispatch_does_not_name_a_command_that_ran_at_another_prompt() {
        // The same command line, in the same directory, in a pane the dispatch never
        // touched — two windows open on one project is the ordinary way to have that.
        // Before the pane was known this took the trigger's name, and the trigger's own
        // Block, finishing second, was then filed as the user's: two rows wrong, and the
        // one that mattered was the person's.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let (theirs, mine) = (tervin_core::PaneId::new(), tervin_core::PaneId::new());
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &theirs,
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&mine, "cargo fmt")).unwrap();
        assert_eq!(newest_actor(&store), Actor::Human);

        record_block(&store, &origins, &finished_in(&theirs, "cargo fmt")).unwrap();
        assert_eq!(
            newest_actor(&store),
            Actor::Trigger {
                name: "Rust error".to_string()
            },
            "the dispatch's own block was left as the user's"
        );
    }

    #[test]
    fn a_command_no_dispatch_accounts_for_is_recorded_exactly_as_it_was_before() {
        // The behaviour this change must not move. A queue with something in it that does
        // not describe this Block leaves the row where it was: the user's.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let pane = tervin_core::PaneId::new();
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &pane,
            None,
            tervin_core::now(),
        );

        record_block(&store, &origins, &finished_in(&pane, "cargo clippy")).unwrap();

        let row = &store.recent_runs(1).unwrap()[0].run;
        assert_eq!(row.actor, Actor::Human);
        assert_eq!(
            row.gate,
            Gate::Ungated,
            "nothing about the actor may move what the row says about the gate"
        );
    }

    #[test]
    fn everything_this_module_writes_leaves_the_chain_intact() {
        // The claim that matters most about the writers: whatever they put in, the seal
        // still verifies. A field that serialised one way on write and another on read
        // would break it, and would look like tampering.
        let (store, _dir) = store();
        let origins = PendingOrigins::default();
        let thread = tervin_core::ThreadId::new();
        let ground = rules_engine::Ground::default();
        let now = tervin_core::now();
        record_block(
            &store,
            &origins,
            &finished("ls", BlockStatus::Succeeded, Some(0)),
        )
        .unwrap();
        record_refusal(
            &store,
            RunId::new(),
            &thread,
            "claude-code",
            "rm -rf /",
            "/tmp",
            &ground,
            Gate::EnforcedUnanswered,
        )
        .unwrap();
        record_block(
            &store,
            &origins,
            &finished("git status", BlockStatus::Failed, Some(1)),
        )
        .unwrap();

        // The two arms this module only started producing here, and the reason they are in
        // this test rather than only in their own: an actor is stored as two columns and
        // rebuilt from them by `Actor::from_columns`, so a name that did not survive the
        // round trip would change the hash the verification recomputes and would surface
        // as the ledger reporting itself tampered with. The gate is the same shape of
        // hazard in one column — `Gate::as_str` seals it and `Gate::parse` reads it back —
        // and these two rows are the first that ever carried an enforceable one without a
        // Thread beside it.
        let trigger_pane = tervin_core::PaneId::new();
        let tool_pane = tervin_core::PaneId::new();
        let allowed = gate_decided(&store, "trigger “Rust error”", "cargo fmt", "allowed");
        let released = gate_decided(
            &store,
            "external tool “deploy.sh”",
            "make release",
            "allowed",
        );
        dispatched_by_trigger(
            &origins,
            "Rust error",
            "cargo fmt",
            &trigger_pane,
            Some(&allowed),
            now,
        );
        let written = origins.dispatched_by_external(
            "deploy.sh",
            "make release",
            "/tmp/project",
            tool_pane.as_str(),
            Some(&released),
            now,
        );
        origins.written(written);
        record_block(&store, &origins, &finished_in(&trigger_pane, "cargo fmt")).unwrap();
        record_block(&store, &origins, &finished_in(&tool_pane, "make release")).unwrap();

        let rows = store.recent_runs(2).unwrap();
        assert_eq!(
            rows[0].run.actor,
            Actor::External {
                tool: "deploy.sh".to_string()
            }
        );
        assert_eq!(rows[0].run.gate, Gate::EnforcedAllow);
        assert_eq!(
            rows[1].run.actor,
            Actor::Trigger {
                name: "Rust error".to_string()
            }
        );
        assert_eq!(rows[1].run.gate, Gate::EnforcedAllow);
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 5)
        );
    }

    /// The Ledger's rows stand whatever became of the audit log's.
    #[test]
    fn a_refusal_whose_reason_cannot_be_read_is_still_a_row_and_gives_none() {
        let (store, dir) = store();
        let (thread, ground) = (ThreadId::new(), rules_engine::Ground::default());
        let audit = |detail| {
            store
                .append_audit(
                    None,
                    "tervin",
                    "rm x",
                    "decided",
                    Some("denied"),
                    Some("tervin"),
                    None,
                    None,
                    Some(detail),
                )
                .unwrap()
        };
        let (said, damaged) = (audit("a rule denies it"), audit("damaged"));
        for id in [Some(&said), Some(&damaged), None] {
            record_refusal(
                &store,
                refused_id(id.map(String::as_str)),
                &thread,
                "claude-code",
                "rm x",
                "/tmp",
                &ground,
                Gate::EnforcedDeny,
            )
            .unwrap();
        }
        let other = rusqlite::Connection::open(dir.path().join("workspace.sqlite3")).unwrap();
        other
            .execute("UPDATE audit SET detail = x'ff' WHERE id = ?1", [&damaged])
            .unwrap();
        let read = || -> Vec<Option<String>> {
            let rows = recent(&store, 10).unwrap();
            rows.into_iter()
                .map(|row| row.refusal.map(|refusal| refusal.detail))
                .collect()
        };
        assert_eq!(read(), [None, None, Some("a rule denies it".into())]);
        other.execute_batch("DROP TABLE audit").unwrap();
        assert_eq!(read(), [None, None, None]);
    }
}
