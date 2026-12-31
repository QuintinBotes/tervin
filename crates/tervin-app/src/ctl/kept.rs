//! `send-text --submit` to a shell kept on a host (spec 057, slice 4).
//!
//! The one verb that reaches such a pane. The line is judged for that machine and put to the person
//! each time ([`crate::remote::line`]); what a tool is told is the machine and whether the line was
//! typed, never the folder there, a rule's words or that it ran.

use std::sync::Arc;

use serde_json::{json, Value};

use super::ask::{self, Delivery, What};
use super::{audit, error, CtlDeps};
use crate::remote::{line, Ssh};
use crate::state::AppState;

/// The shells this window keeps on hosts, and how they are reached.
#[derive(Clone)]
pub struct KeptShells {
    state: Arc<AppState>,
    ssh: Ssh,
}

impl KeptShells {
    pub fn new(state: &Arc<AppState>, ssh: Ssh) -> Self {
        Self {
            state: Arc::clone(state),
            ssh,
        }
    }

    fn all(&self) -> Vec<(String, String, String)> {
        line::panes(&self.state.store, &self.state.tmux_cc)
    }
}

/// Their rows in `list-panes`: which machine, and nothing about the shell, which is not seen.
pub(super) fn rows(deps: &CtlDeps) -> Vec<Value> {
    let kept = deps.kept.as_ref().map(KeptShells::all).unwrap_or_default();
    (kept.into_iter())
        .map(|(pane, alias, _)| json!({ "id": pane, "kind": "kept-shell", "host": alias }))
        .collect()
}

/// The machine `pane_id` keeps a shell on, or `None` where it is no such pane.
pub(super) fn alias_of(deps: &CtlDeps, pane_id: &str) -> Option<String> {
    let kept = deps.kept.as_ref()?.all();
    kept.into_iter()
        .find_map(|(pane, alias, _)| (pane == pane_id).then_some(alias))
}

pub(super) fn submit(deps: &CtlDeps, pane_id: &str, text: &str, tool: &str, note: &str) -> Value {
    let who = deps.context(tool, "");
    let refused = |why: String| {
        audit(deps, &who.actor, text, "denied", &why);
        error(why)
    };
    if let Some(why) = line::refusal(text) {
        return refused(format!("{why} Nothing was sent."));
    }
    let Some(kept) = &deps.kept else {
        return refused(super::no_terminal(deps, pane_id));
    };
    let (state, ssh) = (&kept.state, &kept.ssh);
    let place = match line::place(&state.store, &state.tmux_cc, pane_id, ssh) {
        Ok(place) => place,
        Err(e) => return refused(format!("{} Nothing was sent.", e.message)),
    };
    let ctx = place.context(who.clone());
    let (decision, held) = ask::evaluate_as(
        deps,
        &ctx,
        text,
        rules_engine::ActionKind::Command,
        None,
        Some(format!("{}{note}", place.where_it_runs(pane_id))),
        tervin_core::Answering::HumanOnce,
    );
    match (decision, held) {
        (rules_engine::Decision::RequireApproval { request }, Some(held)) => ask::put_to_person(
            deps,
            &request,
            held,
            Delivery {
                pane_id: pane_id.to_string(),
                action: text.to_string(),
                tool: tool.to_string(),
                cwd: place.folder.clone(),
                host: place.alias.clone(),
                what: What::Kept(Box::new(place)),
            },
        ),
        (rules_engine::Decision::Deny { reason, .. }, _) => refused(reason),
        // The engine lets nothing through for another machine; were it to, nothing is typed.
        _ => refused("Tervin could not put the line to the person. Nothing was sent.".to_string()),
    }
}

/// Type the approved line, if that shell still stands where it did.
pub(super) fn deliver(deps: &CtlDeps, id: &str, d: &Delivery, place: &line::Place) {
    let not_sent = |why: &str| {
        let said = format!("Approved. {why} Nothing was sent.");
        ask::decided(&deps.store, &d.action, "denied", &said);
        deps.asks.not_sent(id, said);
    };
    let Some(kept) = &deps.kept else {
        return not_sent("The shell is no longer kept here.");
    };
    // Its row comes first, so it says what is about to be done and not that it was.
    let next = format!(
        "Approved in Tervin, to be typed at the shell on {}.",
        d.host
    );
    if ask::decided(&deps.store, &d.action, "allowed", &next).is_none() {
        return not_sent("Tervin could not write it to the audit log.");
    }
    let off =
        || (deps.nonces.retired().or_else(|| deps.off())).map(|why| format!("Meanwhile {why}."));
    match line::send(&kept.state, &d.pane_id, place, &d.action, &kept.ssh, &off) {
        Ok(line::Sent::Typed) => deps.asks.sent(
            id,
            format!(
                "Approved in Tervin, then typed at the shell on {}. Tervin does not see whether it \
                 ran.",
                d.host
            ),
        ),
        Ok(line::Sent::Unknown) => deps.asks.sent(
            id,
            format!(
                "Approved in Tervin, then handed to tmux on {}, which did not say whether it typed \
                 it.",
                d.host
            ),
        ),
        Err(why) => not_sent(&why),
    }
}
