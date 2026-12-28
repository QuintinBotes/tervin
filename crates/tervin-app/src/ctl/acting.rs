//! The verbs that act on a pane or the window other than by typing a line at it: `send-key`
//! (#556), and focusing, closing and renaming a pane or a tab (#557).
//!
//! Each is evaluated by Tervin Rules as a [`Subject::Control`], rated from Tervin's own table of
//! what the act does and never from the caller's word, audited as a `requested`/`decided` pair
//! before anything reaches the pane, and refused whole on a deny. One the rules hold goes through
//! the request path `send-text --submit` uses (#555): put to the person once-only, answered only
//! in the window, and done on approval only if the pane can still take it.

use rules_engine::{ActionKind, ControlEffect, Decision, Subject};
use serde_json::{json, Value};

use super::ask::{self, Delivery, What};
use super::{
    audit, audit_pair, error, refused_unread, submit_context, CtlDeps, PaneRow, WindowAct,
    SECURE_INPUT_REFUSAL,
};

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
    Window {
        act: WindowAct,
        /// For a close: rated when Tervin saw nothing running in it, so an approval given on
        /// that rating is not carried out once something is.
        rated_idle: bool,
    },
}

impl Act {
    /// What the sheet says Tervin will do, and where, on approval; `None` for a close that
    /// would end something, which only a rule the person wrote decides and is never put to them.
    pub(super) fn on_approval(&self, pane: &PaneRow) -> Option<String> {
        if let Act::Window {
            act: WindowAct::ClosePane { ending: true } | WindowAct::CloseTab { ending: true, .. },
            ..
        } = self
        {
            return None;
        }
        Some(match self {
            Act::Keys { .. } => format!(
                "On approval Tervin sends these keys to pane {}, if it is still open and not \
                 reading a password. Look at that pane's prompt first: Tervin cannot read it.",
                pane.id
            ),
            Act::Window { act, .. } => format!(
                "On approval Tervin hands {} for pane {} to the window, if the pane is still \
                 open.",
                act.verb(),
                pane.id
            ),
        })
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
        Act::Window { act, rated_idle } => {
            if let Some(why) = not_in_a_tab(pane, act) {
                return Some(why);
            }
            if let WindowAct::SplitPane { cwd, .. } = act {
                // Again, because a question to the person can stand for minutes, and what is
                // opened is the folder the rules and the audit were told.
                return match super::open_folder(deps, &cwd.display().to_string(), "pane") {
                    Ok(now) if now == *cwd => deps
                        .splits
                        .full(&pane.id, || super::splits::open_panes(deps)),
                    Ok(_) => Some(format!("{} is another folder now.", cwd.display())),
                    Err(why) => Some(why),
                };
            }
            let now = (deps.tab_of)(&pane.id);
            if let WindowAct::CloseTab { panes, .. } = act {
                if now.as_ref().map(|now| same_panes(now, panes)) != Some(true) {
                    return Some(format!("Nothing was closed: {TAB_MOVED}."));
                }
            }
            if !rated_idle {
                return None;
            }
            let busy = match act {
                WindowAct::ClosePane { .. } => (deps.occupied)(&pane.id),
                WindowAct::CloseTab { panes, .. } => panes.iter().find_map(|p| (deps.occupied)(p)),
                _ => None,
            };
            busy.map(|why| format!("Nothing was closed: {why}."))
        }
    }
}

/// Why `act`, allowed for the pane as it stood at `cwd` on `host`, cannot be done at `pane_id`
/// now, or `None` when it can: asked again after the act's audit row, which can wait seconds for
/// SQLite while the pane changes.
pub(super) fn unfit(
    deps: &CtlDeps,
    pane_id: &str,
    cwd: &str,
    host: &str,
    act: &Act,
) -> Option<String> {
    if let Some(why) = deps.off() {
        return Some(why);
    }
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return Some(format!("pane {pane_id} is no longer open"));
    };
    if let Some(why) = blocked(deps, &pane, act) {
        return Some(format!(
            "pane {pane_id} could not take it: {}",
            why.trim_end_matches('.')
        ));
    }
    // A key answers the prompt it was decided for; a shell that has since moved directory has
    // run something, and one on another host is not that prompt (#653).
    let moved = pane.cwd != cwd || pane.host != host;
    (matches!(act, Act::Keys { .. }) && moved).then(|| {
        format!(
            "the shell in pane {pane_id} moved to another directory or host, so its prompt is \
             not the one the keys were decided for"
        )
    })
}

/// What a tab verb is told when the window has not said which panes share the tab.
const NO_TAB: &str = "the window has not yet said which panes share that tab";

/// What a tab close is told when the tab's panes are not the ones Tervin checked.
const TAB_MOVED: &str = "the tab's panes changed after Tervin looked at them";

fn same_panes(a: &[String], b: &[String]) -> bool {
    let (mut a, mut b) = (a.to_vec(), b.to_vec());
    a.sort_unstable();
    b.sort_unstable();
    a == b
}

/// A reason as the audit keeps it: with the pane it was about, so two acts of one verb by one
/// tool at different panes are not the same row.
fn at(reason: &str, pane_id: &str) -> String {
    format!("{} At pane {pane_id}.", reason.trim_end())
}

/// Why a pane or tab verb has nowhere to act: the quick terminal's one pane is in no tab.
fn not_in_a_tab(pane: &PaneRow, act: &WindowAct) -> Option<String> {
    let in_no_tab = pane.window == "quick" && !matches!(act, WindowAct::Notify(_));
    in_no_tab.then(|| {
        format!(
            "Pane {} is the quick terminal's, which is in no tab, so `{}` has nothing to act on.",
            pane.id,
            act.verb()
        )
    })
}

/// Do `act` at `pane_id`. The checks are [`blocked`]'s and have been made.
pub(super) fn carry_out(
    deps: &CtlDeps,
    pane_id: &str,
    tool: &str,
    act: &Act,
) -> anyhow::Result<()> {
    match act {
        Act::Keys { bytes, .. } => (deps.pane_write)(pane_id, bytes),
        // The place is taken here, where it is done, so one held for the person holds none.
        Act::Window {
            act: WindowAct::SplitPane { down, cwd, token },
            ..
        } => {
            // An agent team's pane is reached by the pane whose program asked, not the one split.
            let owner = deps.caller_pane.as_deref().filter(|_| deps.team);
            let team = owner.map(|owner| (token.as_str(), owner));
            let token = deps
                .splits
                .reserve(pane_id, team, || super::splits::open_panes(deps))
                .map_err(anyhow::Error::msg)?;
            let act = WindowAct::SplitPane {
                down: *down,
                cwd: cwd.clone(),
                token,
            };
            (deps.window)(pane_id, &deps.context(tool, "").actor, &act);
            Ok(())
        }
        Act::Window { act, .. } => {
            (deps.window)(pane_id, &deps.context(tool, "").actor, act);
            Ok(())
        }
    }
}

/// `focus-pane`, `focus-tab`, `close-pane`, `close-tab`, `rename-pane`, `rename-tab` (#557),
/// `focus-window` (#1020),
/// `group-tab`, `collapse-group` and `expand-group` (#572) each go to the rules as themselves.
///
/// A close is rated by what it would end. Where Tervin saw nothing running it `Discards` and is
/// let through; where something runs, or Tervin cannot see whether anything does, it `Ends`,
/// and only a rule the person wrote decides it: with none it is refused before the rules are
/// asked, so it is never put to them or seen in the pending set. The person closing it in the
/// window is the way to do it without a rule.
pub(super) fn window(deps: &CtlDeps, pane_id: &str, act: WindowAct, tool: &str) -> Value {
    let action = match &act {
        WindowAct::RenamePane(name)
        | WindowAct::RenameTab(name)
        | WindowAct::GroupTab(name)
        | WindowAct::Notify(name)
        | WindowAct::SetStatus(name) => {
            format!("{} {name}", act.verb())
        }
        _ => act.verb().to_string(),
    };
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return refused_unread(
            deps,
            tool,
            &action,
            format!("No pane {pane_id} in this window."),
        );
    };
    // Where the pane stands, its host included: a project's rule speaks only on this machine.
    let ctx = submit_context(deps, tool, &pane.cwd, &pane.host);
    let refuse = |why: String| {
        audit(deps, &ctx.actor, &action, "denied", &at(&why, pane_id));
        error(why)
    };
    if let Some(why) = not_in_a_tab(&pane, &act) {
        return refuse(why);
    }
    let (mut act, busy) = match act {
        WindowAct::ClosePane { .. } => (
            WindowAct::ClosePane { ending: false },
            Some((deps.occupied)(pane_id)),
        ),
        WindowAct::CloseTab { .. } => match (deps.tab_of)(pane_id) {
            Some(panes) => {
                let busy = panes.iter().find_map(|p| (deps.occupied)(p));
                (
                    WindowAct::CloseTab {
                        ending: false,
                        panes,
                    },
                    Some(busy),
                )
            }
            None => return refuse(format!("Nothing was closed: {NO_TAB}.")),
        },
        other => (other, None),
    };
    let effect = match &busy {
        None => ControlEffect::Shows,
        Some(None) => ControlEffect::Discards,
        Some(Some(_)) => ControlEffect::Ends,
    };
    if let Some(Some(why)) = &busy {
        // Asked without holding, placed and vouched as any decision is: a rule from another
        // project does not decide it, and it is never put to the person. A tab's close ends what
        // runs in each of its panes, so each pane's project is asked where that pane stands.
        let subject = Subject::Control {
            kind: act.verb(),
            effect: ControlEffect::Ends,
        };
        let rows = (deps.panes)();
        let ending = match &act {
            WindowAct::CloseTab { panes, .. } => panes.clone(),
            _ => vec![pane_id.to_string()],
        };
        for id in &ending {
            let Some(row) = rows.iter().find(|p| &p.id == id) else {
                return refuse(format!("Nothing was closed: {TAB_MOVED}."));
            };
            let there = submit_context(deps, tool, &row.cwd, &row.host);
            match deps
                .rules
                .preview_subject(&action, ActionKind::ToolCall, &subject, &there)
                .decision
            {
                Decision::Allow {
                    matched_rule: Some(_),
                    ..
                } => {}
                Decision::Deny { reason, .. } => return refuse(reason),
                _ => {
                    return refuse(format!(
                        "Nothing was closed: {why}. Close it in Tervin, or write a rule that \
                         allows `{action}` with `match: control` in the .tervin/policy.yaml of \
                         the project of pane {id}."
                    ))
                }
            }
        }
        // Said to the window, so it closes what runs rather than refusing on sight of it.
        if let WindowAct::ClosePane { ending } | WindowAct::CloseTab { ending, .. } = &mut act {
            *ending = true;
        }
    }
    let rated_idle = matches!(busy, Some(None));
    let said = format!("Handed {} for pane {pane_id} to the window.", act.verb());
    let act = Act::Window { act, rated_idle };
    acted(deps, tool, &pane, &action, effect, act, &said)
}

/// `send-key`: the named keys, in order, as one act rated by the key that does the most.
pub(super) fn send_key(deps: &CtlDeps, pane_id: &str, names: &[String], tool: &str) -> Value {
    // As asked, capped, for the rows of a request refused before it is read: a key name is the
    // caller's text, and only the first few say what was asked.
    let asked = format!(
        "{} {}",
        crate::cli::VERB_SEND_KEY,
        names
            .iter()
            .take(MOST_KEYS)
            .map(|n| super::clean(n))
            .collect::<Vec<_>>()
            .join(" ")
    );
    let Some(pane) = (deps.panes)().into_iter().find(|p| p.id == pane_id) else {
        return refused_unread(
            deps,
            tool,
            &asked,
            format!("No pane {pane_id} in this window."),
        );
    };
    if names.is_empty() || names.len() > MOST_KEYS {
        return refused_unread(
            deps,
            tool,
            &asked,
            format!(
                "`{}` takes from one to {MOST_KEYS} keys.",
                crate::cli::VERB_SEND_KEY
            ),
        );
    }
    let mut keys = Vec::with_capacity(names.len());
    for name in names {
        match KEYS.iter().find(|k| k.name.eq_ignore_ascii_case(name)) {
            Some(key) => keys.push(key),
            None => {
                return refused_unread(
                    deps,
                    tool,
                    &asked,
                    format!(
                        "`{}` is not a key `{}` sends. It sends {}.",
                        super::clean(name),
                        crate::cli::VERB_SEND_KEY,
                        KEYS.iter().map(|k| k.name).collect::<Vec<_>>().join(", ")
                    ),
                )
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
    // A rule about one key holds inside a sequence too: `up ctrl-z` is not a way past a rule
    // that denies `send-key ctrl-z`, or one that asks the person about it. Asked where the pane
    // stands, once its project's rules have been met, and holding nothing.
    if keys.len() > 1 {
        let ctx = submit_context(deps, tool, &pane.cwd, &pane.host);
        for key in &keys {
            let alone = format!("{} {}", crate::cli::VERB_SEND_KEY, key.name);
            let subject = Subject::Control {
                kind: crate::cli::VERB_SEND_KEY,
                effect: key.effect,
            };
            let preview = deps
                .rules
                .preview_subject(&alone, ActionKind::ToolCall, &subject, &ctx);
            let why = match (preview.decision, preview.rule) {
                (Decision::Deny { reason, .. }, _) => {
                    format!("A rule denies `{alone}`: {reason} Nothing was sent.",)
                }
                (Decision::RequireApproval { .. }, Some(_)) => format!(
                    "A rule asks the person about `{alone}`, so it is not sent inside a sequence. \
                     Send it on its own. Nothing was sent."
                ),
                _ => continue,
            };
            audit(deps, &ctx.actor, &action, "denied", &at(&why, pane_id));
            return error(why);
        }
    }
    let said = format!("Sent to pane {pane_id}.");
    acted(deps, tool, &pane, &action, effect, act, &said)
}

/// Longest task id `launch-task` reads: a board id is a short prefix and 32 hex digits.
const MOST_TASK_ID_BYTES: usize = 64;

/// `launch-task` (spec 040 T020): start an agent on a task of the open project, only where a rule
/// the person wrote allows exactly this request (T029).
///
/// Decided by [`rules_engine::RulesEngine::preview_subject`], which holds nothing: the request is
/// never put to the person, so nothing reaches the pending set for a window to draw. Rated
/// [`ControlEffect::Starts`], High, so the classifier never allows it, and launched only on an
/// allow that names a rule, which no grant gives. The project the rules read, resolved once, is
/// the one the launcher is handed, and the launch refuses if the window has opened another since.
pub(super) fn launch_task(deps: &CtlDeps, task_id: &str, tool: &str) -> Value {
    let verb = crate::cli::VERB_LAUNCH_TASK;
    let well_formed = !task_id.is_empty()
        && task_id.len() <= MOST_TASK_ID_BYTES
        && task_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !well_formed {
        let shown: String = super::clean(task_id)
            .chars()
            .take(MOST_TASK_ID_BYTES)
            .collect();
        return refused_unread(
            deps,
            tool,
            &format!("{verb} {shown}"),
            format!(
                "`{verb}` takes a task id as the board writes it: letters, digits, `_` and `-`, \
                 at most {MOST_TASK_ID_BYTES} of them. Nothing was launched."
            ),
        );
    }
    let action = format!("{verb} {task_id}");
    // Resolved once, here: the rules, the launcher and the launch's own check all read this
    // directory, not a spelling a moved link could later resolve to another project.
    let root = match (deps.project_root)().canonicalize() {
        Ok(root) => root,
        Err(e) => {
            return refused_unread(
                deps,
                tool,
                &action,
                format!("The open project could not be resolved ({e}). Nothing was launched."),
            )
        }
    };
    let ctx = submit_context(deps, tool, &root.display().to_string(), "local");
    let subject = Subject::Control {
        kind: verb,
        effect: ControlEffect::Starts,
    };
    let refuse = |why: String| {
        audit(deps, &ctx.actor, &action, "denied", &why);
        error(why)
    };
    let reason = match deps
        .rules
        .preview_subject(&action, ActionKind::ToolCall, &subject, &ctx)
        .decision
    {
        Decision::Allow {
            reason,
            matched_rule: Some(_),
        } => reason,
        Decision::Deny { reason, .. } => return refuse(reason),
        _ => {
            return refuse(format!(
                "`{verb}` starts an agent, and from outside Tervin only a rule the person wrote \
                 allows that: `match: control` with `request: {action}` in the project's \
                 .tervin/policy.yaml, approved in Settings. Nothing was launched."
            ))
        }
    };
    // Recorded before it is done, and not done unrecorded (#587).
    if audit_pair(deps, &ctx.actor, &action, "allowed", &reason).is_none() {
        return error(crate::recorder::NOT_RECORDED);
    }
    match (deps.launch_task)(&root, task_id, tool) {
        super::Launched::Started(thread) => json!({
            "ok": true,
            "done": true,
            "thread_id": thread,
            "detail": format!("Launched task {task_id} as Thread {thread}."),
        }),
        super::Launched::NotStarted(code) => refuse(format!(
            "Tervin Rules allowed it, but the task was not launched ({code}). Nothing was started."
        )),
        // Not recorded as refused: the agent may be running.
        super::Launched::Unsure(code) => error(format!(
            "Tervin Rules allowed it, and the launch reported a problem ({code}) after its agent \
             may have started: it may be running, and Tervin may not have recorded all of it. \
             Look in Tervin before asking again."
        )),
    }
}

/// Evaluate one acting verb and do it, refuse it, or put it to the person.
pub(super) fn acted(
    deps: &CtlDeps,
    tool: &str,
    pane: &PaneRow,
    action: &str,
    effect: ControlEffect,
    act: Act,
    said: &str,
) -> Value {
    let ctx = submit_context(deps, tool, &pane.cwd, &pane.host);
    if let Some(why) = blocked(deps, pane, &act) {
        audit(deps, &ctx.actor, action, "denied", &at(&why, &pane.id));
        return error(why);
    }
    let verb = action.split(' ').next().unwrap_or(action);
    let subject = Subject::Control { kind: verb, effect };
    let (decision, held) = match act.on_approval(pane) {
        Some(on_approval) => ask::evaluate(
            deps,
            &ctx,
            action,
            ActionKind::ToolCall,
            Some(&subject),
            Some(on_approval),
        ),
        // A close that would end something is never put to the person, so it is asked without
        // holding: it never passes through the pending set, where a window could draw it.
        None => (
            deps.rules
                .preview_subject(action, ActionKind::ToolCall, &subject, &ctx)
                .decision,
            None,
        ),
    };
    match decision {
        // Recorded before it is done, and not done unrecorded (#587): this is Tervin acting.
        Decision::Allow { reason, .. } => {
            // Before anything is recorded as allowed, since it can wait for the person.
            if let Some(why) = super::windows::interrupts_still(deps, &act) {
                let why = format!("Nothing was done: {why}.");
                audit(deps, &ctx.actor, action, "denied", &at(&why, &pane.id));
                return error(why);
            }
            if audit_pair(deps, &ctx.actor, action, "allowed", &at(&reason, &pane.id)).is_none() {
                return error(crate::recorder::NOT_RECORDED);
            }
            // Asked again, as a held act is on approval: the pane can change during the write.
            let now = unfit(deps, &pane.id, &pane.cwd, &pane.host, &act)
                .or_else(|| super::windows::would_interrupt(deps, &act));
            if let Some(why) = now {
                let why = format!("Tervin Rules allowed it, but {why}. Nothing was done.");
                audit(deps, &ctx.actor, action, "denied", &at(&why, &pane.id));
                return error(why);
            }
            match carry_out(deps, &pane.id, tool, &act) {
                Ok(()) => json!({ "ok": true, "done": true, "detail": said }),
                // Allowed and not done: the rows say so, so the audit does not show nothing asked.
                Err(e) => {
                    let why = format!(
                        "Tervin Rules allowed it, but it could not be done: {e}. Nothing was sent."
                    );
                    audit(deps, &ctx.actor, action, "denied", &at(&why, &pane.id));
                    error(why)
                }
            }
        }
        Decision::Deny { reason, .. } => {
            audit(deps, &ctx.actor, action, "denied", &at(&reason, &pane.id));
            error(reason)
        }
        Decision::RequireApproval { request } => match held {
            Some(held) => ask::put_to_person(
                deps,
                &request,
                held,
                Delivery {
                    pane_id: pane.id.clone(),
                    action: action.to_string(),
                    tool: tool.to_string(),
                    cwd: pane.cwd.clone(),
                    host: pane.host.clone(),
                    what: What::Act(act),
                },
            ),
            // A close that would end something, whose rule no longer decides it (an approval
            // withdrawn since the first look): refused, not put to the person, and never held.
            None => {
                let why = "Nothing was closed: no rule allows it now, and a close that ends \
                           something is decided by a rule, not put to the person.";
                audit(deps, &ctx.actor, action, "denied", &at(why, &pane.id));
                error(why)
            }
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
