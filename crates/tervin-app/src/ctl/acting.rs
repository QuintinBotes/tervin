//! The verbs that act on a pane other than by typing a line at it (#556).
//!
//! Each is evaluated by Tervin Rules as a [`Subject::Control`], rated from Tervin's own table of
//! what the act does and never from the caller's word, audited as a `requested`/`decided` pair
//! before anything reaches the pane, and refused whole on a deny. One the rules hold goes through
//! the request path `send-text --submit` uses (#555): put to the person once-only, answered only
//! in the window, and done on approval only if the pane can still take it.

use rules_engine::{ActionContext, ActionKind, ControlEffect, Decision, Subject};
use serde_json::{json, Value};

use super::ask::{self, Delivery, What};
use super::{audit, audit_pair, error, CtlDeps, PaneRow, SECURE_INPUT_REFUSAL};

/// One key `send-key` knows, the bytes a terminal sends for it, and what it does.
pub struct Key {
    pub name: &'static str,
    pub bytes: &'static [u8],
    pub effect: ControlEffect,
}

/// Every key `send-key` sends. A name not here is refused before anything is evaluated.
///
/// Closed on purpose, for the reason `send-text` refuses every control character: a key is
/// rated by what it does, and a key with no row has nothing to be rated by. The bytes are the
/// legacy ones every program reads, and the arrows are the normal-mode `CSI` form; a program
/// that has switched the cursor keys to application mode (`less`, `vim`) reads those on most
/// terminals as well, and one that reads only `SS3` is not reached by them.
pub const KEYS: &[Key] = &[
    // Return runs the line at a prompt, and Tervin does not serve the line, so it cannot rate
    // what runs: that is the one key that is put to the person by default.
    key("enter", b"\r", ControlEffect::Runs),
    // Completion, not text: the line afterwards is the shell's guess, and it runs nothing.
    key("tab", b"\t", ControlEffect::Shows),
    key("escape", b"\x1b", ControlEffect::Shows),
    key("backspace", b"\x7f", ControlEffect::Shows),
    key("delete", b"\x1b[3~", ControlEffect::Shows),
    // History up puts an earlier line at the prompt; only a Return after it runs that line.
    key("up", b"\x1b[A", ControlEffect::Shows),
    key("down", b"\x1b[B", ControlEffect::Shows),
    key("right", b"\x1b[C", ControlEffect::Shows),
    key("left", b"\x1b[D", ControlEffect::Shows),
    key("home", b"\x1b[H", ControlEffect::Shows),
    key("end", b"\x1b[F", ControlEffect::Shows),
    key("page-up", b"\x1b[5~", ControlEffect::Shows),
    key("page-down", b"\x1b[6~", ControlEffect::Shows),
    // How an agent stops what it started: it starts nothing, so it is let through.
    key("ctrl-c", b"\x03", ControlEffect::Stops),
    key("ctrl-z", b"\x1a", ControlEffect::Stops),
    // End of input: at an empty prompt it ends the shell and the pane with it.
    key("ctrl-d", b"\x04", ControlEffect::Ends),
    key("ctrl-l", b"\x0c", ControlEffect::Shows),
    key("ctrl-u", b"\x15", ControlEffect::Shows),
];

const fn key(name: &'static str, bytes: &'static [u8], effect: ControlEffect) -> Key {
    Key {
        name,
        bytes,
        effect,
    }
}

/// Most keys one `send-key` takes. A real sequence is a few keys; the bound keeps one request
/// from being a typed script by another name.
pub const MOST_KEYS: usize = 32;

/// What an acting verb does once it is allowed, here or on the person's approval.
#[derive(Clone)]
pub(crate) enum Act {
    Keys {
        bytes: Vec<u8>,
        /// Every key only stops: the one sequence a pane reading a password may be sent,
        /// because it abandons the read rather than answering it.
        stops_only: bool,
    },
}

impl Act {
    /// What the sheet says Tervin will do, and where, on approval.
    pub(super) fn on_approval(&self, pane: &PaneRow) -> String {
        match self {
            Act::Keys { .. } => format!(
                "On approval Tervin sends these keys to pane {}, if it is still open and not \
                 reading a password. Look at that pane's prompt first: Tervin cannot read it.",
                pane.id
            ),
        }
    }
}

/// Why `act` cannot be done at `pane` now, or `None` when it can.
///
/// Asked before the rules and again on approval, because the pane can change in between.
pub(super) fn blocked(deps: &CtlDeps, pane: &PaneRow, act: &Act) -> Option<String> {
    match act {
        Act::Keys { stops_only, .. } => {
            ((deps.secure_input)(&pane.id) && !stops_only).then(|| SECURE_INPUT_REFUSAL.to_string())
        }
    }
}

/// Do `act` at `pane_id`. The checks are [`blocked`]'s and have been made.
pub(super) fn carry_out(deps: &CtlDeps, pane_id: &str, act: &Act) -> anyhow::Result<()> {
    match act {
        Act::Keys { bytes, .. } => (deps.pane_write)(pane_id, bytes),
    }
}

/// `send-key`: the named keys, in order, as one act rated by the key that does the most.
pub(super) fn send_key(deps: &CtlDeps, pane_id: &str, names: &[String], tool: &str) -> Value {
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return error(format!("No pane {pane_id} in this window."));
    };
    if names.is_empty() || names.len() > MOST_KEYS {
        return error(format!(
            "`{}` takes from one to {MOST_KEYS} keys.",
            crate::cli::VERB_SEND_KEY
        ));
    }
    let mut keys = Vec::with_capacity(names.len());
    for name in names {
        match KEYS.iter().find(|k| k.name.eq_ignore_ascii_case(name)) {
            Some(key) => keys.push(key),
            // Refused before anything is evaluated, so no audit row: nothing was asked.
            None => {
                return error(format!(
                    "`{name}` is not a key `{}` sends. It sends {}.",
                    crate::cli::VERB_SEND_KEY,
                    KEYS.iter().map(|k| k.name).collect::<Vec<_>>().join(", ")
                ))
            }
        }
    }
    let action = format!(
        "{} {}",
        crate::cli::VERB_SEND_KEY,
        keys.iter().map(|k| k.name).collect::<Vec<_>>().join(" ")
    );
    let effect = keys
        .iter()
        .map(|k| k.effect)
        .max()
        .unwrap_or(ControlEffect::Shows);
    let act = Act::Keys {
        bytes: keys.iter().flat_map(|k| k.bytes.iter().copied()).collect(),
        stops_only: keys.iter().all(|k| k.effect == ControlEffect::Stops),
    };
    let said = format!("Sent to pane {pane_id}.");
    acted(deps, tool, &pane, &action, effect, act, &said, None)
}

/// Evaluate one acting verb and do it, refuse it, or put it to the person.
///
/// `refuse_held` is a refusal in place of a hold: an act the rules would put to the person
/// that is refused outright instead, with this sentence.
#[allow(clippy::too_many_arguments)]
pub(super) fn acted(
    deps: &CtlDeps,
    tool: &str,
    pane: &PaneRow,
    action: &str,
    effect: ControlEffect,
    act: Act,
    said: &str,
    refuse_held: Option<&str>,
) -> Value {
    let ctx = ActionContext::external(tool, pane.cwd.clone());
    if let Some(why) = blocked(deps, pane, &act) {
        audit(deps, &ctx.actor, action, "denied", &why);
        return error(why);
    }
    let verb = action.split(' ').next().unwrap_or(action);
    let subject = Subject::Control { kind: verb, effect };
    let (decision, held) = ask::evaluate(
        deps,
        &ctx,
        action,
        ActionKind::ToolCall,
        Some(&subject),
        act.on_approval(pane),
    );
    match decision {
        Decision::Allow { reason, .. } => match carry_out(deps, &pane.id, &act) {
            Ok(()) => {
                audit_pair(deps, &ctx.actor, action, "allowed", &reason);
                json!({ "ok": true, "done": true, "detail": said })
            }
            Err(e) => error(format!(
                "Tervin Rules allowed it, but it could not be done: {e}. Nothing was sent."
            )),
        },
        Decision::Deny { reason, .. } => {
            audit(deps, &ctx.actor, action, "denied", &reason);
            error(reason)
        }
        Decision::RequireApproval { request } => match (held, refuse_held) {
            (Some(_), Some(why)) => ask::refuse(deps, &request, action, why),
            (Some(held), None) => ask::put_to_person(
                deps,
                &request,
                held,
                Delivery {
                    pane_id: pane.id.clone(),
                    action: action.to_string(),
                    tool: tool.to_string(),
                    cwd: pane.cwd.clone(),
                    what: What::Act(act),
                },
            ),
            // `before_held` runs for every hold, so this is never reached.
            (None, _) => error("Tervin held it and could not wait on it. Nothing was done."),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_key_has_one_row_and_only_return_and_ctrl_d_need_a_person() {
        let mut names: Vec<&str> = KEYS.iter().map(|k| k.name).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), KEYS.len(), "a key is listed twice");
        for key in KEYS {
            let rated = rules_engine::classify_subject(
                &Subject::Control {
                    kind: "send-key",
                    effect: key.effect,
                },
                &rules_engine::Ground::default(),
            );
            assert_eq!(
                rated.requires_confirmation(),
                matches!(key.name, "enter" | "ctrl-d"),
                "{}",
                key.name
            );
        }
        // The usage sentence lists every key, so the manual is the table.
        let usage = crate::cli::ctl_usage();
        for key in KEYS {
            assert!(usage.contains(key.name), "{} is not in the usage", key.name);
        }
    }
}
