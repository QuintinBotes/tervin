//! One agent and another (#1034): `message-agent`, and the assistant's `list-agents`, `propose-split`
//! and `propose-stop`.
//!
//! None of them reaches an agent, a pane or a request by itself. A message waits in
//! [`crate::letters`] until the person sends it, and each proposal is a held request that only the
//! person answers. Who is asking is the pane the caller's process descends from or the Thread whose
//! launch token it holds, and never the `tool` it states: the person reads the author's name before
//! they send another agent's words on.

use std::sync::Arc;

use rules_engine::{ActionContext, ActionKind, ControlEffect, Decision, Subject};
use serde_json::{json, Map, Value};
use tervin_core::ThreadId;

use super::acting::{self, Act};
use super::ask::{self, Delivery, News, What};
use super::{audit, audit_pair, error, refused_unread, submit_context, CtlDeps, WindowAct};
use crate::assistant::Assistant;
use crate::cli::{VERB_LIST_AGENTS, VERB_MESSAGE_AGENT, VERB_PROPOSE_SPLIT, VERB_PROPOSE_STOP};
use crate::letters::{Author, Letters};
use crate::state::AppState;

/// The verbs here, which are the ones besides `browser-act` a Thread may ask with its token.
pub(super) const VERBS: [&str; 4] = [
    VERB_MESSAGE_AGENT,
    VERB_LIST_AGENTS,
    VERB_PROPOSE_SPLIT,
    VERB_PROPOSE_STOP,
];

/// The drive session the requests of the assistant's grant `grant` are filed under, so that all of
/// them can be taken back at once. Real sessions count up from one and never meet these.
pub(super) const fn session(grant: u64) -> u64 {
    u64::MAX - grant
}

/// Longest Thread id read: one is a UUID, or a short prefix and one.
const MOST_ID_BYTES: usize = 64;

type OfThread<T> = Arc<dyn Fn(&ThreadId) -> Result<T, String> + Send + Sync>;

/// What these verbs reach of the application. The default reaches nothing.
#[derive(Clone)]
pub struct Agents {
    pub letters: Arc<Letters>,
    pub assistant: Arc<Assistant>,
    /// A Thread's name, if it takes a prompt from its composer; or why it does not.
    pub boxed: OfThread<String>,
    /// The Threads whose agents run now.
    pub live: Arc<dyn Fn() -> Vec<ThreadId> + Send + Sync>,
    /// A word for the turn a Thread is in, which no other turn of it has; or why it is in none.
    pub turn: OfThread<String>,
    /// Interrupt that turn and no other, as the composer's Stop does. Whether the agent said it
    /// took it, in the time it had.
    pub interrupt: Interrupt,
}

type Interrupt = Arc<dyn Fn(&ThreadId, &str) -> Result<bool, String> + Send + Sync>;

impl Default for Agents {
    fn default() -> Self {
        Self {
            letters: Arc::default(),
            assistant: Arc::default(),
            boxed: Arc::new(|_| Err("Tervin runs no agent here.".to_string())),
            live: Arc::new(Vec::new),
            turn: Arc::new(|_| Err("Tervin runs no agent here".to_string())),
            interrupt: Arc::new(|_, _| Err("Tervin runs no agent here".to_string())),
        }
    }
}

/// How long a runtime is given to take an interrupt before its request says it has not answered.
const INTERRUPT_WAIT: std::time::Duration = std::time::Duration::from_secs(10);

impl Agents {
    pub(super) fn for_state(state: &Arc<AppState>) -> Self {
        let (boxed, live) = (Arc::clone(state), Arc::clone(state));
        let (turn, stop) = (Arc::clone(state), Arc::clone(state));
        Self {
            letters: Arc::clone(&state.letters),
            assistant: Arc::clone(&state.assistant),
            boxed: Arc::new(move |id| has_a_box(&boxed, id)),
            live: Arc::new(move || {
                let mut ids: Vec<ThreadId> = (live.threads.read().iter())
                    .filter(|(_, t)| t.session.is_running() || t.session.accepts_input())
                    .map(|(id, _)| id.clone())
                    .collect();
                ids.extend(crate::commands::heard_in_panes(&live));
                ids.sort_unstable_by(|a, b| a.as_str().cmp(b.as_str()));
                ids.dedup();
                ids
            }),
            turn: Arc::new(move |id| turn_of(&turn, id).map(|(_, word)| word)),
            interrupt: Arc::new(move |id, asked| {
                let (session, now) = turn_of(&stop, id)?;
                if now != asked {
                    return Err("the turn it was proposed for is over".to_string());
                }
                // On the application's runtime, which the agent's process belongs to.
                let (tx, rx) = std::sync::mpsc::channel();
                tauri::async_runtime::spawn(async move {
                    let _ = tx.send(session.interrupt().await.map_err(|e| e.to_string()));
                });
                match rx.recv_timeout(INTERRUPT_WAIT) {
                    Ok(taken) => taken.map(|()| true),
                    Err(_) => Ok(false),
                }
            }),
        }
    }
}

/// The session a Thread runs in and a word for its turn: the session, and the last prompt sent to it.
/// One steered into a turn gives it another word, which only takes a proposal back.
fn turn_of(
    state: &AppState,
    id: &ThreadId,
) -> Result<(Arc<dyn agent_runtime::AgentSession>, String), String> {
    let session = (state.threads.read().get(id))
        .map(|t| Arc::clone(&t.session))
        .ok_or("that Thread is not running any more")?;
    if !session.mid_turn() {
        return Err("Tervin sees no turn running in that Thread".to_string());
    }
    let prompted = (state.store)
        .thread_events_from_newest(id, "user.prompted", 1)
        .map_err(|e| format!("that Thread could not be read: {e}"))?;
    let prompted = prompted.first().map(|event| event.id.to_string());
    let word = format!(
        "{:p} {}",
        Arc::as_ptr(&session),
        prompted.unwrap_or_default()
    );
    Ok((session, word))
}

/// The name of a Thread whose composer is on screen when it is selected, or why it has none.
fn has_a_box(state: &AppState, id: &ThreadId) -> Result<String, String> {
    crate::work::judge::refuse_more(id).map_err(|e| e.message)?;
    crate::clarify::refuse_more(id).map_err(|e| e.message)?;
    if let Some(pane) = state.pane_agents.pane_for(id) {
        return Err(format!(
            "Thread {id} was started in pane {} and not by Tervin, so what it reads is typed in that \
             terminal and it has no message box.",
            pane.as_str()
        ));
    }
    let threads = state.threads.read();
    let Some(thread) =
        (threads.get(id)).filter(|t| t.session.is_running() || t.session.accepts_input())
    else {
        return Err(format!("Thread {id} is not running."));
    };
    if thread.runtime_id == "scf" {
        return Err(format!(
            "Thread {id} is a Swarm Code Factory run, which takes no prompt from Tervin."
        ));
    }
    Ok(named(&thread.identity.display_name, id))
}

fn named(agent: &str, id: &ThreadId) -> String {
    let short: String = id.as_str().chars().take(8).collect();
    format!("{} · Thread {short}", super::clean(agent))
}

/// Who asks, and how the rules read them.
struct Caller {
    deps: CtlDeps,
    ctx: ActionContext,
    author: Author,
    thread: Option<ThreadId>,
}

/// The Thread that holds `token`, or the pane the caller descends from. `Err` is the whole refusal,
/// recorded.
fn caller(deps: &CtlDeps, tool: &str, action: &str, token: Option<&str>) -> Result<Caller, Value> {
    let refuse = |why: String| Err(refused_unread(deps, tool, action, why));
    if let Some(thread) = token.and_then(crate::drive::thread_holding) {
        let mut deps = deps.clone();
        deps.origin = Some(format!(
            "origin: the request held Thread {thread}'s token, which anything reading that Thread's \
             environment holds too"
        ));
        let id = ThreadId::from_external(thread.clone());
        let agent = (deps.store.get_thread(&id).ok().flatten())
            .map_or_else(|| "an agent".to_string(), |row| row.agent.display_name);
        let said = named(&agent, &id);
        let actor = format!("a program holding the token of {said}");
        let Some(ctx) = (deps.driver)(&thread, actor) else {
            return refuse(format!(
                "Thread {thread} is not running, so its token reaches nothing. Nothing was done."
            ));
        };
        return Ok(Caller {
            ctx,
            author: Author { key: thread, said },
            thread: Some(id),
            deps,
        });
    }
    let pane = (deps.caller_pane.as_ref())
        .and_then(|id| (deps.panes)().into_iter().find(|pane| &pane.id == id));
    let Some(pane) = pane else {
        return refuse(
            "Tervin could not trace this caller to a pane that is open or to a Thread it started, \
             so it cannot say who is asking. Nothing was done."
                .to_string(),
        );
    };
    Ok(Caller {
        ctx: submit_context(deps, tool, &pane.cwd, &pane.host),
        // The pane and no more: which of its programs asks, the person's own shell included, is not
        // something Tervin can see.
        author: Author {
            key: format!("pane {}", pane.id),
            said: format!("a program in pane {}", pane.id),
        },
        thread: None,
        deps: deps.clone(),
    })
}

/// The id as asked, if it could be one. It goes into the record, so nothing else does.
fn thread_id(word: &str) -> Option<ThreadId> {
    let fits = (1..=MOST_ID_BYTES).contains(&word.len())
        && word
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    fits.then(|| ThreadId::from_external(word))
}

const NO_SUCH_ID: &str = "That is not a Thread id: one is letters, digits, `_` and `-`. The ids \
     come from `list-threads`, or for the assistant from `list-agents`. Nothing was done.";

/// The fields of a request, by name and whole: a caller that sent another believes it did something.
fn only(fields: &Map<String, Value>, verb: &str, takes: &[&str]) -> Result<(), String> {
    let other = (fields.keys())
        .find(|k| !matches!(k.as_str(), "tool" | "drive_token") && !takes.contains(&k.as_str()));
    match other {
        None => Ok(()),
        Some(other) => {
            let other: String = super::clean(other).chars().take(40).collect();
            Err(format!(
                "`{verb}` does not take `{other}`. Nothing was done."
            ))
        }
    }
}

pub(super) fn answer(deps: &CtlDeps, verb: &str, fields: &Map<String, Value>) -> Value {
    let word = |key: &str| fields.get(key).and_then(Value::as_str);
    let tool = super::clean(word("tool").unwrap_or(""));
    let token = word("drive_token").filter(|token| !token.is_empty());
    let takes: &[&str] = match verb {
        VERB_MESSAGE_AGENT => &["thread_id", "text"],
        VERB_PROPOSE_SPLIT => &["pane_id", "direction", "cwd"],
        VERB_PROPOSE_STOP => &["thread_id"],
        _ => &[],
    };
    if let Err(why) = only(fields, verb, takes) {
        return refused_unread(deps, &tool, verb, why);
    }
    let named = word("thread_id").and_then(thread_id);
    match (verb, named) {
        (VERB_MESSAGE_AGENT | VERB_PROPOSE_STOP, None) => {
            refused_unread(deps, &tool, verb, NO_SUCH_ID.to_string())
        }
        (VERB_MESSAGE_AGENT, Some(to)) => {
            message(deps, &tool, token, &to, word("text").unwrap_or(""))
        }
        (VERB_PROPOSE_STOP, Some(of)) => stop(deps, &tool, token, &of),
        (VERB_PROPOSE_SPLIT, _) => split(deps, &tool, token, fields),
        _ => list(deps, &tool, token),
    }
}

/// `message-agent`: leave a message for the person to send to another agent.
fn message(deps: &CtlDeps, tool: &str, token: Option<&str>, to: &ThreadId, text: &str) -> Value {
    // The text is not in the record: it is on the timeline of the Thread it is sent to, if it is.
    let action = format!("{VERB_MESSAGE_AGENT} {to}");
    let caller = match caller(deps, tool, &action, token) {
        Ok(caller) => caller,
        Err(refused) => return refused,
    };
    let deps = &caller.deps;
    let refuse = |why: &str| {
        let why = format!("{why} Nothing was left for the person.");
        audit(deps, &caller.ctx.actor, &action, "denied", &why);
        error(why)
    };
    if let Some(why) = crate::letters::unfit(text) {
        return refuse(&why);
    }
    if caller.thread.as_ref() == Some(to) {
        return refuse("That is your own Thread.");
    }
    let name = match (deps.agents.boxed)(to) {
        Ok(name) => name,
        Err(why) => return refuse(&why),
    };
    let subject = Subject::Control {
        kind: VERB_MESSAGE_AGENT,
        effect: ControlEffect::Shows,
    };
    if let Some(why) = (deps.agents.letters).full(to, &caller.author) {
        return refuse(&why);
    }
    // Asked without holding: Send is the person's answer, and a second question adds none.
    let decided = deps
        .rules
        .preview_subject(&action, ActionKind::ToolCall, &subject, &caller.ctx);
    let reason = match decided.decision {
        Decision::Allow { reason, .. } => reason,
        Decision::Deny { reason, .. } => return refuse(&reason),
        Decision::RequireApproval { .. } => {
            return refuse(
                "Tervin Rules hold this for an approval, and a message already waits for the \
                 person's Send, so it is not put to them twice.",
            )
        }
    };
    if audit_pair(deps, &caller.ctx.actor, &action, "allowed", &reason).is_none() {
        return error(crate::recorder::NOT_RECORDED);
    }
    if let Some(why) = deps.off() {
        return refuse(&format!("Tervin Rules allowed it, but {why}."));
    }
    let author = caller.author.said.clone();
    let id = match (deps.agents.letters).keep((to, &name), caller.author.clone(), text) {
        Ok(id) => id,
        Err(why) => return refuse(&why),
    };
    (deps.notify)(News::Letter {
        from: &author,
        to: &name,
    });
    json!({
        "ok": true,
        "message_id": id,
        "sent": false,
        "detail": format!(
            "Waits for the person above the message box of {name}. They send it or discard it, and \
             you are not told which."
        ),
    })
}

/// Whether `thread` is the assistant under `grant` now and may be answered as it, or why not.
fn standing(deps: &CtlDeps, (thread, grant): (&ThreadId, u64)) -> Result<(), String> {
    if !deps.agents.assistant.stands(grant) {
        return Err(format!("Thread {thread} is not the assistant any more"));
    }
    if super::Mode::read(&deps.store) != super::Mode::Spawned {
        return Err("external control answers any program now, and no assistant with it".into());
    }
    match (deps.driver)(thread.as_str(), String::new()) {
        Some(_) => Ok(()),
        None => Err(format!("Thread {thread} is not running")),
    }
}

/// The caller, when it is the assistant.
fn assistant(
    deps: &CtlDeps,
    tool: &str,
    action: &str,
    token: Option<&str>,
) -> Result<(Caller, (ThreadId, u64)), Value> {
    let not = |why: String| {
        Err(refused_unread(
            deps,
            tool,
            action,
            format!(
                "Only the Thread the person made the assistant, in Agents, may ask this: {why}. \
                 Nothing was done."
            ),
        ))
    };
    let Some((thread, grant)) = token.and_then(|token| deps.agents.assistant.holding(token)) else {
        return not("this caller does not hold its token".to_string());
    };
    if let Err(why) = standing(deps, (&thread, grant)) {
        return not(why);
    }
    caller(deps, tool, action, token).map(|caller| (caller, (thread, grant)))
}

/// `list-agents`: what runs, what each waits on, and the panes a split could stand beside.
///
/// The rows are `list-threads`' and `list-approvals`', so [`crate::disclosure`] stays the one place
/// that decides what is shown. A pane is its id and folder: its title is what its program printed.
fn list(deps: &CtlDeps, tool: &str, token: Option<&str>) -> Value {
    let (_, (me, _)) = match assistant(deps, tool, VERB_LIST_AGENTS, token) {
        Ok(it) => it,
        Err(refused) => return refused,
    };
    let mut threads = Vec::new();
    for id in (deps.agents.live)() {
        match deps.store.get_thread(&id) {
            Ok(Some(thread)) => threads.push(thread),
            // Registered a moment before its row is written.
            Ok(None) => {}
            Err(e) => return error(format!("Thread {id} could not be read: {e}.")),
        }
    }
    let plans = crate::disclosure::plans_among(&deps.store, &threads);
    let requests = deps.rules.pending_requests();
    let disclosure = crate::disclosure::Disclosure::from_store(&deps.store);
    let mut agents = Vec::new();
    for thread in &threads {
        let mut row = crate::disclosure::thread_row(thread, plans.contains(thread.id.as_str()));
        row["approvals"] = (requests.iter())
            .filter(|request| request.thread_id.as_ref() == Some(&thread.id))
            .map(crate::disclosure::approval_row)
            .collect();
        row["questions"] = match open_questions(deps, &disclosure, thread) {
            Ok(questions) => questions,
            Err(e) => return error(format!("Thread {} could not be read: {e}.", thread.id)),
        };
        row["is_you"] = json!(thread.id == me);
        agents.push(row);
    }
    let panes: Vec<Value> = (deps.panes)()
        .into_iter()
        .map(|pane| json!({ "id": pane.id, "cwd": pane.cwd }))
        .collect();
    json!({ "ok": true, "agents": agents, "panes": panes })
}

/// The questions a Thread asked and nobody answered, as `read-thread` serves them.
fn open_questions(
    deps: &CtlDeps,
    disclosure: &crate::disclosure::Disclosure,
    thread: &tervin_core::thread::Thread,
) -> Result<Value, String> {
    use tervin_core::EventPayload::{QuestionAnswered, QuestionAsked, QuestionClosed};
    if !thread.state.needs_user() {
        return Ok(json!([]));
    }
    let mut events = (deps.store)
        .question_events(&thread.id)
        .map_err(|e| e.to_string())?;
    let over: std::collections::HashSet<String> = (events.iter())
        .filter_map(|event| match &event.payload {
            QuestionAnswered { question_id, .. } | QuestionClosed { question_id, .. } => {
                Some(question_id.clone())
            }
            _ => None,
        })
        .collect();
    events.retain(|event| {
        matches!(&event.payload, QuestionAsked { question_id, .. } if !over.contains(question_id))
    });
    let rows = crate::disclosure::event_rows(disclosure, &events, &Default::default());
    Ok(Value::Array(rows))
}

/// What the assistant proposed and the person approved.
#[derive(Clone)]
pub(super) enum Proposal {
    Split(Act),
    /// The Thread, and the turn it was in.
    Stop(ThreadId, String),
}

/// `propose-split`: a pane beside one that is open, once the person approves it.
fn split(deps: &CtlDeps, tool: &str, token: Option<&str>, fields: &Map<String, Value>) -> Value {
    let word = |key: &str| fields.get(key).and_then(Value::as_str);
    let (caller, me) = match assistant(deps, tool, VERB_PROPOSE_SPLIT, token) {
        Ok(it) => it,
        Err(refused) => return refused,
    };
    let deps = &caller.deps;
    let refuse = |why: String| {
        audit(deps, &caller.ctx.actor, VERB_PROPOSE_SPLIT, "denied", &why);
        error(why)
    };
    let down = match word("direction") {
        Some("right") => false,
        Some("down") => true,
        _ => {
            return refuse(format!(
                "`{VERB_PROPOSE_SPLIT}` takes right or down. Nothing was proposed."
            ))
        }
    };
    let Some(pane) = (deps.panes)()
        .into_iter()
        .find(|pane| Some(pane.id.as_str()) == word("pane_id"))
    else {
        return refuse("No such pane is open. `list-agents` names them.".to_string());
    };
    let cwd = match super::open_folder(deps, word("cwd").unwrap_or(&pane.cwd), "pane") {
        Ok(cwd) => cwd,
        Err(why) => return refuse(format!("{why} Nothing was proposed.")),
    };
    let act = Act::Window {
        act: WindowAct::SplitPane {
            down,
            cwd: cwd.clone(),
            token: String::new(),
        },
        rated_idle: false,
    };
    if let Some(why) = acting::blocked(deps, &pane, &act) {
        return refuse(why);
    }
    let side = if down { "down" } else { "right" };
    let action = format!(
        "{VERB_PROPOSE_SPLIT} {side} --pane {} {}",
        pane.id,
        cwd.display()
    );
    let on_approval = format!(
        "Your assistant, {}, proposes it. On approval Tervin opens a shell in {} beside pane {} and \
         types nothing in it.",
        caller.author.said,
        cwd.display(),
        pane.id
    );
    let place = (pane.id, pane.cwd, pane.host);
    let effect = ControlEffect::Opens;
    let proposal = Proposal::Split(act);
    propose(
        &caller,
        tool,
        &action,
        effect,
        on_approval,
        place,
        me,
        proposal,
    )
}

/// `propose-stop`: interrupt another agent's turn, once the person approves it.
fn stop(deps: &CtlDeps, tool: &str, token: Option<&str>, of: &ThreadId) -> Value {
    let action = format!("{VERB_PROPOSE_STOP} {of}");
    let (caller, me) = match assistant(deps, tool, &action, token) {
        Ok(it) => it,
        Err(refused) => return refused,
    };
    let name = if *of == me.0 {
        Err("That is your own Thread.".to_string())
    } else {
        (caller.deps.agents.boxed)(of)
    };
    let turn = name.and_then(|name| match (caller.deps.agents.turn)(of) {
        Ok(turn) => Ok((name, turn)),
        Err(why) => Err(format!("It cannot be stopped: {why}.")),
    });
    let (name, turn) = match turn {
        Ok(it) => it,
        Err(why) => {
            let why = format!("{why} Nothing was proposed.");
            audit(&caller.deps, &caller.ctx.actor, &action, "denied", &why);
            return error(why);
        }
    };
    let on_approval = format!(
        "Your assistant, {}, proposes it. On approval Tervin interrupts the turn {name} is in now, as \
         Stop beside its message box does, and no later one. The Thread stays.",
        caller.author.said
    );
    let effect = ControlEffect::Stops;
    let proposal = Proposal::Stop(of.clone(), turn);
    propose(
        &caller,
        tool,
        &action,
        effect,
        on_approval,
        Default::default(),
        me,
        proposal,
    )
}

/// Put one proposal to the person. No rule and no earlier grant answers for them.
#[allow(
    clippy::too_many_arguments,
    reason = "what a held request is made of, and each caller has all of it"
)]
fn propose(
    caller: &Caller,
    tool: &str,
    action: &str,
    effect: ControlEffect,
    on_approval: String,
    (pane_id, cwd, host): (String, String, String),
    (assistant, grant): (ThreadId, u64),
    proposal: Proposal,
) -> Value {
    let deps = &caller.deps;
    let verb = action.split(' ').next().unwrap_or(action);
    let subject = Subject::Control { kind: verb, effect };
    let (decision, held) = ask::evaluate_as(
        deps,
        &caller.ctx,
        action,
        ActionKind::ToolCall,
        Some(&subject),
        Some(on_approval),
        tervin_core::Answering::HumanOnce,
    );
    let refuse = |why: &str| {
        audit(deps, &caller.ctx.actor, action, "denied", why);
        error(why)
    };
    match (decision, held) {
        (Decision::RequireApproval { request }, Some(held)) => {
            let put = ask::put_to_person(
                deps,
                &request,
                held,
                Delivery {
                    pane_id,
                    action: action.to_string(),
                    tool: tool.to_string(),
                    cwd,
                    host,
                    what: What::Proposed {
                        assistant,
                        grant,
                        proposal,
                    },
                },
            );
            // A grant that ended a moment before took back what waited then, and not this.
            if !deps.agents.assistant.stands(grant) {
                (deps.asks).end_session(session(grant), "Tervin or the person");
            }
            put
        }
        (Decision::RequireApproval { request }, None) => ask::refuse(
            deps,
            &request,
            action,
            "Tervin could not hold it for the person. Nothing was done.",
        ),
        (Decision::Deny { reason, .. }, _) => refuse(&reason),
        // Answered as the person alone answers; were a rule to, nothing is done on its word.
        (Decision::Allow { .. }, _) => refuse("Only the person answers a proposal."),
    }
}

/// Do what the person approved, if the assistant still stands and it still can be. What was done, or
/// why nothing was, as the end of a sentence.
pub(super) fn deliver(
    deps: &CtlDeps,
    d: &Delivery,
    (assistant, grant): (&ThreadId, u64),
    proposal: &Proposal,
) -> Result<String, String> {
    let unfit = || {
        if let Some(why) = deps.off() {
            return Some(why);
        }
        standing(deps, (assistant, grant)).err()
    };
    let recorded = || {
        ask::decided(&deps.store, &d.action, "allowed", "Approved in Tervin.")
            .map(|_| ())
            .ok_or_else(|| "Tervin could not write it to the audit log".to_string())
    };
    match proposal {
        Proposal::Split(act) => {
            let moved = || {
                let pane = (deps.panes)().into_iter().find(|p| p.id == d.pane_id)?;
                (pane.cwd != d.cwd || pane.host != d.host).then(|| {
                    format!(
                        "the shell in pane {} moved to another folder or host",
                        d.pane_id
                    )
                })
            };
            let unfit = || {
                unfit()
                    .or_else(|| acting::unfit(deps, &d.pane_id, &d.cwd, &d.host, act))
                    .or_else(moved)
            };
            if let Some(why) = unfit() {
                return Err(why);
            }
            recorded()?;
            // Again: the row can wait seconds for SQLite.
            if let Some(why) = unfit() {
                return Err(why);
            }
            acting::carry_out(deps, &d.pane_id, &d.tool, act).map_err(|e| e.to_string())?;
            Ok(format!(
                "Approved in Tervin, then handed to the window for pane {}.",
                d.pane_id
            ))
        }
        Proposal::Stop(of, turn) => {
            let unfit = || {
                unfit().or_else(|| match (deps.agents.turn)(of) {
                    Ok(now) if &now == turn => None,
                    Ok(_) => Some("the turn it was proposed for is over".to_string()),
                    Err(why) => Some(why),
                })
            };
            if let Some(why) = unfit() {
                return Err(why);
            }
            recorded()?;
            if let Some(why) = unfit() {
                return Err(why);
            }
            Ok(if (deps.agents.interrupt)(of, turn)? {
                format!("Approved in Tervin, then Thread {of} was told to stop its turn.")
            } else {
                format!(
                    "Approved in Tervin, then Thread {of} was told to stop its turn. Its agent has \
                     not said that it did, and still may."
                )
            })
        }
    }
}

/// The request for one of these verbs' words on the command line, without its token.
pub(super) fn request(words: &[String]) -> Result<Value, String> {
    let (verb, rest) = words.split_first().ok_or("no verb")?;
    let mut request = json!({ "verb": verb, "tool": super::CLI_TOOL });
    match (verb.as_str(), rest) {
        (VERB_LIST_AGENTS, []) => {}
        (VERB_LIST_AGENTS, _) => return Err(format!("`{verb}` takes nothing after it")),
        (VERB_MESSAGE_AGENT, [to, text]) => {
            request["thread_id"] = json!(to);
            request["text"] = json!(text);
        }
        (VERB_MESSAGE_AGENT, _) => {
            return Err(format!(
                "`{verb}` takes a Thread id and the message, quoted as one word"
            ))
        }
        (VERB_PROPOSE_STOP, [of]) => request["thread_id"] = json!(of),
        (VERB_PROPOSE_STOP, _) => {
            return Err(format!("`{verb}` takes one Thread id and nothing else"))
        }
        (_, [flag, pane, side, folder @ ..])
            if flag == crate::cli::PANE_FLAG
                && matches!(side.as_str(), "right" | "down")
                && folder.len() <= 1 =>
        {
            request["pane_id"] = json!(pane);
            request["direction"] = json!(side);
            if let Some(folder) = folder.first() {
                let here = std::env::current_dir().map_err(|e| {
                    format!("`{verb}` could not read the directory it was run in: {e}")
                })?;
                request["cwd"] = json!(here.join(folder));
            }
        }
        _ => {
            return Err(format!(
                "`{verb}` takes {} <pane-id>, then right or down, then at most one directory",
                crate::cli::PANE_FLAG
            ))
        }
    }
    Ok(request)
}
