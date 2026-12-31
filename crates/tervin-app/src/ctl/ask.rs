//! A command from outside that Tervin Rules hold is put to the person, not refused (#555).
//!
//! `send-text --submit` used to refuse a `RequireApproval` on the spot, because the caller is a
//! script that would not be there when somebody answered. It now holds the request in the same
//! pending set an agent's request sits in, answers the caller at once with the request's id, and
//! lets the caller ask `request-status` about that id until it is decided. Only the window
//! decides a grant: the socket's one answer is still `answer … deny`, and the request is held
//! `once_only`, so no wider scope and no edit can be put through for it.
//!
//! The command runs exactly as it was shown and only on the person's approval. It expires after
//! [`LIFETIME`], and switching external control off withdraws whatever is still waiting
//! ([`Asks::withdraw_all`]). Every step leaves an audit row: the ask and the hold before anyone
//! can answer, the answer from `commands::resolve_request`, and what Tervin then did with it.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use block_engine::Store;
use jiff::SignedDuration;
use parking_lot::Mutex;
use rules_engine::{
    ActionContext, ActionKind, ApprovalOutcome, ApprovalRequest, ApprovalScope, Decision, Subject,
};
use serde_json::{json, Value};
use tervin_core::{RequestId, Timestamp};

use super::{
    audit, clear_line, error, taken, withdraw_if_refused_late, CtlDeps, PaneRow, Taken,
    CLEARED_WITHIN, NOT_TAKEN, UNKNOWN,
};
use crate::state::{HeldAnswer, Holds};

/// How long a request from outside waits for the person. Long enough to come back to the
/// window, short enough that an answer still means what was asked.
pub const LIFETIME: Duration = Duration::from_secs(10 * 60);

/// How many may wait at once: each one is a sheet in front of the person.
pub const MOST_WAITING: usize = 8;

/// How long a decided request can still be asked about, and how many are kept at most.
const KEPT_FOR: Duration = Duration::from_secs(60 * 60);
const MOST_KEPT: usize = 256;

pub const EXPIRED: &str =
    "Nobody answered it in Tervin within ten minutes, so it expired. Nothing was sent.";
pub const WITHDRAWN: &str = "External control was switched off while it waited, so it was \
     withdrawn. Nothing was sent.";
const LATE: &str = "It was answered after it expired, so nothing was sent.";
/// A read nobody attached before it expired (spec 034 US3).
pub const NOT_ATTACHED: &str =
    "Nobody answered it in Tervin within ten minutes: the person did not attach it. Nothing was read.";
/// A held browser action answered just as its session ended.
const ENDED_LATE: &str =
    "It was answered, but its session ended before it could be sent, so it was not sent.";

const WITHDRAWN_LATE: &str = "It was answered, but external control was switched off before it \
     was sent. Nothing was sent.";
const ALIASED: &str = "This command needs an approval, and an alias makes it a different line \
     from the one typed, so what you would approve is not certainly what your shell runs. \
     Nothing was sent; run it in Tervin.";
const MOVED: &str = "the pane is no longer in the directory or on the host it was asked in";
const TOO_MANY: &str = "Eight commands from outside are already waiting on an answer in Tervin. \
     Nothing was sent; ask again once one of them is answered.";
const NO_WAITER: &str = "This command requires an approval given in Tervin, and Tervin could not \
     wait for one here. Nothing was sent; run it in Tervin.";

/// Refuse a held request with Tervin's own reason, through the one decision path. `true` when
/// it was still pending, so the refusal is what ended it.
pub type Withdraw = Arc<dyn Fn(&str, &str) -> bool + Send + Sync>;

/// What the window is told.
pub enum News<'a> {
    /// A request from outside is waiting on the person.
    /// With the pane it would act on, by the host's id.
    Asked(&'a ApprovalRequest, &'a str),
    /// One or more ended with nobody's answer, in this sentence.
    Ended(&'a str),
    /// One agent left a message for another, and it waits for the person (#1034).
    Letter { from: &'a str, to: &'a str },
    /// A `wait-text` began or ended on a pane, whose screens the window sends between the two.
    /// `wait` tells one from the next on the same pane, whose messages can cross.
    Watching {
        pane_id: &'a str,
        wait: u64,
        watching: bool,
    },
}

pub type Notify = Arc<dyn Fn(News<'_>) + Send + Sync>;

/// The requests this socket put to the person, and how each ended.
pub struct Asks {
    holds: Arc<Holds>,
    withdraw: Withdraw,
    store: Arc<Store>,
    lifetime: Duration,
    table: Mutex<Table>,
}

#[derive(Default)]
struct Table {
    asks: HashMap<String, Ask>,
    /// Set once withdrawal starts, so a submit still being evaluated cannot open one after it.
    closed: bool,
}

struct Ask {
    action: String,
    /// The drive session a held `browser-act` was asked in, which ends it when it ends.
    session: Option<u64>,
    /// The token of the launch whose `browser-read` this is, which alone is handed what is
    /// attached: a Thread launched again holds another (044 D8).
    attach: Option<String>,
    /// What the person attached, until that Thread takes it: one attach is one read.
    attached: Option<Value>,
    state: State,
    expires_at: Timestamp,
    detail: Option<String>,
    ended: Option<Instant>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Waiting,
    Sending,
    Sent,
    NotSent,
    Denied,
    Expired,
    Withdrawn,
    /// Its drive session ended before an answer.
    Ended,
}

impl State {
    fn word(self) -> &'static str {
        match self {
            State::Waiting => "waiting",
            State::Sending | State::Sent | State::NotSent => "allowed",
            State::Denied => "denied",
            State::Expired => "expired",
            State::Withdrawn => "withdrawn",
            State::Ended => "ended",
        }
    }

    /// Whether the command was handed to the pane: `null` only while it is being handed over.
    fn sent(self) -> Value {
        match self {
            State::Sending => Value::Null,
            State::Sent => json!(true),
            _ => json!(false),
        }
    }
}

impl Asks {
    pub fn new(holds: Arc<Holds>, withdraw: Withdraw, store: Arc<Store>) -> Self {
        Self {
            holds,
            withdraw,
            store,
            lifetime: LIFETIME,
            table: Mutex::new(Table::default()),
        }
    }

    /// A fresh set whose requests expire after `lifetime` instead, for a test that cannot wait
    /// ten minutes.
    pub fn lasting(&self, lifetime: Duration) -> Self {
        Self {
            lifetime,
            ..Self::new(
                Arc::clone(&self.holds),
                Arc::clone(&self.withdraw),
                Arc::clone(&self.store),
            )
        }
    }

    /// Record a new waiting request, unless withdrawal has begun or [`MOST_WAITING`] already
    /// wait. Ended ones past [`KEPT_FOR`], and the oldest past [`MOST_KEPT`], are let go.
    fn open(
        &self,
        id: &str,
        action: &str,
        session: Option<u64>,
        attach: Option<String>,
        expires_at: Timestamp,
    ) -> Result<(), &'static str> {
        let mut table = self.table.lock();
        if table.closed {
            return Err(WITHDRAWN);
        }
        let asks = &mut table.asks;
        asks.retain(|_, ask| ask.ended.is_none_or(|at| at.elapsed() < KEPT_FOR));
        while asks.len() >= MOST_KEPT {
            let Some(oldest) = asks
                .iter()
                .filter_map(|(id, a)| a.ended.map(|at| (at, id.clone())))
                .min()
            else {
                break;
            };
            asks.remove(&oldest.1);
        }
        if asks.values().filter(|a| a.state == State::Waiting).count() >= MOST_WAITING {
            return Err(TOO_MANY);
        }
        asks.insert(
            id.to_string(),
            Ask {
                action: action.to_string(),
                session,
                attach,
                attached: None,
                state: State::Waiting,
                expires_at,
                detail: None,
                ended: None,
            },
        );
        Ok(())
    }

    /// Move `id` from `from` to `to`; `false`, changing nothing, when it is not at `from`.
    fn settle(&self, id: &str, from: State, to: State, detail: Option<String>) -> bool {
        let mut table = self.table.lock();
        let Some(ask) = table.asks.get_mut(id).filter(|a| a.state == from) else {
            return false;
        };
        ask.state = to;
        ask.detail = detail;
        if to != State::Sending {
            ask.ended = Some(Instant::now());
        }
        true
    }

    /// The approved line of `id` was typed, or was not, and what is said of it.
    pub(super) fn sent(&self, id: &str, said: String) {
        self.settle(id, State::Sending, State::Sent, Some(said));
    }

    pub(super) fn not_sent(&self, id: &str, said: String) {
        self.settle(id, State::Sending, State::NotSent, Some(said));
    }

    /// Keep what the person attached for the Thread that asked, as the request is settled sent.
    fn hand_over(&self, id: &str, attached: Value, detail: String) -> bool {
        let mut table = self.table.lock();
        let Some(ask) = table.asks.get_mut(id).filter(|a| a.state == State::Sending) else {
            return false;
        };
        ask.attached = Some(attached);
        ask.state = State::Sent;
        ask.detail = Some(detail);
        ask.ended = Some(Instant::now());
        true
    }

    /// Whether `id` asks the person to attach a read, which only they answer (034 US3 AS7).
    pub(super) fn attaches(&self, id: &str) -> bool {
        self.table
            .lock()
            .asks
            .get(id)
            .is_some_and(|a| a.attach.is_some())
    }

    /// Withdraw every request still waiting, because external control is being switched off.
    /// `true` when there was one.
    pub fn withdraw_all(&self) -> bool {
        let waiting: Vec<(String, String)> = {
            let mut table = self.table.lock();
            table.closed = true;
            table
                .asks
                .iter()
                .filter(|(_, a)| a.state == State::Waiting)
                .map(|(id, a)| (id.clone(), a.action.clone()))
                .collect()
        };
        let mut any = false;
        for (id, action) in waiting {
            if self.settle(
                &id,
                State::Waiting,
                State::Withdrawn,
                Some(WITHDRAWN.into()),
            ) {
                if !(self.withdraw)(&id, WITHDRAWN) {
                    // Approved in the instant before: that answer is in the audit, and this
                    // says it did nothing.
                    decided(&self.store, &action, "withdrawn", WITHDRAWN_LATE);
                }
                any = true;
            }
        }
        any
    }

    /// End every request still waiting that was asked in drive session `session`, which `who`
    /// has ended: the sheet is taken back, and the request says why (044 D9). Says why, if
    /// any was waiting, for the window to tell the person.
    pub fn end_session(&self, session: u64, who: &str) -> Option<String> {
        let waiting: Vec<(String, String)> = self
            .table
            .lock()
            .asks
            .iter()
            .filter(|(_, a)| a.state == State::Waiting && a.session == Some(session))
            .map(|(id, a)| (id.clone(), a.action.clone()))
            .collect();
        let why = format!("The session it was asked in was ended by {who}. Nothing was sent.");
        let any = !waiting.is_empty();
        for (id, action) in waiting {
            if self.settle(&id, State::Waiting, State::Ended, Some(why.clone()))
                && !(self.withdraw)(&id, &why)
            {
                decided(&self.store, &action, "withdrawn", ENDED_LATE);
            }
        }
        any.then_some(why)
    }

    /// `holder` is the token that asked, when it is a running launch's: what was attached is
    /// handed to the launch that asked for it, and only once.
    fn status(&self, id: &str, holder: Option<&str>) -> Option<Value> {
        let mut table = self.table.lock();
        let ask = table
            .asks
            .get_mut(id)
            .filter(|a| a.ended.is_none_or(|at| at.elapsed() < KEPT_FOR))?;
        let mut said = json!({
            "ok": true,
            "request_id": id,
            "state": ask.state.word(),
            "sent": ask.state.sent(),
            "detail": ask.detail,
            "expires_at": ask.expires_at,
        });
        if holder.is_some() && ask.attach.as_deref() == holder {
            if let Some(attached) = ask.attached.take() {
                said["attached"] = attached;
            }
        }
        Some(said)
    }
}

/// What `request-status` answers. An id this socket did not hand out, an agent's included,
/// is answered as unknown, so the verb tells a caller nothing about anyone else's request.
pub(super) fn status(deps: &CtlDeps, request_id: &str, token: Option<&str>) -> Value {
    // The launch's own token, while that launch runs: one replaced by a relaunch names nobody.
    let holder = token.filter(|token| {
        crate::drive::thread_holding(token)
            .is_some_and(|thread| (deps.driver)(&thread, String::new()).is_some())
    });
    deps.asks.status(request_id, holder).unwrap_or_else(|| {
        error(format!(
            "No request {request_id} was asked over this socket while it has been on."
        ))
    })
}

/// A request held for the person, and the end of it an answer arrives at.
pub(super) struct Held {
    answer: tokio::sync::oneshot::Receiver<HeldAnswer>,
    until: tokio::time::Instant,
    expires_at: Timestamp,
}

/// [`rules_engine::RulesEngine::evaluate_waiting`] for an act from outside, holding what
/// needs a person as once-only, with a deadline, and with what Tervin will do on approval named
/// in `on_approval`. `None` there holds nothing: the caller refuses what the rules would ask
/// about, so no waiter is made and no `held` row is written.
///
/// The ask and the hold are audited inside `before_held`, so both rows come before any answer.
pub(super) fn evaluate(
    deps: &CtlDeps,
    ctx: &ActionContext,
    effective: &str,
    kind: ActionKind,
    subject: Option<&Subject<'_>>,
    on_approval: Option<String>,
) -> (Decision, Option<Held>) {
    evaluate_as(
        deps,
        ctx,
        effective,
        kind,
        subject,
        on_approval,
        tervin_core::Answering::Policy,
    )
}

/// [`evaluate`], answered as `answering` says: `HumanOnce` lets no rule or earlier grant say
/// yes for the person, and a rule that denies still denies (spec 044 D11).
pub(super) fn evaluate_as(
    deps: &CtlDeps,
    ctx: &ActionContext,
    effective: &str,
    kind: ActionKind,
    subject: Option<&Subject<'_>>,
    on_approval: Option<String>,
    answering: tervin_core::Answering,
) -> (Decision, Option<Held>) {
    let mut held = None;
    let mut recorded = true;
    let decision =
        deps.rules
            .evaluate_waiting(effective, kind, subject, ctx, answering, |request| {
                let Some(on_approval) = on_approval else {
                    return;
                };
                let lifetime = deps.asks.lifetime;
                let until = tokio::time::Instant::now() + lifetime;
                let expires_at = tervin_core::now()
                    + SignedDuration::try_from(lifetime).unwrap_or(SignedDuration::MAX);
                // An approval from the window runs this line, exactly, once: no grant is made for a
                // name any caller can give itself, and no edit can turn it into another line.
                request.once_only = true;
                request.available_scopes = vec![ApprovalScope::Once];
                request.holds_until = Some(expires_at);
                request.risk.reasons.push(on_approval);
                held = Some(Held {
                    answer: deps.asks.holds.hold(request.id.clone(), Some(until)),
                    until,
                    expires_at,
                });
                recorded = audit(
                    deps,
                    &ctx.actor,
                    effective,
                    "held",
                    &format!("Held for a person: {}", request.reason),
                );
            });
    // A hold whose rows were not written is not put to the person: they would be answering a
    // request the audit has no record of, or of who asked it.
    if let (false, Decision::RequireApproval { request }) = (recorded, &decision) {
        // Registered before the row was tried, and nothing will ever answer it now.
        deps.asks.holds.abandon(&request.id);
        let _ = deps.rules.resolve(
            &request.id,
            ApprovalOutcome::Deny {
                reason: Some(crate::recorder::NOT_RECORDED.to_string()),
            },
        );
        let refused = Decision::Deny {
            reason: crate::recorder::NOT_RECORDED.to_string(),
            matched_rule: None,
        };
        return (refused, None);
    }
    (decision, held)
}

/// The sentence the sheet shows under the reason: which pane a line will be typed into.
pub(super) fn where_it_runs(pane: &PaneRow) -> String {
    // The id and not the title: a title is whatever the program in the pane announced.
    format!(
        "On approval Tervin types it into pane {} on a cleared line and presses Return, if the \
         pane is still in {} and at a prompt.",
        pane.id, pane.cwd
    )
}

/// What Tervin does once the request is approved.
#[derive(Clone)]
pub(super) struct Delivery {
    pub pane_id: String,
    /// What the rules read and the audit names: a line after its aliases, or an act's words.
    pub action: String,
    pub tool: String,
    pub cwd: String,
    pub host: String,
    pub what: What,
}

#[derive(Clone)]
pub(super) enum What {
    /// A line typed as sent and run with a Return.
    /// `read`: as the rules read it, which it must still be when it is sent (#1043).
    Line { text: String, read: super::Reading },
    /// Keys, or an act on the window (#556).
    Act(super::acting::Act),
    /// An action in the preview a Thread was let drive (spec 044), sent only to the session it
    /// was asked in.
    Browse {
        /// The Thread it was asked for, which must still be running when it is sent.
        thread: String,
        preview: u64,
        session: u64,
        document: Option<u64>,
        message: crate::preview_control::Message,
    },
    /// A read of a preview taken when the person was asked, handed to the Thread that asked for
    /// it if they attach it and the page still shows that document (spec 034 US3).
    Attach {
        /// The asking launch's token, which alone collects it.
        token: String,
        thread: String,
        preview: u64,
        site: String,
        taken: crate::drive::Answered,
    },
    /// A line for a shell kept on a host, typed only where it was asked for (spec 057).
    Kept(Box<crate::remote::line::Place>),
    /// What the person's assistant proposed (#1034), done only while it is still that.
    Proposed {
        assistant: tervin_core::ThreadId,
        grant: u64,
        proposal: super::agents::Proposal,
    },
}

/// Refuse a request the rules have just put in the pending set, through the one decision path,
/// before anybody was told of it.
pub(super) fn refuse(deps: &CtlDeps, request: &ApprovalRequest, action: &str, why: &str) -> Value {
    deps.asks.holds.abandon(&request.id);
    let _ = deps.rules.resolve(
        &request.id,
        rules_engine::ApprovalOutcome::Deny {
            reason: Some(why.to_string()),
        },
    );
    decided(&deps.store, action, "denied", why);
    error(why)
}

/// Put a held request to the person and answer the caller with its id at once.
pub(super) fn put_to_person(
    deps: &CtlDeps,
    request: &ApprovalRequest,
    held: Held,
    delivery: Delivery,
) -> Value {
    let id = request.id.as_str().to_string();
    let refuse = |why: &str| refuse(deps, request, &delivery.action, why);
    // The sheet shows what the rules read; with an alias in between, the shell may run another.
    if matches!(&delivery.what, What::Line { text, .. } if *text != delivery.action) {
        return refuse(ALIASED);
    }
    // Off the socket's own runtime there is nothing to wait on the answer with.
    let Ok(runtime) = tokio::runtime::Handle::try_current() else {
        return refuse(NO_WAITER);
    };
    let session = match &delivery.what {
        What::Browse { session, .. } => Some(*session),
        What::Proposed { grant, .. } => Some(super::agents::session(*grant)),
        _ => None,
    };
    let attach = match &delivery.what {
        What::Attach { token, .. } => Some(token.clone()),
        _ => None,
    };
    if let Err(why) = deps
        .asks
        .open(&id, &delivery.action, session, attach, held.expires_at)
    {
        return refuse(why);
    }
    (deps.notify)(News::Asked(request, &delivery.pane_id));
    let expires_at = held.expires_at;
    runtime.spawn(wait(deps.clone(), id.clone(), held, delivery));
    json!({
        "ok": true,
        "submitted": false,
        "held": true,
        "request_id": id,
        "state": State::Waiting.word(),
        "expires_at": expires_at,
    })
}

async fn wait(deps: CtlDeps, id: String, held: Held, delivery: Delivery) {
    let mut woken = held.answer;
    // One moment with the answer, as the arbiter's hold is (#498): an answer sent before this
    // took the hold back is in the receiver, and none is sent after.
    let answer = match tokio::time::timeout_at(held.until, &mut woken).await {
        Ok(answer) => answer.ok(),
        Err(_) if deps.asks.holds.stop_waiting(&RequestId::from_external(&id)) => None,
        Err(_) => woken.try_recv().ok(),
    };
    let expires_at = held.expires_at;
    let _ = tokio::task::spawn_blocking(move || {
        // No word at all is `Holds::release` dropping an approval that came after the deadline.
        answered(&deps, &id, answer, &delivery, expires_at)
    })
    .await;
}

/// Act on the answer, or on its absence at the deadline.
///
/// The deadline is checked again on the wall clock: the waiter's clock stops while the Mac
/// sleeps, so after a long sleep it can hand over an approval later than `expires_at`.
fn answered(
    deps: &CtlDeps,
    id: &str,
    answer: Option<HeldAnswer>,
    delivery: &Delivery,
    expires_at: Timestamp,
) {
    match answer {
        Some(HeldAnswer::Approved) if tervin_core::now() <= expires_at => {
            if deps.asks.settle(id, State::Waiting, State::Sending, None) {
                deliver(deps, id, delivery);
            }
        }
        Some(HeldAnswer::Denied { reason } | HeldAnswer::Refused { reason, .. }) => {
            deps.asks
                .settle(id, State::Waiting, State::Denied, Some(reason));
        }
        // Sent for a Task's token limit, which a command from outside never carries; were it
        // sent, the request is gone from the pending set, so nothing is sent and the caller asks again.
        Some(HeldAnswer::AskAgain) => {
            deps.asks.settle(
                id,
                State::Waiting,
                State::Denied,
                Some("Tervin took the request back to ask it afresh. Nothing was sent; submit it again.".into()),
            );
        }
        Some(HeldAnswer::Approved) | None => expire(deps, id, &delivery.action),
    }
}

fn expire(deps: &CtlDeps, id: &str, action: &str) {
    let why = if deps.asks.attaches(id) {
        NOT_ATTACHED
    } else {
        EXPIRED
    };
    if !deps
        .asks
        .settle(id, State::Waiting, State::Expired, Some(why.into()))
    {
        return;
    }
    if !(deps.asks.withdraw)(id, why) {
        // Answered in the last instant: that answer is in the audit, and this says it did nothing.
        decided(&deps.store, action, "expired", LATE);
    }
    (deps.notify)(News::Ended(why));
}

/// Why a line decided for `cwd` on `host` cannot be written to `pane_id` now, as the end of a
/// sentence, or `None` when it can.
pub(super) fn line_unfit(deps: &CtlDeps, pane_id: &str, cwd: &str, host: &str) -> Option<String> {
    if let Some(why) = deps.off() {
        return Some(why);
    }
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return Some(format!("pane {pane_id} is no longer open"));
    };
    if (deps.secure_input)(pane_id) {
        return Some(format!("pane {pane_id} is reading a password"));
    }
    if let Some(why) = pane.unplaced {
        return Some(super::unplaced_because(pane_id, why));
    }
    // A relative path in the line means somewhere else once the shell has moved, and the
    // same path on another host is another machine (#653).
    (pane.cwd != cwd || pane.host != host).then(|| MOVED.to_string())
}

/// Send the approved line, as [`super::send_text`] sends an allowed one, or do the approved act,
/// if its pane can still take it.
fn deliver(deps: &CtlDeps, id: &str, d: &Delivery) {
    let not_sent_but = |why: String, sent: &str| {
        let said = format!("Approved, but {why}. {sent}.");
        decided(&deps.store, &d.action, "denied", &said);
        deps.asks
            .settle(id, State::Sending, State::NotSent, Some(said));
    };
    let not_sent = |why: String| not_sent_but(why, "Nothing was sent");
    let unfit = || {
        if let Some(why) = deps.nonces.retired() {
            return Some(why);
        }
        line_unfit(deps, &d.pane_id, &d.cwd, &d.host)
    };
    let (text, read) = match &d.what {
        What::Attach {
            thread,
            preview,
            site,
            taken,
            ..
        } => {
            // Not handed over on an approval the audit does not hold (D10).
            let approved = "Approved in Tervin; handed over only if the page still shows the \
                            document it was taken from.";
            if decided(&deps.store, &d.action, "allowed", approved).is_none() {
                return not_sent("Tervin could not write it to the audit log".to_string());
            }
            match super::browse::attach(deps, thread, *preview, site, taken) {
                Ok(attached) => {
                    deps.asks.hand_over(
                        id,
                        attached,
                        "Attached once by the person. The Thread that asked reads it once with \
                         request-status."
                            .to_string(),
                    );
                }
                Err(why) => not_sent(why),
            }
            return;
        }
        What::Browse {
            thread,
            preview,
            session,
            document,
            message,
        } => {
            if decided(&deps.store, &d.action, "allowed", "Approved in Tervin.").is_none() {
                return not_sent("Tervin could not write it to the audit log".to_string());
            }
            match super::browse::deliver(deps, thread, *preview, *session, *document, message) {
                Ok(said) => {
                    deps.asks
                        .settle(id, State::Sending, State::Sent, Some(said));
                }
                Err(why) => not_sent(why),
            }
            return;
        }
        What::Proposed {
            assistant,
            grant,
            proposal,
        } => {
            match super::agents::deliver(deps, d, (assistant, *grant), proposal) {
                Ok(said) => {
                    deps.asks
                        .settle(id, State::Sending, State::Sent, Some(said));
                }
                Err(why) => not_sent(why),
            }
            return;
        }
        What::Kept(place) => return super::kept::deliver(deps, id, d, place),
        What::Line { text, read } => (text, read),
        What::Act(act) => {
            if let Some(why) = deps.nonces.retired() {
                return not_sent(why);
            }
            return deliver_act(deps, id, d, act, not_sent);
        }
    };
    // The approval can come between a command's end and the prompt after it.
    if let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == d.pane_id) {
        super::placed(deps, pane);
    }
    if let Some(why) = unfit() {
        return not_sent(why);
    }
    // Recorded and filed before the write, for `send_text`'s reason (#586).
    // Handed to the pane's writer: a pane that dies in the same instant can still drop it.
    let said = format!("Approved in Tervin, then handed to pane {}.", d.pane_id);
    // Its row comes first, so it says what is about to be done and not that it was.
    let next = format!("Approved in Tervin, to be handed to pane {}.", d.pane_id);
    let Some(recorded) = decided(&deps.store, &d.action, "allowed", &next) else {
        // Not sent unrecorded (#587); the person reads why in the request's own state.
        return not_sent("Tervin could not write it to the audit log".to_string());
    };
    let emptied = match clear_line(deps, &d.pane_id, &d.cwd, &d.host, text) {
        Ok(emptied) => emptied,
        Err((why, sent)) => return not_sent_but(why, sent),
    };
    let (bytes, token) = emptied.running(text);
    // Filed, written and settled under the order every dispatch keeps, as `send_text`'s are, so
    // two that fit one Block are claimed in the order the shell ran them (#666).
    let (dispatch, wrote, withdrawn) = {
        let _order = deps.origins.in_order();
        // Asked again once in order: the audit row can wait seconds for SQLite, and another
        // dispatch's write as long, and the shell can move meanwhile.
        let changed = || super::reads_otherwise(deps, &d.pane_id, text, read);
        if let Some(why) = unfit()
            .or_else(|| emptied.gone(deps, &d.pane_id))
            .or_else(changed)
        {
            drop(_order);
            return not_sent_but(why, emptied.sent);
        }
        let at = tervin_core::now();
        let dispatch = deps.dispatched(&d.tool, text, &d.cwd, &d.pane_id, Some(&recorded), at);
        let wrote = (deps.pane_write)(&d.pane_id, &bytes);
        let withdrawn = match wrote {
            Ok(()) => {
                deps.origins.written(dispatch);
                true
            }
            Err(_) => deps.origins.withdraw(dispatch),
        };
        (dispatch, wrote, withdrawn)
    };
    match wrote {
        Ok(()) => {
            let said = match taken(deps, &d.pane_id, token.as_deref(), CLEARED_WITHIN) {
                Taken::Ran => said,
                Taken::Refused => {
                    deps.origins.withdraw(dispatch);
                    return not_sent_but(
                        NOT_TAKEN.to_string(),
                        "Submit it again if it is still wanted",
                    );
                }
                Taken::Unknown => {
                    withdraw_if_refused_late(deps, &d.pane_id, token, dispatch, None);
                    format!("{said} But {UNKNOWN}.")
                }
            };
            deps.asks
                .settle(id, State::Sending, State::Sent, Some(said));
        }
        Err(e) => {
            if !withdrawn {
                tracing::warn!("an approved line failed after its dispatch had been dropped");
            }
            not_sent(format!("the pane could not be written: {e}"));
        }
    }
}

/// Do an approved act, if its pane can still take it. Recorded before it is done, as a line is,
/// and not done unrecorded (#587): a held key or window act is Tervin acting, not the person.
fn deliver_act(
    deps: &CtlDeps,
    id: &str,
    d: &Delivery,
    act: &super::acting::Act,
    not_sent: impl Fn(String),
) {
    let unfit = || super::acting::unfit(deps, &d.pane_id, &d.cwd, &d.host, act);
    if let Some(why) = unfit().or_else(|| super::windows::interrupts_still(deps, act)) {
        return not_sent(why);
    }
    // "Handed", not "done": the window does not answer, and a pane gone from it by then is
    // skipped there.
    let said = match act {
        super::acting::Act::Keys { .. } => {
            format!("Approved in Tervin, then sent to pane {}.", d.pane_id)
        }
        super::acting::Act::Window { act, .. } => format!(
            "Approved in Tervin, then {} for pane {} was handed to the window.",
            act.verb(),
            d.pane_id
        ),
    };
    if decided(&deps.store, &d.action, "allowed", &said).is_none() {
        return not_sent("Tervin could not write it to the audit log".to_string());
    }
    // Asked again: the audit row can wait seconds for SQLite, and the pane can change meanwhile.
    if let Some(why) = unfit().or_else(|| super::windows::would_interrupt(deps, act)) {
        return not_sent(why);
    }
    match super::acting::carry_out(deps, &d.pane_id, &d.tool, act) {
        Ok(()) => {
            deps.asks
                .settle(id, State::Sending, State::Sent, Some(said));
        }
        Err(e) => not_sent(format!("it could not be done: {e}")),
    }
}

/// One `decided` row by Tervin itself, handing back its id.
pub(crate) fn decided(store: &Store, action: &str, verdict: &str, why: &str) -> Option<String> {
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
            Some(why),
        )
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex as StdMutex;

    type Writes = Arc<StdMutex<Vec<Vec<u8>>>>;

    /// Deps with one pane `p1` in `cwd`, recording every write to it, and a withdraw that
    /// answers `pending`.
    fn deps(cwd: &'static str, pending: bool) -> (CtlDeps, Writes) {
        let writes: Writes = Arc::new(StdMutex::new(Vec::new()));
        let seen = Arc::clone(&writes);
        let store = Arc::new(Store::open_in_memory().expect("could not open a database"));
        let deps = CtlDeps {
            store: Arc::clone(&store),
            rules: Arc::new(rules_engine::RulesEngine::new()),
            aliases: Arc::new(shell_integration::ShellAliases::default),
            panes: Arc::new(move || {
                vec![PaneRow {
                    id: "p1".to_string(),
                    title: None,
                    cwd: cwd.to_string(),
                    alive: Some(true),
                    supervisor_lost: None,
                    window: "main".to_string(),
                    host: "local".to_string(),
                    unplaced: None,
                    shell: None,
                    clear_key: None,
                    cleared: 0,
                    taken: None,
                    names: Some(crate::ctl::NAMES_SAID.into()),
                }]
            }),
            files: Arc::new(Vec::new),
            pane_write: Arc::new(move |_, bytes| {
                seen.lock().unwrap().push(bytes.to_vec());
                Ok(())
            }),
            secure_input: Arc::new(|_| false),
            typing: Arc::new(|| false),
            project_root: Arc::new(std::env::temp_dir),
            open_tab: Arc::new(|_| {}),
            origins: Arc::new(crate::origin::PendingOrigins::default()),
            blocks: Arc::new(crate::block_watch::BlockWatch::default()),
            threads: Arc::default(),
            followed: Arc::new(|_| crate::thread_watch::Followed::No),
            nonces: super::super::Nonces::default(),
            deny: Arc::new(|_, _| json!({ "result": "unknown" })),
            resolved: Arc::new(|_, _| {}),
            asks: Arc::new(Asks::new(
                Arc::new(Holds::default()),
                Arc::new(move |_, _| pending),
                store,
            )),
            notify: Arc::new(|_| {}),
            window: Arc::new(|_, _, _| {}),
            occupied: Arc::new(|_| None),
            tab_of: Arc::new(|_| None),
            ground: Arc::new(|cwd| rules_engine::Ground {
                cwd: cwd.to_string(),
                ..Default::default()
            }),
            screens: Arc::default(),
            pane_children: Arc::new(|| Ok(Vec::new())),
            launch_task: Arc::new(|_, _, _| crate::ctl::Launched::NotStarted(String::new())),
            agents: Default::default(),
            kept: None,
            driver: Arc::new(|_, _| None),
            previews: Arc::new(crate::drive::Previews::new(
                std::path::PathBuf::new(),
                Arc::new(|_: &crate::drive::Record| Ok(())),
            )),
            origin: None,
            caller_pane: None,
            team: false,
            splits: Arc::default(),
            stopped: Arc::default(),
        };
        (deps, writes)
    }

    fn delivery(cwd: &str) -> Delivery {
        Delivery {
            pane_id: "p1".to_string(),
            action: "pwd".to_string(),
            tool: "agent-x".to_string(),
            cwd: cwd.to_string(),
            host: "local".to_string(),
            what: What::Line {
                text: "pwd".to_string(),
                read: crate::ctl::Reading {
                    line: "pwd".to_string(),
                    unread: None,
                    also: None,
                },
            },
        }
    }

    fn later() -> Timestamp {
        tervin_core::now() + SignedDuration::from_mins(5)
    }

    fn word(deps: &CtlDeps, id: &str) -> Value {
        deps.asks.status(id, None).expect("no status")["state"].clone()
    }

    fn rows(deps: &CtlDeps) -> Vec<(Option<String>, Option<String>)> {
        deps.store
            .recent_audit(100)
            .unwrap()
            .into_iter()
            .map(|r| (r.decision, r.detail))
            .collect()
    }

    #[test]
    fn an_approval_clears_the_whole_line_and_sends_the_line_as_shown() {
        let (deps, writes) = deps("/work/a", true);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            later(),
        );
        assert_eq!(
            *writes.lock().unwrap(),
            vec![b"\x18\x0b\x05\x15pwd\r".to_vec()]
        );
        assert_eq!(word(&deps, "r1"), json!("allowed"));
    }

    #[test]
    fn a_line_emptied_at_a_prompt_that_was_left_is_not_sent_to_the_next_one() {
        // #936: the shell answers, and the person's own Return brings another prompt before the
        // command is written. The key can be gone there.
        use std::sync::atomic::{AtomicU64, Ordering};
        for approved in [false, true] {
            let (mut deps, writes) = deps("/work/a", true);
            let answers = Arc::new(AtomicU64::new(0));
            let (rows, was) = (Arc::clone(&deps.panes), Arc::clone(&answers));
            deps.panes = Arc::new(move || {
                let mut rows = rows();
                rows[0].clear_key = Some("bash-takes".to_string());
                // Read once, and then the count is the next prompt's.
                rows[0].cleared = was.swap(0, Ordering::SeqCst);
                rows
            });
            let write = Arc::clone(&deps.pane_write);
            deps.pane_write = Arc::new(move |pane, bytes| {
                answers.store(1, Ordering::SeqCst);
                write(pane, bytes)
            });
            let said = if approved {
                deps.asks.open("r1", "pwd", None, None, later()).unwrap();
                let approval = Some(HeldAnswer::Approved);
                answered(&deps, "r1", approval, &delivery("/work/a"), later());
                deps.asks.status("r1", None).unwrap().to_string()
            } else {
                super::super::send_text(&deps, "p1", "pwd", true, "agent-x").to_string()
            };
            assert!(
                said.contains("another prompt") && said.contains("Only the keys"),
                "{said}"
            );
            let writes = writes.lock().unwrap();
            assert_eq!(writes.len(), 1, "{writes:?}");
            assert!(!writes[0].contains(&b'\r'), "{writes:?}");
        }
    }

    #[test]
    fn a_shell_that_does_not_say_it_took_the_command_is_never_said_to_have_run_nothing() {
        // #942: it can still run it.
        for approved in [false, true] {
            let (mut deps, writes) = deps("/work/a", true);
            let (rows, seen) = (Arc::clone(&deps.panes), Arc::clone(&writes));
            deps.panes = Arc::new(move || {
                let mut rows = rows();
                rows[0].clear_key = Some("bash-takes".to_string());
                rows[0].cleared = seen.lock().unwrap().len() as u64;
                // The answer to another submit.
                rows[0].taken = Some("ran.0a".to_string());
                rows
            });
            let said = if approved {
                deps.asks.open("r1", "pwd", None, None, later()).unwrap();
                let approval = Some(HeldAnswer::Approved);
                answered(&deps, "r1", approval, &delivery("/work/a"), later());
                deps.asks.status("r1", None).unwrap()
            } else {
                super::super::send_text(&deps, "p1", "pwd", true, "agent-x")
            };
            assert_eq!(said["ok"], json!(approved), "{said}");
            if !approved {
                assert_eq!(said.get("submitted"), Some(&Value::Null), "{said}");
            }
            let said = said.to_string();
            assert!(said.contains("cannot tell whether it ran"), "{said}");
            let writes = writes.lock().unwrap();
            assert_eq!(writes.len(), 2, "{writes:?}");
            let sent = String::from_utf8_lossy(&writes[1]);
            assert!(sent.contains(" 3 pwd\u{1e}"), "{sent:?}");
            assert!(!sent.contains('\r'), "{sent:?}");
        }
    }

    #[test]
    fn a_late_refusal_gives_up_the_claim_to_the_next_block_of_that_line() {
        // #942: whoever types the line next is not the tool.
        for approved in [false, true] {
            let (mut deps, writes) = deps("/work/a", true);
            let (rows, seen) = (Arc::clone(&deps.panes), Arc::clone(&writes));
            let refused = Arc::new(StdMutex::new(false));
            let late = Arc::clone(&refused);
            deps.panes = Arc::new(move || {
                let mut rows = rows();
                let seen = seen.lock().unwrap();
                rows[0].clear_key = Some("bash-takes".to_string());
                rows[0].cleared = seen.len() as u64;
                if *late.lock().unwrap() {
                    let sent = String::from_utf8_lossy(&seen[1]).into_owned();
                    let token = sent.split(['\u{1d}', ' ']).nth(1).unwrap();
                    rows[0].taken = Some(format!("refused.{token}"));
                }
                rows
            });
            if approved {
                deps.asks.open("r1", "pwd", None, None, later()).unwrap();
                let approval = Some(HeldAnswer::Approved);
                answered(&deps, "r1", approval, &delivery("/work/a"), later());
            } else {
                super::super::send_text(&deps, "p1", "pwd", true, "agent-x");
            }
            assert_eq!(deps.origins.waiting(), 1);
            *refused.lock().unwrap() = true;
            let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while deps.origins.waiting() > 0 {
                assert!(std::time::Instant::now() < until, "approved: {approved}");
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        }
    }

    #[test]
    fn an_approved_line_waits_for_a_dispatch_still_being_written() {
        // #666: filed and written under the same order as every other dispatch, so two that
        // fit one Block are claimed in the order the shell ran them.
        let (deps, writes) = deps("/work/a", true);
        let deps = Arc::new(deps);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        let other = deps.origins.in_order();
        let approving = Arc::clone(&deps);
        let approval = std::thread::spawn(move || {
            answered(
                &approving,
                "r1",
                Some(HeldAnswer::Approved),
                &delivery("/work/a"),
                later(),
            );
        });
        std::thread::sleep(std::time::Duration::from_millis(300));
        assert!(
            writes.lock().unwrap().is_empty(),
            "written while another dispatch was being written"
        );
        drop(other);
        approval.join().unwrap();
        assert_eq!(writes.lock().unwrap().len(), 1);
    }

    #[test]
    fn an_approved_line_waiting_its_turn_is_not_sent_once_the_pane_has_moved() {
        // Review of #666, P1.3: checked before waiting for another dispatch's write.
        let (mut deps, writes) = deps("/work/a", true);
        let cwd = Arc::new(StdMutex::new("/work/a"));
        let (panes, now) = (Arc::clone(&deps.panes), Arc::clone(&cwd));
        deps.panes = Arc::new(move || {
            let mut rows = panes();
            rows[0].cwd = now.lock().unwrap().to_string();
            rows
        });
        let deps = Arc::new(deps);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        let other = deps.origins.in_order();
        let approving = Arc::clone(&deps);
        let approval = std::thread::spawn(move || {
            answered(
                &approving,
                "r1",
                Some(HeldAnswer::Approved),
                &delivery("/work/a"),
                later(),
            );
        });
        std::thread::sleep(std::time::Duration::from_millis(200));
        *cwd.lock().unwrap() = "/work/b";
        drop(other);
        approval.join().unwrap();
        assert!(
            writes.lock().unwrap().is_empty(),
            "sent to a pane that moved"
        );
        assert_eq!(deps.asks.status("r1", None).unwrap()["sent"], json!(false));
    }

    #[test]
    fn an_approval_sends_nothing_once_the_pane_has_moved() {
        let (deps, writes) = deps("/work/b", true);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            later(),
        );
        assert!(writes.lock().unwrap().is_empty());
        let said = deps.asks.status("r1", None).unwrap();
        assert_eq!(said["sent"], json!(false), "{said}");
        assert!(
            said["detail"].as_str().unwrap().contains("directory"),
            "{said}"
        );
    }

    #[test]
    fn an_approval_sends_nothing_once_the_pane_has_moved_host() {
        // #653: the pane ssh's to a host that reports the same directory while it waits.
        let (deps, writes) = deps("/work/a", true);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        let held = Delivery {
            host: "build-box".to_string(),
            ..delivery("/work/a")
        };
        answered(&deps, "r1", Some(HeldAnswer::Approved), &held, later());
        assert!(writes.lock().unwrap().is_empty(), "sent to another host");
        let said = deps.asks.status("r1", None).unwrap();
        assert_eq!(said["sent"], json!(false), "{said}");
    }

    #[test]
    fn a_held_return_is_not_sent_once_the_pane_has_moved_host() {
        let (deps, writes) = deps("/work/a", true);
        deps.asks
            .open("r1", "send-key enter", None, None, later())
            .unwrap();
        let held = Delivery {
            action: "send-key enter".to_string(),
            host: "build-box".to_string(),
            what: What::Act(super::super::acting::Act::Keys {
                bytes: b"\r".to_vec(),
                stops_only: false,
            }),
            ..delivery("/work/a")
        };
        answered(&deps, "r1", Some(HeldAnswer::Approved), &held, later());
        assert!(
            writes.lock().unwrap().is_empty(),
            "the Return was sent to another host"
        );
    }

    #[test]
    fn a_held_return_is_not_sent_once_the_shell_has_moved() {
        let (deps, writes) = deps("/work/b", true);
        deps.asks
            .open("r1", "send-key enter", None, None, later())
            .unwrap();
        let held = Delivery {
            action: "send-key enter".to_string(),
            what: What::Act(super::super::acting::Act::Keys {
                bytes: b"\r".to_vec(),
                stops_only: false,
            }),
            ..delivery("/work/a")
        };
        answered(&deps, "r1", Some(HeldAnswer::Approved), &held, later());
        assert!(writes.lock().unwrap().is_empty(), "the Return was sent");
        let said = deps.asks.status("r1", None).unwrap();
        assert_eq!(said["sent"], json!(false), "{said}");
        assert!(
            said["detail"].as_str().unwrap().contains("directory"),
            "{said}"
        );
    }

    #[test]
    fn an_approved_held_key_tervin_could_not_record_is_not_sent() {
        // #587: a held key is Tervin acting, so it is not done unrecorded.
        let (mut deps, writes) = deps("/work/a", true);
        let (store, _dir) = crate::recorder::will_not_record();
        deps.store = Arc::new(store);
        deps.asks
            .open("r1", "send-key enter", None, None, later())
            .unwrap();
        let held = Delivery {
            action: "send-key enter".to_string(),
            what: What::Act(super::super::acting::Act::Keys {
                bytes: b"\r".to_vec(),
                stops_only: false,
            }),
            ..delivery("/work/a")
        };
        answered(&deps, "r1", Some(HeldAnswer::Approved), &held, later());
        assert!(writes.lock().unwrap().is_empty(), "sent unrecorded");
        let status = deps.asks.status("r1", None).expect("no status");
        assert!(status.to_string().contains("audit log"), "{status}");
    }

    #[test]
    fn an_allowed_key_tervin_could_not_record_is_not_sent() {
        // #587, for the path that sends at once: ctrl-c is let through without a person.
        let (mut deps, writes) = deps("/work/a", true);
        let (store, _dir) = crate::recorder::will_not_record();
        deps.store = Arc::new(store);
        let reply = super::super::acting::send_key(&deps, "p1", &["ctrl-c".to_string()], "agent-x");
        assert_eq!(reply["ok"], json!(false), "{reply}");
        assert!(reply.to_string().contains("audit log"), "{reply}");
        assert!(writes.lock().unwrap().is_empty(), "sent unrecorded");
    }

    #[test]
    fn an_approval_after_the_wall_clock_deadline_runs_nothing() {
        let (deps, writes) = deps("/work/a", false);
        let past = tervin_core::now() - SignedDuration::from_secs(1);
        deps.asks.open("r1", "pwd", None, None, past).unwrap();
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            past,
        );
        assert!(writes.lock().unwrap().is_empty());
        assert_eq!(word(&deps, "r1"), json!("expired"));
        assert!(rows(&deps)
            .iter()
            .any(|(d, _)| d.as_deref() == Some("expired")));
    }

    #[test]
    fn nothing_opens_once_withdrawal_has_begun() {
        let (deps, _) = deps("/work/a", true);
        assert!(!deps.asks.withdraw_all());
        assert_eq!(
            deps.asks.open("r1", "pwd", None, None, later()),
            Err(WITHDRAWN)
        );
    }

    #[test]
    fn a_withdrawal_that_lost_to_an_approval_says_nothing_was_sent() {
        let (deps, writes) = deps("/work/a", false);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        assert!(deps.asks.withdraw_all());
        // The approval's waiter arrives after: it finds the request withdrawn.
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            later(),
        );
        assert!(writes.lock().unwrap().is_empty());
        assert_eq!(word(&deps, "r1"), json!("withdrawn"));
        assert!(rows(&deps)
            .iter()
            .any(|(d, why)| d.as_deref() == Some("withdrawn")
                && why.as_deref() == Some(WITHDRAWN_LATE)));
    }

    #[test]
    fn ended_requests_are_kept_to_a_bound() {
        let (deps, _) = deps("/work/a", true);
        for n in 0..MOST_KEPT + 50 {
            let id = format!("r{n}");
            deps.asks.open(&id, "pwd", None, None, later()).unwrap();
            deps.asks
                .settle(&id, State::Waiting, State::Denied, Some("no".into()));
        }
        assert!(deps.asks.table.lock().asks.len() <= MOST_KEPT);
    }

    #[test]
    fn an_approval_tervin_could_not_record_is_not_sent() {
        // #587.
        let (mut deps, writes) = deps("/work/a", true);
        let (store, _dir) = crate::recorder::will_not_record();
        deps.store = Arc::new(store);
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            later(),
        );
        assert!(writes.lock().unwrap().is_empty(), "sent unrecorded");
        let status = deps.asks.status("r1", None).expect("no status");
        assert!(status.to_string().contains("audit log"), "{status}");
    }

    #[test]
    fn a_pane_that_moved_while_the_approval_was_recorded_is_not_sent_to() {
        // Review round 1, finding 9.
        let (mut deps, writes) = deps("/work/a", true);
        let asked = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        deps.panes = Arc::new(move || {
            let n = asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            vec![PaneRow {
                id: "p1".to_string(),
                title: None,
                cwd: if n == 0 { "/work/a" } else { "/work/b" }.to_string(),
                alive: Some(true),
                supervisor_lost: None,
                window: "main".to_string(),
                host: "local".to_string(),
                unplaced: None,
                shell: None,
                clear_key: None,
                cleared: 0,
                taken: None,
                names: Some(crate::ctl::NAMES_SAID.into()),
            }]
        });
        deps.asks.open("r1", "pwd", None, None, later()).unwrap();
        answered(
            &deps,
            "r1",
            Some(HeldAnswer::Approved),
            &delivery("/work/a"),
            later(),
        );
        assert!(
            writes.lock().unwrap().is_empty(),
            "sent to a pane that had moved"
        );
    }
}
